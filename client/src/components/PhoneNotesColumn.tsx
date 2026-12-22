import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import "./PhoneNotesColumn.css";

/** Fired on window when a swipe on the page brings its margin notes in (the first-time tips listen for it). */
export const PAGE_NOTES_SWIPE_EVENT = "margin:page-notes-swipe";
/** How far a finger has to move sideways on the page, and how much more sideways than up or down, to bring the notes in. */
export const PAGE_SWIPE_PX = 36;
export const PAGE_SWIPE_SLOPE = 1.6;

export interface PhoneNoteEntry {
  id: string;
  name: string;
  ai?: boolean;
  pending?: boolean;
  /** A side document kept in the margin, not a note. */
  document?: boolean;
}

type Where = { top: number; onScreen: boolean; page: string | null; anchored: boolean };

/**
 * Whether a sideways swipe from `target` that moves the content left belongs to something on the page that scrolls
 * sideways itself (a zoomed-in PDF, a wide table or code block) and isn't at its right end yet: then that scrolls first.
 */
export function scrollsSidewaysFirst(target: EventTarget | null, stop: Element): boolean {
  for (let element = target instanceof Element ? target : null; element && element !== stop; element = element.parentElement) {
    if (!(element instanceof HTMLElement) || element.scrollWidth <= element.clientWidth + 1) continue;
    const overflow = getComputedStyle(element).overflowX;
    if ((overflow === "auto" || overflow === "scroll") && element.scrollLeft + element.clientWidth < element.scrollWidth - 1) return true;
  }
  return false;
}

/** Whether a finger's move from where it went down reads as a swipe left (toward the notes) or right, or neither yet. */
export function pageSwipeDirection(dx: number, dy: number): "left" | "right" | "undecided" | "vertical" {
  if (Math.abs(dx) < PAGE_SWIPE_PX) return Math.abs(dy) >= PAGE_SWIPE_PX ? "vertical" : "undecided";
  if (Math.abs(dx) < Math.abs(dy) * PAGE_SWIPE_SLOPE) return "vertical";
  return dx < 0 ? "left" : "right";
}

