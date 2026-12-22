import type { AppState, Conversation, VaultFileReference } from "../types";
import { MAX_VAULT_MEDIA_BYTES, mediaContentType } from "./documentMedia";
import { isVaultFileDocumentPath, vaultFileDocumentId, vaultFileKind, vaultFileTitle } from "@margin-chat/workspace-contracts";

// Shared with the server, which indexes the PDFs' and pages' text under the same document IDs.
export { isVaultFileDocumentPath, vaultFileDocumentId, vaultFileKind, vaultFileTitle };

/**
 * PDFs, images and HTML pages in the vault open as documents, like Obsidian shows them.
 * The file itself is never changed. Until someone writes a note, asks AI or
 * links it, its document exists only on screen; the first change saves a
 * Markdown companion (`Paper.pdf.md`) that holds the notes and conversation.
 */

const PDF = /\.pdf$/iu;
const HTML = /\.html?$/iu;

export type VaultFileKind = VaultFileReference["kind"];

/** A file the vault holds, or one only this device's folder holds. */
export interface VaultFileListing {
  path: string;
  size?: number;
  modifiedAt?: string;
  /** Too large to sync, so only the connected folder on this device has it. */
  localOnly?: boolean;
}

const addedKey = (userId: string) => `margin-chat:vault-file-added:${userId}`;

/**
 * When each PDF and image was added on this device, by path. The cloud vault
 * keeps no file dates, and an untouched file's document is never saved, so
 * without this an upload would be dated 1970 and listed as the oldest document.
 */
export function loadAddedVaultFileDates(userId: string): Record<string, string> {
  try {
    const stored = JSON.parse(localStorage.getItem(addedKey(userId)) ?? "{}");
    return Object.fromEntries(Object.entries(stored && typeof stored === "object" ? stored : {})
      .filter((entry): entry is [string, string] => typeof entry[1] === "string" && Number.isFinite(Date.parse(entry[1]))));
  } catch {
    return {};
  }
}

export function recordAddedVaultFileDates(userId: string, dates: Record<string, string>) {
  const added = Object.entries(dates).filter(([path]) => isVaultFileDocumentPath(path));
  if (!added.length) return;
  try {
    localStorage.setItem(addedKey(userId), JSON.stringify({ ...loadAddedVaultFileDates(userId), ...Object.fromEntries(added) }));
  } catch { /* Without storage the file is dated as before. */ }
}

/**
 * When the cloud first received each file (its manifest records it), for files this device has no date for yet,
 * so a PDF added on another device is listed as new here instead of as the oldest document.
 */
export function recordCloudVaultFileDates(userId: string, dates: Record<string, string>) {
  const known = loadAddedVaultFileDates(userId);
  const added = Object.fromEntries(Object.entries(dates).filter(([path]) => !known[path]));
  if (Object.keys(added).length) recordAddedVaultFileDates(userId, added);
}

/** Listings dated from when this device added them, unless the folder on disk says otherwise. */
export function withAddedVaultFileDates(listings: VaultFileListing[], dates: Record<string, string>): VaultFileListing[] {
  return listings.map((listing) => !listing.modifiedAt && dates[listing.path] ? { ...listing, modifiedAt: dates[listing.path] } : listing);
}

/** Whether a vault file can sync to the cloud; larger ones stay in the folder. */
export function isSyncableVaultFileSize(size: number) {
  return size <= MAX_VAULT_MEDIA_BYTES;
}

