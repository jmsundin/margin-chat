import {
  emptyVault, sameVaultFile, validVaultPath, VaultFileUploadError, VaultFileUploadsError,
  type VaultChange, type VaultDeferredEntry, type VaultDownloadProgress, type VaultEntry, type VaultFile, type VaultManifest, type VaultSnapshot, type VaultStore, type VaultTransport,
} from "./vaultTypes";
import { reconcileVaultImportPaths, validateVaultWorkspace, workspaceFromVault } from "./vaultWorkspace";
import type { HistoryImportReceipt } from "./chatHistoryImport";
import { parseMarkdownWorkspace, preserveMarkdownFileLocation } from "./workspaceMarkdown";
import { mergeVaultFile } from "./vaultMerge";
import { recoverVaultAlternatives } from "./vaultRecovery";
import { bytesToBase64, defaultVaultContentType, vaultFileBytes, vaultFileRevision } from "./vaultLocal";
import { remapVaultMergeAnchors } from "./vaultMergeAnchors";
import { keepEditSnapshots, latestSnapshotTimes } from "./vaultSnapshots";
import { hasExpiredTrash, moveDeletionsToTrash, purgeExpiredTrash, restoreFromTrash } from "./vaultTrash";

/**
 * This device's own copy of a cloud file, when its bytes are exactly the cloud revision's (revisions are content
 * hashes), shaped as a download of that revision would be. Null when the file differs or isn't here.
 */
async function heldLocally(snapshot: VaultSnapshot, path: string, entry: VaultEntry): Promise<VaultFile | null> {
  const local = snapshot.files[path];
  if (entry.deleted || !local || (local.encoding === "base64") !== (entry.encoding === "base64")) return null;
  const contentType = entry.contentType ?? defaultVaultContentType(path);
  let revision: string;
  try { revision = await vaultFileRevision(vaultFileBytes(local), local.encoding, contentType); } catch { return null; }
  if (revision !== entry.revision) return null;
  return { content: local.content, ...(local.encoding ? { encoding: local.encoding } : {}), ...(entry.contentType ? { contentType: entry.contentType } : {}) };
}

function assignFile(snapshot: VaultSnapshot, path: string, file: VaultFile | null | undefined) {
  if (file) snapshot.files[path] = file;
  else delete snapshot.files[path];
}

type MergeRecovery = {
  base?: VaultFile | null;
  result?: VaultFile | null;
  conflicted?: boolean;
  /** "restore": the record holds the text a restore from Version history replaced. ("snapshot" records come from vaultSnapshots.) */
  reason?: "restore";
};

function preserveConflict(snapshot: VaultSnapshot, path: string, local: VaultFile | null, remote: VaultFile | null, sourcePath?: string, recovery: MergeRecovery = {}) {
  const result = recovery.result !== undefined ? recovery.result : remote;
  if (snapshot.conflicts.some((conflict) => conflict.path === path
    && conflict.sourcePath === sourcePath && sameVaultFile(conflict.local, local) && sameVaultFile(conflict.remote, remote)
    && (conflict.base === undefined) === (recovery.base === undefined) && sameVaultFile(conflict.base, recovery.base)
    && sameVaultFile(conflict.result !== undefined ? conflict.result : conflict.remote, result))) return;
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  if (recovery.conflicted !== false) snapshot.conflicts.push({ id, path, local, remote, createdAt,
    automatic: true, result, ...(recovery.base !== undefined ? { base: recovery.base } : {}),
    ...(sourcePath ? { sourcePath } : {}) });
  const backupPath = `.margin-chat/history/${id}/local/${path.split("/").pop()}`;
  const remotePath = `.margin-chat/history/${id}/remote/${path.split("/").pop()}`;
  if (local) snapshot.files[backupPath] = { ...local };
  if (remote) snapshot.files[remotePath] = { ...remote };
  const basePath = `.margin-chat/history/${id}/base/${path.split("/").pop()}`;
  const resultPath = `.margin-chat/history/${id}/result/${path.split("/").pop()}`;
  if (recovery.base) snapshot.files[basePath] = { ...recovery.base };
  if (result) snapshot.files[resultPath] = { ...result };
  snapshot.files[`.margin-chat/history/${id}/conflict.json`] = {
    content: JSON.stringify({ path, createdAt, localDeleted: !local, remoteDeleted: !remote, copy: local ? backupPath : null,
      remoteCopy: remote ? remotePath : null, localEncoding: local?.encoding ?? "utf8", remoteEncoding: remote?.encoding ?? "utf8",
      automatic: true, conflicted: recovery.conflicted !== false,
      baseKnown: recovery.base !== undefined, baseCopy: recovery.base ? basePath : null,
      resultCopy: result ? resultPath : null, resultDeleted: !result, ...(recovery.reason ? { reason: recovery.reason } : {}),
      baseEncoding: recovery.base?.encoding ?? "utf8", resultEncoding: result?.encoding ?? "utf8",
      ...(sourcePath ? { sourcePath } : {}) }, null, 2),
    contentType: "application/json",
  };
}

type MergeAttempt = {
  path: string; base: VaultFile | null | undefined; local: VaultFile | null; remote: VaultFile | null;
  file: VaultFile | null; conflicted: boolean; sourcePath?: string;
};
type MergeContext = { base: Record<string, VaultFile>; local: Record<string, VaultFile>; remote: Record<string, VaultFile> };

function mergeConcurrentFile(snapshot: VaultSnapshot, attempts: MergeAttempt[], path: string,
  base: VaultFile | null | undefined, local: VaultFile | null, remote: VaultFile | null, sourcePath?: string) {
  const outcome = mergeVaultFile(path, base ?? null, local, remote);
  attempts.push({ path, base, local, remote, ...outcome, ...(sourcePath ? { sourcePath } : {}) });
  assignFile(snapshot, path, outcome.file);
}

