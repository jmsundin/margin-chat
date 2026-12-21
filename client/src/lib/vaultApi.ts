import { apiFetch, apiServerUrl } from "./apiTransport";
import { ApiError } from "./apiError";
import { validVaultPath, VaultFileUploadError, type VaultCommitReceipt, type VaultEntry, type VaultFile, type VaultFoundDocument, type VaultIndex, type VaultIndexEntry, type VaultManifest, type VaultRelatedPassage, type VaultSearchEvent, type VaultSearchPassage, type VaultTransport, type VaultUploadProgress } from "./vaultTypes";
import { pastedLinesForSave } from "./pastedLines";
import type { CloudRelatedResult } from "./relatedDocuments";
import { bytesToBase64, defaultVaultContentType as defaultContentType, vaultFileBytes, vaultFileRevision } from "./vaultLocal";

/** Lines pasted from the clipboard recently, so the server credits them to "Pasted" (see pastedLines). */
const pastedForSave = async () => { const pasted = await pastedLinesForSave().catch(() => null); return pasted ? { pasted } : {}; };

const revisionPattern = /^[a-f0-9]{64}$/u;
/** Files above this go straight between the browser and cloud storage: a
 * function on Vercel can't take or return a body over 4.5 MB. */
const DIRECT_TRANSFER_BYTES = 3 * 1024 * 1024;
/** Above this the upload goes in parts, each retried on its own. */
const MULTIPART_BYTES = 64 * 1024 * 1024;
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

function readManifest(value: unknown): VaultManifest {
  if (!isRecord(value) || value.schemaVersion !== 1 || !Number.isSafeInteger(value.revision)
    || (value.revision as number) < 0 || !isRecord(value.files)) {
    throw new Error("The server returned an invalid vault manifest.");
  }
  const files: Record<string, VaultEntry> = {};
  for (const [path, entry] of Object.entries(value.files)) {
    if (!validVaultPath(path) || !isRecord(entry) || typeof entry.revision !== "string" || !revisionPattern.test(entry.revision)
      || typeof entry.deleted !== "boolean" || (entry.encoding !== undefined && entry.encoding !== "utf8" && entry.encoding !== "base64")
      || (entry.contentType !== undefined && (typeof entry.contentType !== "string" || entry.contentType.length > 160
        || !/^[\w.+-]+\/[\w.+-]+(?:; ?charset=[\w-]+)?$/iu.test(entry.contentType)))) {
      throw new Error("The server returned an invalid vault manifest.");
    }
    files[path] = { revision: entry.revision, deleted: entry.deleted,
      ...(entry.encoding === "base64" ? { encoding: "base64" as const } : {}),
      ...(typeof entry.contentType === "string" ? { contentType: entry.contentType } : {}),
      ...(Number.isSafeInteger(entry.size) && (entry.size as number) >= 0 ? { size: entry.size as number } : {}),
    };
  }
  return { schemaVersion: 1, revision: value.revision as number, files };
}

const optionalString = (value: unknown) => typeof value === "string" && value.length <= 2048 ? value : undefined;

function readIndexEntry(entry: unknown): VaultIndexEntry | null {
  // A malformed row only hides that file from the index; it never blocks opening the vault.
  if (!isRecord(entry) || typeof entry.path !== "string" || !validVaultPath(entry.path) || typeof entry.id !== "string"
    || typeof entry.revision !== "string" || !revisionPattern.test(entry.revision)) return null;
  const parentPath = optionalString(entry.parentPath);
  const linkedPaths = Array.isArray(entry.linkedPaths) ? entry.linkedPaths.filter((path): path is string => typeof path === "string" && validVaultPath(path)) : [];
  return { path: entry.path, id: entry.id, revision: entry.revision,
    type: entry.type === "note" ? "note" : "conversation", kind: entry.kind === "chat" ? "chat" : "note",
    title: optionalString(entry.title)?.slice(0, 300) || entry.path.split("/").pop()!.replace(/\.md$/iu, ""),
    ...(optionalString(entry.created) ? { created: optionalString(entry.created) } : {}),
    ...(optionalString(entry.updated) ? { updated: optionalString(entry.updated) } : {}),
    ...(parentPath && validVaultPath(parentPath) ? { parentPath } : {}),
    ...(linkedPaths.length ? { linkedPaths } : {}),
  };
}

