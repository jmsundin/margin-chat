import { HttpError } from "../lib/errors.mjs";
import { createVaultStorage, digest } from "./storage.mjs";
import { createProvenanceStore, readPastedLines } from "./provenance/store.mjs";
import { prepareProjectionState } from "./projectionState.mjs";
import { isPlainVaultQuery, matchVaultQuery, parseVaultQuery, requiredVaultWords, vaultQueryTextRanges } from "@margin-chat/workspace-contracts/vaultQuery";
import { PASSAGE_SOURCES, likePatterns, querySnippet } from "./search.mjs";
import { findVerdict, rankDocuments } from "./findDocuments.mjs";

const MAX_FILES = 5_000_000;
/** Best matches listed in search; the rest only help rank whole documents. */
const RELATED_SHOWN = 10;
const MAX_COMMIT_BYTES = 3 * 1024 * 1024;
/** The largest single file (a PDF, image or video) a vault syncs. Files over a
 * few MB travel straight between the browser and the store, never through a function. */
export const MAX_VAULT_FILE_BYTES = 300 * 1024 * 1024;
/** Above this a file's bytes skip the function (Vercel caps bodies at 4.5 MB). */
export const DIRECT_TRANSFER_BYTES = 3 * 1024 * 1024;
/** How much a member's cloud vault may hold, counting each file's current
 * version. VAULT_QUOTA_BYTES overrides it; admins have no limit. */
export const DEFAULT_VAULT_QUOTA_BYTES = 5 * 1024 * 1024 * 1024;
const CONTENT_TYPE = /^[\w.+-]+\/[\w.+-]+(?:; ?charset=[\w-]+)?$/iu;
// The file list is split into 256 shards by path hash. A save rewrites the
// shards it touches plus a small root, never the whole list.
const MAX_SHARD_BYTES = 16 * 1024 * 1024;
const SHARD_CACHE_BYTES = 128 * 1024 * 1024;
const REVISION = /^[a-f0-9]{64}$/u;
const SHARD = /^[a-f0-9]{2}$/u;
const emptyManifest = () => ({ schemaVersion: 1, revision: 0, files: {} });
const emptyRoot = () => ({ schemaVersion: 2, revision: 0, count: 0, shards: {} });
const shardOf = (path) => digest(path).slice(0, 2);
const missingConfiguration = () => new HttpError(503, "Cloud Markdown storage is not configured. Connect a private Vercel Blob store, or set VAULT_STORAGE_DIR for local development. Your local files remain saved.");

export function validateVaultPath(path) {
  if (typeof path !== "string" || !path || path.length > 512 ||
      /[\\\u0000-\u001f\u007f\ud800-\udfff]/u.test(path) ||
      path.split("/").some((part) => !part || [".", "..", "__proto__", "constructor", "prototype"].includes(part))) {
    throw new HttpError(400, "Vault paths must be safe relative file paths.");
  }
  return path;
}

const tooLarge = `A vault file must be at most ${MAX_VAULT_FILE_BYTES / 1024 / 1024} MB.`;

function validUpload(upload) {
  const path = validateVaultPath(upload?.path);
  const { revision, size, contentType } = upload;
  if (!REVISION.test(revision ?? "")) throw new HttpError(400, "Invalid file revision.");
  if (!Number.isSafeInteger(size) || size < 0) throw new HttpError(400, "Give the file's size in bytes.");
  if (size > MAX_VAULT_FILE_BYTES) throw new HttpError(413, tooLarge);
  if (typeof contentType !== "string" || contentType.length > 160 || !CONTENT_TYPE.test(contentType)) throw new HttpError(400, "Invalid file content type.");
  if (upload.baseRevision != null && !REVISION.test(upload.baseRevision)) throw new HttpError(400, "Each change needs its actual base revision or null for a new file.");
  return { path, revision, size, contentType };
}

/** The storage limit for this account: null means unlimited, undefined the service default. */
export function vaultQuotaFor(user) {
  return user?.role === "admin" ? null : undefined;
}

/** Bytes held by the current version of every file that isn't deleted. */
export function liveBytes(files) {
  let total = 0;
  for (const entry of Object.values(files ?? {})) if (!entry.deleted) total += Number.isSafeInteger(entry.size) ? entry.size : 0;
  return total;
}

