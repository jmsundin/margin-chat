import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import "./PhoneNotesList.css";
import { noteListPreview, plainNoteText } from "../lib/noteListPreview";
import type { NoteSheetRest } from "./DocumentMargin";

export interface PhoneNoteRow {
  id: string;
  name: string;
  ai?: boolean;
  pending?: boolean;
  /** A side document kept in the margin, not a note. */
  document?: boolean;
  /** A note about the whole page: it has no passage to quote. */
  whole?: boolean;
  /** The passage's words. */
  quote?: string;
  /** The note's words, read in the list when its row is opened. */
  text?: string;
}

/** The list's height when it opens, as a share of the screen: half, so the page stays in use above it. */
export const NOTES_LIST_DEFAULT = 0.5;

/** An arrow up and to the left: to the note's place in the page. */
export const JUMP_ICON = <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M12 12L4.5 4.5M4.5 10V4.5H10" /></svg>;

/**
 * Phones: every note of the page as a list, in a sheet that shares the screen with the page (the Notes button,
 * bottom left, opens it). Tapping a note's name opens it in place, to read without leaving your spot on the
 * page; the arrow on its row goes to the note in the page, shown in full beside its passage. Dragging the handle
 * resizes the sheet to any height: near the top it fills the screen, squeezed to its title bar it closes.
 */
export default function PhoneNotesList({ rows, label, rest, onJump, onClose }: {
  rows: PhoneNoteRow[];
  label: string;
  /** Where the sheet stays after a drag (the note sheet's own rule), given its height and the screen's. */
  rest: (height: number, viewport: number) => NoteSheetRest;
  onJump: (id: string) => void;
  onClose: () => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  /** Rows whose whole note shows, after "Show the rest". */
  const [whole, setWhole] = useState<ReadonlySet<string>>(() => new Set());
  const [share, setShare] = useState(NOTES_LIST_DEFAULT);
  const [full, setFull] = useState(false);
  /** The sheet's height in px while its handle is being dragged. */
  const [drag, setDrag] = useState<number | null>(null);
  const dragStart = useRef<{ pointer: number; y: number; height: number; moved: boolean } | null>(null);
  /** Set when a drag ends, so the click the browser sends after it does not also toggle full screen. */
  const dragged = useRef(false);
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [onClose]);

  const handleDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !sheetRef.current) return;
    if ((event.target as Element | null)?.closest?.(".note-sheet-size")) return; // the close button is a plain tap
    dragStart.current = { pointer: event.pointerId, y: event.clientY, height: sheetRef.current.getBoundingClientRect().height, moved: false };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* the pointer may already be gone */ }
  };
  const handleMove = (event: ReactPointerEvent<HTMLElement>) => {
    const start = dragStart.current;
    if (!start || start.pointer !== event.pointerId) return;
    const dy = event.clientY - start.y;
    if (!start.moved && Math.abs(dy) < 6) return;
    start.moved = true;
    event.preventDefault();
    setDrag(Math.max(40, Math.min(window.innerHeight, start.height - dy)));
  };
  const handleEnd = (event: ReactPointerEvent<HTMLElement>) => {
    const start = dragStart.current;
    if (!start || start.pointer !== event.pointerId) return;
    dragStart.current = null;
    if (!start.moved) return; // a tap: the click toggles full screen
    dragged.current = true;
    window.setTimeout(() => { dragged.current = false; }, 400);
    const height = Math.max(40, Math.min(window.innerHeight, start.height - (event.clientY - start.y)));
    setDrag(null);
    if (event.type === "pointercancel") return;
    const at = rest(height, window.innerHeight);
    if (at === "close" || at.mode === "min") { onClose(); return; }
    setFull(at.mode === "full");
    if (at.mode === "free") setShare(at.share);
  };
  const handleClick = () => {
    if (dragged.current) { dragged.current = false; return; }
    setFull((current) => !current);
  };

  const count = rows.length;
  return <div className={`phone-notes-list${full && drag === null ? " is-full" : ""}${drag !== null ? " is-dragging" : ""}`} ref={sheetRef}
    role="dialog" aria-label={label} data-note-sheet data-notes-list
    style={{ height: drag !== null ? `${drag}px` : full ? undefined : `${share * 100}dvh` }}>
    <div className="phone-notes-list-top" onPointerDown={handleDown} onPointerMove={handleMove} onPointerUp={handleEnd} onPointerCancel={handleEnd} onClick={handleClick}>
      <span className="phone-notes-list-count">{count === 1 ? "1 note" : `${count} notes`}</span>
      <button type="button" className="note-sheet-handle" aria-expanded={full}
        aria-label={full ? "Show the page above the list (or drag to resize)" : "Make the list full screen (or drag to resize)"}><span aria-hidden="true" /></button>
      <button type="button" className="note-sheet-size" aria-label="Close the list of notes" title="Close"
        onClick={(event) => { event.stopPropagation(); onClose(); }}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
      </button>
    </div>
    {rows.length ? <ul className="phone-notes-list-rows">
      {rows.map((row) => {
        const open = openId === row.id;
        const name = row.pending ? "Thinking…" : row.name;
        const text = row.text ? plainNoteText(row.text) : "";
        const preview = noteListPreview(row.text ?? "");
        const hint = row.quote ? `“${row.quote}”` : row.whole ? "About the whole page" : "";
        return <li key={row.id} className={`phone-notes-row${open ? " is-open" : ""}${row.ai ? " is-ai" : ""}${row.document ? " is-document" : ""}`} data-notes-row-id={row.id}>
          <div className="phone-notes-row-head">
            <button type="button" className="phone-notes-row-title" aria-expanded={open} onClick={() => setOpenId(open ? null : row.id)}>
              <span className="phone-notes-row-dot" aria-hidden="true" />
              <span className="phone-notes-row-words">
                <span className="phone-notes-row-name">{name}</span>
                {!open && hint ? <span className="phone-notes-row-hint">{hint}</span> : null}
              </span>
            </button>
            <button type="button" className="phone-notes-row-jump" aria-label={`Go to this ${row.document ? "document" : "note"} in the page: ${name}`} title="Go to it in the page"
              onClick={() => onJump(row.id)}>{JUMP_ICON}</button>
          </div>
          {open ? <div className="phone-notes-row-body">
            {hint ? <p className="phone-notes-row-quote">{hint}</p> : null}
            <p className="phone-notes-row-text">{text ? (whole.has(row.id) ? text : preview.shown) : row.pending ? "The AI is still writing this note." : "Nothing written yet."}</p>
            {text && preview.more && !whole.has(row.id) ? <button type="button" className="phone-notes-row-more"
              onClick={() => setWhole((current) => new Set(current).add(row.id))}>Show the rest</button> : null}
          </div> : null}
        </li>;
      })}
    </ul> : <p className="phone-notes-list-empty">No margin notes on this page yet.</p>}
  </div>;
}