function readIndex(value: unknown): VaultIndex {
  if (!isRecord(value) || !Number.isSafeInteger(value.revision) || !Array.isArray(value.entries)) {
    throw new Error("The server returned an invalid vault index.");
  }
  return { revision: value.revision as number, entries: value.entries.flatMap((entry) => readIndexEntry(entry) ?? []) };
}

const offset = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : null;
const passageSources = { documents: "document", messages: "message", notes: "note" } as const;

function readPassage(value: unknown): VaultSearchPassage | null {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.title !== "string" || typeof value.snippet !== "string"
    || !Object.values(passageSources).includes(value.source as never) || !isRecord(value.match) || !isRecord(value.position)) return null;
  const match = { start: offset(value.match.start), end: offset(value.match.end) };
  const position = { start: offset(value.position.start), end: offset(value.position.end) };
  if (match.start === null || match.end === null || position.start === null || position.end === null) return null;
  const where = value.position;
  const located = Object.fromEntries((["blockId", "messageId", "noteId"] as const)
    .flatMap((key) => typeof where[key] === "string" ? [[key, where[key]]] : []));
  return { id: value.id, title: value.title.slice(0, 300), source: value.source as VaultSearchPassage["source"],
    snippet: value.snippet.slice(0, 1000), match: match as VaultSearchPassage["match"],
    position: { ...located, start: position.start, end: position.end },
    ...(typeof value.path === "string" && validVaultPath(value.path) ? { path: value.path } : {}),
    ...(optionalString(value.updated) ? { updated: optionalString(value.updated) } : {}),
  };
}

const RELATED_KINDS = ["document", "note", "chat", "file"] as const;
const RELATED_SOURCES = ["conversation", "attachment", "vault-file"] as const;
const RELATED_MATCHES = ["both", "keyword", "meaning"] as const;
const FIND_VERDICTS = ["found", "several", "answer", "unclear", "none"] as const;
const oneOf = <T extends string>(options: readonly T[], value: unknown): value is T => options.includes(value as T);
const nullableString = (value: unknown) => typeof value === "string" ? value : null;

function readRelatedPassage(value: unknown): VaultRelatedPassage | null {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.title !== "string" || typeof value.snippet !== "string"
    || !oneOf(RELATED_SOURCES, value.sourceKind) || !oneOf(RELATED_KINDS, value.kind) || !oneOf(RELATED_MATCHES, value.matched)) return null;
  return {
    id: value.id, sourceKind: value.sourceKind, kind: value.kind, title: value.title.slice(0, 300),
    heading: nullableString(value.heading)?.slice(0, 300) ?? null, snippet: value.snippet.slice(0, 1000),
    blockId: nullableString(value.blockId), pageNumber: Number.isSafeInteger(value.pageNumber) ? value.pageNumber as number : null,
    passageIndex: offset(value.passageIndex) ?? 0, updatedAt: nullableString(value.updatedAt), matched: value.matched,
    ...(typeof value.attachedTo === "string" ? { attachedTo: value.attachedTo } : {}),
    ...(typeof value.path === "string" && validVaultPath(value.path) ? { path: value.path } : {}),
  };
}

function readFoundDocument(value: unknown): VaultFoundDocument | null {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.title !== "string") return null;
  const passage = value.passage === undefined ? null : readRelatedPassage(value.passage);
  return {
    id: value.id, title: value.title.slice(0, 300), why: typeof value.why === "string" ? value.why.slice(0, 200) : "",
    ...(typeof value.path === "string" && validVaultPath(value.path) ? { path: value.path } : {}),
    ...(optionalString(value.updatedAt) ? { updatedAt: optionalString(value.updatedAt) } : {}),
    ...(value.hiddenFromAI === true ? { hiddenFromAI: true } : {}),
    ...(passage ? { passage } : {}),
  };
}

const text = (value: unknown, maximum = 2000) => typeof value === "string" ? value.slice(0, maximum) : "";
const relatedSide = (value: unknown) => isRecord(value) ? { snippet: text(value.snippet, 400), heading: typeof value.heading === "string" ? value.heading : null,
  blockId: typeof value.blockId === "string" ? value.blockId : null, pageNumber: Number.isSafeInteger(value.pageNumber) ? value.pageNumber as number : null } : undefined;

