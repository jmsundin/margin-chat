import type { CloudRelatedResult, RelatedCloudOptions } from "./relatedDocuments";
import type { MarkdownWorkspaceManifest } from "./workspaceMarkdown";

export interface VaultFile {
  content: string;
  encoding?: "base64";
  contentType?: string;
}

export interface VaultEntry {
  revision: string;
  deleted: boolean;
  encoding?: "base64";
  contentType?: string;
  /** The file's size in bytes, when the cloud says. */
  size?: number;
}

/** The document identity travels with a deferred file so settings that refer
 * to it are kept while it is not on this device. A requested entry downloads
 * on the next sync. */
export type VaultDeferredEntry = VaultEntry & { id?: string; requested?: boolean };

export interface VaultManifest {
  schemaVersion: 1;
  revision: number;
  files: Record<string, VaultEntry>;
}

/** A commit receipt lists the saved entries and the cloud revision the commit
 * was built on, when the server reports it. */
export type VaultCommitReceipt = VaultManifest & { previousRevision?: number };

export interface VaultConflict {
  id: string;
  path: string;
  local: VaultFile | null;
  remote: VaultFile | null;
  createdAt: string;
  sourcePath?: string;
  /** Automatic recovery records retain the actual ancestor and selected result. */
  base?: VaultFile | null;
  result?: VaultFile | null;
  automatic?: boolean;
}

export interface VaultSnapshot {
  schemaVersion: 1;
  files: Record<string, VaultFile>;
  base: Record<string, { revision: string; file: VaultFile | null }>;
  conflicts: VaultConflict[];
  /** Dismissing an alternative is local UI state; its portable recovery files remain. */
  dismissedRecoveryIds?: string[];
  remoteRevision: number;
  /** Every cloud change up to this revision is reflected in `base` or
   * `deferred`, so the next sync asks only for later changes. */
  pulledRevision?: number;
  /** Cloud files this device has not downloaded yet. A new device opens its most
   * recent documents first; the rest arrive when opened. Absent means complete. */
  deferred?: Record<string, VaultDeferredEntry>;
  /** Device-only observations, keyed by the identity of the selected directory handle. */
  directoryBaselines?: Record<string, {
    files: Record<string, VaultFile>;
    manifest: MarkdownWorkspaceManifest;
    /** For files in `files`, the size and date on disk when those bytes were read, so an unchanged file isn't read again. */
    stats?: DirectoryStats;
  }>;
}

/** A file's size and modification time (milliseconds) on disk when its bytes were read. */
export type DirectoryFileStat = [size: number, lastModified: number];
export type DirectoryStats = Record<string, DirectoryFileStat>;

export interface VaultChange {
  path: string;
  baseRevision: string | null;
  content: string | null;
  encoding?: "base64";
  contentType?: string;
}

export interface VaultStore {
  read(): Promise<VaultSnapshot | null>;
  write(snapshot: VaultSnapshot): Promise<void>;
  lock<T>(operation: () => Promise<T>): Promise<T>;
}

export interface VaultIndexEntry {
  path: string;
  id: string;
  type: "conversation" | "note";
  kind: "chat" | "note";
  title: string;
  revision: string;
  created?: string;
  updated?: string;
  parentPath?: string;
  linkedPaths?: string[];
}

export interface VaultIndex {
  revision: number;
  entries: VaultIndexEntry[];
}

/** A matching passage inside a document, message or note, located for opening. */
export interface VaultSearchPassage {
  /** The document (conversation) it belongs to. */
  id: string;
  /** Its vault path, when the index lists it. */
  path?: string;
  title: string;
  source: "document" | "message" | "note";
  snippet: string;
  /** The matched text's range within `snippet`. */
  match: { start: number; end: number };
  /** Where the match is: the block, message or note, and its range in that text. */
  position: { blockId?: string; messageId?: string; noteId?: string; start: number; end: number };
  updated?: string;
}

/** A passage from the vault's search index, found by keyword, by meaning, or both. */
export interface VaultRelatedPassage {
  /** The document, note or chat; for an uploaded file, the file's own ID; for a vault PDF, its document's ID. */
  id: string;
  sourceKind: "conversation" | "attachment" | "vault-file";
  kind: "document" | "note" | "chat" | "file";
  title: string;
  /** The headings it sits under, or the page of a file. */
  heading: string | null;
  snippet: string;
  blockId: string | null;
  pageNumber: number | null;
  passageIndex: number;
  updatedAt: string | null;
  matched: "both" | "keyword" | "meaning";
  /** For a file, the chat or document it is attached to. */
  attachedTo?: string;
  /** The vault path of the document to open, when the index lists it. */
  path?: string;
}

/** A document the search seems to be about ("Found it"), with the passage that matched best. */
export interface VaultFoundDocument {
  id: string;
  title: string;
  /** One line on why it was picked, such as "Same words and meaning in 3 sections". */
  why: string;
  path?: string;
  updatedAt?: string;
  /** Found by its title only; never read by AI. */
  hiddenFromAI?: boolean;
  passage?: VaultRelatedPassage;
}