/** Plain-text and data files a browser can show as text, by extension. */
const TEXT_CONTENT_TYPES: Record<string, string> = {
  txt: "text/plain", text: "text/plain", log: "text/plain", markdown: "text/markdown", csv: "text/csv", tsv: "text/tab-separated-values",
  json: "application/json", jsonl: "application/x-ndjson", ndjson: "application/x-ndjson", xml: "application/xml", yaml: "text/yaml", yml: "text/yaml",
  toml: "text/plain", ini: "text/plain", cfg: "text/plain", conf: "text/plain", env: "text/plain", rtf: "application/rtf", tex: "text/x-tex",
  bib: "text/plain", org: "text/plain", rst: "text/plain", adoc: "text/plain", srt: "text/plain", vtt: "text/vtt", ics: "text/calendar",
  css: "text/css", js: "text/javascript", mjs: "text/javascript", cjs: "text/javascript", ts: "text/plain", tsx: "text/plain", jsx: "text/plain",
  py: "text/x-python", rb: "text/plain", go: "text/plain", rs: "text/plain", java: "text/plain", kt: "text/plain", swift: "text/plain",
  c: "text/plain", h: "text/plain", cpp: "text/plain", hpp: "text/plain", cs: "text/plain", php: "text/plain", sh: "text/plain",
  zsh: "text/plain", bash: "text/plain", ps1: "text/plain", sql: "text/plain", r: "text/plain", lua: "text/plain", ipynb: "application/json",
  canvas: "application/json", excalidraw: "application/json",
};

const OTHER_CONTENT_TYPES: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", doc: "application/msword",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xls: "application/vnd.ms-excel",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", ppt: "application/vnd.ms-powerpoint",
  odt: "application/vnd.oasis.opendocument.text", ods: "application/vnd.oasis.opendocument.spreadsheet", epub: "application/epub+zip",
  zip: "application/zip", gz: "application/gzip", wasm: "application/wasm", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf",
};

const extensionOf = (path: string) => /\.([a-z0-9]+)$/iu.exec(path)?.[1]?.toLowerCase() ?? "";

export function vaultFileContentType(path: string) {
  if (PDF.test(path)) return "application/pdf";
  if (HTML.test(path)) return "text/html";
  const extension = extensionOf(path);
  return TEXT_CONTENT_TYPES[extension] ?? OTHER_CONTENT_TYPES[extension] ?? mediaContentType(path);
}

/** Whether a file's bytes are worth showing (and giving AI) as text. */
export function isTextVaultFile(path: string, contentType = vaultFileContentType(path)) {
  return /^text\//u.test(contentType) || /^application\/(?:json|x-ndjson|xml|rtf)$/u.test(contentType) || /\+(?:json|xml)$/u.test(contentType);
}

/** Folders holding an HTML page below the top of the vault: their other files are the page's scripts and data. */
function pageFolders(paths: Iterable<string>) {
  const folders = new Set<string>();
  for (const path of paths) {
    if (vaultFileKind(path) !== "html" || !path.includes("/")) continue;
    folders.add(path.slice(0, path.lastIndexOf("/")).normalize("NFC").toLowerCase());
  }
  return folders;
}

/**
 * A plain file (not a PDF, image or page) in a folder with an HTML page, or in a folder inside it: a game's
 * scripts, styles and data. It loads and syncs like any vault file, but isn't listed as a document of its own.
 */
export function isHtmlPageAssetPath(path: string, folders: Set<string>) {
  if (vaultFileKind(path) !== "file" || !folders.size) return false;
  const parts = path.normalize("NFC").toLowerCase().split("/");
  for (let end = parts.length - 1; end > 0; end -= 1) if (folders.has(parts.slice(0, end).join("/"))) return true;
  return false;
}

/** The paths among `paths` that open as documents of their own. */
export function vaultFileDocumentPaths(paths: Iterable<string>) {
  const all = [...paths];
  const folders = pageFolders(all);
  return all.filter((path) => isVaultFileDocumentPath(path) && !isHtmlPageAssetPath(path, folders));
}

function referencedIds(state: Pick<AppState, "conversations">) {
  const ids = new Set<string>();
  for (const conversation of Object.values(state.conversations)) {
    if (conversation.parentId) ids.add(conversation.parentId);
    if (conversation.branchAnchor) ids.add(conversation.branchAnchor.sourceConversationId);
    for (const id of conversation.linkedConversationIds ?? []) ids.add(id);
    for (const relation of conversation.relations ?? []) if (relation.targetConversationId) ids.add(relation.targetConversationId);
    for (const link of conversation.document?.links ?? []) ids.add(link.targetConversationId);
  }
  return ids;
}