/** The server's related documents, leaving out anything malformed. */
export function readRelated(value: unknown): CloudRelatedResult {
  if (!isRecord(value) || !Array.isArray(value.results)) return { results: [], indexed: false };
  const results = value.results.flatMap((entry) => {
    if (!isRecord(entry) || typeof entry.id !== "string" || !entry.id || !Number.isFinite(entry.similarity)) return [];
    return [{ id: entry.id, title: text(entry.title, 300), similarity: entry.similarity as number,
      sourceKind: typeof entry.sourceKind === "string" ? entry.sourceKind : "conversation", kind: typeof entry.kind === "string" ? entry.kind : undefined,
      updatedAt: typeof entry.updatedAt === "string" ? entry.updatedAt : null, mine: relatedSide(entry.mine), theirs: relatedSide(entry.theirs) }];
  });
  return { results, indexed: value.indexed === true, ...(typeof value.warning === "string" ? { warning: value.warning } : {}) };
}

function readSearchEvent(value: unknown): VaultSearchEvent | null {
  if (isRecord(value) && value.type === "found" && oneOf(FIND_VERDICTS, value.verdict) && Array.isArray(value.documents)) {
    return { type: "found", verdict: value.verdict, question: value.question === true,
      documents: value.documents.flatMap((found) => readFoundDocument(found) ?? []).slice(0, 5) };
  }
  if (!isRecord(value) || !Array.isArray(value.results) && value.type !== "done" && value.type !== "error") return null;
  if (value.type === "related") {
    return { type: "related", results: (value.results as unknown[]).flatMap((passage) => readRelatedPassage(passage) ?? []),
      ...(typeof value.warning === "string" ? { warning: value.warning.slice(0, 300) } : {}) };
  }
  if (value.type === "documents") return { type: "documents", results: (value.results as unknown[]).flatMap((entry) => readIndexEntry(entry) ?? []) };
  if (value.type === "passages" && typeof value.source === "string" && Object.hasOwn(passageSources, value.source)) {
    return { type: "passages", source: value.source as keyof typeof passageSources,
      results: (value.results as unknown[]).flatMap((passage) => readPassage(passage) ?? []),
      ...(typeof value.error === "string" ? { error: value.error.slice(0, 300) } : {}) };
  }
  if (value.type === "done" && Number.isSafeInteger(value.revision)) {
    return { type: "done", revision: value.revision as number,
      ...(Number.isSafeInteger(value.indexedRevision) || value.indexedRevision === null ? { indexedRevision: value.indexedRevision as number | null } : {}) };
  }
  if (value.type === "error") return { type: "error", error: typeof value.error === "string" ? value.error.slice(0, 300) : "Search stopped before it finished." };
  return null;
}

const isNdjson = (response: Response) => (response.headers.get("content-type") ?? "").includes("application/x-ndjson") && !!response.body;

/** Each JSON line of a streamed response, as it arrives. */
async function* ndjsonLines(response: Response): AsyncGenerator<unknown> {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line) yield JSON.parse(line);
        newline = buffer.indexOf("\n");
      }
    }
    if (buffer.trim()) yield JSON.parse(buffer);
  } finally {
    reader.releaseLock();
  }
}

/** How long an ordinary vault request may take. The server may work for up to 300 s, so a slow day (a cold
 * database, a large commit) must not be cut off every time and leave sync retrying forever. */
export const VAULT_REQUEST_TIMEOUT_MS = 90_000;

/** What sync was doing when a request went out, in words for the notice. */
export function vaultRequestStep(path: string, method = "GET") {
  const route = path.replace(/^https?:\/\/[^/]+/u, "").split("?")[0];
  if (route === "/api/vault/commit" || route.startsWith("/api/vault/upload") || (route === "/api/vault/file" && method !== "GET")) return "uploading your changes";
  if (route === "/api/vault/file") return "downloading a file";
  if (route === "/api/vault/index") return "loading the list of your documents";
  if (route === "/api/vault" || route === "/api/vault/changes") return "checking the cloud for changes";
  return "talking to the server";
}

type UnreachableKind = "offline" | "network" | "timeout";

export function vaultUnreachableMessage(kind: UnreachableKind, step: string) {
  if (kind === "offline") return "You're offline. Your edits are saved on this device and sync again when you reconnect.";
  if (kind === "timeout") return `Cloud sync is waiting on the server: it didn't answer in time while ${step}. Your edits are saved on this device; sync tries again every 15 seconds.`;
  return `Cloud sync couldn't reach the Margin Chat server while ${step}. Your edits are saved on this device; sync tries again every 15 seconds.`;
}