/** Validate the complete result before saving recovery receipts and the durable sync base. */
function finishMerges(snapshot: VaultSnapshot, attempts: MergeAttempt[], context: MergeContext) {
  if (!attempts.length) return;
  const remapped = remapVaultMergeAnchors(context.base, context.local, context.remote, snapshot.files);
  for (const [path, file] of Object.entries(remapped)) {
    if (sameVaultFile(file, snapshot.files[path])) continue;
    const attempt = attempts.find((item) => item.path === path);
    if (attempt) attempt.file = file;
    else attempts.push({ path, base: context.base[path], local: context.local[path] ?? null,
      remote: context.remote[path] ?? null, file, conflicted: false });
  }
  snapshot.files = remapped;
  try { validateVaultWorkspace(snapshot.files); }
  catch (error) {
    if (!attempts.some((attempt) => !sameVaultFile(attempt.file, attempt.remote))) throw error;
    // Individually valid edits can break cross-file identities/references when combined.
    // Keep the canonical versions and preserve every alternative instead of publishing that combination.
    for (const attempt of attempts) {
      attempt.file = attempt.remote;
      attempt.conflicted = true;
      assignFile(snapshot, attempt.path, attempt.remote);
    }
    validateVaultWorkspace(snapshot.files);
  }
  for (const attempt of attempts) preserveConflict(snapshot, attempt.path, attempt.local, attempt.remote, attempt.sourcePath,
    { ...(attempt.base !== undefined ? { base: attempt.base } : {}), result: attempt.file, conflicted: attempt.conflicted });
}

export function pendingVaultChanges(snapshot: VaultSnapshot): VaultChange[] {
  return [...new Set([...Object.keys(snapshot.files), ...Object.keys(snapshot.base)])]
    .sort().flatMap((path) => {
      const file = snapshot.files[path] ?? null;
      const base = snapshot.base[path];
      if (sameVaultFile(file, base?.file)) return [];
      return [{ path, baseRevision: base?.revision ?? null, content: file?.content ?? null,
        ...(file?.encoding ? { encoding: file.encoding } : {}),
        ...(file?.contentType ? { contentType: file.contentType } : {}),
      }];
    });
}

const RECOVERY_PATH = /^(?:_conflicts|\.margin-chat\/history|\.margin-chat\/trash)\//iu;

