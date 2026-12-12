import { IMAGE_TYPES, fetchPublicImage, sniffImageType } from "../urlMap/page.mjs";

/**
 * Images for documents that connected apps write. An agent can't type out the bytes
 * of a picture it sees, so a picture reaches the vault one of these ways: a public
 * image link (in Markdown or given to add_image), a file the chat app hands over
 * (ChatGPT passes a temporary download link), base64 bytes from an agent that can
 * read files (Claude Code), or SVG markup the agent drew. Each is saved under
 * Attachments/, the same place the app keeps pasted pictures, and shown with an
 * `![[name]]` embed, so it keeps working when the original site changes.
 */

export const MAX_IMAGES_PER_WRITE = 12;
/** Base64 or SVG sent in the request itself; the request is capped at MCP_BODY_LIMIT. */
export const MAX_INLINE_IMAGE_BYTES = 2 * 1024 * 1024;
/** A downloaded image: big enough for a phone photo. */
export const MAX_DOWNLOADED_IMAGE_BYTES = 10 * 1024 * 1024;
const EXTENSIONS = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/avif": "avif", "image/svg+xml": "svg" };
const NAME_CHARACTERS = 80;
const ALT_CHARACTERS = 200;
const IMAGE_USER_AGENT = "Mozilla/5.0 (compatible; MarginChat/1.0; +https://www.marginchat.com)";

class ImageRefused extends Error {}
const refuse = (message) => { throw new ImageRefused(message); };