/** A file's document that nobody has written in, asked about, or linked to yet. */
function isUntouched(conversation: Conversation, state: Pick<AppState, "defaultServiceId" | "defaultModelId">, referenced: Set<string>) {
  const file = conversation.vaultFile;
  if (!file || referenced.has(conversation.id)) return false;
  const document = conversation.document;
  return conversation.parentId === null && conversation.title === vaultFileTitle(file.path)
    && !conversation.messages.length && !conversation.notes?.length && !conversation.childIds.length
    && !conversation.documents?.length && !conversation.linkedConversationIds?.length && !conversation.relations?.length
    && !conversation.tags?.length && !conversation.nodeType && !conversation.publicTopic && !conversation.documentLayout
    && !conversation.ai && conversation.serviceId === state.defaultServiceId && conversation.modelId === state.defaultModelId
    && (!document || (!document.blocks.some((block) => block.content.trim()) && !document.prompts.length
      && !document.generations.length && !document.links?.length));
}

/** The workspace as it is saved: file documents nobody has touched stay unsaved. */
export function withoutUntouchedVaultFileDocuments(state: AppState): AppState {
  const files = Object.values(state.conversations).filter((conversation) => conversation.vaultFile);
  if (!files.length) return state;
  const referenced = referencedIds(state);
  const untouched = files.filter((conversation) => isUntouched(conversation, state, referenced));
  if (!untouched.length) return state;
  const conversations = { ...state.conversations };
  for (const conversation of untouched) delete conversations[conversation.id];
  return { ...state, conversations };
}

/**
 * Adds a document for each file that has none yet: PDFs, images, pages and any other file, except an
 * HTML page's own scripts and data. A file whose companion Markdown already exists keeps that document.
 */
export function addVaultFileDocuments(state: AppState, listings: Iterable<VaultFileListing>): AppState {
  const claimed = new Set(Object.values(state.conversations).flatMap((conversation) =>
    conversation.vaultFile ? [conversation.vaultFile.path.normalize("NFC").toLowerCase()] : []));
  const all = [...listings];
  const folders = pageFolders(all.map((listing) => listing.path));
  let conversations: AppState["conversations"] | null = null;
  for (const listing of all) {
    const kind = vaultFileKind(listing.path);
    const key = listing.path.normalize("NFC").toLowerCase();
    if (!kind || !isVaultFileDocumentPath(listing.path) || claimed.has(key) || isHtmlPageAssetPath(listing.path, folders)) continue;
    claimed.add(key);
    const id = vaultFileDocumentId(listing.path);
    if (state.conversations[id]) continue;
    const date = listing.modifiedAt && Number.isFinite(Date.parse(listing.modifiedAt)) ? listing.modifiedAt : "1970-01-01T00:00:00.000Z";
    conversations ??= { ...state.conversations };
    conversations[id] = {
      id, kind: "chat", title: vaultFileTitle(listing.path), parentId: null,
      serviceId: state.defaultServiceId, modelId: state.defaultModelId,
      vaultFile: { path: listing.path, kind },
      branchAnchor: null, childIds: [], documents: [], messages: [], notes: [],
      document: { schemaVersion: 1, blocks: [], prompts: [], generations: [] },
      createdAt: date, updatedAt: date,
    };
  }
  return conversations ? { ...state, conversations } : state;
}

/* Passages and areas of a file are anchored like passages of a message, with
 * a source ID that names where they are: `file:page:3` for text on page 3 of a
 * PDF (`file:page:3@250` for a spot on it), `file:area:120,300,250,180` for an area of an image (in thousandths). */

const PAGE_SOURCE = /^file:page:(\d+)(?:@(\d+))?$/u;
const AREA_SOURCE = /^file:area:(\d+),(\d+),(\d+),(\d+)$/u;

export function pdfPageSourceId(page: number) {
  return `file:page:${page}`;
}