const formatBytes = (bytes) => bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1).replace(/\.0$/u, "")} GB` : `${Math.ceil(bytes / 1024 ** 2)} MB`;

export class VaultFullError extends HttpError {
  constructor(usedBytes, quotaBytes) {
    super(413, `Your cloud vault is full: ${formatBytes(usedBytes)} of ${formatBytes(quotaBytes)} used. Delete large files, or empty Recently deleted, to keep syncing. Everything stays saved on this device.`);
    this.name = "VaultFullError";
    this.usedBytes = usedBytes;
    this.quotaBytes = quotaBytes;
  }
}

export class VaultConflictError extends HttpError {
  constructor(conflicts, manifest) {
    super(409, "These files changed on another device. Download their revisions before resolving the conflict.");
    this.conflicts = conflicts;
    this.manifest = manifest;
  }
}

// Shards are small files and each read waits on cloud storage (~50-150 ms), so
// many are read at once; at 12 or 4 at a time a cold server spent seconds here.
const SHARD_READ_WIDTH = 32;

async function mapConcurrent(items, operation, width = 12) {
  let index = 0;
  const results = new Array(items.length);
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, async () => {
    while (index < items.length) {
      const current = index++;
      results[current] = await operation(items[current], current);
    }
  }));
  return results;
}

function validateEntries(files, shard) {
  if (!files || typeof files !== "object" || Array.isArray(files)) throw new Error("Invalid stored vault manifest.");
  for (const [path, entry] of Object.entries(files)) {
    validateVaultPath(path);
    if (!entry || !REVISION.test(entry.revision) || typeof entry.deleted !== "boolean") throw new Error("Invalid stored vault file revision.");
    if (shard !== undefined && shardOf(path) !== shard) throw new Error("Invalid stored vault file list shard.");
  }
  return files;
}

/** The stored root: a complete schema 1 file list written before sharding, or a
 * schema 2 root naming each shard's content digest. */
function validateRoot(value) {
  if (value?.schemaVersion === 1 && Number.isSafeInteger(value.revision) && value.revision >= 0) {
    validateEntries(value.files);
    return value;
  }
  if (!value || value.schemaVersion !== 2 || !Number.isSafeInteger(value.revision) || value.revision < 0 ||
      !Number.isSafeInteger(value.count) || !value.shards || typeof value.shards !== "object" || Array.isArray(value.shards)) {
    throw new Error("Invalid stored vault manifest.");
  }
  for (const [id, shard] of Object.entries(value.shards)) {
    if (!SHARD.test(id) || !shard || !REVISION.test(shard.digest) || !Number.isSafeInteger(shard.count) || shard.count < 1 ||
        !Number.isSafeInteger(shard.changedAt) || shard.changedAt < 0 || shard.changedAt > value.revision ||
        (shard.bytes !== undefined && (!Number.isSafeInteger(shard.bytes) || shard.bytes < 0))) throw new Error("Invalid stored vault manifest.");
  }
  return value;
}

const pick = (files, paths) => Object.fromEntries(paths.filter((path) => Object.hasOwn(files, path)).map((path) => [path, files[path]]));

function prepareChanges(changes, trusted = false) {
  if (!Array.isArray(changes) || (!trusted && changes.length > 1000)) throw new HttpError(400, "A commit requires at most 1,000 file changes.");
  const paths = new Set();
  let size = 0;
  return changes.map((change) => {
    const path = validateVaultPath(change?.path);
    if (paths.has(path)) throw new HttpError(400, "A commit cannot change a file twice.");
    paths.add(path);
    if (change.baseRevision !== null && !REVISION.test(change.baseRevision ?? "")) throw new HttpError(400, "Each change needs its actual base revision or null for a new file.");
    // A body the browser already uploaded and the server verified under its revision.
    if (trusted && change.uploaded) {
      const { revision, size, contentType } = change.uploaded;
      return { path, baseRevision: change.baseRevision, bytes: null, entry: { revision, deleted: false, encoding: "base64", contentType, size } };
    }
    if (change.content !== null && typeof change.content !== "string") throw new HttpError(400, "A file needs text content, or null to delete it.");
    if (change.encoding !== undefined && change.encoding !== "base64" && change.encoding !== "utf8") throw new HttpError(400, "Unsupported file encoding.");
    const deleted = change.content === null;
    const encoding = change.encoding === "base64" ? "base64" : "utf8";
    // A repeated four-character capture exhausts the JS regex stack on valid
    // 4 MiB uploads. Check length and a simple alphabet/padding scan instead.
    if (!deleted && encoding === "base64" && (change.content.length % 4 !== 0 ||
        !/^[A-Za-z0-9+/]*={0,2}$/u.test(change.content))) throw new HttpError(400, "Invalid base64 attachment.");
    const contentType = change.contentType ?? (/\.md$/iu.test(path) ? "text/markdown; charset=utf-8" : path.endsWith(".json") ? "application/json" : "application/octet-stream");
    if (typeof contentType !== "string" || contentType.length > 160 || !CONTENT_TYPE.test(contentType)) throw new HttpError(400, "Invalid file content type.");
    const bytes = deleted ? null : Buffer.from(change.content, encoding);
    size += bytes?.length ?? 0;
    if (!trusted && size > MAX_COMMIT_BYTES) throw new HttpError(413, "Sync smaller batches of files (at most 3 MiB per commit).");
    const revision = deleted
      ? digest(`deleted:${path}:${change.baseRevision ?? "new"}`)
      : digest(Buffer.concat([Buffer.from(`${encoding}\n${contentType}\n`), bytes]));
    return { path, baseRevision: change.baseRevision, bytes, entry: { revision, deleted, encoding, contentType, size: bytes?.length ?? 0 } };
  });
}

/** A least-recently-used cache bounded by the bytes its values stand for. */
function byteCache(limit) {
  const values = new Map();
  let total = 0;
  return {
    get(key) {
      const hit = values.get(key);
      if (!hit) return undefined;
      values.delete(key);
      values.set(key, hit);
      return hit.value;
    },
    set(key, value, size) {
      if (size > limit / 4 || values.has(key)) return;
      values.set(key, { value, size });
      total += size;
      for (const [oldest, cached] of values) {
        if (total <= limit) break;
        values.delete(oldest);
        total -= cached.size;
      }
    },
  };
}

/** Keep work running after the response where the platform allows it. */
function continueAfterResponse(work, env) {
  const context = globalThis[Symbol.for("@vercel/request-context")]?.get?.();
  if (typeof context?.waitUntil === "function") {
    context.waitUntil(work);
    return true;
  }
  // A long-running server keeps working after it responds; a function without
  // waitUntil may be frozen, so it finishes the work first.
  return !env.VERCEL;
}

export function createVaultService({ database, env = process.env, storage = createVaultStorage(env), codec: codecOverride, backgroundProjection = false } = {}) {
  const configured = Boolean(storage);
  const configuredQuota = Number(env.VAULT_QUOTA_BYTES);
  const defaultQuotaBytes = Number.isSafeInteger(configuredQuota) && configuredQuota > 0 ? configuredQuota : DEFAULT_VAULT_QUOTA_BYTES;
  const quotaLimit = (quotaBytes) => quotaBytes === undefined ? defaultQuotaBytes : quotaBytes;
  // File bodies are immutable per revision, so a warm server reuses what it
  // already read instead of downloading every file again for each projection.
  const bodies = byteCache(64 * 1024 * 1024);
  async function readBody(key) {
    const hit = bodies.get(key);
    if (hit) return hit;
    const record = await storage.read(key);
    if (record && record.bytes.length <= 1024 * 1024) bodies.set(key, record, record.bytes.length);
    return record;
  }
  // One projection per account at a time in this process; later requests wait
  // for it and then find the checkpoint current.
  const projections = new Map();
  let codecPromise;
  const codec = () => codecOverride ?? (codecPromise ??= import("@margin-chat/workspace-contracts/markdown"));
  const prefix = (userId) => `vaults/v1/${digest(String(userId))}`;
  const manifestKey = (userId) => `${prefix(userId)}/manifest.json`;
  const shardKey = (userId, hash) => `${prefix(userId)}/shards/${hash}.json`;
  const bodyKey = (userId, path, revision) => `${prefix(userId)}/files/${digest(path)}/${revision}`;

  // Shards are immutable and addressed by content, so a parsed shard stays valid
  // for as long as this process keeps it. Frozen so no caller can alter it.
  const shards = byteCache(SHARD_CACHE_BYTES);
  function rememberShard(key, files, size) {
    for (const entry of Object.values(files)) Object.freeze(entry);
    shards.set(key, Object.freeze(files), size);
  }
  async function loadShard(userId, id, reference) {
    const key = shardKey(userId, reference.digest);
    const hit = shards.get(key);
    if (hit) return hit;
    const record = await storage.read(key);
    if (!record) throw new Error("A shard of the vault's file list is missing.");
    if (digest(record.bytes) !== reference.digest) throw new Error("A shard of the vault's file list does not match its digest.");
    const value = JSON.parse(record.bytes.toString("utf8"));
    if (value?.schemaVersion !== 1 || value.shard !== id) throw new Error("Invalid stored vault file list shard.");
    rememberShard(key, validateEntries(value.files, id), record.bytes.length);
    return value.files;
  }

  async function readRoot(userId) {
    if (!storage) throw missingConfiguration();
    const record = await storage.read(manifestKey(userId));
    return { root: record ? validateRoot(JSON.parse(record.bytes.toString("utf8"))) : emptyRoot(), etag: record?.etag ?? null };
  }

  /** The current entries for these paths, reading only the shards they live in. */
  async function entriesFor(userId, root, paths) {
    if (root.schemaVersion === 1) return pick(root.files, paths);
    const byShard = new Map();
    for (const path of paths) {
      const id = shardOf(path);
      if (!root.shards[id]) continue;
      if (!byShard.has(id)) byShard.set(id, []);
      byShard.get(id).push(path);
    }
    const entries = {};
    await mapConcurrent([...byShard], async ([id, list]) => Object.assign(entries, pick(await loadShard(userId, id, root.shards[id]), list)));
    return entries;
  }

  /** The complete file list. Only whole-vault work (indexing, a full download) needs it. */
  async function assemble(userId, root) {
    if (root.schemaVersion === 1) return root;
    const ids = Object.keys(root.shards).sort();
    const files = {};
    for (const shard of await mapConcurrent(ids, (id) => loadShard(userId, id, root.shards[id]), SHARD_READ_WIDTH)) Object.assign(files, shard);
    return { schemaVersion: 1, revision: root.revision, files };
  }

  async function snapshot(userId) {
    const { root, etag } = await readRoot(userId);
    return { manifest: await assemble(userId, root), etag };
  }

  async function readFile({ userId, path, revision }) {
    if (!storage) throw missingConfiguration();
    validateVaultPath(path);
    let entry;
    if (revision !== undefined && revision !== null && !REVISION.test(revision)) throw new HttpError(400, "Invalid file revision.");
    if (!revision) {
      entry = (await entriesFor(userId, (await readRoot(userId)).root, [path]))[path];
      if (!entry || entry.deleted) throw new HttpError(404, "Vault file not found.");
      revision = entry.revision;
    }
    const record = await readBody(bodyKey(userId, path, revision));
    if (!record) throw new HttpError(404, "Vault file revision not found.");
    return { bytes: record.bytes, revision, contentType: entry?.contentType ?? (path.endsWith(".md") ? "text/markdown; charset=utf-8" : path.endsWith(".json") ? "application/json" : "application/octet-stream") };
  }

  /** Publishes a revision. Returns its root, the revision it was built on (equal
   * to the root's when every change was already in the cloud) and the resulting
   * entries for the changed paths. */
  async function applyCommit(userId, changes, { trusted = false, onlyInitialize = false, quotaBytes } = {}) {
    const limit = quotaLimit(quotaBytes);
    if (!storage) throw missingConfiguration();
    const prepared = prepareChanges(changes, trusted);
    const paths = prepared.map((change) => change.path);
    let uploaded = false;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const { root: current, etag } = await readRoot(userId);
      const existing = await entriesFor(userId, current, paths);
      const unchanged = { root: current, previousRevision: current.revision, entries: existing };
      if (onlyInitialize && current.revision !== 0) return unchanged;
      const conflicts = [];
      const effective = [];
      for (const change of prepared) {
        const entry = existing[change.path];
        if ((entry?.revision === change.entry.revision) || (entry?.deleted && change.entry.deleted)) continue;
        if ((entry?.revision ?? null) !== change.baseRevision) conflicts.push(change.path);
        else if (!entry && change.entry.deleted) continue;
        else effective.push(change);
      }
      if (conflicts.length) throw new VaultConflictError(conflicts, { schemaVersion: 1, revision: current.revision, files: pick(existing, conflicts) });
      if (!effective.length) return unchanged;
      const revision = current.revision + 1;
      // Each entry records the revision that last changed it, so a device can ask
      // for only what changed since its last sync. Entries saved before this was
      // recorded changed at or before the current revision.
      const touched = new Map();
      if (current.schemaVersion === 1) {
        // The first save after sharding splits the old single file list.
        for (const [path, entry] of Object.entries(current.files)) {
          const id = shardOf(path);
          if (!touched.has(id)) touched.set(id, {});
          touched.get(id)[path] = entry.changedAt === undefined ? { ...entry, changedAt: current.revision } : entry;
        }
      }
      // When each file first arrived, so a PDF or picture added on one device is listed as new on the others.
      // An edit keeps the date; files saved before dates were recorded have none.
      const now = new Date().toISOString();
      for (const change of effective) {
        const id = shardOf(change.path);
        if (!touched.has(id)) touched.set(id, { ...(current.shards?.[id] ? await loadShard(userId, id, current.shards[id]) : {}) });
        const before = existing[change.path];
        const addedAt = change.entry.deleted ? undefined : before && !before.deleted ? before.addedAt : now;
        touched.get(id)[change.path] = { ...change.entry, changedAt: revision, ...(addedAt ? { addedAt } : {}) };
      }
      const shards = { ...(current.shards ?? {}) };
      const writes = [];
      // Each shard records how many bytes its files hold, so the vault's total
      // is known without reading every shard. Older roots learn it here once.
      await mapConcurrent(Object.keys(shards).filter((id) => !touched.has(id) && shards[id].bytes === undefined), async (id) => {
        shards[id] = { ...shards[id], bytes: liveBytes(await loadShard(userId, id, shards[id])) };
      });
      for (const [id, files] of touched) {
        const bytes = Buffer.from(JSON.stringify({ schemaVersion: 1, shard: id, files }));
        if (bytes.length > MAX_SHARD_BYTES) throw new HttpError(413, "This vault's file list has reached the cloud sync size limit. Your local files remain saved and available to export.");
        let changedAt = 0;
        let count = 0;
        for (const entry of Object.values(files)) {
          count += 1;
          changedAt = Math.max(changedAt, entry.changedAt);
        }
        shards[id] = { digest: digest(bytes), changedAt, count, bytes: liveBytes(files) };
        writes.push({ key: shardKey(userId, shards[id].digest), bytes, files });
      }
      const next = { schemaVersion: 2, revision, count: 0, shards: Object.fromEntries(Object.keys(shards).sort().map((id) => [id, shards[id]])) };
      for (const shard of Object.values(next.shards)) next.count += shard.count;
      if (next.count > MAX_FILES) throw new HttpError(413, "This vault has reached the cloud sync limit of 5,000,000 files.");
      next.bytes = 0;
      for (const shard of Object.values(next.shards)) next.bytes += shard.bytes;
      // Only growth is refused: deleting or shrinking files always works on a full vault.
      if (limit !== null) {
        let growth = 0;
        for (const change of effective) {
          const before = existing[change.path];
          growth += (change.entry.deleted ? 0 : change.entry.size) - (before && !before.deleted ? before.size ?? 0 : 0);
        }
        if (growth > 0 && next.bytes > limit) throw new VaultFullError(next.bytes - growth, limit);
      }
      if (!uploaded) {
        await mapConcurrent(prepared.filter((change) => change.bytes), (change) =>
          storage.putImmutable(bodyKey(userId, change.path, change.entry.revision), change.bytes, change.entry.contentType));
        uploaded = true;
      }
      // Shards and history are written before publishing. Losing a CAS may leave
      // orphans, but no root can ever reference an incomplete upload.
      await mapConcurrent(writes, ({ key, bytes }) => storage.putImmutable(key, bytes, "application/json"));
      const bytes = Buffer.from(JSON.stringify(next));
      await storage.putImmutable(`${prefix(userId)}/history/${digest(bytes)}.json`, bytes, "application/json");
      if (await storage.compareAndSwap(manifestKey(userId), bytes, etag)) {
        for (const { key, bytes: shardBytes, files } of writes) rememberShard(key, files, shardBytes.length);
        const entries = {};
        for (const path of paths) {
          const files = touched.get(shardOf(path));
          const entry = files && Object.hasOwn(files, path) ? files[path] : existing[path];
          if (entry) entries[path] = entry;
        }
        // The revision each changed file was last saved at, so its line authorship can continue from that save's.
        const parents = Object.fromEntries(paths.map((path) => [path, existing[path]?.changedAt ?? null]));
        return { root: next, previousRevision: current.revision, entries, parents };
      }
      // Re-read and compare with ORIGINAL per-file bases. Never retag stale edits.
    }
    throw new HttpError(503, "Other devices are updating the vault. Retry this same change shortly.");
  }

  /** Every entry changed after `since`, reading only the shards that changed.
   * A device that has synchronized through `since` reconstructs the full file
   * list from what it already holds. */
  async function changesSince(userId, root, since) {
    const files = {};
    if (since >= root.revision) return files;
    const sources = root.schemaVersion === 1 ? [root.files]
      : await mapConcurrent(Object.keys(root.shards).filter((id) => root.shards[id].changedAt > since), (id) => loadShard(userId, id, root.shards[id]));
    for (const shard of sources) {
      for (const [path, entry] of Object.entries(shard)) if ((entry.changedAt ?? root.revision) > since) files[path] = entry;
    }
    return files;
  }

  function attachmentPaths(attachment) {
    const filename = String(attachment.filename ?? "attachment").replace(/[\\/\u0000-\u001f%:#?]/gu, "_").replace(/^\.+$/u, "attachment").slice(0, 180) || "attachment";
    const id = String(attachment.id);
    if (!/^[a-zA-Z0-9_-]{1,128}$/u.test(id)) throw new HttpError(400, "Invalid attachment identity.");
    return { path: `Attachments/${id}/${filename === "metadata.json" ? "original-metadata.json" : filename}`, metadataPath: `Attachments/${id}/metadata.json` };
  }

  function attachmentChanges(attachment, bytes, current = {}) {
    const { path, metadataPath } = attachmentPaths(attachment);
    const descriptor = { ...attachment, bytes: undefined, path, sizeBytes: bytes.length };
    return [
      { path, content: bytes.toString("base64"), encoding: "base64", contentType: attachment.mimeType || "application/octet-stream", baseRevision: current[path]?.revision ?? null },
      { path: metadataPath, content: JSON.stringify(descriptor, null, 2), baseRevision: current[metadataPath]?.revision ?? null },
    ];
  }

  /** The current root, after copying a pre-vault workspace into a new vault. */
  async function migrateLegacy(userId) {
    const { root } = await readRoot(userId);
    if (root.revision !== 0) return root;
    const legacy = await database?.loadWorkspace?.(userId);
    const conversations = Object.values(legacy?.state?.conversations ?? {});
    // Authored document content is independent of messages and notes. An explicit
    // document (including its edit history) must survive first-vault migration.
    const onlyDraft = conversations.length === 1 && conversations[0].kind !== "note" &&
      conversations[0].title === "New chat" && !conversations[0].messages?.length &&
      !conversations[0].document &&
      !conversations[0].notes?.length && !conversations[0].documents?.length &&
      !Object.keys(legacy.state.groups ?? {}).length && !legacy.state.pinnedThreadIds?.length;
    const changes = [];
    if (conversations.length && !onlyDraft) {
      const { createMarkdownWorkspace } = await codec();
      const workspace = createMarkdownWorkspace(legacy.state);
      const metadata = { ...workspace.manifest, files: [], workspace: { ...workspace.manifest.workspace, view: { ...workspace.manifest.workspace.view, activeItemId: "", activeRootId: "", railOpen: false } } };
      changes.push(...Object.entries({ ...workspace.files, "workspace.json": JSON.stringify(metadata, null, 2) })
        .map(([path, content]) => ({ path, content, baseRevision: null })));
    }
    // Originals can belong to a workspace retained only on a device. Preserve
    // them even when there is no meaningful server-side conversation to copy.
    const attachments = await database?.listVaultAttachments?.(userId) ?? [];
    for (const attachment of attachments) changes.push(...attachmentChanges(attachment, attachment.bytes));
    // Copying an account's existing workspace in must never be refused for size.
    return (await applyCommit(userId, changes, { trusted: true, onlyInitialize: true, quotaBytes: null })).root;
  }

  /** `tolerant` leaves unreadable files out; only read-only indexing may use it,
   * because a caller that writes the state back would drop those files. */
  async function readWorkspace(userId, manifest, { tolerant = false } = {}) {
    manifest ??= (await snapshot(userId)).manifest;
    const records = Object.entries(manifest.files).filter(([path, entry]) => !entry.deleted && !/^(?:_conflicts|attachments|\.margin-chat)\//iu.test(path)
      && ((/\.md$/iu.test(path) && entry.encoding !== "base64") || path === "workspace.json"));
    if (!records.length) return null;
    const files = Object.fromEntries(await mapConcurrent(records, async ([path, entry]) => [path, (await readFile({ userId, path, revision: entry.revision })).bytes.toString("utf8")]));
    const metadata = files["workspace.json"] ? JSON.parse(files["workspace.json"]) : undefined;
    delete files["workspace.json"];
    const { discoverMarkdownWorkspace, discoverReadableMarkdownWorkspace, parseMarkdownWorkspace } = await codec();
    let workspace;
    if (tolerant) {
      const readable = discoverReadableMarkdownWorkspace(files, metadata);
      if (readable.skipped.length) console.warn("Vault projection skipped unreadable Markdown", readable.skipped);
      workspace = readable.workspace;
    } else workspace = discoverMarkdownWorkspace(files, metadata);
    const state = parseMarkdownWorkspace(workspace.manifest, workspace.files);
    if (!state) throw new Error("The saved Markdown could not be indexed. The original files are retained.");
    if (!Object.keys(state.conversations).length) return null;
    const roots = Object.values(state.conversations).filter((conversation) => conversation.parentId === null);
    if (!roots.length) throw new Error("The Markdown relationships contain no root document.");
    // Navigation belongs to this client. Portable sidecars deliberately leave it
    // blank; the database's compatibility projection still needs a valid root.
    state.rootId = roots[0].id;
    state.activeConversationId = roots[0].id;
    state.railOpen = false;
    const rootIds = new Set(roots.map(({ id }) => id));
    state.pinnedThreadIds = (state.pinnedThreadIds ?? []).filter((id) => rootIds.has(id));
    state.groups = Object.fromEntries(Object.entries(state.groups ?? {}).map(([id, group]) => [id, {
      ...group, conversationIds: group.conversationIds.filter((conversationId) => state.conversations[conversationId]),
    }]));
    return state;
  }

  // Summaries are cached per shard of the file list, in immutable index shards
  // named by digest, so a save re-summarizes only the files it changed.
  const indexShards = byteCache(SHARD_CACHE_BYTES);
  const indexRootKey = (userId) => `${prefix(userId)}/index.json`;
  const indexShardKey = (userId, hash) => `${prefix(userId)}/index/${hash}.json`;
  async function loadIndexShard(userId, hash) {
    const key = indexShardKey(userId, hash);
    const hit = indexShards.get(key);
    if (hit) return hit;
    const record = await storage.read(key);
    if (!record || digest(record.bytes) !== hash) throw new Error("A vault index shard is missing or damaged.");
    const value = JSON.parse(record.bytes.toString("utf8"));
    if (value?.schemaVersion !== 1 || !value.files || typeof value.files !== "object") throw new Error("Invalid vault index shard.");
    indexShards.set(key, Object.freeze(value.files), record.bytes.length);
    return value.files;
  }

  const isIndexed = (path, entry) => !entry.deleted && entry.encoding !== "base64"
    && /\.md$/iu.test(path) && !/^(?:_conflicts|attachments|\.margin-chat)\//iu.test(path);

  /** The `{ revision, summary }` of every Markdown file, one object per shard. */
  async function summaries(userId, root) {
    let groups = null;
    if (root.schemaVersion === 1) {
      groups = new Map();
      for (const [path, entry] of Object.entries(root.files)) {
        const id = shardOf(path);
        if (!groups.has(id)) groups.set(id, {});
        groups.get(id)[path] = entry;
      }
    }
    const record = await storage.read(indexRootKey(userId)).catch(() => null);
    let cached = null;
    try { cached = record ? JSON.parse(record.bytes.toString("utf8")) : null; } catch { cached = null; }
    const known = cached?.schemaVersion === 2 && cached.shards && typeof cached.shards === "object" ? cached.shards : {};
    // An index cached before sharding still saves rereading unchanged files.
    const legacy = cached?.schemaVersion === 1 && cached.files && typeof cached.files === "object" ? cached.files : {};
    const { summarizeMarkdownVaultFile } = await codec();
    const next = {};
    let changed = false;
    const ids = groups ? [...groups.keys()].sort() : Object.keys(root.shards);
    const files = await mapConcurrent(ids, async (id) => {
      const source = groups ? `legacy:${root.revision}` : root.shards[id].digest;
      const previous = known[id];
      if (previous?.source === source && REVISION.test(previous.digest ?? "")) {
        try {
          const reused = await loadIndexShard(userId, previous.digest);
          next[id] = previous;
          return reused;
        } catch { /* Rebuild a missing or damaged shard below. */ }
      }
      const prior = previous && REVISION.test(previous.digest ?? "") ? await loadIndexShard(userId, previous.digest).catch(() => legacy) : legacy;
      const entries = groups ? groups.get(id) : await loadShard(userId, id, root.shards[id]);
      const summarized = {};
      const pending = [];
      for (const [path, entry] of Object.entries(entries)) {
        if (!isIndexed(path, entry)) continue;
        const old = Object.hasOwn(prior, path) ? prior[path] : undefined;
        if (old?.revision === entry.revision && old.summary) summarized[path] = old;
        else pending.push([path, entry]);
      }
      await mapConcurrent(pending, async ([path, entry]) => {
        const text = (await readFile({ userId, path, revision: entry.revision })).bytes.toString("utf8");
        const summary = summarizeMarkdownVaultFile(path, text);
        if (summary) summarized[path] = { revision: entry.revision, summary };
      }, 6);
      const bytes = Buffer.from(JSON.stringify({ schemaVersion: 1, files: summarized }));
      const hash = digest(bytes);
      // The cache only saves work; a failed write just recomputes next time.
      if (await storage.putImmutable(indexShardKey(userId, hash), bytes, "application/json").then(() => true, () => false)) {
        next[id] = { source, digest: hash };
        changed = true;
      }
      indexShards.set(indexShardKey(userId, hash), Object.freeze(summarized), bytes.length);
      return summarized;
      // Each shard may read up to 6 files itself, so fewer shards at once.
    }, SHARD_READ_WIDTH / 2);
    if (changed) {
      // Losing a race with another request is harmless.
      await storage.compareAndSwap(indexRootKey(userId), Buffer.from(JSON.stringify({ schemaVersion: 2, revision: root.revision, shards: next })), record?.etag ?? null)
        .catch(() => false);
    }
    return files;
  }

  const recency = (entry) => entry.updated ?? entry.created ?? "";
  const compare = (left, right) => (left < right ? -1 : left > right ? 1 : 0);
  // The last few accounts' resolved indexes, for repeated index and search requests.
  const builtIndexes = new Map();

  /** Titles, dates and relationships of every Markdown file, newest first, so a
   * new device can open recent documents first and fetch the rest only when asked. */
  function rememberIndex(userId, built) {
    builtIndexes.delete(userId);
    builtIndexes.set(userId, built);
    if (builtIndexes.size > 8) builtIndexes.delete(builtIndexes.keys().next().value);
    return built;
  }

  /** The whole index saved as one file for its revision, so a cold server reads
   * three files to answer instead of every shard of the file list and the index. */
  async function readSavedIndex(userId, revision) {
    try {
      const record = await storage.read(indexRootKey(userId));
      const pointer = record ? JSON.parse(record.bytes.toString("utf8"))?.built : null;
      if (pointer?.revision !== revision || !REVISION.test(pointer.digest ?? "")) return null;
      const saved = await storage.read(indexShardKey(userId, pointer.digest));
      if (!saved || digest(saved.bytes) !== pointer.digest) return null;
      const value = JSON.parse(saved.bytes.toString("utf8"));
      if (value?.schemaVersion !== 1 || value.kind !== "built" || value.revision !== revision || !Array.isArray(value.entries)) return null;
      return { revision, entries: value.entries, pathById: new Map(value.entries.map((entry) => [entry.id, entry.path])) };
    } catch {
      return null;
    }
  }

  async function saveIndex(userId, built) {
    const bytes = Buffer.from(JSON.stringify({ schemaVersion: 1, kind: "built", revision: built.revision, entries: built.entries }));
    const hash = digest(bytes);
    await storage.putImmutable(indexShardKey(userId, hash), bytes, "application/json");
    const record = await storage.read(indexRootKey(userId));
    const value = record ? JSON.parse(record.bytes.toString("utf8")) : null;
    if (value?.schemaVersion !== 2) return;
    // Losing a race with a newer save is harmless: readers check the revision.
    await storage.compareAndSwap(indexRootKey(userId), Buffer.from(JSON.stringify({ ...value, built: { revision: built.revision, digest: hash } })), record.etag);
  }

  async function index(userId, root) {
    const cached = builtIndexes.get(userId);
    if (cached?.revision === root.revision) return cached;
    const saved = await readSavedIndex(userId, root.revision);
    if (saved) return rememberIndex(userId, saved);
    const records = [];
    for (const shard of await summaries(userId, root)) {
      for (const [path, record] of Object.entries(shard)) records.push([path, record]);
    }
    records.sort(([left], [right]) => compare(left, right));
    const { buildMarkdownVaultIndex } = await codec();
    const entries = buildMarkdownVaultIndex(records.map(([, record]) => record.summary))
      .map((entry, position) => ({ ...entry, revision: records[position][1].revision }))
      .sort((left, right) => compare(recency(right), recency(left)) || compare(left.path, right.path));
    const built = rememberIndex(userId, { revision: root.revision, entries, pathById: new Map(entries.map((entry) => [entry.id, entry.path])) });
    // The saved copy only saves work later; a failed write just rebuilds next time.
    const save = saveIndex(userId, built).catch(() => undefined);
    if (!continueAfterResponse(save, env)) await save;
    return built;
  }

  /** Which document the search is about, ranked from the index's passages and the matching titles. */
  function foundEvent(query, passages, titles, built, shown) {
    built.idByPath ??= new Map(built.entries.map((entry) => [entry.path, entry.id]));
    const byId = built.byId ??= new Map(built.entries.map((entry) => [entry.id, entry]));
    const related = (id) => {
      const entry = byId.get(id);
      if (!entry) return [];
      return [entry.parentPath, ...(entry.linkedPaths ?? [])].map((path) => path && built.idByPath.get(path)).filter(Boolean);
    };
    const ranked = rankDocuments({ query, passages, titles, related });
    const { verdict, question, documents } = findVerdict(query, ranked);
    return { type: "found", verdict, question, documents: documents.map((found) => ({
      id: found.id, title: found.title, why: found.why, ...(found.hidden ? { hiddenFromAI: true } : {}),
      ...(found.updatedAt ? { updatedAt: found.updatedAt } : {}),
      ...(built.pathById.has(found.id) ? { path: built.pathById.get(found.id) } : {}),
      ...(found.best ? { passage: shown(found.best) } : {}),
    })) };
  }

  /** A row's matching passage, when the whole query matches it (all of a document's text, or one message or note). */
  function passageResults(source, row, query, pathById) {
    const base = { id: row.conversation_id, ...(pathById.has(row.conversation_id) ? { path: pathById.get(row.conversation_id) } : {}),
      title: row.title, updated: new Date(row.updated_at).toISOString() };
    if (source === "documents") {
      const blocks = Array.isArray(row.document?.blocks) ? row.document.blocks.filter((block) => typeof block?.content === "string") : [];
      if (!matchVaultQuery(query, { title: row.title ?? "", content: blocks.map((block) => block.content).join("\n\n") })) return [];
      const block = blocks.find((candidate) => vaultQueryTextRanges(query, candidate.content, 1).length);
      const found = block && querySnippet(block.content, query);
      return found ? [{ ...base, source: "document", snippet: found.snippet, match: found.match,
        position: { blockId: block.id, start: found.start, end: found.end } }] : [];
    }
    if (!matchVaultQuery(query, { title: row.title ?? "", content: row.content ?? "" })) return [];
    const found = querySnippet(row.content, query);
    const key = source === "messages" ? "messageId" : "noteId";
    return found ? [{ ...base, source: source === "messages" ? "message" : "note", snippet: found.snippet, match: found.match,
      position: { [key]: row.id, start: found.start, end: found.end } }] : [];
  }

  /**
   * Streams search results through `emit`: matching titles from the index at
   * once, then passages from each projected source as its query returns, and
   * with `related`, the passage index's best matches by keyword and meaning.
   */
  async function search(userId, query, { limit = 20, signal, emit, related = null, found = false }) {
    // Read the way Obsidian reads a search: words anywhere in a document, OR, -word, "phrases", file:, tag: and so on.
    const parsed = parseVaultQuery(query);
    const searching = !parsed.empty;
    const root = await migrateLegacy(userId);
    const built = await index(userId, root);
    const documents = [];
    for (const entry of built.entries) {
      if (documents.length >= limit) break;
      if (!searching || matchVaultQuery(parsed, { title: entry.title, path: entry.path.replace(/\.md$/iu, ""), content: "" })) documents.push(entry);
    }
    // Search by meaning only reads plain words; a query with operators is matched exactly.
    if (!isPlainVaultQuery(parsed)) { related = null; found = false; }
    emit({ type: "documents", results: documents });
    // Passages by meaning and keyword from the passage index, beside the exact-word sources.
    const relatedWork = searching && related ? (async () => {
      try {
        const matches = await related();
        if (signal?.aborted) return;
        // Snippets only. A passing failure is reported; a setting the user chose is not.
        const shown = ({ text: _text, similarity: _similarity, score: _score, ...result }) => {
          const openId = result.sourceKind === "attachment" ? result.attachedTo : result.id;
          return { ...result, ...(openId && built.pathById.has(openId) ? { path: built.pathById.get(openId) } : {}) };
        };
        emit({ type: "related", results: matches.results.slice(0, RELATED_SHOWN).map(shown), ...(matches.warningKind === "failed" ? { warning: matches.warning } : {}) });
        if (found) emit(foundEvent(query, matches.results, documents, built, shown));
      } catch (error) {
        if (signal?.aborted) return;
        console.error("Vault passage index search failed", error);
        emit({ type: "related", results: [], warning: "Search by meaning is unavailable just now." });
        if (found) emit(foundEvent(query, [], documents, built, (result) => result));
      }
    })() : null;
    // Without the passage index, "Found it" can still go by titles.
    if (found && searching && !related) emit(foundEvent(query, [], documents, built, (result) => result));
    if (searching && database?.searchVaultPassages) {
      // The database narrows by the words every match must hold; the query itself then decides.
      const patterns = likePatterns(requiredVaultWords(parsed).slice(0, 8));
      const rowLimit = patterns.length ? limit : Math.min(200, limit * 4);
      await Promise.all(PASSAGE_SOURCES.map(async (source) => {
        try {
          const rows = await database.searchVaultPassages({ userId, source, patterns, limit: rowLimit });
          if (!signal?.aborted) emit({ type: "passages", source, results: rows.flatMap((row) => passageResults(source, row, parsed, built.pathById)) });
        } catch (error) {
          console.error("Vault passage search failed", error);
          if (!signal?.aborted) emit({ type: "passages", source, results: [], error: "Passages could not be searched. Titles are still listed." });
        }
      }));
    }
    await relatedWork;
    const checkpoint = await database?.getVaultProjectionCheckpoint?.(userId).catch(() => null);
    // Passages come from the search projection, which can trail the newest save.
    emit({ type: "done", revision: root.revision, ...(checkpoint ? { indexedRevision: checkpoint.revision ?? null } : {}) });
  }

  /** Projects `revision` once earlier projections finish. The file list is
   * loaded only when the projection is actually behind. */
  function projectLatest(userId, revision, load, options) {
    const previous = projections.get(userId) ?? Promise.resolve();
    const work = previous.then(() => projectRevision(userId, revision, load, options));
    projections.set(userId, work);
    void work.finally(() => { if (projections.get(userId) === work) projections.delete(userId); });
    return work;
  }

  /** After a save, index in the background where possible so saving never waits on search. */
  async function projectAfterSave(userId, revision, load) {
    const work = projectLatest(userId, revision, load);
    if (backgroundProjection && continueAfterResponse(work, env)) return { status: "queued", revision };
    return work;
  }

  const lazyManifest = (userId, root) => {
    let manifest;
    return () => (manifest ??= assemble(userId, root));
  };

  async function readProjectionFingerprints(userId) {
    const record = await storage.read(`${prefix(userId)}/projection.json`).catch(() => null);
    try {
      const value = record ? JSON.parse(record.bytes.toString("utf8")) : null;
      return { etag: record?.etag ?? null, value: value?.schemaVersion === 1 && Number.isSafeInteger(value.revision) && value.conversations ? value : null };
    } catch { return { etag: record?.etag ?? null, value: null }; }
  }

  async function projectRevision(userId, revision, load, { force = false } = {}) {
    if (!database?.projectVaultState || !revision) return { status: "ready", revision };
    try {
      const checkpoint = database.getVaultProjectionCheckpoint
        ? await database.getVaultProjectionCheckpoint(userId)
        : { revision: await database.getVaultProjectionRevision?.(userId), attachments: {} };
      if (!force && (checkpoint?.revision ?? -1) >= revision) return { status: "ready", revision };
      const manifest = await load();
      const { state, repairs } = prepareProjectionState(await readWorkspace(userId, manifest, { tolerant: true }));
      // Ids and reasons only: never titles or text.
      if (repairs.length) console.warn("Vault projection left out or repaired documents", JSON.stringify({ userId, revision: manifest.revision, repairs: repairs.slice(0, 50) }));
      const attachments = Object.entries(manifest.files).filter(([path, entry]) => !entry.deleted && /^Attachments\/[^/]+\/metadata\.json$/u.test(path));
      const attachmentRevisions = {};
      const originals = (await mapConcurrent(attachments, async ([path, entry]) => {
          const previous = checkpoint?.attachments?.[path];
          if (!force && previous?.metadataRevision === entry.revision &&
              !manifest.files[previous.bodyPath]?.deleted &&
              manifest.files[previous.bodyPath]?.revision === previous.bodyRevision) {
            attachmentRevisions[path] = previous;
            return null;
          }
          const attachment = JSON.parse((await readFile({ userId, path, revision: entry.revision })).bytes.toString("utf8"));
          const bodyEntry = manifest.files[attachment.path];
          if (!bodyEntry || bodyEntry.deleted) throw new Error("An attachment original is missing from the vault.");
          const bytes = (await readFile({ userId, path: attachment.path, revision: bodyEntry.revision })).bytes;
          attachmentRevisions[path] = { metadataRevision: entry.revision, bodyPath: attachment.path, bodyRevision: bodyEntry.revision };
          return { attachment, bytes };
        })).filter(Boolean);
      const deletedAttachmentIds = Object.entries(manifest.files)
        .filter(([path, entry]) => entry.deleted && /^Attachments\/[^/]+\/metadata\.json$/u.test(path))
        .map(([path]) => path.split("/")[1]);
      // Deleting an original is authoritative even while another device's
      // Markdown still references it. Such stale links must not roll back the
      // deletion or keep the entire feature projection pending.
      const deletedIds = new Set(deletedAttachmentIds);
      for (const conversation of Object.values(state?.conversations ?? {})) {
        conversation.documents = (conversation.documents ?? []).filter((document) => !deletedIds.has(document.id));
      }
      // Rewrite only the documents whose content changed since the projected
      // revision. Fingerprints are trusted only for exactly that revision.
      const fingerprints = Object.fromEntries(Object.values(state?.conversations ?? {})
        .map((conversation) => [conversation.id, digest(JSON.stringify(conversation))]));
      const stored = database.getVaultProjectionCheckpoint ? await readProjectionFingerprints(userId) : { etag: null, value: null };
      let unchangedConversationIds;
      if (!force && state && stored.value && stored.value.revision === checkpoint?.revision) {
        const touched = new Set([...originals.map(({ attachment }) => attachment.id), ...deletedIds]);
        unchangedConversationIds = Object.keys(fingerprints).filter((id) => stored.value.conversations[id] === fingerprints[id]
          && !(state.conversations[id].documents ?? []).some((document) => touched.has(document.id)));
      }
      const result = await database.projectVaultState(userId, state, manifest.revision, {
        force, attachments: originals, deletedAttachmentIds, attachmentRevisions,
        ...(database.getVaultProjectionCheckpoint ? { expectedProjectionRevision: checkpoint?.revision ?? -1 } : {}),
        ...(unchangedConversationIds ? { unchangedConversationIds } : {}),
      });
      if (result?.skippedDocumentLinks?.length) {
        console.warn("Vault projection left out links to missing originals", JSON.stringify({ userId, revision: manifest.revision, links: result.skippedDocumentLinks.slice(0, 50) }));
      }
      if (result?.projected === true && database.getVaultProjectionCheckpoint) {
        // Only saves work: a lost race leaves an older revision, which is ignored.
        await storage.compareAndSwap(`${prefix(userId)}/projection.json`,
          Buffer.from(JSON.stringify({ schemaVersion: 1, revision: manifest.revision, conversations: fingerprints })), stored.etag)
          .catch(() => false);
      }
      return { status: "ready", revision };
    } catch (error) {
      console.error("Vault projection pending", JSON.stringify({ userId, revision, error: error instanceof Error ? error.message : String(error) }), error);
      return { status: "pending", revision, error: "Your Markdown is saved. Feature indexes will retry when you next sync." };
    }
  }

  async function saved(userId, { root, previousRevision, entries }, acknowledge, { waitForProjection = false } = {}) {
    const load = lazyManifest(userId, root);
    const manifest = acknowledge ? { schemaVersion: 1, revision: root.revision, files: entries } : await load();
    const projection = waitForProjection ? await projectLatest(userId, root.revision, load) : await projectAfterSave(userId, root.revision, load);
    return { manifest, previousRevision, projection };
  }

  const provenance = storage ? createProvenanceStore({ storage, prefix, database, readFile }) : null;

  /**
   * Line authorship for the Markdown files a commit actually changed. The
   * browser's saves record it after responding where the platform allows;
   * a caller that reads authorship next (an MCP write) waits for it.
   */
  async function recordAuthorship(userId, changes, result, context = {}) {
    if (!provenance || result.root.revision === result.previousRevision) return {};
    const files = (Array.isArray(changes) ? changes : []).filter((change) => typeof change?.content === "string" && change.encoding !== "base64"
      && /\.md$/iu.test(change.path ?? "") && !/^(?:_conflicts|attachments|\.margin-chat)\//iu.test(change.path)
      && result.entries[change.path]?.changedAt === result.root.revision && !result.entries[change.path].deleted)
      .map((change) => ({ path: change.path, content: change.content, baseRevision: change.baseRevision ?? null,
        revision: result.entries[change.path].revision, vaultRevision: result.root.revision,
        parentVaultRevision: result.parents?.[change.path] ?? null }));
    if (!files.length) return {};
    const work = provenance.recordCommit(userId, files, context);
    if (!context.wait && backgroundProjection && continueAfterResponse(work, env)) return {};
    return work;
  }

  return {
    configured,
    storageKind: storage?.kind ?? null,
    /** Deletes every file, revision and index the account has in cloud storage. */
    async deleteVault(userId) {
      if (!configured) return;
      builtIndexes.delete(userId);
      await storage.removePrefix(`${prefix(userId)}/`);
    },
    readFile,
    readWorkspace,
    snapshot,
    async index(userId) {
      if (!configured) return { configured: false, revision: 0, entries: [] };
      const { revision, entries } = await index(userId, await migrateLegacy(userId));
      return { configured: true, revision, entries };
    },
    /** See `search` above. Resolves once every result has been emitted. */
    async search(userId, query, { limit = 20, signal, emit = () => undefined, related = null, found = false } = {}) {
      if (!configured) {
        emit({ type: "done", revision: 0 });
        return;
      }
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new HttpError(400, "Ask for between 1 and 100 search results.");
      await search(userId, query, { limit, signal, emit, related, found });
    },
    /** The current vault revision, without reading the file list. */
    async revision(userId) {
      return configured ? (await readRoot(userId)).root.revision : 0;
    },
    async status(userId, { quotaBytes } = {}) {
      if (!configured) return { configured: false, manifest: emptyManifest() };
      const manifest = await assemble(userId, await migrateLegacy(userId));
      return {
        configured: true, manifest, projection: await projectLatest(userId, manifest.revision, async () => manifest),
        usage: { bytes: liveBytes(manifest.files), quotaBytes: quotaLimit(quotaBytes) },
      };
    },
    /** What changed since a revision this device already synchronized. */
    async changes(userId, since) {
      if (!configured) return { configured: false, revision: 0, files: {} };
      if (!Number.isSafeInteger(since) || since < 0) throw new HttpError(400, "Ask for changes since a saved vault revision.");
      const root = await migrateLegacy(userId);
      return { configured: true, revision: root.revision, files: await changesSince(userId, root, since), projection: await projectLatest(userId, root.revision, lazyManifest(userId, root)) };
    },
    /** With `acknowledge`, the receipt lists only the changed paths instead of the whole vault. */
    /**
     * `authorship` says who made this save when it isn't the member in the app (an MCP agent, a system job).
     * `pasted` is the app's list of lines the member pasted from the clipboard, by document (see readPastedLines).
     */
    async commit(userId, changes, { acknowledge = false, quotaBytes, authorship, pasted } = {}) {
      // Preserve the server's legacy copy before considering a device's first edit.
      await migrateLegacy(userId);
      const result = await applyCommit(userId, changes, { quotaBytes });
      const context = authorship ?? (pasted ? { pasted: readPastedLines(pasted) } : undefined);
      const authored = await recordAuthorship(userId, changes, result, context);
      const receipt = await saved(userId, result, acknowledge, { waitForProjection: Boolean(authorship?.wait) });
      return authorship?.wait ? { ...receipt, authorship: authored } : receipt;
    },
    /** Line authorship: sidecars, heads and the one-time backfill. Null without cloud storage. */
    provenance,
    /**
     * The one-time backfill (§10) for one account: every document or note with no
     * authorship yet gets a genesis sidecar inferred from its wrappers. Idempotent;
     * writes no Markdown and changes no file's revision or dates.
     */
    async backfillAuthorship(userId, { onFile } = {}) {
      if (!provenance) return { documents: 0, created: 0, existing: 0, skipped: 0, lines: {} };
      const { root } = await readRoot(userId);
      const manifest = await assemble(userId, root);
      const totals = { documents: 0, created: 0, existing: 0, skipped: 0, failed: 0, lines: { human: 0, ai: 0, agent: 0, import: 0, system: 0, unknown: 0 } };
      const paths = Object.entries(manifest.files).filter(([path, entry]) => isIndexed(path, entry));
      await mapConcurrent(paths, async ([path, entry]) => {
        try {
          const content = (await readFile({ userId, path, revision: entry.revision })).bytes.toString("utf8");
          const outcome = await provenance.backfillFile(userId, { path, content, revision: entry.revision, vaultRevision: entry.changedAt ?? root.revision });
          if (outcome.status === "skipped") { totals.skipped += 1; return; }
          totals.documents += 1;
          if (outcome.status === "exists") { totals.existing += 1; return; }
          totals.created += 1;
          for (const type of Object.keys(totals.lines)) totals.lines[type] += outcome.summary[`${type}Lines`] ?? 0;
          onFile?.(path, outcome);
        } catch (error) {
          totals.failed += 1;
          console.error("Authorship backfill failed", path, error);
        }
      }, 6);
      return totals;
    },
    async commitBinary(userId, { path, baseRevision, bytes, contentType }, { acknowledge = false, quotaBytes } = {}) {
      if (bytes.length > MAX_VAULT_FILE_BYTES) throw new HttpError(413, tooLarge);
      await migrateLegacy(userId);
      return saved(userId, await applyCommit(userId, [{ path, baseRevision, content: Buffer.from(bytes).toString("base64"), encoding: "base64", contentType }], { trusted: true, quotaBytes }), acknowledge);
    },
    /** Where a browser sends a large file: straight to the store (`direct`), nowhere
     * because the store already holds that revision (`stored`), or through this
     * server (`server`, for development storage on disk). */
    async prepareUpload(userId, upload, { quotaBytes } = {}) {
      if (!storage) throw missingConfiguration();
      const { path, revision, size } = validUpload(upload);
      // Refuse before the browser sends hundreds of megabytes the commit would refuse anyway.
      const limit = quotaLimit(quotaBytes);
      if (limit !== null) {
        const { root } = await readRoot(userId);
        const known = root.schemaVersion === 2 && Object.values(root.shards).every((shard) => shard.bytes !== undefined);
        if (known && Number.isSafeInteger(root.bytes) && root.bytes + size > limit) throw new VaultFullError(root.bytes, limit);
      }
      if (!storage.direct) return { mode: "server" };
      const key = bodyKey(userId, path, revision);
      return await storage.direct.size(key) !== null ? { mode: "stored" } : { mode: "direct", pathname: storage.direct.pathname(key) };
    },
    /** Presigned upload parameters for the key `prepareUpload` named, and no other. */
    async uploadPayload(userId, { pathname, clientPayload }) {
      if (!storage?.direct) throw new HttpError(400, "This server stores vault files itself; upload them to /api/vault/file.");
      let upload;
      try { upload = JSON.parse(String(clientPayload)); } catch { throw new HttpError(400, "Describe the file being uploaded."); }
      const { path, revision, size } = validUpload(upload);
      const key = bodyKey(userId, path, revision);
      if (pathname !== storage.direct.pathname(key)) throw new HttpError(400, "That upload doesn't match the file it describes.");
      return storage.direct.uploadPayload(key, size);
    },
    /** Publishes a file the browser uploaded straight to the store, once its bytes match its revision. */
    async commitUploaded(userId, upload, { acknowledge = false, quotaBytes } = {}) {
      if (!storage?.direct) throw new HttpError(400, "This server stores vault files itself; upload them to /api/vault/file.");
      const { path, revision, size, contentType } = validUpload(upload);
      const baseRevision = upload.baseRevision ?? null;
      const key = bodyKey(userId, path, revision);
      const stored = await storage.direct.digest(key, Buffer.from(`base64\n${contentType}\n`));
      if (!stored) throw new HttpError(422, "The uploaded file hasn't arrived in cloud storage. Sync will upload it again.");
      if (stored.digest !== revision || stored.size !== size) {
        await storage.direct.remove(key).catch(() => undefined);
        throw new HttpError(422, "The uploaded file didn't arrive intact. Sync will upload it again.");
      }
      await migrateLegacy(userId);
      return saved(userId, await applyCommit(userId, [{ path, baseRevision, uploaded: { revision, size, contentType } }], { trusted: true, quotaBytes }), acknowledge);
    },
    /** A short-lived link the browser downloads one file revision from when it is
     * too large to pass through a function; null when the server can send it itself. */
    async readFileUrl({ userId, path, revision }) {
      if (!storage) throw missingConfiguration();
      validateVaultPath(path);
      if (!REVISION.test(revision ?? "")) throw new HttpError(400, "Invalid file revision.");
      if (!storage.direct) return null;
      const key = bodyKey(userId, path, revision);
      const size = await storage.direct.size(key);
      if (size === null) throw new HttpError(404, "Vault file revision not found.");
      return size > DIRECT_TRANSFER_BYTES ? storage.direct.downloadUrl(key) : null;
    },
    async rebuild(userId) {
      const manifest = await assemble(userId, await migrateLegacy(userId));
      return { manifest, projection: await projectLatest(userId, manifest.revision, async () => manifest, { force: true }) };
    },
    async persistAttachment({ userId, attachment, bytes, quotaBytes }) {
      const root = await migrateLegacy(userId);
      const { path, metadataPath } = attachmentPaths(attachment);
      const current = await entriesFor(userId, root, [path, metadataPath]);
      if (current[metadataPath]?.deleted) throw new VaultConflictError([metadataPath], { schemaVersion: 1, revision: root.revision, files: pick(current, [metadataPath]) });
      const { entries } = await applyCommit(userId, attachmentChanges(attachment, Buffer.from(bytes), current), { trusted: true, quotaBytes });
      return { path, revision: entries[path].revision };
    },
    async readAttachment({ userId, documentId }) {
      if (!/^[a-zA-Z0-9_-]{1,128}$/u.test(documentId)) throw new HttpError(400, "Invalid attachment identity.");
      const root = await migrateLegacy(userId);
      const path = `Attachments/${documentId}/metadata.json`;
      const entry = (await entriesFor(userId, root, [path]))[path];
      if (!entry || entry.deleted) throw new HttpError(404, "Document original not found.");
      const metadata = JSON.parse((await readFile({ userId, path, revision: entry.revision })).bytes.toString("utf8"));
      const original = typeof metadata.path === "string" ? (await entriesFor(userId, root, [metadata.path]))[metadata.path] : undefined;
      if (!original || original.deleted) throw new HttpError(404, "Document original not found.");
      return { ...metadata, bytes: (await readFile({ userId, path: metadata.path, revision: original.revision })).bytes };
    },
    async deleteAttachment({ userId, documentId }) {
      if (!/^[a-zA-Z0-9_-]{1,128}$/u.test(documentId)) throw new HttpError(400, "Invalid attachment identity.");
      const current = await assemble(userId, await migrateLegacy(userId));
      const changes = Object.entries(current.files)
        .filter(([path, entry]) => path.startsWith(`Attachments/${documentId}/`) && !entry.deleted)
        .map(([path, entry]) => ({ path, baseRevision: entry.revision, content: null }));
      const { root } = await applyCommit(userId, changes);
      const projection = await projectLatest(userId, root.revision, lazyManifest(userId, root));
      if (projection.status !== "ready") {
        throw new HttpError(503, "The cloud deletion is saved, but its search index is still pending. Retry deleting this document to finish removing its derived data.");
      }
      return changes.length > 0 || current.files[`Attachments/${documentId}/metadata.json`]?.deleted === true;
    },
  };
}
