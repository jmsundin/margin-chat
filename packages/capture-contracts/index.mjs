// Version 1 is additive: keep these fields and routes compatible with installed clippers.
export const CAPTURE_API_PATH = "/api/v1/captures";
export const CONNECTION_API_PATH = "/api/v1/capture-connection";
export const EXTENSION_SESSION_API_PATH = "/api/v1/extension-session";
export const EXTENSION_WORKSPACE_SESSION_API_PATH = "/api/v1/extension-workspace-session";
export const CAPTURE_LIMITS = Object.freeze({
  title: 300,
  url: 4096,
  content: 200_000,
  comment: 10_000,
});
export const CAPTURE_KINDS = Object.freeze([
  "selection",
  "article",
  "bookmark",
]);

function textField(input, name, limit, required = false) {
  const value = input[name] ?? "";
  if (typeof value !== "string" || value.includes("\0"))
    throw new Error(`Invalid ${name}.`);
  const text = value.trim();
  if (text.length > limit)
    throw new Error(
      `${name} is too long (maximum ${limit.toLocaleString()} characters).`,
    );
  if (required && !text) throw new Error(`${name} is required.`);
  return text;
}

function normalizeCaptureMetadata(input) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("A capture is required.");
  if (input.schemaVersion !== 1)
    throw new Error("Unsupported capture version. Update the extension.");
  if (!CAPTURE_KINDS.includes(input.kind))
    throw new Error("Invalid capture kind.");
  if (
    typeof input.clientCaptureId !== "string" ||
    !/^[a-zA-Z0-9_-]{16,100}$/u.test(input.clientCaptureId)
  ) {
    throw new Error("Invalid capture identifier.");
  }
  const sourceUrl = textField(input, "sourceUrl", CAPTURE_LIMITS.url, true);
  let url;
  try {
    url = new URL(sourceUrl);
  } catch {
    throw new Error("A valid source URL is required.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    throw new Error(
      "Only HTTP and HTTPS pages without embedded credentials can be saved.",
    );
  }
  const capturedAt = textField(input, "capturedAt", 40, true);
  if (!Number.isFinite(Date.parse(capturedAt)))
    throw new Error("Invalid capture date.");
  return {
    schemaVersion: 1,
    clientCaptureId: input.clientCaptureId,
    kind: input.kind,
    title: textField(input, "title", CAPTURE_LIMITS.title, true),
    sourceUrl: url.href,
    capturedAt: new Date(capturedAt).toISOString(),
  };
}

export function normalizeCapture(input) {
  const metadata = normalizeCaptureMetadata(input);
  // Keep the serialized field order stable: the server hashes this payload for retries.
  return {
    schemaVersion: metadata.schemaVersion,
    clientCaptureId: metadata.clientCaptureId,
    kind: metadata.kind,
    title: metadata.title,
    sourceUrl: metadata.sourceUrl,
    content: textField(
      input,
      "content",
      CAPTURE_LIMITS.content,
      input.kind !== "bookmark",
    ),
    comment: textField(input, "comment", CAPTURE_LIMITS.comment),
    capturedAt: metadata.capturedAt,
  };
}

const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const isText = (value) =>
  typeof value === "string" && Boolean(value.trim()) && !value.includes("\0");
const isDate = (value) =>
  typeof value === "string" && Number.isFinite(Date.parse(value));

function requireResponse(valid, message) {
  if (!valid) throw new Error(message);
}

// Responses are additive within v1. Validate known fields without removing or
// rejecting new fields supplied by a newer server.
export function parseCaptureReceipt(input) {
  requireResponse(
    isRecord(input) && isRecord(input.capture) &&
      isText(input.capture.id) && isDate(input.capture.createdAt),
    "The server did not confirm the save. Retry to check it.",
  );
  return input;
}

export function parseExtensionSession(input) {
  requireResponse(
    isRecord(input) && typeof input.token === "string" &&
      /^mc_extension_[A-Za-z0-9_-]{43}$/u.test(input.token) &&
      isRecord(input.user) && isText(input.user.id) &&
      isText(input.user.displayName) && isText(input.user.email) &&
      isDate(input.expiresAt) && Date.parse(input.expiresAt) > Date.now(),
    "This server did not return a valid session. Update your Margin Chat server and try again.",
  );
  return input;
}

