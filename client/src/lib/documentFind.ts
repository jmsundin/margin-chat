import { isApplePlatform } from "./workspaceViewShortcuts";

/** Find in document (⌘F / Ctrl+F): where a query matches a document's text, and which editor the shortcut opens in. */

export interface FindMatch { from: number; to: number }

/** Past this many matches the count reads "1000+" and only these are highlighted. */
export const MAX_FIND_MATCHES = 1000;

/** The desktop app's Edit menu sends ⌘F here, since its menu takes the key before the page sees it. */
export const FIND_IN_DOCUMENT_EVENT = "margin:find-in-document";

/**
 * Every place the query appears, ignoring case. A RegExp with the `iu` flags compares case-insensitively without
 * changing the text's length, so the offsets stay true to the document (lower-casing can lengthen some letters).
 */
export function findMatches(text: string, query: string, limit = MAX_FIND_MATCHES): FindMatch[] {
  if (!query) return [];
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"), "giu");
  const matches: FindMatch[] = [];
  for (const match of text.matchAll(pattern)) {
    matches.push({ from: match.index, to: match.index + match[0].length });
    if (matches.length >= limit) break;
  }
  return matches;
}

/** The first match at or after the caret, wrapping to the first one: find starts where you are reading. */
export function matchFrom(matches: readonly FindMatch[], position: number) {
  if (!matches.length) return -1;
  const index = matches.findIndex((match) => match.from >= position);
  return index < 0 ? 0 : index;
}

/** "3 of 12", "1000+" past the cap, or "No results". */
export function findCountLabel(current: number, total: number, query: string) {
  if (!query) return "";
  if (!total) return "No results";
  return `${current + 1} of ${total >= MAX_FIND_MATCHES ? `${MAX_FIND_MATCHES}+` : total}`;
}

/** ⌘F on Apple platforms (Ctrl+F moves the caret there), Ctrl+F elsewhere. */
export function isFindShortcut(event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "isComposing">, apple = isApplePlatform()) {
  if (event.altKey || event.shiftKey || event.isComposing || event.key.toLowerCase() !== "f") return false;
  return apple ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
}

/** A document editor that can show the find bar. `open` returns false when it can't search what it shows. */
export interface FindTarget { element: HTMLElement; open: () => boolean }

const targets = new Set<FindTarget>();
let lastUsed: FindTarget | null = null;
let stopListening: (() => void) | null = null;

/** Lets ⌘F open find in this editor; returns the unregister function. */
export function registerFindTarget(target: FindTarget) {
  targets.add(target);
  if (!stopListening && typeof window !== "undefined") stopListening = listen();
  return () => {
    targets.delete(target);
    if (lastUsed === target) lastUsed = null;
    if (!targets.size) { stopListening?.(); stopListening = null; }
  };
}

function shown(target: FindTarget) {
  return target.element.isConnected && target.element.getClientRects().length > 0;
}

function targetHolding(node: EventTarget | null) {
  if (!(node instanceof Node)) return null;
  for (const target of targets) if (shown(target) && target.element.contains(node)) return target;
  return null;
}

/**
 * The editor ⌘F searches: the one with focus, else the one last clicked or typed in, else the largest one showing
 * (the main document rather than a side document or a note). Null while focus is in a dialog or a field of its own.
 */
export function pickFindTarget(): FindTarget | null {
  const active = typeof document === "undefined" ? null : document.activeElement;
  const focused = targetHolding(active);
  if (focused) return focused;
  if (active instanceof HTMLElement && active !== document.body && active.closest("[role='dialog'], [aria-modal='true'], input, textarea, select, [contenteditable='true']")) return null;
  if (lastUsed && shown(lastUsed)) return lastUsed;
  let best: FindTarget | null = null;
  let bestArea = 0;
  for (const target of targets) {
    if (!shown(target)) continue;
    const rect = target.element.getBoundingClientRect();
    const area = Math.max(0, Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0)) * rect.width;
    if (area > bestArea || !best) { best = target; bestArea = area; }
  }
  return best;
}

/** Opens find in the picked editor. True when one opened it, so the browser's own find stays out of the way. */
export function openFindInDocument() {
  const target = pickFindTarget();
  if (!target || !target.open()) return false;
  lastUsed = target;
  return true;
}

function listen() {
  const keydown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || !isFindShortcut(event)) return;
    if (openFindInDocument()) { event.preventDefault(); event.stopPropagation(); }
  };
  const used = (event: Event) => { const target = targetHolding(event.target); if (target) lastUsed = target; };
  const menu = () => { openFindInDocument(); };
  // Capture on the window: editors stop their keydowns from bubbling, and this has to run before they see the key.
  window.addEventListener("keydown", keydown, true);
  window.addEventListener("pointerdown", used, true);
  window.addEventListener("focusin", used, true);
  window.addEventListener(FIND_IN_DOCUMENT_EVENT, menu);
  return () => {
    window.removeEventListener("keydown", keydown, true);
    window.removeEventListener("pointerdown", used, true);
    window.removeEventListener("focusin", used, true);
    window.removeEventListener(FIND_IN_DOCUMENT_EVENT, menu);
  };
}