/** `setAside` holds large files whose upload failed in this pass; the rest of the vault goes on without them. */
function nextVaultBatch(snapshot: VaultSnapshot, setAside: ReadonlySet<string> = new Set()): VaultChange[] {
  const pending = pendingVaultChanges(snapshot).filter((change) => !setAside.has(change.path));
  // Finish uploading every recovery object before publishing working documents.
  // A large/binary archive may span batches; a failed upload must leave the cloud document untouched.
  // Copies of deleted documents land before the deletions themselves.
  const recovery = pending.filter((change) => /^(?:_conflicts|\.margin-chat\/history)\//iu.test(change.path)
    || (/^\.margin-chat\/trash\//u.test(change.path) && change.content !== null));
  const changes = recovery.length ? recovery : pending;
  const byPath = new Map(changes.map((change) => [change.path, change]));
  const previousFiles = Object.fromEntries(Object.entries(snapshot.base)
    .flatMap(([path, entry]) => entry.file ? [[path, entry.file]] : []));
  const previousById = new Map(workspaceFromVault(previousFiles).manifest.files.map((record) => [record.id, record.path]));
  const neighbors = new Map<string, Set<string>>();
  for (const record of workspaceFromVault(snapshot.files).manifest.files) {
    const previousPath = previousById.get(record.id);
    if (!previousPath || previousPath === record.path || !byPath.has(previousPath) || !byPath.has(record.path)) continue;
    // Swaps and rename chains connect more than two paths. Every connected
    // component must publish together, regardless of alphabetical ordering.
    if (!neighbors.has(previousPath)) neighbors.set(previousPath, new Set());
    if (!neighbors.has(record.path)) neighbors.set(record.path, new Set());
    neighbors.get(previousPath)!.add(record.path);
    neighbors.get(record.path)!.add(previousPath);
  }
  const batch: VaultChange[] = [];
  const visited = new Set<string>();
  let bytes = 0;
  for (const change of changes) {
    if (visited.has(change.path)) continue;
    const paths = [change.path];
    const group: VaultChange[] = [];
    while (paths.length) {
      const path = paths.pop()!;
      if (visited.has(path)) continue;
      visited.add(path);
      group.push(byPath.get(path)!);
      paths.push(...neighbors.get(path) ?? []);
    }
    // A large file's base64 is ASCII, so its length is its size; encoding it again would copy hundreds of MB.
    const size = group.reduce((total, item) => total + (item.encoding === "base64" && item.content !== null
      ? item.content.length + item.path.length + 200 : new TextEncoder().encode(JSON.stringify(item)).length), 0);
    if (batch.length && (bytes + size > 3_000_000 || batch.length + group.length > 40)) break;
    // A binary singleton may use the larger raw-upload endpoint. A connected
    // Markdown rename must fit one JSON commit; splitting it corrupts identity.
    if (group.length > 1) {
      const decodedBytes = group.reduce((total, item) => total + (item.content === null ? 0 : item.encoding === "base64"
        ? item.content.length * 3 / 4 - (item.content.endsWith("==") ? 2 : item.content.endsWith("=") ? 1 : 0)
        : new TextEncoder().encode(item.content).length), 0);
      const bodyBytes = new TextEncoder().encode(JSON.stringify({ changes: group })).length;
      if (decodedBytes > 3 * 1024 * 1024 || bodyBytes > 4 * 1024 * 1024 || group.length > 1000) {
        throw new Error("These linked Markdown renames are too large to sync together. Your files remain saved locally; sync fewer renames at once.");
      }
    }
    batch.push(...group);
    bytes += size;
  }
  return batch;
}

/** Conflicts follow the document's surviving cloud identity, not an obsolete filename. */
function reconcileRemoteRenames(snapshot: VaultSnapshot, remoteFiles: Record<string, VaultFile>, attempts: MergeAttempt[]) {
  const previousFiles = Object.fromEntries(Object.entries(snapshot.base)
    .flatMap(([path, entry]) => entry.file ? [[path, entry.file]] : []));
  const localById = new Map(workspaceFromVault(snapshot.files).manifest.files.map((record) => [record.id, record.path]));
  const remoteById = new Map(workspaceFromVault(remoteFiles).manifest.files.map((record) => [record.id, record.path]));
  const moves: Array<{ sourcePath?: string; targetPath: string; base?: VaultFile | null; local: VaultFile | null; remote: VaultFile | null; lostRename?: boolean }> = [];
  const previousRecords = workspaceFromVault(previousFiles).manifest.files;
  for (const previous of previousRecords) {
    const localPath = localById.get(previous.id);
    const remotePath = remoteById.get(previous.id);
    if (localPath === remotePath) continue;
    // An external editor can replace/remove identity metadata without moving
    // the file. Let normal same-path reconciliation keep its real remote body.
    if (!remotePath && localPath === previous.path && remoteFiles[previous.path]) continue;
    const local = localPath ? snapshot.files[localPath] : null;
    const remote = remotePath ? remoteFiles[remotePath] : null;
    const localChanged = localPath !== previous.path || !sameVaultFile(local, previousFiles[previous.path]);
    const remoteChanged = remotePath !== previous.path || !sameVaultFile(remote, previousFiles[previous.path]);
    if (!localChanged || !remoteChanged) continue;
    moves.push({ sourcePath: localPath, targetPath: remotePath ?? localPath!, base: previousFiles[previous.path], local, remote,
      lostRename: !!localPath && localPath !== previous.path && localPath !== remotePath });
  }
  // Independently restored devices may share an identity without a common
  // revision. Preserve both copies instead of committing duplicate documents.
  const previousIds = new Set(previousRecords.map((record) => record.id));
  for (const [id, localPath] of localById) {
    const remotePath = remoteById.get(id);
    if (previousIds.has(id) || !remotePath || localPath === remotePath) continue;
    moves.push({ sourcePath: localPath, targetPath: remotePath, local: snapshot.files[localPath], remote: remoteFiles[remotePath] });
  }
  // Capture every version before moving anything, including crossed renames.
  const movedSources = new Set(moves.map((move) => move.sourcePath));
  for (const move of moves) {
    const occupied = snapshot.files[move.targetPath];
    if (occupied && !movedSources.has(move.targetPath) && !sameVaultFile(occupied, previousFiles[move.targetPath])
      && !sameVaultFile(occupied, move.local) && !sameVaultFile(occupied, move.remote)) {
      preserveConflict(snapshot, move.targetPath, occupied, move.remote, undefined,
        { base: previousFiles[move.targetPath] });
    }
  }
  for (const move of moves) if (move.sourcePath) delete snapshot.files[move.sourcePath];
  for (const move of moves) {
    mergeConcurrentFile(snapshot, attempts, move.targetPath, move.base, move.local, move.remote, move.sourcePath);
    if (move.lostRename) attempts[attempts.length - 1].conflicted = true;
  }
  return new Set(moves.flatMap((move) => [move.targetPath, ...(move.sourcePath ? [move.sourcePath] : [])]));
}

/** Apply edits relative to the files the editor actually displayed, not the latest disk revision. */
export function applyVaultEdits(snapshot: VaultSnapshot, next: Record<string, VaultFile>, expected: Record<string, VaultFile>): VaultSnapshot {
  // Files are replaced, never changed in place, so copying the maps keeps the input intact.
  const result: VaultSnapshot = { ...snapshot, files: { ...snapshot.files }, base: { ...snapshot.base }, conflicts: [...snapshot.conflicts],
    ...(snapshot.deferred ? { deferred: { ...snapshot.deferred } } : {}) };
  const attempts: MergeAttempt[] = [];
  const context: MergeContext = { base: { ...snapshot.files }, local: { ...snapshot.files }, remote: snapshot.files };
  for (const path of new Set([...Object.keys(next), ...Object.keys(expected)])) {
    if (expected[path]) context.base[path] = expected[path]; else delete context.base[path];
    if (next[path]) context.local[path] = next[path]; else delete context.local[path];
  }
  next = { ...next };
  expected = { ...expected };
  const nextById = new Map(workspaceFromVault(next).manifest.files.map((record) => [record.id, record.path]));
  // Move the latest local version with a recognized folder rename. Content edits
  // are then reconciled at its new path, so a concurrent local edit is not lost
  // or left behind as a second document carrying the same identity.
  for (const record of workspaceFromVault(expected).manifest.files) {
    const movedPath = nextById.get(record.id);
    if (!movedPath || movedPath === record.path || next[record.path] || expected[movedPath]) continue;
    const current = result.files[record.path];
    if (!current && !result.files[movedPath]) {
      // A rename on disk must not silently reverse a deletion made in the app.
      preserveConflict(result, movedPath, next[movedPath], null, record.path,
        { base: expected[record.path], result: null });
      delete next[movedPath];
      continue;
    }
    if (!current || result.files[movedPath]) continue;
    if (workspaceFromVault({ [record.path]: current }).manifest.files[0]?.id !== record.id) continue;
    result.files[movedPath] = current;
    delete result.files[record.path];
    expected[movedPath] = expected[record.path];
    delete expected[record.path];
  }
  for (const path of new Set([...Object.keys(next), ...Object.keys(expected)])) {
    if (!validVaultPath(path)) throw new Error("The vault contains an invalid file path.");
    const previous = expected[path] ?? null;
    const edited = next[path] ?? null;
    if (sameVaultFile(previous, edited)) continue;
    const current = result.files[path] ?? null;
    if (sameVaultFile(current, previous) || sameVaultFile(current, edited)) assignFile(result, path, edited);
    else mergeConcurrentFile(result, attempts, path, previous, edited, current);
  }
  finishMerges(result, attempts, context);
  return result;
}

/**
 * A view that still shows a document already returned to the cloud (another
 * tab, or an edit racing the return) edits it from the copy it displayed.
 * While that copy is still the cloud's revision, the document comes back as an
 * ordinary local edit instead of looking deleted elsewhere.
 */
async function reclaimEvicted(snapshot: VaultSnapshot, next: Record<string, VaultFile>, expected: Record<string, VaultFile>) {
  if (!snapshot.deferred) return snapshot;
  let result = snapshot;
  for (const [path, shown] of Object.entries(expected)) {
    const entry = snapshot.deferred[path];
    if (!entry || entry.deleted || snapshot.files[path] || snapshot.base[path] || sameVaultFile(shown, next[path] ?? null)) continue;
    const revision = await vaultFileRevision(vaultFileBytes(shown), shown.encoding, shown.contentType ?? defaultVaultContentType(path));
    if (revision !== entry.revision) continue;
    if (result === snapshot) result = { ...snapshot, files: { ...snapshot.files }, base: { ...snapshot.base }, deferred: { ...snapshot.deferred } };
    result.files[path] = shown;
    result.base[path] = { revision, file: shown };
    delete result.deferred![path];
  }
  if (result.deferred && !Object.keys(result.deferred).length) delete result.deferred;
  return result;
}

/** A deferred cloud file stays remote until something on this device needs that path. */
function isDeferred(snapshot: VaultSnapshot, path: string) {
  const entry = snapshot.deferred?.[path];
  return !!entry && !entry.requested && !snapshot.files[path] && !snapshot.base[path];
}

/** A file larger than this arrives when it is opened, not with a sync. */
export const SYNC_FILE_BYTES = 8 * 1024 * 1024;
/** The most files other than notes one sync brings in; the rest arrive when opened. */
export const SYNC_ROUND_BYTES = 48 * 1024 * 1024;

/**
 * The cloud files a sync leaves in the cloud, to arrive when they are opened: PDFs, pictures and other files
 * this device has never held that are large, or that come after the sync has taken in its share. A sync holds
 * everything it downloads in memory until it is saved, so a phone asked for a library of PDFs at once ran out
 * of memory and closed the page, on every start. Notes always arrive, and so does a newer copy of a file
 * already here. With a folder connected nothing is left out, since the folder mirrors every file.
 */
export function cloudFilesLeftForLater(snapshot: VaultSnapshot, entries: Array<[string, VaultEntry]>): Map<string, VaultEntry> {
  const later = new Map<string, VaultEntry>();
  if (Object.keys(snapshot.directoryBaselines ?? {}).length) return later;
  let taken = 0;
  for (const [path, entry] of entries) {
    if (entry.deleted || entry.encoding !== "base64" || entry.size === undefined || path === "workspace.json") continue;
    if (snapshot.files[path] || snapshot.base[path] || snapshot.deferred?.[path]) continue;
    if (entry.size > SYNC_FILE_BYTES || taken + entry.size > SYNC_ROUND_BYTES) later.set(path, entry);
    else taken += entry.size;
  }
  return later;
}

/** One file in the sync that is running, for the sync indicator to name. */
export interface VaultSyncItem {
  path: string;
  /** "down" comes from the cloud; "up" goes to it. */
  direction: "down" | "up";
  state: "waiting" | "syncing" | "done" | "failed";
  /** The file is being deleted, not written. */
  removed?: boolean;
}

/** Files people never open themselves (version history, trash, conflict copies, workspace layout) aren't named. */
export function isBackgroundSyncPath(path: string) {
  return path === "workspace.json" || /^(?:_conflicts|\.margin-chat)\//iu.test(path);
}

const notFound = (error: unknown) => !!error && typeof error === "object" && "statusCode" in error && error.statusCode === 404;

export class VaultSync {
  /** Reports cloud downloads while they run, so the interface can show that fetching is happening. */
  onDownload?: (progress: VaultDownloadProgress) => void;
  /** Called after the cloud saved a batch of this device's changes. */
  onUpload?: () => void;
  /**
   * Which files the running sync is taking down from or up to the cloud, and how far each has got; `running` is
   * false once the sync has finished. Files in the background (see isBackgroundSyncPath) are left out.
   */
  onActivity?: (items: VaultSyncItem[], running: boolean) => void;
  private activity = new Map<string, VaultSyncItem>();

  private track(path: string, direction: VaultSyncItem["direction"], state: VaultSyncItem["state"], removed = false) {
    if (isBackgroundSyncPath(path)) return false;
    const current = this.activity.get(path);
    // A file the sync already finished stays done when it is listed again as waiting in a later pass.
    if (current && current.direction === direction && current.state === "done" && state === "waiting") return false;
    this.activity.set(path, { path, direction, state, ...(removed ? { removed: true } : {}) });
    return true;
  }

  private reportActivity(running = true) {
    if (this.onActivity && (this.activity.size || !running)) this.onActivity([...this.activity.values()], running);
  }

  constructor(readonly store: VaultStore, readonly transport: VaultTransport) {}

  /**
   * On a device that has never synchronized, leave every cloud file except
   * `keep` in the cloud. The next sync then downloads only what was kept.
   * Returns false, changing nothing, once this device has synchronized.
   */
  deferFresh(manifest: VaultManifest, keep: Set<string>, ids: Map<string, string> = new Map()) {
    return this.store.lock(async () => {
      const snapshot = (await this.store.read()) ?? emptyVault();
      // Files written here before the first sync are local work; they upload as usual.
      if (Object.keys(snapshot.base).length || snapshot.remoteRevision > 0) return false;
      const deferred: Record<string, VaultDeferredEntry> = {};
      for (const [path, entry] of Object.entries(manifest.files)) {
        if (entry.deleted || keep.has(path) || path === "workspace.json" || !validVaultPath(path)) continue;
        deferred[path] = { ...entry, ...(ids.has(path) ? { id: ids.get(path) } : {}) };
      }
      if (!Object.keys(deferred).length) return false;
      snapshot.deferred = deferred;
      await this.store.write(snapshot);
      return true;
    });
  }

  /**
   * Download cloud files this device has never held and apply them at once,
   * without a full sync. A new device uses this to stream documents in one
   * family at a time. Each entry is the revision the caller saw in the cloud;
   * a file that changed or appeared locally meanwhile is left to the next sync.
   */
  async pull(entries: Array<[string, VaultEntry]>): Promise<VaultSnapshot | null> {
    const absent = (snapshot: VaultSnapshot, path: string, entry: VaultEntry) => !entry.deleted && !snapshot.files[path] && !snapshot.base[path]
      && (!snapshot.deferred?.[path] || snapshot.deferred[path].revision === entry.revision);
    const started = await this.read();
    const wanted = entries.filter(([path, entry]) => validVaultPath(path) && absent(started, path, entry));
    if (!wanted.length) return null;
    const downloaded = await Promise.all(wanted.map(async ([path, entry]) => [path, entry, await this.transport.read(path, entry)] as const));
    return this.store.lock(async () => {
      const snapshot = (await this.store.read()) ?? emptyVault();
      if (!downloaded.every(([path, entry]) => absent(snapshot, path, entry))) return null;
      for (const [path, entry, file] of downloaded) {
        snapshot.files[path] = file;
        snapshot.base[path] = { revision: entry.revision, file };
        if (snapshot.deferred) delete snapshot.deferred[path];
      }
      if (snapshot.deferred && !Object.keys(snapshot.deferred).length) delete snapshot.deferred;
      await this.write(snapshot);
      return snapshot;
    });
  }

  /**
   * Take cloud files this device has never downloaded from a copy it already has (its vault folder) wherever
   * that copy's bytes are exactly the cloud revision's, as if each had been downloaded. `read` gives a path's
   * bytes there, or null. `entries` are the cloud files to look for; without them, the ones this device has
   * listed and left in the cloud. Files that differ or are missing are left for a sync to fetch. Returns how
   * many were taken.
   */
  async adoptHeld(read: (path: string) => Promise<Uint8Array | null>, entries?: Array<[string, VaultEntry]>): Promise<number> {
    const waiting = (snapshot: VaultSnapshot, path: string, entry: VaultEntry) => !entry.deleted && validVaultPath(path)
      && !snapshot.files[path] && !snapshot.base[path]
      && (entries ? !snapshot.deferred?.[path] || snapshot.deferred[path].revision === entry.revision : snapshot.deferred?.[path]?.revision === entry.revision);
    const started = await this.read();
    const wanted = (entries ?? Object.entries(started.deferred ?? {})).filter(([path, entry]) => waiting(started, path, entry));
    const held: Array<[string, VaultEntry, VaultFile]> = [];
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(8, wanted.length) }, async () => {
      while (next < wanted.length) {
        const [path, entry] = wanted[next++];
        try {
          const bytes = await read(path);
          const binary = entry.encoding === "base64";
          if (!bytes || await vaultFileRevision(bytes, binary ? "base64" : undefined, entry.contentType ?? defaultVaultContentType(path)) !== entry.revision) continue;
          held.push([path, entry, { content: binary ? bytesToBase64(bytes) : new TextDecoder("utf-8", { fatal: true }).decode(bytes),
            ...(binary ? { encoding: "base64" as const } : {}), ...(entry.contentType ? { contentType: entry.contentType } : {}) }]);
        } catch { /* Unreadable there: it is downloaded like any other file. */ }
      }
    }));
    if (!held.length) return 0;
    return this.store.lock(async () => {
      const snapshot = (await this.store.read()) ?? emptyVault();
      let taken = 0;
      for (const [path, entry, file] of held) {
        if (!waiting(snapshot, path, entry)) continue;
        snapshot.files[path] = file;
        snapshot.base[path] = { revision: entry.revision, file };
        if (snapshot.deferred) delete snapshot.deferred[path];
        taken += 1;
      }
      if (!taken) return 0;
      if (snapshot.deferred && !Object.keys(snapshot.deferred).length) delete snapshot.deferred;
      await this.write(snapshot);
      return taken;
    });
  }

  /** Ask the next sync to download these deferred cloud files. Each stays
   * listed as deferred, with its last known revision, until it arrives. */
  hydrate(paths: Iterable<string>) {
    return this.store.lock(async () => {
      const snapshot = (await this.store.read()) ?? emptyVault();
      if (!snapshot.deferred) return snapshot;
      const deferred = { ...snapshot.deferred };
      let changed = false;
      for (const path of paths) {
        if (!deferred[path] || deferred[path].requested) continue;
        deferred[path] = { ...deferred[path], requested: true };
        changed = true;
      }
      if (!changed) return snapshot;
      snapshot.deferred = deferred;
      await this.store.write(snapshot);
      return snapshot;
    });
  }

  /**
   * Return synced files to the cloud. Each leaves this device and stays listed
   * as deferred at its synced revision, exactly as on a device that never
   * downloaded it. A file with local changes or a conflict, or one this device
   * has not synchronized, stays. Never runs while a folder is connected, since
   * the folder mirrors every file.
   */
  evict(paths: Iterable<string>, ids: ReadonlyMap<string, string> = new Map()) {
    return this.store.lock(async () => {
      const snapshot = (await this.store.read()) ?? emptyVault();
      const evicted: string[] = [];
      if (!snapshot.remoteRevision || Object.keys(snapshot.directoryBaselines ?? {}).length) return { snapshot, evicted };
      const conflicted = new Set(snapshot.conflicts.map((conflict) => conflict.path));
      const deferred = { ...snapshot.deferred };
      for (const path of paths) {
        const file = snapshot.files[path];
        const base = snapshot.base[path];
        if (!file || !base?.file || !sameVaultFile(file, base.file) || conflicted.has(path) || path === "workspace.json") continue;
        deferred[path] = { revision: base.revision, deleted: false,
          ...(file.encoding ? { encoding: file.encoding } : {}), ...(file.contentType ? { contentType: file.contentType } : {}),
          ...(ids.has(path) ? { id: ids.get(path) } : {}) };
        delete snapshot.files[path];
        delete snapshot.base[path];
        evicted.push(path);
      }
      if (!evicted.length) return { snapshot, evicted };
      snapshot.deferred = deferred;
      await this.write(snapshot);
      return { snapshot, evicted };
    });
  }

  read() { return this.store.lock(async () => (await this.store.read()) ?? emptyVault()); }

  private async write(snapshot: VaultSnapshot) {
    validateVaultWorkspace(snapshot.files);
    recoverVaultAlternatives(snapshot);
    await this.store.write(snapshot);
  }

  edit(next: Record<string, VaultFile>, expected: Record<string, VaultFile>, directory?: {
    id: string; baseline: NonNullable<VaultSnapshot["directoryBaselines"]>[string];
  }) {
    return this.store.lock(async () => {
      const current = await reclaimEvicted((await this.store.read()) ?? emptyVault(), next, expected);
      const snapshot = applyVaultEdits(current, next, expected);
      // While a document is being edited, its earlier text is kept every few minutes for Version history.
      if (this.keepEditVersions) {
        this.snapshotTimes ??= latestSnapshotTimes(current.files);
        keepEditSnapshots(snapshot, current.files, this.snapshotTimes);
      }
      // Every document deleted here, in the app or in a connected folder, can be restored for a while.
      moveDeletionsToTrash(snapshot, current.files, next, expected);
      if (directory) snapshot.directoryBaselines = { ...snapshot.directoryBaselines, [directory.id]: structuredClone(directory.baseline) };
      await this.write(snapshot);
      return snapshot;
    });
  }

  /** Puts a recently deleted document back. Returns the paths it was written to. */
  restoreDeleted(key: string) {
    return this.store.lock(async () => {
      const snapshot = (await this.store.read()) ?? emptyVault();
      const next = { ...snapshot, files: { ...snapshot.files } };
      const restored = restoreFromTrash(next, key);
      await this.write(next);
      return { snapshot: next, restored };
    });
  }

  /** Removes copies of documents deleted longer ago than the trash keeps them. */
  purgeTrash(now = Date.now()) {
    return this.store.lock(async () => {
      const snapshot = (await this.store.read()) ?? emptyVault();
      if (!hasExpiredTrash(snapshot.files, now)) return 0;
      const next = { ...snapshot, files: { ...snapshot.files } };
      const removed = purgeExpiredTrash(next, now);
      await this.write(next);
      return removed;
    });
  }

  rememberDirectory(id: string, baseline: NonNullable<VaultSnapshot["directoryBaselines"]>[string]) {
    return this.store.lock(async () => {
      const snapshot = (await this.store.read()) ?? emptyVault();
      snapshot.directoryBaselines = { ...snapshot.directoryBaselines, [id]: structuredClone(baseline) };
      await this.write(snapshot);
      return snapshot;
    });
  }

  /**
   * Adds files without replacing the vault's: where both hold a different version, the vault's stays current
   * and the imported one is kept in history. `keep: "imported"` reverses that for a folder connected for the
   * first time, the person's own copy: its version stays current and the vault's goes to history. Settings
   * stay the vault's either way. `originals` holds imported Markdown as it was before identity headers were
   * added, so a file the vault already holds byte for byte is left alone.
   */
  import(files: Record<string, VaultFile>, directory?: {
    id: string; baseline: NonNullable<VaultSnapshot["directoryBaselines"]>[string];
  }, options: { keep?: "current" | "imported"; originals?: Record<string, string> } = {}) {
    return this.store.lock(async () => {
      const snapshot = (await this.store.read()) ?? emptyVault();
      validateVaultWorkspace(files);
      for (const { path, sourcePath, file } of reconcileVaultImportPaths(files, snapshot.files)) {
        if (!validVaultPath(path) || !validVaultPath(sourcePath)) throw new Error("The imported vault contains an invalid path.");
        const current = snapshot.files[path];
        if (!current) snapshot.files[path] = file;
        else if (sameVaultFile(current, file)) continue;
        else if (options.keep !== "imported" || path === "workspace.json") preserveConflict(snapshot, path, file, current, sourcePath);
        else if (current.encoding || options.originals?.[sourcePath] !== current.content) {
          preserveConflict(snapshot, path, current, file, sourcePath);
          snapshot.files[path] = file;
        }
      }
      if (directory) snapshot.directoryBaselines = { ...snapshot.directoryBaselines, [directory.id]: structuredClone(directory.baseline) };
      await this.write(snapshot);
      return snapshot;
    });
  }

  resolve(id: string, choice: "local" | "remote" | "current") {
    return this.store.lock(async () => {
      const snapshot = (await this.store.read()) ?? emptyVault();
      const conflict = snapshot.conflicts.find((item) => item.id === id);
      if (!conflict) return snapshot;
      // A newer edit must not disappear when resolving an older conflict.
      // Recovery may have arrived before its working result when the uploading
      // device disconnected. The saved cloud input is also safe to replace.
      if (choice !== "current" && !sameVaultFile(snapshot.files[conflict.path], conflict.result !== undefined ? conflict.result : conflict.remote)
        && !sameVaultFile(snapshot.files[conflict.path], conflict.remote)) {
        throw new Error("This file changed again. Its newer writing is safe; download the vault to recover an older version without replacing it.");
      }
      if (choice !== "current") {
        let selected = choice === "local" ? conflict.local : conflict.remote;
        const current = snapshot.files[conflict.path];
        if (selected && current && !selected.encoding && !current.encoding && /\.md$/i.test(conflict.path)) {
          selected = { ...selected, content: preserveMarkdownFileLocation(selected.content, current.content, conflict.path) };
        }
        assignFile(snapshot, conflict.path, selected);
      }
      snapshot.conflicts = snapshot.conflicts.filter((item) => item.id !== id);
      snapshot.dismissedRecoveryIds = [...new Set([...(snapshot.dismissedRecoveryIds ?? []), id])];
      await this.write(snapshot);
      return snapshot;
    });
  }

  /**
   * Puts an earlier version of a Markdown document back, from Version history. The text it replaces is kept
   * as a version of its own first, so a restore never loses anything and can itself be undone.
   */
  restoreVersion(path: string, version: VaultFile) {
    return this.store.lock(async () => {
      const snapshot = (await this.store.read()) ?? emptyVault();
      const current = snapshot.files[path];
      if (!current || current.encoding || version.encoding || !/\.md$/iu.test(path)) throw new Error("Only a document's text can be restored.");
      const selected = { ...version, content: preserveMarkdownFileLocation(version.content, current.content, path) };
      if (sameVaultFile(selected, current)) return snapshot;
      assignFile(snapshot, path, selected);
      preserveConflict(snapshot, path, current, selected, undefined, { result: selected, conflicted: false, reason: "restore" });
      await this.write(snapshot);
      return snapshot;
    });
  }

  importChatHistory(files: Record<string, VaultFile>): Promise<HistoryImportReceipt> {
    return this.store.lock(async () => {
      const snapshot = structuredClone((await this.store.read()) ?? emptyVault());
      validateVaultWorkspace(files);
      const existing = new Set(workspaceFromVault(snapshot.files).manifest.files.map((file) => file.id));
      const receipt: HistoryImportReceipt = { files: {}, conversationIds: [], skipped: 0 };
      for (const file of workspaceFromVault(files).manifest.files) {
        if (existing.has(file.id)) { receipt.skipped++; continue; }
        if (snapshot.files[file.path]) throw new Error("An imported filename is already in use. Your existing chats have not changed.");
        snapshot.files[file.path] = files[file.path];
        receipt.files[file.path] = files[file.path];
        receipt.conversationIds.push(file.id);
        existing.add(file.id);
      }
      if (receipt.conversationIds.length) await this.write(snapshot);
      return structuredClone(receipt);
    });
  }

  undoChatHistory(receipt: HistoryImportReceipt) {
    return this.store.lock(async () => {
      const snapshot = structuredClone((await this.store.read()) ?? emptyVault());
      const workspace = workspaceFromVault(snapshot.files);
      const state = workspace.manifest.files.length ? parseMarkdownWorkspace(workspace.manifest, workspace.files) : null;
      // A link or branch can be added from another file without changing this chat's bytes.
      const referenced = new Set(Object.values(state?.conversations ?? {}).flatMap((chat) => [
        chat.parentId, chat.branchAnchor?.sourceConversationId, ...(chat.linkedConversationIds ?? []),
        ...(chat.relations ?? []).map((relation) => relation.targetConversationId),
      ]).filter(Boolean));
      for (const id of state?.pinnedThreadIds ?? []) referenced.add(id);
      const pinnedPanes = state?.documentDock?.tree ? [state.documentDock.tree] : [];
      while (pinnedPanes.length) {
        const pane = pinnedPanes.pop()!;
        if (pane.type === "pane") referenced.add(pane.documentId);
        else pinnedPanes.push(pane.first, pane.second);
      }
      for (const group of Object.values(state?.groups ?? {})) for (const id of group.conversationIds) referenced.add(id);
      const originals = new Map(workspaceFromVault(receipt.files).manifest.files.map((file) => [file.path, file.id]));
      const currentPaths = new Map(workspace.manifest.files.map((file) => [file.id, file.path]));
      let removed = 0;
      let kept = 0;
      for (const [path, original] of Object.entries(receipt.files)) {
        const id = originals.get(path);
        const currentPath = id && currentPaths.get(id);
        if (!currentPath) continue;
        if (currentPath !== path || referenced.has(id) || !sameVaultFile(snapshot.files[path], original)) { kept++; continue; }
        delete snapshot.files[path]; removed++;
      }
      if (removed) await this.write(snapshot);
      return { removed, kept };
    });
  }

  private inFlight: Promise<VaultSnapshot> | null = null;
  /** Keep a document's earlier text in Version history every few minutes while it's edited (the app turns this on). */
  keepEditVersions = false;
  /** When each document last got an automatic version, read from the vault on the first edit. */
  private snapshotTimes?: Map<string, number>;

  sync(): Promise<VaultSnapshot> {
    // A network request may take arbitrarily long. Only local read/modify/write
    // operations hold the shared device lock, so typing remains durably savable.
    if (!this.inFlight) {
      this.activity = new Map();
      this.inFlight = this.synchronize().finally(() => {
        this.inFlight = null;
        // A file still on its way when the sync stopped waits for the next one.
        for (const item of this.activity.values()) if (item.state === "syncing") item.state = "waiting";
        this.reportActivity(false);
        // Open files (a page, a PDF) look again for a copy changed elsewhere.
        try { if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") window.dispatchEvent(new Event("margin-vault-synced")); } catch { /* nothing is listening */ }
      });
    }
    return this.inFlight;
  }

  /**
   * The cloud manifest. After a complete sync this device already knows every
   * entry up to `pulledRevision`, so it asks only for later changes and fills in
   * the rest from its sync base and deferred entries.
   */
  private async remoteManifest(started: VaultSnapshot, complete: boolean): Promise<VaultManifest> {
    const since = started.pulledRevision;
    if (complete || since === undefined || !this.transport.changes) return this.transport.manifest();
    let changes: VaultManifest;
    try { changes = await this.transport.changes(since); }
    catch (error) {
      // A server without change tracking answers with the complete manifest.
      if (notFound(error)) return this.transport.manifest();
      throw error;
    }
    // The complete manifest reports a cloud history that moved backwards.
    if (changes.revision < since) return this.transport.manifest();
    const files: Record<string, VaultEntry> = {};
    for (const [path, entry] of Object.entries(started.deferred ?? {})) files[path] = entry;
    for (const [path, base] of Object.entries(started.base)) {
      files[path] = { revision: base.revision, deleted: !base.file,
        ...(base.file?.encoding ? { encoding: base.file.encoding } : {}),
        ...(base.file?.contentType ? { contentType: base.file.contentType } : {}) };
    }
    Object.assign(files, changes.files);
    return { schemaVersion: 1, revision: changes.revision, files };
  }

  private async synchronize(): Promise<VaultSnapshot> {
    let races = 0;
    const failedUploads = new Map<string, VaultFileUploadError>();
    // Everything else synced; now say which large files didn't.
    const finish = (snapshot: VaultSnapshot) => {
      if (!failedUploads.size) return snapshot;
      throw failedUploads.size === 1 ? [...failedUploads.values()][0] : new VaultFileUploadsError([...failedUploads.values()]);
    };
    // A rejected commit means this device's view of the cloud may be stale; reread all of it.
    let complete = false;
    while (races < 4) {
      const started = await this.read();
      const remote = await this.remoteManifest(started, complete);
      if (remote.revision < started.remoteRevision) {
        throw new Error("Cloud vault history has changed unexpectedly. Your local files are preserved; restore the cloud vault before syncing.");
      }
      const entries = Object.entries(remote.files);
      for (const [path] of entries) {
        if (!validVaultPath(path)) throw new Error("The cloud vault contains an invalid file path.");
      }
      const incoming = new Map<string, VaultFile | null>();
      const later = cloudFilesLeftForLater(started, entries);
      const changed = entries.filter(([path, entry]) => started.base[path]?.revision !== entry.revision && !isDeferred(started, path) && !later.has(path));
      // A file this device already holds byte for byte (in its copy or taken in from its folder) is never
      // downloaded again: the cloud only tells this device which revision that is.
      const held = await Promise.all(changed.map(([path, entry]) => heldLocally(started, path, entry)));
      const downloads = changed.filter((_, index) => {
        const file = held[index];
        if (file) incoming.set(changed[index][0], file);
        return !file;
      });
      let downloadIndex = 0;
      let downloaded = 0;
      const fetching = downloads.filter(([, entry]) => !entry.deleted).length;
      if (fetching) this.onDownload?.({ done: 0, total: fetching });
      let listed = false;
      for (const [path, entry] of downloads) listed = this.track(path, "down", "waiting", !!entry.deleted) || listed;
      if (listed) this.reportActivity();
      try {
        await Promise.all(Array.from({ length: Math.min(8, downloads.length) }, async () => {
          while (downloadIndex < downloads.length) {
            const [path, entry] = downloads[downloadIndex++];
            if (!entry.deleted && this.track(path, "down", "syncing")) this.reportActivity();
            incoming.set(path, entry.deleted ? null : await this.transport.read(path, entry));
            if (!entry.deleted) this.onDownload?.({ done: ++downloaded, total: fetching });
            if (this.track(path, "down", "done", !!entry.deleted)) this.reportActivity();
          }
        }));
      } finally {
        if (fetching) this.onDownload?.({ done: fetching, total: 0 });
      }

      const prepared = await this.store.lock(async () => {
        const snapshot = (await this.store.read()) ?? emptyVault();
        // Another tab may have committed or pulled while we fetched. Discard
        // that older response rather than treating it as a cloud history reset.
        if (snapshot.remoteRevision > remote.revision) return null;
        const remoteFiles: Record<string, VaultFile> = {};
        // Large files this device has never held are listed as cloud files; opening one downloads it.
        for (const [path, entry] of later) {
          if (snapshot.files[path] || snapshot.base[path] || snapshot.deferred?.[path]) continue;
          (snapshot.deferred ??= {})[path] = entry;
        }
        const remoteOnly = new Set(entries.flatMap(([path]) => isDeferred(snapshot, path) ? [path] : []));
        if (snapshot.deferred) {
          // Keep deferred entries current so opening one later fetches its latest revision.
          const deferred: Record<string, VaultDeferredEntry> = {};
          for (const [path, entry] of entries) {
            if (!remoteOnly.has(path)) continue;
            // Deleted or renamed elsewhere: record the tombstone like any synchronized file.
            if (entry.deleted) snapshot.base[path] = { revision: entry.revision, file: null };
            else deferred[path] = { ...entry, ...(snapshot.deferred[path].id ? { id: snapshot.deferred[path].id } : {}) };
          }
          if (Object.keys(deferred).length) snapshot.deferred = deferred; else delete snapshot.deferred;
        }
        for (const [path, entry] of entries) {
          if (remoteOnly.has(path)) continue;
          const base = snapshot.base[path];
          if (base?.revision !== entry.revision && !incoming.has(path)) return null;
          const file = base?.revision === entry.revision ? base.file : incoming.get(path);
          if (file) remoteFiles[path] = file;
        }
        const attempts: MergeAttempt[] = [];
        const context: MergeContext = { local: { ...snapshot.files }, remote: remoteFiles,
          base: Object.fromEntries(Object.entries(snapshot.base).flatMap(([path, entry]) => entry.file ? [[path, entry.file]] : [])) };
        const moved = reconcileRemoteRenames(snapshot, remoteFiles, attempts);
        for (const [path, entry] of entries) {
          if (remoteOnly.has(path)) continue;
          const base = snapshot.base[path];
          if (base?.revision === entry.revision) continue;
          if (!incoming.has(path)) return null;
          const file = incoming.get(path)!;
          const local = snapshot.files[path] ?? null;
          if (moved.has(path)) {
            // Identity reconciliation already combined this document at its surviving path.
          } else if (sameVaultFile(local, base?.file) || sameVaultFile(local, file)) {
            assignFile(snapshot, path, file);
          } else {
            mergeConcurrentFile(snapshot, attempts, path, base?.file, local, file);
          }
          snapshot.base[path] = { revision: entry.revision, file };
        }
        finishMerges(snapshot, attempts, context);
        snapshot.remoteRevision = remote.revision;
        snapshot.pulledRevision = remote.revision;
        // Persist downloads/conflict copies before publishing further changes.
        await this.write(snapshot);
        const batch = nextVaultBatch(snapshot, new Set(failedUploads.keys()));
        const waiting = batch.length ? pendingVaultChanges(snapshot).filter((change) => !failedUploads.has(change.path)) : [];
        return { snapshot, batch, waiting };
      });
      if (!prepared) { races += 1; continue; }
      if (!prepared.batch.length) return finish(prepared.snapshot);
      for (const change of prepared.waiting) this.track(change.path, "up", "waiting", change.content === null);
      for (const change of prepared.batch) this.track(change.path, "up", "syncing", change.content === null);
      this.reportActivity();

      let committed;
      try {
        committed = await this.transport.commit(prepared.batch);
      } catch (error) {
        // A large file that couldn't upload waits for the next pass, so it never holds up the rest of the vault.
        // Recovery copies still go first: what they protect must not be published without them.
        if (error instanceof VaultFileUploadError && prepared.batch.length === 1 && !RECOVERY_PATH.test(error.path)) {
          failedUploads.set(error.path, error);
          if (this.track(error.path, "up", "failed")) this.reportActivity();
          continue;
        }
        if (!(error && typeof error === "object" && "statusCode" in error && error.statusCode === 409)) throw error;
        races += 1;
        complete = true;
        continue;
      }
      for (const change of prepared.batch) {
        const entry = committed.files[change.path];
        if (!entry || entry.deleted !== (change.content === null)) {
          throw new Error("The server did not acknowledge a saved file.");
        }
      }
      const acknowledged = await this.store.lock(async () => {
        const snapshot = (await this.store.read()) ?? emptyVault();
        let everySaved = true;
        for (const change of prepared.batch) {
          const entry = committed.files[change.path];
          const latestBase = snapshot.base[change.path];
          // Never overwrite an edit made during the upload. Acknowledge exactly
          // the captured body and leave newer typing pending against that body.
          // Another tab's newer base must not be rolled back by a late response.
          if ((latestBase?.revision ?? null) === change.baseRevision) {
            snapshot.base[change.path] = { revision: entry.revision,
              file: change.content === null ? null : {
                content: change.content,
                ...(change.encoding ? { encoding: change.encoding } : {}),
                ...(change.contentType ? { contentType: change.contentType } : {}),
              } };
          } else everySaved = false;
        }
        // A commit built directly on the last pulled revision contains nothing
        // but this batch, so this device still knows the whole cloud manifest.
        if (everySaved && committed.previousRevision !== undefined && committed.previousRevision === snapshot.pulledRevision
          && committed.revision === committed.previousRevision + 1) snapshot.pulledRevision = committed.revision;
        snapshot.remoteRevision = Math.max(snapshot.remoteRevision, committed.revision);
        await this.write(snapshot);
        return snapshot;
      });
      this.onUpload?.();
      for (const change of prepared.batch) this.track(change.path, "up", "done", change.content === null);
      this.reportActivity();
      if (!pendingVaultChanges(acknowledged).some((change) => !failedUploads.has(change.path))) return finish(acknowledged);
      // Drain additional batches without charging successful writes against the
      // bounded conflict retry budget. Each pass reads newly saved local edits.
      races = 0;
    }
    throw new Error("The vault is changing on another device. Your edits are saved locally; sync will retry shortly.");
  }
}