/** A file name a picture can live under: no path separators or characters other systems or wiki links refuse. */
export function imageFileName(name) {
  return String(name ?? "").normalize("NFC").replace(/\.(?:png|jpe?g|gif|webp|avif|svg)$/iu, "")
    .replace(/[\\/\u0000-\u001f\u007f#^[\]|:*?"<>%]/gu, " ").replace(/\s+/gu, " ").trim().replace(/^\.+/u, "").slice(0, NAME_CHARACTERS).trim();
}

/** Alt text that fits inside `![[name|alt]]`; never a bare size like 300, which the app reads as a width. */
function embedAlt(alt) {
  const text = String(alt ?? "").replace(/[[\]|\r\n]+/gu, " ").replace(/\s+/gu, " ").trim().slice(0, ALT_CHARACTERS);
  return /^\d+(?:x\d+)?$/u.test(text) ? "" : text;
}

/** SVG the agent wrote, as bytes an `<img>` shows: scripts never run there and nothing outside it loads. */
export function svgBytes(markup) {
  const text = String(markup ?? "").trim().replace(/^<\?xml[^>]*\?>\s*/u, "");
  if (!/^<svg\b[^>]*>[\s\S]*<\/svg>$/iu.test(text)) refuse("svg must be one <svg>…</svg> element.");
  // An SVG file needs its namespace to show as an image; inline in HTML it could leave it out.
  const named = /^<svg\b[^>]*\sxmlns\s*=/iu.test(text) ? text : text.replace(/^<svg\b/iu, '<svg xmlns="http://www.w3.org/2000/svg"');
  return Buffer.from(named, "utf8");
}

/** Ranges of code (fences, indented blocks are rare in agent output, and inline code) where nothing is rewritten. */
function codeRanges(markdown) {
  const ranges = [];
  const fence = /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[`~]*[ \t]*$|(?![\s\S]))/gmu;
  for (const match of markdown.matchAll(fence)) ranges.push([match.index, match.index + match[0].length]);
  for (const match of markdown.matchAll(/(`+)[^`\n][\s\S]*?\1/gu)) {
    if (!ranges.some(([start, end]) => match.index >= start && match.index < end)) ranges.push([match.index, match.index + match[0].length]);
  }
  return ranges;
}

/** The end of the `<svg>` element that opens at `start`, counting nested ones; -1 when it never closes. */
function svgElementEnd(markdown, start) {
  const tags = /<(\/?)svg\b[^>]*?(\/?)>/giu;
  tags.lastIndex = start;
  let depth = 0;
  for (let match; (match = tags.exec(markdown));) {
    if (match[1]) depth -= 1;
    else if (!match[2]) depth += 1;
    if (depth === 0) return match.index + match[0].length;
  }
  return -1;
}

const IMAGE_LINK = /!\[([^\]\n]*)\]\(\s*<?((?:https?:\/\/|data:image\/)[^\s<>()]+(?:\([^\s()]*\)[^\s<>()]*)*)>?(?:\s+"[^"\n]*")?\s*\)/giu;
const VIDEO_HOST = /(^|\.)(youtube\.com|youtu\.be|vimeo\.com)$/iu;
const NOT_AN_IMAGE = /\.(?:mp4|m4v|webm|ogv|mov|mkv|mp3|m4a|wav|ogg|oga|flac|aac|opus|pdf|html?)$/iu;

/**
 * Pictures in Markdown that should be saved into the vault: `![alt](https://…)`,
 * `![alt](data:image/…;base64,…)` and SVG elements written into the text, outside code.
 */
export function findImages(markdown) {
  const code = codeRanges(markdown);
  const inCode = (index) => code.some(([start, end]) => index >= start && index < end);
  const found = [];
  for (const match of markdown.matchAll(IMAGE_LINK)) {
    if (inCode(match.index)) continue;
    const source = match[2];
    if (!source.startsWith("data:")) {
      let url;
      try { url = new URL(source); } catch { continue; }
      if (VIDEO_HOST.test(url.hostname) || NOT_AN_IMAGE.test(url.pathname)) continue;
    }
    found.push({ kind: source.startsWith("data:") ? "data" : "url", start: match.index, end: match.index + match[0].length, alt: match[1], source });
  }
  const opening = /<svg\b/giu;
  for (let match; (match = opening.exec(markdown));) {
    if (inCode(match.index) || found.some((item) => match.index >= item.start && match.index < item.end)) continue;
    const end = svgElementEnd(markdown, match.index);
    if (end < 0) break;
    const markup = markdown.slice(match.index, end);
    found.push({ kind: "svg", start: match.index, end, alt: svgTitle(markup), source: markup });
    opening.lastIndex = end;
  }
  return found.sort((a, b) => a.start - b.start);
}

/** What an SVG calls itself: its <title>, or the label on its root element. */
function svgTitle(markup) {
  return /<title\b[^>]*>([^<]{1,200})<\/title>/iu.exec(markup)?.[1] ?? /^<svg\b[^>]*\baria-label\s*=\s*"([^"]{1,200})"/iu.exec(markup.trim())?.[1] ?? "";
}

/** The bytes and type of base64 image data, checked against what it says it is. */
export function decodeImageData(data, declaredType) {
  const text = String(data ?? "").replace(/^data:[^,]*,/u, "").replace(/\s+/gu, "");
  if (!text || !/^[A-Za-z0-9+/_-]+={0,2}$/u.test(text)) refuse("data must be base64 image bytes.");
  if (text.length > Math.ceil(MAX_INLINE_IMAGE_BYTES / 3) * 4) refuse(`An image sent as data can be at most ${MAX_INLINE_IMAGE_BYTES / 1024 / 1024} MB. Send a link instead.`);
  const bytes = Buffer.from(text, /[-_]/u.test(text) ? "base64url" : "base64");
  const type = String(declaredType ?? "").toLowerCase();
  if (type === "image/svg+xml") return { bytes: svgBytes(bytes.toString("utf8")), contentType: "image/svg+xml" };
  const sniffed = sniffImageType(bytes);
  if (!sniffed) refuse("That data isn't a PNG, JPEG, GIF, WebP or AVIF image.");
  return { bytes, contentType: sniffed };
}

function dataUrlParts(source) {
  const match = /^data:(image\/[a-z0-9.+-]+)(?:;[^,;]*)*?(;base64)?,(.*)$/isu.exec(source);
  if (!match) refuse("That data link isn't an image.");
  if (!match[2]) {
    if (match[1].toLowerCase() !== "image/svg+xml") refuse("Image data links must be base64.");
    let markup;
    try { markup = decodeURIComponent(match[3]); } catch { refuse("That SVG data link can't be read."); }
    return { bytes: svgBytes(markup), contentType: "image/svg+xml" };
  }
  return decodeImageData(match[3], match[1]);
}

/** The name a picture gets: what the agent called it, its alt text, or its link's file name. */
function nameFor({ name, alt, url }) {
  let fromUrl = "";
  try { fromUrl = decodeURIComponent(new URL(url).pathname.split("/").at(-1) ?? ""); } catch { /* no link */ }
  return imageFileName(name) || imageFileName(alt) || imageFileName(fromUrl) || "";
}

export function createImageSaver({ userId, vault, quotaBytes, fetchImage = fetchPublicImage, now = () => new Date() }) {
  let paths;
  const knownPaths = async () => (paths ??= vault.status(userId, { quotaBytes })
    .then(({ manifest }) => new Set(Object.entries(manifest?.files ?? {}).filter(([, entry]) => !entry.deleted).map(([path]) => path))));
  const downloads = new Map();

  function download(url) {
    if (!downloads.has(url)) {
      downloads.set(url, fetchImage(url, { userAgent: IMAGE_USER_AGENT, imageByteLimit: MAX_DOWNLOADED_IMAGE_BYTES, sniffImage: true })
        .then((image) => ({ bytes: image.buffer, contentType: image.contentType })));
    }
    return downloads.get(url);
  }

  /** Saves one picture and returns where it is and the Markdown that shows it. */
  async function save({ bytes, contentType, name, alt }) {
    const extension = EXTENSIONS[contentType];
    if (!extension) refuse("Images can be PNG, JPEG, GIF, WebP, AVIF or SVG.");
    if (contentType !== "image/svg+xml" && !IMAGE_TYPES.includes(contentType)) refuse("Images can be PNG, JPEG, GIF, WebP, AVIF or SVG.");
    const existing = await knownPaths();
    const pad = (value) => String(value).padStart(2, "0");
    const at = now();
    const base = name || `Image ${at.getUTCFullYear()}${pad(at.getUTCMonth() + 1)}${pad(at.getUTCDate())}${pad(at.getUTCHours())}${pad(at.getUTCMinutes())}${pad(at.getUTCSeconds())}`;
    const taken = new Set([...existing].map((path) => path.toLowerCase()));
    let path = `Attachments/${base}.${extension}`;
    for (let copy = 1; taken.has(path.toLowerCase()); copy += 1) path = `Attachments/${base} ${copy}.${extension}`;
    try {
      await vault.commitBinary(userId, { path, baseRevision: null, bytes, contentType }, { quotaBytes });
    } catch (error) {
      if (error?.statusCode === 413 || error?.statusCode === 409) refuse(error.message || "The vault has no room for this image.");
      throw error;
    }
    existing.add(path);
    const file = path.split("/").at(-1);
    const shared = [...existing].some((other) => other !== path && other.split("/").at(-1).toLowerCase() === file.toLowerCase());
    const label = embedAlt(alt);
    return { path, bytes: bytes.length, content_type: contentType, markdown: `![[${shared ? path : file}${label ? `|${label}` : ""}]]` };
  }

  /** A picture from one of add_image's sources. Throws ImageRefused with a reason the agent can act on. */
  async function fromSource({ url, file, data, mimeType, svg, name, alt }) {
    const given = [url, file, data, svg].filter((value) => value !== undefined && value !== null && value !== "");
    if (given.length !== 1) refuse("Give exactly one of url, file, data or svg.");
    if (svg) {
      const title = svgTitle(String(svg));
      return save({ bytes: svgBytes(svg), contentType: "image/svg+xml", name: imageFileName(name) || imageFileName(alt) || imageFileName(title), alt: alt ?? title });
    }
    if (data) {
      const image = String(data).startsWith("data:") ? dataUrlParts(String(data)) : decodeImageData(data, mimeType);
      return save({ ...image, name: imageFileName(name) || imageFileName(alt), alt });
    }
    const link = file ? file.download_url : url;
    if (typeof link !== "string" || !link) refuse(file ? "That file has no download_url." : "url must be an http or https image address.");
    let image;
    try {
      image = await download(link);
    } catch (error) {
      refuse(error?.statusCode ? error.message : "That image couldn't be downloaded.");
    }
    return save({ ...image, name: imageFileName(name) || (file ? imageFileName(file.file_name) : "") || nameFor({ alt, url: link }), alt });
  }

  /**
   * Saves the pictures a piece of Markdown links to or draws, and returns the Markdown
   * with each one shown from the vault. A picture that can't be saved keeps its
   * original link, and `images` says why, so the write itself still goes through.
   */
  async function importMarkdown(markdown) {
    const found = findImages(markdown);
    if (!found.length) return { markdown, images: [] };
    const images = [];
    let result = "";
    let cursor = 0;
    for (const [index, item] of found.entries()) {
      const report = { source: item.kind === "url" ? item.source : item.kind === "svg" ? "inline svg" : "data link" };
      let saved = null;
      if (index >= MAX_IMAGES_PER_WRITE) {
        report.error = `Only ${MAX_IMAGES_PER_WRITE} images are saved per call; this one keeps its link.`;
      } else {
        try {
          saved = item.kind === "url" ? await fromSource({ url: item.source, alt: item.alt })
            : item.kind === "svg" ? await save({ bytes: svgBytes(item.source), contentType: "image/svg+xml", name: imageFileName(item.alt), alt: item.alt })
            : await save({ ...dataUrlParts(item.source), name: imageFileName(item.alt), alt: item.alt });
        } catch (error) {
          if (!(error instanceof ImageRefused)) throw error;
          report.error = error.message;
        }
      }
      result += markdown.slice(cursor, item.start);
      if (saved) {
        // An SVG drawn into the text stands on its own lines, as the embed must to show as a picture.
        result += saved.markdown;
        images.push({ ...report, path: saved.path, markdown: saved.markdown });
      } else {
        result += markdown.slice(item.start, item.end);
        images.push(report);
      }
      cursor = item.end;
    }
    return { markdown: result + markdown.slice(cursor), images };
  }

  return { save, fromSource, importMarkdown };
}

export { ImageRefused };
