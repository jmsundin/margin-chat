import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { PAGE_NOTES_SWIPE_EVENT } from "./PhoneNotePills";
import "./PhoneSwipeTips.css";

/** Fired on window when a swipe on the header moves to another document of the row. */
export const TITLE_SWIPE_EVENT = "margin:title-swipe";

const TITLE_KEY = "margin-chat:tip-title-swipe";
const PAGE_KEY = "margin-chat:tip-page-swipe";
const CHANGED = "margin:swipe-tips-changed";
/** Long enough for the page to settle (and the first side document's peek to finish) before a tip shows. */
export const TIP_DELAY_MS = 2600;

function seen(key: string): boolean {
  try { return localStorage.getItem(key) === "1"; } catch { return true; }
}
function markSeen(key: string) {
  try { localStorage.setItem(key, "1"); } catch { /* Private mode: the tip may show again, which is harmless. */ }
  window.dispatchEvent(new Event(CHANGED));
}

/** Settings → Show tips again: the phone's swipe tips show once more. */
export function resetSwipeTips() {
  try { localStorage.removeItem(TITLE_KEY); localStorage.removeItem(PAGE_KEY); } catch { /* nothing kept to clear */ }
  window.dispatchEvent(new Event(CHANGED));
}

/** Which tip is due: the title's first when there are side documents to swipe to, then the page's. */
export function dueSwipeTip(hasSideDocs: boolean, titleSeen: boolean, pageSeen: boolean): "title" | "page" | null {
  if (hasSideDocs && !titleSeen) return "title";
  return pageSeen ? null : "page";
}

/**
 * The first times a phone shows a document, two small pills teach its swipes, one after the other:
 * swipe the title for side documents, then swipe the page for its margin notes. Each goes for good once
 * that swipe is done (or its × is tapped); Settings → Show tips again brings them back.
 */
export default function PhoneSwipeTips({ active, hasSideDocs }: { active: boolean; hasSideDocs: boolean }) {
  const [flags, setFlags] = useState(() => ({ title: seen(TITLE_KEY), page: seen(PAGE_KEY) }));
  const [ready, setReady] = useState(false);
  const [top, setTop] = useState(0);
  useEffect(() => {
    const refresh = () => setFlags({ title: seen(TITLE_KEY), page: seen(PAGE_KEY) });
    const title = () => markSeen(TITLE_KEY);
    const page = () => markSeen(PAGE_KEY);
    window.addEventListener(CHANGED, refresh);
    window.addEventListener(TITLE_SWIPE_EVENT, title);
    window.addEventListener(PAGE_NOTES_SWIPE_EVENT, page);
    return () => { window.removeEventListener(CHANGED, refresh); window.removeEventListener(TITLE_SWIPE_EVENT, title); window.removeEventListener(PAGE_NOTES_SWIPE_EVENT, page); };
  }, []);
  const due = active ? dueSwipeTip(hasSideDocs, flags.title, flags.page) : null;
  useEffect(() => {
    setReady(false);
    if (!due) return;
    const timer = window.setTimeout(() => {
      const header = document.querySelector<HTMLElement>(".document-workspace > .document-workspace-header");
      setTop(Math.round(header?.getBoundingClientRect().bottom ?? 56));
      setReady(true);
    }, TIP_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [due]);
  if (!due || !ready) return null;
  const title = due === "title";
  return createPortal(<div className={`phone-swipe-tip is-${due}`} role="status" style={title ? { top: top + 8 } : undefined}>
    <span className="phone-swipe-tip-arrow" aria-hidden="true">←</span>
    <span>{title ? "Swipe the title for side docs" : "Swipe the page to read note titles"}</span>
    <button type="button" aria-label="Hide this tip" onClick={() => markSeen(title ? TITLE_KEY : PAGE_KEY)}>×</button>
  </div>, document.body);
}