/** A vault request that never got an answer: the device is offline, the server couldn't be reached, or it was too slow. */
export class VaultUnreachableError extends Error {
  readonly kind: UnreachableKind;
  readonly step: string;
  constructor(kind: UnreachableKind, step: string, cause?: unknown) {
    super(vaultUnreachableMessage(kind, step), { cause });
    this.name = "VaultUnreachableError";
    this.kind = kind;
    this.step = step;
  }
}

/** Whether an error means a request got no answer at all (as opposed to an answer saying no). */
export function unreachableKind(error: unknown): UnreachableKind | null {
  if (error instanceof VaultUnreachableError) return error.kind;
  if (!(error instanceof Error)) return null;
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  if (error.name === "TimeoutError") return offline ? "offline" : "timeout";
  if (error.name === "AbortError" || /failed to fetch|load failed|networkerror|network request failed/i.test(error.message)) return offline ? "offline" : "network";
  return null;
}

async function request(path: string, init?: RequestInit) {
  let response: Response;
  try {
    response = await apiFetch(path, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(VAULT_REQUEST_TIMEOUT_MS), ...init });
  } catch (error) {
    // A search the person cancelled is not a sync problem.
    const cancelled = error instanceof Error && error.name === "AbortError";
    // fetch itself rejects with a TypeError only when no answer came back (Chrome "Failed to fetch", Node "fetch failed").
    const kind = cancelled ? null : error instanceof TypeError
      ? (typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "network") : unreachableKind(error);
    if (kind) throw new VaultUnreachableError(kind, vaultRequestStep(path, init?.method), error);
    throw error;
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new ApiError(response.status, payload?.error ?? "Unable to synchronize the vault.");
  }
  return response;
}

/** When the cloud first received each file, by path, from a manifest or a list of changes. */
export function readVaultFileAddedDates(files: unknown): Record<string, string> {
  const dates: Record<string, string> = {};
  if (!isRecord(files)) return dates;
  for (const [path, entry] of Object.entries(files)) {
    if (!isRecord(entry) || entry.deleted !== false || typeof entry.addedAt !== "string" || entry.addedAt.length > 40) continue;
    if (validVaultPath(path) && Number.isFinite(Date.parse(entry.addedAt))) dates[path] = entry.addedAt;
  }
  return dates;
}