export function parseWorkspaceExtensionSession(input) {
  requireResponse(
    isRecord(input) && input.scope === "workspace" && typeof input.token === "string" &&
      /^mc_workspace_[A-Za-z0-9_-]{43}$/u.test(input.token) &&
      isRecord(input.user) && isText(input.user.id) &&
      isText(input.user.displayName) && isText(input.user.email) &&
      isDate(input.expiresAt) && Date.parse(input.expiresAt) > Date.now(),
    "This server did not return a valid workspace session. Update your Margin Chat server and try again.",
  );
  return input;
}

export function parseCaptureConnection(input) {
  requireResponse(
    isRecord(input) && isText(input.displayName) && isDate(input.expiresAt) &&
      (input.userId === undefined || isText(input.userId)),
    "The server returned an invalid capture connection.",
  );
  return input;
}

export function parseCapture(input) {
  const message = "The server returned an invalid capture.";
  requireResponse(
    isRecord(input) && isText(input.id) && isDate(input.createdAt) &&
      typeof input.content === "string" && typeof input.comment === "string",
    message,
  );
  try {
    normalizeCapture(input);
  } catch {
    throw new Error(message);
  }
  return input;
}

export function parseCaptureDetail(input) {
  requireResponse(isRecord(input), "The server returned an invalid capture.");
  parseCapture(input.capture);
  return input;
}

export function parseCapturePage(input) {
  const message = "The server returned an invalid Cloud Inbox page.";
  requireResponse(
    isRecord(input) && Array.isArray(input.captures) &&
      (input.nextCursor === null || isText(input.nextCursor)),
    message,
  );
  for (const capture of input.captures) {
    requireResponse(
      isRecord(capture) && isText(capture.id) && isDate(capture.createdAt) &&
        typeof capture.excerpt === "string",
      message,
    );
    try {
      normalizeCaptureMetadata(capture);
    } catch {
      throw new Error(message);
    }
  }
  return input;
}