function escapeId(value: string) {
  return typeof CSS !== "undefined" && CSS.escape ? CSS.escape(value) : value.replace(/["\\]/g, "\\$&");
}

/**
 * Phones: the page's margin notes, brought in from the right by a swipe left on the page (the title's swipe goes to
 * side documents). "On screen" lists the notes on what you're reading; "All" lists every note on the page by where it
 * is, like the contents. A tap opens a note right there to read and write; ⤢ makes it full screen; "Go to" scrolls
 * the page to its passage. A swipe right, a tap on the page beside it or Escape puts it away.
 */
export default function PhoneNotesColumn({ bodyRef, entries, label, onClose, onFullScreen, onLight, renderNote }: {
  bodyRef: RefObject<HTMLDivElement | null>;
  entries: PhoneNoteEntry[];
  label: string;
  onClose: () => void;
  onFullScreen: (id: string) => void;
  /** Lights the note's passage in the text (null puts it out). */
  onLight: (id: string | null) => void;
  renderNote: (id: string) => ReactNode;
}) {
  const [where, setWhere] = useState<Record<string, Where>>({});
  const [top, setTop] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [tab, setTab] = useState<"screen" | "all" | null>(null);
  const columnRef = useRef<HTMLDivElement>(null);

  const measure = useCallback(() => {
    const body = bodyRef.current;
    if (!body) return;
    const view = body.getBoundingClientRect();
    const next: Record<string, Where> = {};
    for (const entry of entries) {
      const anchor = body.querySelector<HTMLElement>(`[data-annotation-branches*='"${escapeId(entry.id)}"']`);
      const rect = anchor?.getBoundingClientRect();
      if (!anchor || !rect || (rect.width === 0 && rect.height === 0 && !anchor.classList.contains("vault-pdf-page-spot"))) {
        next[entry.id] = { top: -1, onScreen: true, page: null, anchored: false };
        continue;
      }
      next[entry.id] = {
        top: rect.top - view.top + body.scrollTop,
        onScreen: rect.bottom > view.top && rect.top < view.bottom,
        page: anchor.closest<HTMLElement>("[data-pdf-page]")?.dataset.pdfPage ?? null,
        anchored: true,
      };
    }
    setWhere(next);
  }, [bodyRef, entries]);

  // Just under the app's header, which stays put while the notes are out.
  useLayoutEffect(() => {
    const header = document.querySelector<HTMLElement>(".document-workspace > .document-workspace-header");
    setTop(Math.max(0, Math.round(header?.getBoundingClientRect().bottom ?? 0)));
    measure();
  }, [measure]);

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    let frame = 0;
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; measure(); }); };
    body.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { body.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); cancelAnimationFrame(frame); };
  }, [bodyRef, measure]);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (openId) setOpenId(null); else onClose();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [openId, onClose]);

  useEffect(() => { onLight(openId); }, [openId]);
  // The page's floating buttons (+, back to top) would sit over the notes.
  useEffect(() => {
    document.documentElement.classList.add("has-phone-notes");
    return () => document.documentElement.classList.remove("has-phone-notes");
  }, []);
  useEffect(() => () => onLight(null), []);

  // A swipe right on the column puts it away (a swipe inside a note's own sideways-scrolling text scrolls that instead).
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const touchStart = (event: React.TouchEvent) => {
    swipe.current = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
  };
  const touchMove = (event: React.TouchEvent) => {
    const start = swipe.current;
    if (!start) return;
    const direction = pageSwipeDirection(event.touches[0].clientX - start.x, event.touches[0].clientY - start.y);
    if (direction === "undecided") return;
    swipe.current = null;
    if (direction === "right") onClose();
  };

  const sorted = [...entries].sort((a, b) => (where[a.id]?.top ?? -1) - (where[b.id]?.top ?? -1));
  const onScreen = sorted.filter((entry) => where[entry.id]?.onScreen ?? true);
  const shownTab = tab ?? (onScreen.length || !entries.length ? "screen" : "all");
  const list = shownTab === "screen" ? onScreen : sorted;
  const pages = new Set(onScreen.map((entry) => where[entry.id]?.page).filter(Boolean));
  const screenName = pages.size === 1 ? `Page ${[...pages][0]}` : "On screen";

  const goTo = (id: string) => {
    const body = bodyRef.current, place = where[id];
    if (!body || !place?.anchored) return;
    body.scrollTo({ top: Math.max(0, place.top - body.clientHeight / 3), behavior: "smooth" });
    onLight(id);
  };

  let lastGroup: string | null | undefined;
  return <>
    <button type="button" className="phone-notes-backdrop" style={{ top }} aria-label="Back to the page" onClick={onClose} />
    <div className="phone-notes-column" ref={columnRef} style={{ top }} role="dialog" aria-label={label} data-note-sheet
      onTouchStart={touchStart} onTouchMove={touchMove}>
      <div className="phone-notes-tabs" role="tablist" aria-label="Show">
        <button type="button" role="tab" aria-selected={shownTab === "screen"} onClick={() => setTab("screen")}>{screenName} · {onScreen.length}</button>
        <button type="button" role="tab" aria-selected={shownTab === "all"} onClick={() => setTab("all")}>All · {entries.length}</button>
        <button type="button" className="phone-notes-close" aria-label="Put the notes away" title="Close" onClick={onClose}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" /></svg>
        </button>
      </div>
      <div className="phone-notes-list" role="tabpanel">
        {!list.length ? <p className="phone-notes-empty">{entries.length
          ? "No notes on what's on screen. All lists every note on this page."
          : "No margin notes here yet. Select some words, or tap +, to start one."}</p> : null}
        {list.map((entry) => {
          const place = where[entry.id];
          const group = shownTab === "all" ? (!place?.anchored ? "About this document" : place.page ? `Page ${place.page}` : null) : null;
          const heading = group && group !== lastGroup ? <h3 className="phone-notes-group">{group}</h3> : null;
          lastGroup = group;
          const open = openId === entry.id;
          const here = shownTab === "all" && place?.onScreen && place.anchored;
          return <div key={entry.id}>
            {heading}
            <div className={`phone-note${open ? " is-open" : ""}${entry.ai ? " is-ai" : ""}${here ? " is-here" : ""}`} data-phone-note-id={entry.id}>
              <div className="phone-note-head">
                <button type="button" className="phone-note-name" aria-expanded={open} onClick={() => setOpenId(open ? null : entry.id)}>
                  {entry.pending ? "Thinking…" : entry.name}
                </button>
                {open ? <button type="button" className="phone-note-icon" aria-label="Full screen" title="Full screen" onClick={() => onFullScreen(entry.id)}>
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9" /></svg>
                </button> : null}
              </div>
              {open ? <div className="phone-note-body">{renderNote(entry.id)}</div> : null}
              {open && place?.anchored && !place.onScreen ? <button type="button" className="phone-note-go" onClick={() => goTo(entry.id)}>
                {place.page ? `Go to page ${place.page}` : "Go to its passage"}</button> : null}
            </div>
          </div>;
        })}
      </div>
    </div>
  </>;
}