export function createVaultTransport(userId?: string, onProjectionStatus?: (status: "pending" | "ready") => void,
  onUploadProgress?: (progress: VaultUploadProgress) => void, onFileDates?: (dates: Record<string, string>) => void): VaultTransport {
  const reportFileDates = (files: unknown) => {
    if (!onFileDates) return;
    const dates = readVaultFileAddedDates(files);
    if (Object.keys(dates).length) onFileDates(dates);
  };
  const accountRequest = (path: string, init?: RequestInit) => request(path, {
    ...init,
    headers: { ...Object.fromEntries(new Headers(init?.headers)), ...(userId ? { "X-Margin-Vault-User": userId } : {}) },
  });
  /** Sends a large file straight to cloud storage, then has the server check it
   * and publish it. Null when this server stores files itself (development). */
  async function uploadDirect(path: string, baseRevision: string | null, bytes: Uint8Array, contentType: string) {
    const upload = { path, revision: await vaultFileRevision(bytes, "base64", contentType), size: bytes.length, contentType };
    const headers = { "Content-Type": "application/json", "X-Margin-Vault-Write": "1" };
    const plan = await (await accountRequest("/api/vault/upload", { method: "POST", headers, body: JSON.stringify(upload) })).json();
    if (plan?.mode === "server") return null;
    if (plan?.mode === "direct" && typeof plan.pathname === "string") {
      const { uploadPresigned } = await import("@vercel/blob/client");
      onUploadProgress?.({ path, loaded: 0, total: bytes.length });
      // The SDK can report progress once more after the upload settles; that late report
      // would land after the "done" (null) update and leave the progress showing.
      let settled = false;
      try {
        await uploadPresigned(plan.pathname, new Blob([new Uint8Array(bytes)], { type: contentType }), {
          access: "private", contentType, multipart: bytes.length > MULTIPART_BYTES,
          onUploadProgress: ({ loaded }) => {
            if (!settled) onUploadProgress?.({ path, loaded: Math.min(loaded, bytes.length), total: bytes.length });
          },
          handleUploadUrl: `${apiServerUrl()}/api/vault/upload`,
          clientPayload: JSON.stringify(upload),
          headers: { "X-Margin-Vault-Write": "1", ...(userId ? { "X-Margin-Vault-User": userId } : {}) },
        });
      } finally {
        settled = true;
      }
    } else if (plan?.mode !== "stored") {
      throw new Error("The server returned an invalid upload plan.");
    }
    // The server reads the whole file back to check it, so a large one takes a while.
    return (await accountRequest("/api/vault/upload/commit?acknowledge=changes", {
      method: "POST", headers, body: JSON.stringify({ ...upload, baseRevision }), signal: AbortSignal.timeout(300_000),
    })).json();
  }
  const reportProjection = (projection: unknown) => {
    if (isRecord(projection) && (projection.status === "pending" || projection.status === "ready")) onProjectionStatus?.(projection.status);
  };
  return {
    async manifest(): Promise<VaultManifest> {
      const payload = await (await accountRequest("/api/vault")).json();
      if (payload?.configured === false) throw new Error("Cloud vault storage has not been configured. Your files are saved on this device.");
      const manifest = readManifest(payload?.manifest);
      reportFileDates(payload?.manifest?.files);
      reportProjection(payload?.projection);
      return manifest;
    },
    async changes(since: number): Promise<VaultManifest> {
      const payload = await (await accountRequest(`/api/vault/changes?${new URLSearchParams({ since: String(since) })}`)).json();
      if (payload?.configured === false) throw new Error("Cloud vault storage has not been configured. Your files are saved on this device.");
      const changes = readManifest({ schemaVersion: 1, revision: payload?.revision, files: payload?.files });
      reportFileDates(payload?.files);
      reportProjection(payload?.projection);
      return changes;
    },
    async index(onProgress?: (index: VaultIndex) => void): Promise<VaultIndex> {
      // A large index streams for longer than an ordinary request may take.
      const response = await accountRequest("/api/vault/index", { headers: { Accept: "application/x-ndjson" }, signal: AbortSignal.timeout(300_000) });
      if (!isNdjson(response)) {
        const payload = await response.json();
        if (payload?.configured === false) throw new Error("Cloud vault storage has not been configured. Your files are saved on this device.");
        return readIndex(payload);
      }
      let revision: number | null = null;
      let count = 0;
      let received = 0;
      const entries: VaultIndexEntry[] = [];
      let reported = 50;
      for await (const line of ndjsonLines(response)) {
        if (revision === null) {
          if (!isRecord(line) || line.type !== "index") throw new Error("The server returned an invalid vault index.");
          if (line.configured === false) throw new Error("Cloud vault storage has not been configured. Your files are saved on this device.");
          if (!Number.isSafeInteger(line.revision) || !Number.isSafeInteger(line.count)) throw new Error("The server returned an invalid vault index.");
          revision = line.revision as number;
          count = line.count as number;
          continue;
        }
        received += 1;
        const entry = readIndexEntry(line);
        if (entry) entries.push(entry);
        // Report at doubling sizes so the copies stay proportional to the index.
        if (onProgress && entries.length >= reported) {
          reported *= 2;
          onProgress({ revision, entries: [...entries] });
        }
      }
      if (revision === null) throw new Error("The server returned an invalid vault index.");
      // A connection cut between lines must not pass for the whole vault.
      if (received !== count) throw new Error("The vault index arrived incomplete. Sync will retry.");
      return { revision, entries };
    },
    async search(query, { limit = 20, signal } = {}, onEvent) {
      const response = await accountRequest(`/api/vault/search?${new URLSearchParams({ q: query, limit: String(limit), found: "1" })}`, {
        headers: { Accept: "application/x-ndjson" },
        signal: signal && typeof AbortSignal.any === "function" ? AbortSignal.any([signal, AbortSignal.timeout(60_000)]) : signal ?? AbortSignal.timeout(60_000),
      });
      if (!isNdjson(response)) throw new Error("This server cannot search the vault yet.");
      for await (const line of ndjsonLines(response)) {
        if (signal?.aborted) return;
        const event = readSearchEvent(line);
        if (event) onEvent(event);
      }
    },
    async related(documentId, { limit = 12, signal, title, texts } = {}) {
      // With the document's paragraphs as they read now, the server compares those (POST); else its indexed passages.
      const response = await accountRequest(texts?.length ? "/api/vault/related" : `/api/vault/related?${new URLSearchParams({ id: documentId, limit: String(limit) })}`, {
        ...(texts?.length ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: documentId, limit, title: title ?? "", texts }) } : {}),
        signal: signal && typeof AbortSignal.any === "function" ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : signal ?? AbortSignal.timeout(30_000),
      });
      return readRelated(await response.json());
    },
    async read(path: string, entry: VaultEntry): Promise<VaultFile> {
      // A large file's answer is a short-lived link to download it from storage instead of its bytes.
      const binary = entry.encoding === "base64";
      let response = await accountRequest(`/api/vault/file?${new URLSearchParams({ path, revision: entry.revision, ...(binary ? { direct: "1" } : {}) })}`);
      if (binary && response.headers.get("X-Margin-Vault-Download") === "direct") {
        const { url } = await response.json();
        if (typeof url !== "string" || !/^https:\/\//u.test(url)) throw new Error("The server returned an invalid download link.");
        response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30 * 60_000) });
        if (!response.ok) throw new ApiError(response.status, "A large vault file couldn't be downloaded from cloud storage. Sync will retry.");
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (await vaultFileRevision(bytes, entry.encoding === "base64" ? "base64" : undefined, entry.contentType ?? defaultContentType(path)) !== entry.revision) {
        throw new Error("A downloaded vault file does not match its saved revision. Your local files are preserved; retry cloud sync.");
      }
      return { content: entry.encoding === "base64"
        ? bytesToBase64(bytes) : new TextDecoder("utf-8", { fatal: true }).decode(bytes),
        ...(entry.encoding === "base64" ? { encoding: "base64" as const } : {}),
        ...(entry.contentType ? { contentType: entry.contentType } : {}),
      };
    },
    async commit(changes): Promise<VaultCommitReceipt> {
      let manifest: VaultManifest;
      let projection: unknown;
      let previousRevision: unknown;
      if (changes.length === 1 && changes[0].encoding === "base64" && changes[0].content !== null) {
        const change = changes[0];
        const bytes = vaultFileBytes({ content: change.content!, encoding: "base64" });
        const large = bytes.length > DIRECT_TRANSFER_BYTES;
        let payload;
        try {
          payload = (large ? await uploadDirect(change.path, change.baseRevision, bytes, change.contentType ?? "application/octet-stream") : null)
            ?? await (await accountRequest(`/api/vault/file?${new URLSearchParams({ path: change.path, baseRevision: change.baseRevision ?? "", acknowledge: "changes" })}`, {
              method: "PUT", headers: { "Content-Type": change.contentType ?? "application/octet-stream", "X-Margin-Vault-Write": "1" },
              body: new Uint8Array(bytes).buffer, signal: AbortSignal.timeout(large ? 30 * 60_000 : VAULT_REQUEST_TIMEOUT_MS),
            })).json();
        } catch (error) {
          // A conflict is sync's to resolve. Any other failure of a large file is named, so the person
          // knows which file is stuck, and sync can go on with the rest of the vault.
          const conflict = isRecord(error) && error.statusCode === 409;
          if (!large || conflict) throw error;
          throw new VaultFileUploadError(change.path, bytes.length, error);
        } finally {
          if (large) onUploadProgress?.(null);
        }
        manifest = readManifest(payload?.manifest);
        projection = payload?.projection;
        previousRevision = payload?.previousRevision;
      } else {
        const payload = await (await accountRequest("/api/vault/commit?acknowledge=changes", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ changes, ...await pastedForSave() }),
        })).json();
        manifest = readManifest(payload?.manifest);
        projection = payload?.projection;
        previousRevision = payload?.previousRevision;
      }
      for (const change of changes) {
        const entry = manifest.files[change.path];
        if (!entry || entry.deleted !== (change.content === null)) throw new Error("The server did not acknowledge a saved file.");
        if (change.content === null) continue;
        const contentType = change.contentType ?? (changes.length === 1 && change.encoding === "base64"
          ? "application/octet-stream" : defaultContentType(change.path));
        const revision = await vaultFileRevision(vaultFileBytes({ content: change.content, encoding: change.encoding }), change.encoding, contentType);
        if (entry.revision !== revision) throw new Error("The server did not acknowledge the uploaded file contents. Your edits remain saved locally; retry cloud sync.");
      }
      reportProjection(projection);
      return Number.isSafeInteger(previousRevision) && (previousRevision as number) >= 0 && (previousRevision as number) <= manifest.revision
        ? { ...manifest, previousRevision: previousRevision as number } : manifest;
    },
  };
}