export function normalizeServerUrl(value) {
  let url;
  try {
    url = new URL(String(value).trim());
  } catch {
    throw new Error("Enter your Margin Chat website address.");
  }
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (
    (url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
    url.username ||
    url.password
  ) {
    throw new Error("Use HTTPS, or HTTP on localhost for development.");
  }
  if (url.pathname !== "/" || url.search || url.hash)
    throw new Error(
      "Use the website address without a path, query, or fragment.",
    );
  return url.origin;
}

export function escapeMarkdown(value) {
  return value.replace(/[\\`*_{}\[\]<>()#+.!|~-]/gu, "\\$&");
}

export function captureToMarkdown(capture) {
  // Render metadata and personal comments as text, never as executable HTML.
  const sourceUrl = new URL(capture.sourceUrl).href
    .replace(/</gu, "%3C")
    .replace(/>/gu, "%3E")
    .replace(/\(/gu, "%28")
    .replace(/\)/gu, "%29");
  const sourceLabel = new URL(sourceUrl).hostname.replace(/[\\\[\]]/gu, "\\$&");
  return [
    `Source: [${sourceLabel}](${sourceUrl})`,
    `Captured: ${capture.capturedAt}`,
    capture.comment ? `## My note\n\n${escapeMarkdown(capture.comment)}` : "",
    capture.content
      ? `## ${capture.kind === "selection" ? "Saved passage" : "Article"}\n\n${capture.content}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

// Saved tabs: the extension keeps pages in one ordinary vault document, "Saved tabs", as a
// checklist of links. The line format is shared because three places read or write it: the
// server adds lines, the app brings them back on the Rediscover card, and people edit them.
export const SAVED_TABS_API_PATH = "/api/v1/saved-tabs";
export const SAVED_TABS_TITLE = "Saved tabs";
export const SAVED_TABS_ID_PREFIX = "saved-tabs-";
export const SAVED_TABS_LIMITS = Object.freeze({ tabs: 500, heading: 200, group: 100 });

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const singleLine = (value) => value.replace(/[\s\u0000-\u001f\u007f]+/gu, " ").trim();
/** Only what would change how a one-line label reads; full escaping makes titles hard to edit. */
const escapeLabel = (value) => value.replace(/[\\`*_[\]<>$~|]/gu, "\\$&");
const unescapeLabel = (value) => value.replace(/\\([\\`*_[\]<>$~|])/gu, "$1");
const linkTarget = (href) => href.replace(/[()<>\\]/gu, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);

/** The page a tab shows, or null for browser pages, files and links that carry a password. */
export function savedTabUrl(value) {
  if (typeof value !== "string" || value.length > CAPTURE_LIMITS.url) return null;
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    const target = linkTarget(url.href);
    return target.length > CAPTURE_LIMITS.url ? null : target;
  } catch {
    return null;
  }
}

/** Two links to the same page: the part after # rarely names a different one, unless it is a route. */
export function savedTabKey(href) {
  return /#[!/]/u.test(href) ? href : href.replace(/#.*$/u, "");
}

function savedDay(value) {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!match) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) ? value : null;
}

export function normalizeSavedTabs(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Send the tabs to save.");
  if (input.schemaVersion !== 1) throw new Error("Unsupported version. Update the extension.");
  if (typeof input.heading !== "string" || !singleLine(input.heading)) throw new Error("A heading is required.");
  if (!Array.isArray(input.tabs) || !input.tabs.length) throw new Error("There are no tabs to save.");
  if (input.tabs.length > SAVED_TABS_LIMITS.tabs) throw new Error(`Save at most ${SAVED_TABS_LIMITS.tabs} tabs at a time.`);
  const seen = new Set();
  const tabs = [];
  for (const tab of input.tabs) {
    const url = savedTabUrl(tab?.url);
    if (!url) throw new Error("Only web pages can be saved.");
    if (seen.has(savedTabKey(url))) continue;
    seen.add(savedTabKey(url));
    const title = typeof tab.title === "string" ? singleLine(tab.title).slice(0, CAPTURE_LIMITS.title) : "";
    const group = typeof tab.group === "string" ? singleLine(tab.group).slice(0, SAVED_TABS_LIMITS.group) : "";
    const lastOpened = savedDay(tab.lastOpened);
    tabs.push({ url, title: title || new URL(url).hostname, ...(group ? { group } : {}), ...(lastOpened ? { lastOpened } : {}) });
  }
  return {
    schemaVersion: 1,
    heading: singleLine(input.heading).slice(0, SAVED_TABS_LIMITS.heading),
    // Pages already in the document are left out, so an automatic save never lists one twice.
    onlyNew: input.onlyNew === true,
    tabs,
  };
}

/** "- [ ] [Title](https://…) · example.com · last opened Dec 19, 2026 · in Sales" */
export function savedTabLine(tab) {
  const [year, month, day] = (tab.lastOpened ?? "").split("-").map(Number);
  return [
    `- [ ] [${escapeLabel(tab.title)}](${tab.url})`,
    escapeLabel(new URL(tab.url).hostname.replace(/^www\./u, "")),
    ...(tab.lastOpened ? [`last opened ${MONTHS[month - 1]} ${day}, ${year}`] : []),
    ...(tab.group ? [`in ${escapeLabel(tab.group)}`] : []),
  ].join(" · ");
}

export function savedTabsSection({ heading, tabs }) {
  return `## ${escapeLabel(heading)}\n\n${tabs.map(savedTabLine).join("\n")}`;
}

const SAVED_LINE = /^\s*[-*+] \[([ xX])\] \[((?:\\.|[^\\\]])*)\]\((https?:\/\/[^\s()]+)\)(.*)$/u;

/** Every page in a Saved tabs document, in order. Lines a person has rewritten some other way are skipped. */
export function parseSavedTabs(markdown) {
  const found = [];
  for (const line of markdown.split(/\r?\n/u)) {
    const match = SAVED_LINE.exec(line);
    if (!match) continue;
    const url = savedTabUrl(match[3]);
    if (!url) continue;
    const date = /last opened ([A-Z][a-z]{2}) (\d{1,2}), (\d{4})/u.exec(match[4]);
    const month = date ? MONTHS.indexOf(date[1]) + 1 : 0;
    const lastOpened = date && month ? savedDay(`${date[3]}-${String(month).padStart(2, "0")}-${date[2].padStart(2, "0")}`) : null;
    found.push({ url, title: unescapeLabel(match[2]), done: match[1] !== " ", ...(lastOpened ? { lastOpened } : {}) });
  }
  return found;
}

/** The same Markdown with this page ticked off everywhere it is listed. */
export function tickSavedTab(markdown, url) {
  const key = savedTabKey(url);
  return markdown.split("\n").map((line) => {
    const match = SAVED_LINE.exec(line.replace(/\r$/u, ""));
    const target = match && savedTabUrl(match[3]);
    return target && savedTabKey(target) === key ? line.replace("[ ]", "[x]") : line;
  }).join("\n");
}

export function parseSavedTabsReceipt(input) {
  requireResponse(
    isRecord(input) && input.ok === true && isText(input.documentId) &&
      Number.isInteger(input.added) && Number.isInteger(input.alreadySaved),
    "The server did not confirm the save. Your tabs are still open; try again.",
  );
  return input;
}