export function pdfPageFromSourceId(sourceId: string | null | undefined): number | null {
  const match = sourceId ? PAGE_SOURCE.exec(sourceId) : null;
  return match ? Number(match[1]) : null;
}

/**
 * A spot on a page rather than words on it: `file:page:3@250` is a quarter of the way down page 3.
 * A note made with nothing selected sits there, beside the part of the page that was being read.
 */
export function pdfPageSpotSourceId(page: number, down: number) {
  return `file:page:${page}@${permille(down)}`;
}

/** How far down its page a spot is, as a fraction; null for a passage of text. */
export function pdfPageSpotFromSourceId(sourceId: string | null | undefined): number | null {
  const match = sourceId ? PAGE_SOURCE.exec(sourceId) : null;
  return match?.[2] !== undefined ? Math.min(1, Number(match[2]) / 1000) : null;
}

/** An area of an image, as fractions of its width and height. */
export interface ImageArea { x: number; y: number; width: number; height: number }

const permille = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 1000);

export function imageAreaSourceId(area: ImageArea) {
  return `file:area:${permille(area.x)},${permille(area.y)},${permille(area.width)},${permille(area.height)}`;
}

export function imageAreaFromSourceId(sourceId: string | null | undefined): ImageArea | null {
  const match = sourceId ? AREA_SOURCE.exec(sourceId) : null;
  if (!match) return null;
  const [x, y, width, height] = match.slice(1).map((value) => Number(value) / 1000);
  return width > 0 && height > 0 && x + width <= 1.0005 && y + height <= 1.0005 ? { x, y, width, height } : null;
}

/** The text an image-area anchor quotes; it also tells AI which area was picked. */
export function imageAreaQuote(area: ImageArea) {
  const percent = (value: number) => `${Math.round(permille(value) / 10)}%`;
  return `Area of the image ${percent(area.x)} from the left, ${percent(area.y)} from the top, ${percent(area.width)} wide and ${percent(area.height)} tall`;
}

/** A PDF page's text as its text layer shows it: each run, then a line break where a line ends. */
export function pdfPageText(items: Iterable<{ str?: string; hasEOL?: boolean }>) {
  let text = "";
  for (const item of items) {
    if (typeof item.str !== "string") continue;
    text += item.str + (item.hasEOL ? "\n" : "");
  }
  return text;
}

/** Extracted text for AI, page by page, so answers can say which page they mean. */
export function pdfTextForAI(pages: string[]) {
  return pages.map((text, index) => `[Page ${index + 1}]\n${text.replace(/[ \t]+\n/gu, "\n").replace(/\n{3,}/gu, "\n\n").trim()}`)
    .filter((page) => !/^\[Page \d+\]\n?$/u.test(page)).join("\n\n");
}

/**
 * A book too long to send whole keeps the pages nearest the one being read, in page order, so the page a
 * question is about is never the part cut off.
 */
export function pdfTextForAIWithin(pages: string[], limit: number, page?: number | null) {
  const whole = pdfTextForAI(pages);
  if (whole.length <= limit) return whole;
  const around = Math.min(Math.max(page ?? 1, 1), pages.length) - 1;
  const sections = pages.map((text, index) => ({ index, text: pdfTextForAI([text]).replace(/^\[Page 1\]/u, `[Page ${index + 1}]`) })).filter((section) => section.text);
  const kept: typeof sections = [];
  let used = 0;
  for (const section of [...sections].sort((left, right) => Math.abs(left.index - around) - Math.abs(right.index - around) || left.index - right.index)) {
    if (used + section.text.length + 2 > limit) continue;
    kept.push(section);
    used += section.text.length + 2;
  }
  return kept.sort((left, right) => left.index - right.index).map((section) => section.text).join("\n\n");
}

/** What a file is called in lists and in what AI is told. */
export function vaultFileKindLabel(kind: VaultFileKind) {
  return kind === "pdf" ? "PDF" : kind === "html" ? "HTML page" : kind === "file" ? "file" : "image";
}
