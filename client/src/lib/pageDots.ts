/**
 * Phone page dots under the document title: one dot per document in the sideways row, at most a
 * few at a time, with "+N" on either side for documents past the shown dots (like search pagination).
 */
export const MAX_PAGE_DOTS = 5;

export type PageDotWindow = {
  /** Index of the first shown dot. */
  start: number;
  /** How many dots are shown. */
  shown: number;
  /** Documents to the left of the first shown dot. */
  before: number;
  /** Documents to the right of the last shown dot. */
  after: number;
};

/** Which dots to show so the current one stays near the middle once there are more than fit. */
export function pageDotWindow(count: number, index: number, max = MAX_PAGE_DOTS): PageDotWindow {
  const total = Math.max(0, Math.floor(count));
  const limit = Math.max(1, Math.floor(max));
  if (total <= limit) return { start: 0, shown: total, before: 0, after: 0 };
  const current = Math.min(total - 1, Math.max(0, Math.round(index)));
  const start = Math.min(total - limit, Math.max(0, current - Math.floor(limit / 2)));
  return { start, shown: limit, before: start, after: total - start - limit };
}

/** The page whose middle is nearest the middle of the row's visible width. */
export function nearestPageIndex(pages: { left: number; width: number }[], viewLeft: number, viewWidth: number): number {
  const middle = viewLeft + viewWidth / 2;
  let best = 0;
  let bestDistance = Infinity;
  pages.forEach((page, index) => {
    const distance = Math.abs(page.left + page.width / 2 - middle);
    if (distance < bestDistance) { best = index; bestDistance = distance; }
  });
  return best;
}

/** The first time a phone opens a document with side documents, the next one peeks in once. */
const PEEK_KEY = "margin-chat:side-doc-peek-seen";

export function sideDocPeekSeen(storage: Pick<Storage, "getItem"> | null = safeStorage()): boolean {
  try {
    return storage?.getItem(PEEK_KEY) === "1";
  } catch {
    return true;
  }
}

export function markSideDocPeekSeen(storage: Pick<Storage, "setItem"> | null = safeStorage()): void {
  try {
    storage?.setItem(PEEK_KEY, "1");
  } catch {
    // Private mode: the peek may show again next time, which is harmless.
  }
}

/** Which way the peek nudges the row: toward the next document, else back toward the previous one. */
export function sideDocPeekDirection(count: number, index: number): 1 | -1 | 0 {
  if (count < 2) return 0;
  if (index < count - 1) return 1;
  return index > 0 ? -1 : 0;
}

function safeStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}