/** found: one document covers it; several: a few share it; answer: the search is a question; unclear / none: no card. */
export type VaultFindVerdict = "found" | "several" | "answer" | "unclear" | "none";

/** One step of a streamed search: titles first, then passages from each source. */
export type VaultSearchEvent =
  | { type: "documents"; results: VaultIndexEntry[] }
  | { type: "passages"; source: "documents" | "messages" | "notes"; results: VaultSearchPassage[]; error?: string }
  /** The search index's best matches by keyword and meaning, best first. */
  | { type: "related"; results: VaultRelatedPassage[]; warning?: string }
  /** Which documents the search is about, ranked whole; sent after "related". */
  | { type: "found"; verdict: VaultFindVerdict; question: boolean; documents: VaultFoundDocument[] }
  | { type: "done"; revision: number; indexedRevision?: number | null }
  | { type: "error"; error: string };

export interface VaultDownloadProgress {
  done: number;
  total: number;
}

export interface VaultTransport {
  manifest(): Promise<VaultManifest>;
  /** The entries that changed after `since`, with the current revision. */
  changes?(since: number): Promise<VaultManifest>;
  /** The index, newest first; `onProgress` sees it grow while it downloads. */
  index?(onProgress?: (index: VaultIndex) => void): Promise<VaultIndex>;
  /** Streams search results to `onEvent` as the server finds them. */
  search?(query: string, options: { limit?: number; signal?: AbortSignal }, onEvent: (event: VaultSearchEvent) => void): Promise<void>;
  /** Documents close in meaning to one document, with the passages that matched (server/vault/relatedDocuments.mjs). */
  related?(documentId: string, options?: RelatedCloudOptions): Promise<CloudRelatedResult>;
  read(path: string, entry: VaultEntry): Promise<VaultFile>;
  commit(changes: VaultChange[]): Promise<VaultCommitReceipt>;
}

export function emptyVault(): VaultSnapshot {
  return { schemaVersion: 1, files: {}, base: {}, conflicts: [], remoteRevision: 0 };
}

export function validVaultPath(path: string): boolean {
  return path.length > 0 && path.length <= 512 && !/[\\\u0000-\u001f\u007f\ud800-\udfff]/u.test(path)
    && !path.startsWith("/") && path.split("/").every((part) => part && part !== "." && part !== "..")
    && !path.split("/").some((part) => ["__proto__", "constructor", "prototype"].includes(part));
}

/** Folder stats as stored on this device; anything malformed is left out, so that file is read again. */
export function validDirectoryStats(input: unknown): DirectoryStats | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const stats: DirectoryStats = {};
  for (const [path, stat] of Object.entries(input)) {
    if (validVaultPath(path) && Array.isArray(stat) && stat.length === 2
      && stat.every((value) => Number.isSafeInteger(value) && value >= 0) && stat[1] > 0) stats[path] = [stat[0], stat[1]];
  }
  return stats;
}

export function sameVaultFile(a: VaultFile | null | undefined, b: VaultFile | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.content === b.content && a.encoding === b.encoding;
}

/**
 * One large file that couldn't reach the cloud. Sync sets it aside for this pass so the rest of the
 * vault still uploads, then reports it by name. The file stays saved on this device.
 */
export class VaultFileUploadError extends Error {
  readonly path: string;
  readonly size: number;
  readonly statusCode?: number;
  constructor(path: string, size: number, cause: unknown) {
    const name = path.split("/").pop() || path;
    const megabytes = Math.max(1, Math.round(size / 1024 / 1024));
    const reason = cause instanceof Error && cause.message ? cause.message.replace(/^Vercel Blob:\s*/iu, "").replace(/\.?\s*$/u, ".") : "The upload was interrupted.";
    super(`"${name}" (${megabytes} MB) couldn't upload to your cloud vault. ${reason} It's still saved on this device, and sync will try it again.`, { cause });
    this.name = "VaultFileUploadError";
    this.path = path;
    this.size = size;
    const status = cause && typeof cause === "object" && "statusCode" in cause ? (cause as { statusCode: unknown }).statusCode : undefined;
    if (typeof status === "number") this.statusCode = status;
  }
}

/** How far a large file's upload has got; null once it is done or has failed. */
export type VaultUploadProgress = { path: string; loaded: number; total: number } | null;

/** Several large files that couldn't reach the cloud in one pass. */
export class VaultFileUploadsError extends Error {
  readonly failures: VaultFileUploadError[];
  constructor(failures: VaultFileUploadError[]) {
    const names = failures.map((failure) => `"${failure.path.split("/").pop() || failure.path}"`);
    const listed = names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ");
    super(`${failures.length} large files couldn't upload to your cloud vault: ${listed}. They're still saved on this device, and sync will try them again.`);
    this.name = "VaultFileUploadsError";
    this.failures = failures;
  }
}
