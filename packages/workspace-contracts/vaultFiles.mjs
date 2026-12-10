/**
 * Every file in the vault opens as a document: PDFs, images and HTML pages with their own viewers,
 * and any other file (text, data, audio, video, office files…) as a plain file. Markdown notes are
 * documents of their own. The client lists them and the server indexes their text, so both name a
 * file's document the same way.
 */
import { isIgnoredVaultPath } from "../vault-sync/index.mjs";


const PDF = /\.pdf$/iu;
const IMAGE = /\.(?:png|jpe?g|gif|webp|avif|svg|bmp)$/iu;
const HTML = /\.html?$/iu;
/** Margin Chat's own folders: pasted media, upload originals, recovery copies. */
const MANAGED = /^(?:attachments|_conflicts|\.margin-chat)(?:\/|$)/iu;

const MARKDOWN = /\.md$/iu;
/** The workspace's own settings files at the top of a vault folder. */
const SETTINGS = /^(?:workspace\.json|margin-chat-workspace-.+\.json)$/u;

export function vaultFileKind(path) {
  if (typeof path !== "string" || !path || path.endsWith("/")) return null;
  if (PDF.test(path)) return "pdf";
  if (IMAGE.test(path)) return "image";
  if (HTML.test(path)) return "html";
  if (MARKDOWN.test(path) || SETTINGS.test(path) || isIgnoredVaultPath(path)) return null;
  return "file";
}

/** A file outside Margin Chat's own folders and hidden folders that isn't a Markdown note: PDFs, images, pages and any other file. */
export function isVaultFileDocumentPath(path) {
  return vaultFileKind(path) !== null && !MANAGED.test(path) && !path.split("/").some((segment) => segment.startsWith("."));
}

export function vaultFileTitle(path) {
  return path.split("/").at(-1) || path;
}

/** The same file always opens the same document, on every device. */
export function vaultFileDocumentId(path) {
  let hash = 0x811c9dc5;
  for (const character of path.normalize("NFC")) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  let second = 0;
  for (const character of path.normalize("NFC").toLowerCase()) second = (Math.imul(second, 31) + character.codePointAt(0)) >>> 0;
  return `file-${hash.toString(36)}${second.toString(36)}`;
}
