import OpenBesideIcon from "./OpenBesideIcon";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import "./DocumentMargin.css";
import { MobileKeyboardDirect, useMobileKeyboard } from "./MobileKeyboard";
import PhoneNotePills, { PAGE_NOTES_SWIPE_EVENT, PhoneNotesButton, pageSwipeDirection, scrollsSidewaysFirst } from "./PhoneNotePills";
import PhoneNotesList, { JUMP_ICON } from "./PhoneNotesList";
import { arrowHeadPath, gutterLinePath, gutterStart, passageLineEnd, passageLinePath } from "../lib/marginNoteLines";
import { orderNoteRows } from "../lib/noteListPreview";
import { DEFAULT_NOTEBOOK_PREFS, readNotebookPrefs, subscribeNotebookPrefs } from "../lib/notebookPrefs";

export interface DocumentMarginItem {
  id: string;
  /** False for a note about the whole document: it sits at the top of the margin. */
  anchored: boolean;
  node: ReactNode;
  /** What a mark's button says, in marks mode. */
  label?: string;
  /** Written by the AI, so its mark shows in the AI's ink. */
  ai?: boolean;
  /** The AI is still writing it: its passage gets a wavy underline that fills like a loading bar. */
  pending?: boolean;
  /**
   * A written note (not a card such as a checked claim): when a page has more than one, each folds
   * to one line, its `label`, level with its passage, and opens when clicked.
   */
  foldable?: boolean;
  /** Opens the note beside the page; a folded line shows the button when you point at it. */
  onOpenBeside?: () => void;
  /** The note's name (the AI names a note once it has words); unset while it still has a placeholder name. */
  title?: string;
  /** When the note was started, shown under its name while it's open. */
  createdAt?: string;
  /**
   * Notes on notes: the notes under the one open on top, from the margin's own note down. Each shows as
   * a strip above the open note; clicking one steps back to it. `title`, `createdAt` and `node` are the top note's.
   */
  stack?: { id: string; label: string; onOpen: () => void }[];
  /** Room the open note needs beyond the usual note width: the narrow margin for its own notes. */
  extraWidth?: number;
  /** The width this note was resized to (drag its corner); unset, it opens at the margin's usual note width. */
  width?: number;
  /** A side document kept in the margin (not a note): its card ends with "Open as page", which is `onOpenBeside`. */
  kind?: "document";
  /** A side document that is open as a page beside this one: its title stays in the margin, lit, and clicking it goes to that page. */
  beside?: boolean;
  /** The note's words, as text: what its row shows when opened in the phone's list of notes. */
  text?: string;
  /** The words of the passage the note is on, shown with it in the phone's list of notes. */
  quote?: string;
}

interface Props {
  bodyRef: RefObject<HTMLDivElement | null>;
  documentId: string;
  label: string;
  items: DocumentMarginItem[];
  width: number;
  activeId?: string;
  /** The note being read or written in, when it is a note inside `activeId`: opening it reopens `activeId`. */
  activeNoteKey?: string;
  /** The track's height in the body's scroll coordinates, so the body can scroll to the last note. */
  onHeightChange: (height: number) => void;
  /** Marks only: a dot beside each passage instead of the note; clicking a dot opens its note over the page's edge. */
  marks?: boolean;
  /** The width of an opened note in marks mode. */
  noteWidth?: number;
  /** Marks only: how much wider the margin is while its open note needs the room, so the page can give it up. */
  onWidenChange?: (extra: number) => void;
  /** Full screen: the margin is exactly `width` wide (its edge resizes it) and its notes fill it, never widening it or moving left of the text. */
  fixedWidth?: boolean;
}

/** `left` is the note's x from the margin's left edge; set only for a note moved to the left of the text. */
type Placement = { top: number; anchorTop: number | null; left?: number; line?: AnchorLine };
/** The passage's first line, where its note's curve starts: x from the margin's left edge, y in the track. */
type AnchorLine = { start: number; end: number; y: number; bottom?: number };
/** The left column: where its notes start and how wide they are, from the margin's left edge; null when there's no room. */
type LeftColumn = { x: number; width: number; textX: number } | null;
const GAP = 8;
/** Between folded notes: just enough that notes on neighbouring lines don't touch. */
const FOLDED_GAP = 2;
/** Room on the left of the cards for the line back to each passage. */
export const DOCUMENT_MARGIN_GUTTER = 22;
/** The margin's width in bubbles mode: room for a short bubble with the first words of each note. */
export const DOCUMENT_MARKS_WIDTH = 136;
/** An open note never squeezes its page narrower than this to fit in the margin. */
const PAGE_MIN_WIDTH = 360;
/** Breathing room kept right of an open note, before the window's edge. */
const NOTE_RIGHT_SLACK = 8;
/** Full screen: room left beside a note that fills the margin (the bubble's inset and a little air on the right). */
const FIXED_NOTE_INSET = 16;
/**
 * On a phone the margin takes no room: a note on a passage is that passage, underlined, and a tap on it
 * opens the note. Every note also has a tab tucked part-way off the screen's edge, level with its passage (a note
 * about the whole page: at the top), showing the first letters of its title; the tabs slide out to show their
 * whole titles when you swipe them left (or tap one).
 */
export const DOCUMENT_MARKS_PHONE_WIDTH = 0;
/** How far a finger has to move sideways on the phone's note tabs to slide them out or back in. */
export const TAB_SWIPE_PX = 24;
/** Gap kept between the end of the page's text and a tucked tab, and the narrowest a tucked tab gets. */
export const TAB_TEXT_GAP_PX = 4;
export const TAB_MIN_PEEK_PX = 14;

/** How much of a tucked tab shows: the margin to the right of the page's text, less a small gap. */
export function tabPeekWidth(edgeRight: number, textRight: number): number {
  return Math.max(TAB_MIN_PEEK_PX, Math.round(edgeRight - textRight - TAB_TEXT_GAP_PX));
}
const MARK_SIZE = 26;
/** Between bubbles on neighbouring lines. */
const BUBBLE_GAP = 4;
/** Between notes shown open beside the page: room enough that each reads as its own note, with a faint rule halfway. */
const SHOWN_GAP = 30;
/** Between titles resting in the margin, with a faint rule halfway. */
const TITLE_GAP = 14;
/** Where a shown note's name is, from the note's top-left in the margin: its first line's middle, just before its first letter. */
const SHOWN_HEAD = { x: 9, y: 9 };
/** Where the notes' slots start, from the margin's left edge, with a mouse (.document-margin-mark-slot in DocumentMargin.css). */
const SLOT_LEFT = 4;
/** Where a resting title's dot is, from the title's top-left in the margin: its line to the passage ends just before it. */
const TITLE_DOT = { x: 5, y: 10 };
/** How long a passage stays lit after a jump to it. */
const JUMP_LIT_MS = 2400;
/** A note pushed this far below its passage on the right goes to the left of the text instead, when there's room. */
const CROWDED = 40;
const LEFT_MIN_WIDTH = 150;
const LEFT_PAD = 16;
/** Where a note's dot sits from its top (see .margin-document-frame::before in quiet-page.css). */
const NOTE_DOT_Y = 22;

/** Beside the page: which notes and documents are open in each document's margin, kept while the app is open. */
const shownByDocument = new Map<string, string[]>();

/** What a bubble says: the note's name once it has one, otherwise its first words, without the markdown that starts a line. */
function bubbleText(item: DocumentMarginItem) {
  if (item.title?.trim()) return item.title.trim();
  const text = (item.label ?? "").replace(/^\s*(?:#{1,6}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|>\s*|\d+[.)]\s+)/, "").replace(/[*_`~]+/g, "").trim();
  return text || (item.pending ? "Thinking…" : item.kind === "document" ? "Untitled document" : "Margin note");
}

/** "Today, 2:45 PM", "Yesterday, 9:10 AM", "Nov 18, 2:45 PM", or with the year when it isn't this year. */
export function noteTimeLabel(iso: string | undefined, now = new Date()): string {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return "";
  const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((day(now) - day(date)) / 86_400_000);
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  const sameYear = date.getFullYear() === now.getFullYear();
  return `${date.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) })}, ${time}`;
}

/**
 * The top of an open note: its name and when it was started, quietly, above the words.
 * A note about the whole document says so under its name.
 */
function NoteHead({ item, onFold, onJump }: { item: DocumentMarginItem; onFold?: () => void; onJump?: () => void }) {
  const time = noteTimeLabel(item.createdAt);
  const title = item.title?.trim();
  const name = title || (item.pending ? "Thinking…" : item.kind === "document" ? "Untitled document" : "New note");
  const head = onFold ? <button type="button" className={`document-margin-note-title is-fold${title ? "" : " is-unnamed"}`} aria-expanded={true}
    aria-label={`Fold to its title: ${name}`} title="Fold to its title" onClick={onFold}>{name}</button>
    : <span className={`document-margin-note-title${title ? "" : " is-unnamed"}`}>{name}</span>;
  return <div className="document-margin-note-head">
    {onJump ? <div className="document-margin-note-row">{head}<JumpButton item={item} name={name} onJump={onJump} /></div> : head}
    <span className="document-margin-note-time">{[item.anchored ? "" : "About this document", time].filter(Boolean).join(" · ")}</span>
  </div>;
}

/**
 * Jump to context, on the right of each note: the page scrolls to the note's passage, the passage lights
 * and the note shows open beside it. A note about the whole page goes to the top of the page.
 */
function JumpButton({ item, name, onJump, onTitle = false, onPointerEnter, onPointerLeave }: {
  item: DocumentMarginItem; name: string; onJump: () => void; onTitle?: boolean; onPointerEnter?: () => void; onPointerLeave?: () => void;
}) {
  const where = item.anchored ? "Go to its passage in the page" : "Go to the top of the page";
  return <button type="button" className={`document-margin-jump${onTitle ? " is-on-title" : ""}`} aria-label={`${where}: ${name}`} title={where}
    data-margin-jump-id={item.id} onClick={onJump} onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave}>{JUMP_ICON}</button>;
}

/** The notes under the open one, as strips stacked above it, each a step back. */
function NoteStackStrips({ item }: { item: DocumentMarginItem }) {
  if (!item.stack?.length) return null;
  return <div className="note-stack-strips" role="navigation" aria-label="Notes under this one">
    {item.stack.map((layer, index) => <button key={layer.id} type="button" className="note-stack-strip"
      style={{ paddingLeft: `${10 + index * 8}px` }} title={`Back to: ${layer.label}`} aria-label={`Back to note: ${layer.label}`} onClick={layer.onOpen}>
      <span className="note-stack-strip-text">{layer.label}</span>
    </button>)}
  </div>;
}

/** How far in from the note's left edge its dot is: past the editor's gutter, or at the edge without a quiet page. */
function noteDotX(aside: HTMLElement | null) {
  if (!aside?.closest(".is-quiet-page")) return 4;
  return typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse), (max-width: 700px)").matches ? 6 : 38;
}

/** Where the free room left of the text ends: the pane to the left, or the edge of the canvas. */
function leftBound(aside: HTMLElement) {
  const slot = aside.closest<HTMLElement>(".panel-slot") ?? aside.closest<HTMLElement>(".chat-panel");
  const before = slot?.previousElementSibling;
  if (before instanceof HTMLElement && before.offsetWidth) return before.getBoundingClientRect().right;
  const canvas = slot?.parentElement ?? aside.parentElement;
  return canvas ? Math.max(0, canvas.getBoundingClientRect().left) : 0;
}

/** The free room left of the text, from the margin's left edge, or null when it's too narrow for a note. */
function leftColumn(body: HTMLElement, aside: HTMLElement | null, width: number): LeftColumn {
  const text = body.querySelector<HTMLElement>(".live-document-host .cm-content") ?? body.querySelector<HTMLElement>(".live-document-host");
  if (!aside || !text) return null;
  const asideLeft = aside.getBoundingClientRect().left;
  const textLeft = text.getBoundingClientRect().left;
  const noteWidth = Math.min(width - DOCUMENT_MARGIN_GUTTER - 10, textLeft - leftBound(aside) - LEFT_PAD - DOCUMENT_MARGIN_GUTTER);
  if (noteWidth < LEFT_MIN_WIDTH) return null;
  const textX = textLeft - asideLeft;
  return { x: textX - DOCUMENT_MARGIN_GUTTER - noteWidth, width: noteWidth, textX };
}

/** Where the page's text ends on the right, in window coordinates: its first line's right edge, without that line's padding. */
function textRightEdge(body: HTMLElement) {
  const line = body.querySelector(".cm-line, .live-document-block, p");
  const box = line instanceof HTMLElement ? line.getBoundingClientRect() : null;
  if (line && box && box.width > 0) return box.right - (parseFloat(getComputedStyle(line).paddingRight) || 0);
  return body.getBoundingClientRect().right - (parseFloat(getComputedStyle(body).paddingRight) || 0);
}

/**
 * Jump to context: scrolls the page so the note's passage shows in the upper part of what can be seen (on a
 * phone, above the note's sheet). A passage already there stays put; a note about the whole page goes to the top.
 */
function scrollToPassage(body: HTMLElement, id: string, anchored: boolean, underSheet: boolean) {
  const mark = anchored ? anchorMarks(body, id)[0] : undefined;
  if (!mark) { if (!anchored) body.scrollTo({ top: 0, behavior: "smooth" }); return; }
  const view = body.getBoundingClientRect(), rect = mark.getBoundingClientRect();
  const sheet = underSheet ? document.querySelector<HTMLElement>(".note-sheet:not(.is-side)")?.getBoundingClientRect() : undefined;
  const header = underSheet ? document.querySelector<HTMLElement>(".document-workspace > .document-workspace-header")?.getBoundingClientRect() : undefined;
  const from = Math.max(view.top, header && header.bottom > 0 ? header.bottom : 0) + 8;
  const to = Math.min(view.bottom, sheet?.top ?? view.bottom) - 48;
  if (to <= from || (rect.top >= from && rect.top <= from + (to - from) * 0.6)) return;
  body.scrollBy({ top: rect.top - (from + (to - from) / 3), behavior: "smooth" });
}

/** The note a tap or pointer is on: the first of the passage's notes that is in this margin. */
function noteAtTarget(body: HTMLElement, target: EventTarget | null, ids: readonly string[]) {
  const mark = target instanceof Element ? target.closest<HTMLElement>(".message-anchor[data-annotation-branches]") : null;
  if (!mark || !body.contains(mark)) return null;
  try {
    const found: unknown = JSON.parse(mark.dataset.annotationBranches ?? "[]");
    return Array.isArray(found) ? found.find((id): id is string => typeof id === "string" && ids.includes(id)) ?? null : null;
  } catch { return null; }
}

function anchorMarks(body: HTMLElement, id: string) {
  // A checked claim's card sits beside the claim's own words.
  const claims = [...body.querySelectorAll<HTMLElement>("[data-ratchet-claim]")].filter((element) => element.dataset.ratchetClaim === id);
  if (claims.length) return claims;
  return [...body.querySelectorAll<HTMLElement>("[data-annotation-branches]")].filter((element) => {
    try { return (JSON.parse(element.dataset.annotationBranches ?? "[]") as unknown[]).includes(id); } catch { return false; }
  });
}

/**
 * Beside an HTML page the page itself never scrolls (it fills the panel), so the margin scrolls on
 * its own there: otherwise a long note, or many notes, run off the bottom with no way to reach them.
 */
function scrollsItself(aside: HTMLElement) {
  return getComputedStyle(aside).overflowY === "auto";
}

/** How far an open note can widen past the margin's right edge: up to the window's edge, but
 *  never over another document open beside this one (a side document or a note opened beside). */
export function freeRoomRight(aside: HTMLElement, gap = 16) {
  const rect = aside.getBoundingClientRect();
  let edge = window.innerWidth;
  const own = aside.closest(".panel-slot");
  if (own) {
    for (const slot of document.querySelectorAll<HTMLElement>(".panel-slot")) {
      if (slot === own || slot.contains(own) || own.contains(slot)) continue;
      const box = slot.getBoundingClientRect();
      if (box.width <= 0 || box.bottom <= rect.top || box.top >= rect.bottom) continue;
      if (box.left >= rect.right - 1) edge = Math.min(edge, box.left);
    }
  }
  return Math.max(0, edge - rect.right - gap);
}

/** Scrolling up or down inside a note that can still scroll belongs to that note. */
function scrollsInside(target: EventTarget | null, stop: Element, deltaY: number) {
  for (let element = target instanceof Element ? target : null; element && element !== stop; element = element.parentElement) {
    if (element.scrollHeight <= element.clientHeight + 1) continue;
    const overflow = getComputedStyle(element).overflowY;
    if (overflow !== "auto" && overflow !== "scroll") continue;
    if (deltaY < 0 ? element.scrollTop > 0 : element.scrollTop + element.clientHeight < element.scrollHeight - 1) return true;
  }
  return false;
}

/**
 * How an open bubble note fits in the margin: `room` is the space from the margin's left edge to
 * the window (or the next document), `page` the page's width before widening. The margin widens
 * by `widen` (taken from the page, which keeps at least PAGE_MIN_WIDTH) and the note is `width` wide.
 */
export function openNoteFit(room: number, page: number, noteWidth: number) {
  const widen = Math.min(Math.max(0, page - PAGE_MIN_WIDTH), Math.max(0, Math.ceil(noteWidth + NOTE_RIGHT_SLACK - room)));
  return { widen, width: Math.max(0, Math.min(noteWidth, room + widen - NOTE_RIGHT_SLACK)) };
}

/**
 * Whether a tap leaves the open note open: taps inside the margin, in a menu or dialog the note
 * opened, on the phone's keyboard button and writing bar (which a note needs to be typed in), and in
 * the phone's Ask AI prompt, which opens over the keyboard outside the note.
 */
export function keepsNoteOpen(aside: HTMLElement | null, target: EventTarget | null): boolean {
  const element = target instanceof Element ? target : null;
  if (!element) return true;
  return Boolean(aside?.contains(element)
    // The phone's caret and selection menus float over the note from document.body: tapping their Ask AI, Paste or Select
    // inside a note acts on the note, so it must not count as a tap outside (that closed the note and lost the Ask AI prompt).
    || element.closest("[role=menu], [role=dialog], .selection-toolbar-row, .caret-actions, .mobile-selection-actions, [data-mobile-keyboard-toggle], [data-mobile-keyboard-bar], [data-mobile-composer], [data-note-sheet]"));
}

/**
 * Where a note sheet stays after its handle is dragged: wherever it is let go, at any height.
 * Let go near the top, it fills the screen; squeezed down to its title bar or below, it leaves the screen. Heights are shares of the screen's height.
 */
export const NOTE_SHEET_DEFAULT = 0.52;
/** Height in px of a minimized sheet: the handle row and the note's title. */
export const NOTE_SHEET_MIN_PX = 92;
export type NoteSheetRest = { mode: "free"; share: number } | { mode: "min" } | { mode: "full" } | "close";
export function noteSheetRest(height: number, viewport: number): NoteSheetRest {
  if (viewport <= 0) return { mode: "free", share: NOTE_SHEET_DEFAULT };
  // Squeezed down to its title bar or below, the sheet leaves the screen (Jon 12-17: minimized means gone).
  if (height <= NOTE_SHEET_MIN_PX + 24) return "close";
  if (height >= viewport - 40) return { mode: "full" };
  return { mode: "free", share: height / viewport };
}

/** Phones open a note as a sheet from the bottom of the screen, over the page, instead of beside its dot. */
const NOTE_SHEET_QUERY = "(max-width: 900px)";
function useNoteSheet(marks: boolean) {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(NOTE_SHEET_QUERY).matches);
  useEffect(() => {
    if (!marks || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(NOTE_SHEET_QUERY);
    const sync = () => setNarrow(query.matches);
    sync();
    query.addEventListener?.("change", sync);
    return () => query.removeEventListener?.("change", sync);
  }, [marks]);
  return marks && narrow;
}

/**
 * The document's right margin. Each note sits level with the passage it was written on and
 * scrolls with the text; notes about the whole document come first, at the top. When notes
 * would overlap, later ones move down and a line keeps them tied to their passage.
 */
export default function DocumentMargin({ bodyRef, documentId, label, items, width, activeId, activeNoteKey, onHeightChange, marks = false, noteWidth = 280, onWidenChange, fixedWidth = false }: Props) {
  const asideRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Record<string, HTMLElement | null>>({});
  const [placements, setPlacements] = useState<Record<string, Placement>>({});
  const [left, setLeft] = useState<LeftColumn>(null);
  /** Beside the page: where the lines to the notes start on the page's side of the gutter, as x from the margin's left edge. */
  const [gutterX, setGutterX] = useState(-6);
  /** Where the notes' slots start, from the margin's left edge: 4px, or further left on a touch screen (see DocumentMargin.css). */
  const [slotLeft, setSlotLeft] = useState(SLOT_LEFT);
  const [height, setHeight] = useState(0);
  const [hoverId, setHoverId] = useState<string | null>(null);
  /** The note whose passage the pointer is on: it lights up here, in place of a hover card over the text. */
  const [passageHoverId, setPassageHoverId] = useState<string | null>(null);
  /** Marks mode: the note opened from its dot. */
  const [openId, setOpenId] = useState<string | null>(null);
  /** On phones the open note is a sheet: half the screen, so its passage stays in view above it, or all of it. */
  const sheet = useNoteSheet(marks);
  /** Beside the page (not on a phone) every note shows open, as words in the margin: no bubble to click first. */
  const beside = marks && !sheet;
  const notebook = useSyncExternalStore(subscribeNotebookPrefs, readNotebookPrefs, () => DEFAULT_NOTEBOOK_PREFS);
  /**
   * Beside the page every note and side document rests as its title, level with its passage, in a margin
   * about as wide as a book's. Clicking a title opens it right there (the margin widens for it); clicking
   * its name folds it again. Settings choose whether opening one folds the others or they stay open.
   * Opening a side document as a page folds them all, so the margin between the two pages is narrow again.
   */
  const [shown, setShown] = useState<string[]>(() => shownByDocument.get(documentId) ?? []);
  useEffect(() => { shownByDocument.set(documentId, shown); }, [documentId, shown]);
  const besideIds = new Set(items.filter((item) => item.beside).map((item) => item.id));
  const isShown = (id: string) => beside && shown.includes(id) && !besideIds.has(id);
  const shownKey = beside ? items.filter((item) => isShown(item.id)).map((item) => item.id).join("|") : "";
  const oneCard = notebook.marginCards === "one";
  const show = useCallback((id: string) => setShown((current) => current.includes(id) ? current : oneCard ? [id] : [...current, id]), [oneCard]);
  const fold = useCallback((id: string) => setShown((current) => current.filter((each) => each !== id)), []);
  useEffect(() => { if (oneCard) setShown((current) => current.length > 1 ? current.slice(-1) : current); }, [oneCard]);
  /** Settings can open the phone note from the right side instead, leaving a strip of the page on the left. */
  const sideSheet = notebook.phoneNotesFrom === "side";
  /** The sheet's height: a share of the screen ("free", any height), its title bar alone ("min"), or the whole screen ("full"). */
  const [sheetMode, setSheetMode] = useState<"free" | "min" | "full">("free");
  /** The free height to come back to from minimized or full screen. */
  const [sheetShare, setSheetShare] = useState(NOTE_SHEET_DEFAULT);
  const sheetFull = sheetMode === "full";
  const sheetMin = sheetMode === "min";
  /** The sheet's height in px while its handle is being dragged. */
  const [sheetDrag, setSheetDrag] = useState<number | null>(null);
  const sheetDragStart = useRef<{ pointer: number; y: number; height: number; moved: boolean } | null>(null);
  /** Set when a drag ends, so the click the browser sends after it does not also toggle the sheet. */
  const sheetDragged = useRef(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!openId) { setSheetMode("free"); setSheetShare(NOTE_SHEET_DEFAULT); setSheetDrag(null); } }, [openId]);
  const sheetHandleDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !sheetRef.current) return;
    if ((event.target as Element | null)?.closest?.(".note-sheet-size")) return; // minimize / maximize buttons are plain taps
    sheetDragStart.current = { pointer: event.pointerId, y: event.clientY, height: sheetRef.current.getBoundingClientRect().height, moved: false };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* the pointer may already be gone */ }
  };
  const sheetHandleMove = (event: ReactPointerEvent<HTMLElement>) => {
    const start = sheetDragStart.current;
    if (!start || start.pointer !== event.pointerId) return;
    const dy = event.clientY - start.y;
    if (!start.moved && Math.abs(dy) < 6) return;
    start.moved = true;
    event.preventDefault();
    setSheetDrag(Math.max(40, Math.min(window.innerHeight, start.height - dy)));
  };
  const sheetHandleEnd = (event: ReactPointerEvent<HTMLElement>) => {
    const start = sheetDragStart.current;
    if (!start || start.pointer !== event.pointerId) return;
    sheetDragStart.current = null;
    if (!start.moved) return; // a tap: the click toggles full screen
    sheetDragged.current = true;
    window.setTimeout(() => { sheetDragged.current = false; }, 400);
    const height = Math.max(40, Math.min(window.innerHeight, start.height - (event.clientY - start.y)));
    setSheetDrag(null);
    if (event.type === "pointercancel") return;
    const rest = noteSheetRest(height, window.innerHeight);
    if (rest === "close") { setOpenId(null); return; }
    setSheetMode(rest.mode);
    if (rest.mode === "free") setSheetShare(rest.share);
  };
  /** A drag ends without a click; only a plain tap on the handle toggles full screen. */
  const sheetHandleClick = (_event: ReactMouseEvent<HTMLElement>) => {
    if (sheetDragged.current) { sheetDragged.current = false; return; }
    setSheetMode((mode) => mode === "full" ? "free" : "full");
  };
  const frame = useRef(0);
  const itemKey = items.map((item) => `${item.id}:${item.anchored ? 1 : 0}`).join("|");
  // Clicking a note opens it a little wider, and only then is its line back to the passage drawn.
  const [expandedId, setExpandedId] = useState<string | null>(null);
  /** With more than one note, every note but the open one folds to a line beside its passage. */
  const folds = !marks && items.filter((item) => item.foldable).length > 1;
  const isFolded = (item: DocumentMarginItem) => folds && Boolean(item.foldable) && item.id !== expandedId;
  const foldedKey = items.filter(isFolded).map((item) => item.id).join("|");
  const heightCallback = useRef(onHeightChange);
  heightCallback.current = onHeightChange;

  const syncScroll = useCallback(() => {
    const body = bodyRef.current, track = trackRef.current;
    if (body && track) track.style.transform = `translateY(${-body.scrollTop}px)`;
  }, [bodyRef]);

  const layout = useCallback(() => {
    const body = bodyRef.current;
    if (!body) return;
    const bodyTop = body.getBoundingClientRect().top - body.scrollTop;
    const start = Number.parseFloat(getComputedStyle(body).paddingTop) || GAP;
    const asideLeft = asideRef.current?.getBoundingClientRect().left ?? 0;
    const folded = new Set(foldedKey ? foldedKey.split("|") : []);
    const measured = items.map((item, index) => {
      const found = item.anchored ? anchorMarks(body, item.id) : [];
      const mark = found[0];
      // The passage's first line: its words run from the first box's left to the last box on that line.
      const boxes = found.flatMap((element) => [...element.getClientRects()]).filter((box) => box.width > 0);
      const first = boxes[0];
      const onLine = first ? boxes.filter((box) => Math.abs(box.top - first.top) < first.height / 2) : [];
      const line = first ? { start: Math.round(Math.min(...onLine.map((box) => box.left)) - asideLeft),
        end: Math.round(Math.max(...onLine.map((box) => box.right)) - asideLeft), y: Math.round(first.top + first.height / 2 - bodyTop),
        bottom: Math.round(first.top + first.height - bodyTop) } : undefined;
      return { id: item.id, index, anchorTop: mark ? mark.getBoundingClientRect().top - bodyTop : null, line,
        folded: folded.has(item.id), height: marks ? itemRefs.current[item.id]?.offsetHeight || MARK_SIZE : itemRefs.current[item.id]?.offsetHeight ?? 0 };
    });
    // Whole-document notes (and notes whose passage is gone) first, then notes in passage order.
    measured.sort((a, b) => (a.anchorTop === null ? -1 : 0) - (b.anchorTop === null ? -1 : 0)
      || (a.anchorTop ?? 0) - (b.anchorTop ?? 0) || a.index - b.index);
    // When the right margin is crowded, a note goes to the left of the text, level with its passage.
    const column = marks || fixedWidth ? null : leftColumn(body, asideRef.current, width);
    let cursor = start, leftCursor = start;
    const next: Record<string, Placement> = {};
    for (const item of measured) {
      // A folded note's one line sits on its passage's first line, centred on it.
      const wanted = item.anchorTop === null ? start
        // A folded note's line and a bubble sit on their passage's first line, centred on it.
        : isShown(item.id) ? item.anchorTop - 4
        : beside ? (item.line ? item.line.y - 10 : item.anchorTop)
        : item.folded || marks ? (item.line ? item.line.y - item.height / 2 : item.anchorTop)
        : item.anchorTop - 4;
      const gap = item.folded ? FOLDED_GAP : isShown(item.id) ? SHOWN_GAP : beside ? TITLE_GAP : GAP;
      const top = Math.max(cursor, wanted);
      const leftTop = Math.max(leftCursor, wanted);
      // A folded line just steps down under the open note: sending it across the page would be a jump.
      if (column && !item.folded && item.anchorTop !== null && top - wanted > CROWDED && leftTop < top) {
        next[item.id] = { top: leftTop, anchorTop: item.anchorTop, left: column.x, line: item.line };
        leftCursor = leftTop + item.height + gap;
        continue;
      }
      next[item.id] = { top, anchorTop: item.anchorTop, line: item.line };
      cursor = top + item.height + (marks && !beside ? BUBBLE_GAP : gap);
    }
    let end = Math.max(cursor, leftCursor);
    // An open note hangs below its bubble, out of the flow: the page must still scroll to its last line.
    if (marks) for (const [id, placement] of Object.entries(next)) {
      const note = itemRefs.current[id]?.parentElement?.querySelector<HTMLElement>(":scope > .document-margin-mark-note");
      if (note) end = Math.max(end, placement.top + note.offsetTop + note.offsetHeight + GAP);
    }
    setPlacements((current) => JSON.stringify(current) === JSON.stringify(next) ? current : next);
    setLeft((current) => JSON.stringify(current) === JSON.stringify(column) ? current : column);
    if (beside) {
      const gutter = gutterStart(textRightEdge(body), asideLeft);
      setGutterX((current) => current === gutter ? current : gutter);
      const slot = trackRef.current?.querySelector<HTMLElement>(":scope > .document-margin-mark-slot");
      if (slot) setSlotLeft((current) => current === slot.offsetLeft ? current : slot.offsetLeft);
    }
    setHeight((current) => current === end ? current : end);
    syncScroll();
  }, [bodyRef, itemKey, foldedKey, syncScroll, marks, width, openId, beside, shownKey, fixedWidth]);

  const schedule = useCallback(() => {
    window.cancelAnimationFrame(frame.current);
    frame.current = window.requestAnimationFrame(layout);
  }, [layout]);

  useLayoutEffect(layout, [layout]);
  useEffect(() => { heightCallback.current(height); }, [height]);
  useEffect(() => () => heightCallback.current(0), []);

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    body.addEventListener("scroll", syncScroll, { passive: true });
    // Typing, decorations and lazy editors move passages; resizing a note moves the notes below it.
    const mutations = typeof MutationObserver === "undefined" ? null : new MutationObserver(schedule);
    mutations?.observe(body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["data-annotation-branches", "data-ratchet-claim", "class", "style"] });
    const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    sizes?.observe(body);
    for (const child of body.children) sizes?.observe(child);
    for (const element of Object.values(itemRefs.current)) if (element) sizes?.observe(element);
    window.addEventListener("resize", schedule);
    return () => {
      body.removeEventListener("scroll", syncScroll);
      mutations?.disconnect(); sizes?.disconnect();
      window.removeEventListener("resize", schedule);
      window.cancelAnimationFrame(frame.current);
    };
  }, [bodyRef, schedule, syncScroll, itemKey, shownKey]);

  const itemIds = useRef<string[]>([]);
  itemIds.current = items.map((item) => item.id);
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const noteAt = (target: EventTarget | null) => noteAtTarget(body, target, itemIds.current);
    const over = (event: PointerEvent) => { if (event.pointerType !== "touch") setPassageHoverId(noteAt(event.target)); };
    const out = (event: PointerEvent) => { if (!noteAt(event.relatedTarget)) setPassageHoverId(null); };
    body.addEventListener("pointerover", over);
    body.addEventListener("pointerout", out);
    return () => { body.removeEventListener("pointerover", over); body.removeEventListener("pointerout", out); };
  }, [bodyRef]);

  // Phones: a noted passage is the note's button. A tap on it opens the note's sheet instead of
  // putting the caret there (the keyboard would cover the sheet); the rest of the line edits as usual.
  useEffect(() => {
    const body = bodyRef.current;
    if (!sheet || !body) return;
    const hold = (event: Event) => { if (noteAtTarget(body, event.target, itemIds.current)) { event.preventDefault(); event.stopPropagation(); } };
    const open = (event: MouseEvent) => {
      const id = noteAtTarget(body, event.target, itemIds.current);
      if (!id) return;
      event.preventDefault(); event.stopPropagation();
      setOpenId(id);
    };
    body.addEventListener("mousedown", hold, true);
    body.addEventListener("click", open, true);
    return () => { body.removeEventListener("mousedown", hold, true); body.removeEventListener("click", open, true); };
  }, [bodyRef, sheet]);

  // Every note has a tab at the screen's edge (a note about the whole page has no passage to underline, so its
  // tab is all there is of it). Swiping the tabs left (or tapping one) slides them all out far enough to read each note's whole
  // title, without covering the page until you ask; tapping a title then opens that note. A swipe
  // right, a tap on the page or Escape tucks them back in.
  const [tabsOut, setTabsOut] = useState(false);
  const tabSwipe = useRef<{ x: number; y: number; id: number; slid: boolean } | null>(null);
  useEffect(() => { setTabsOut(false); }, [documentId, sheet]);
  // Tucked, a tab sticks out only as far as the margin beside the page's text.
  const [tabPeek, setTabPeek] = useState<number | null>(null);
  // Every note has a tab: one on a passage sits level with it, one about the whole page at the top.
  const hasTabs = sheet && marks && items.length > 0;
  useLayoutEffect(() => {
    if (!hasTabs) return;
    const measure = () => {
      const body = bodyRef.current, aside = asideRef.current;
      if (!body || !aside) return;
      const edge = Math.min(aside.getBoundingClientRect().right, document.documentElement.clientWidth);
      const line = body.querySelector(".cm-line, .live-document-block, p");
      let textRight: number;
      if (line instanceof HTMLElement && line.getBoundingClientRect().width > 0) {
        textRight = line.getBoundingClientRect().right - (parseFloat(getComputedStyle(line).paddingRight) || 0);
      } else {
        textRight = body.getBoundingClientRect().right - (parseFloat(getComputedStyle(body).paddingRight) || 0);
      }
      setTabPeek(tabPeekWidth(edge, textRight));
    };
    measure();
    // The text column settles after the editor lays out (and moves when the page resizes).
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    const body = bodyRef.current;
    if (observer && body) { observer.observe(body); const host = body.firstElementChild; if (host) observer.observe(host); }
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, [hasTabs, bodyRef, width, itemKey]);
  useEffect(() => {
    if (!tabsOut) return;
    const tuck = (event: PointerEvent) => {
      if (!(event.target instanceof Element && event.target.closest(".document-margin-mark.is-tab"))) setTabsOut(false);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setTabsOut(false); };
    document.addEventListener("pointerdown", tuck, true);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", tuck, true); document.removeEventListener("keydown", escape); };
  }, [tabsOut]);
  const tabPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    tabSwipe.current = { x: event.clientX, y: event.clientY, id: event.pointerId, slid: false };
  };
  const tabPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const start = tabSwipe.current;
    if (!start || start.id !== event.pointerId || start.slid) return;
    const dx = event.clientX - start.x;
    if (Math.abs(dx) < TAB_SWIPE_PX || Math.abs(dx) < Math.abs(event.clientY - start.y)) return;
    start.slid = true;
    setTabsOut(dx < 0);
  };
  /** A tap on a tucked tab slides the tabs out; a tap on a title opens its note. A swipe does neither. */
  const tabClick = (id: string) => {
    const swiped = tabSwipe.current?.slid;
    tabSwipe.current = null;
    if (swiped) return;
    if (!tabsOut) { setTabsOut(true); return; }
    setTabsOut(false);
    setOpenId(id);
  };

  // Phones: a swipe left anywhere on the page brings its margin notes in as pills over its right edge (a swipe on the title goes to
  // side documents instead). Something on the page that scrolls sideways (a zoomed-in PDF, a wide table) scrolls first.
  const [notesOut, setNotesOut] = useState(false);
  useEffect(() => { setNotesOut(false); }, [documentId, sheet]);
  useEffect(() => {
    const body = bodyRef.current;
    if (!sheet || !marks || !body) return;
    let start: { x: number; y: number; target: EventTarget | null } | null = null;
    const down = (event: TouchEvent) => {
      start = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY, target: event.target } : null;
    };
    const move = (event: TouchEvent) => {
      if (!start || event.touches.length !== 1) return;
      const direction = pageSwipeDirection(event.touches[0].clientX - start.x, event.touches[0].clientY - start.y);
      if (direction === "undecided") return;
      const from = start.target;
      start = null;
      // Dragging a selection's handle sideways is choosing words, not asking for the notes.
      if (!(document.getSelection()?.isCollapsed ?? true)) return;
      // The pane has no layer over the page to tap, so a swipe back on the page puts it away.
      if (direction === "right") { setNotesOut(false); return; }
      if (direction !== "left" || scrollsSidewaysFirst(from, body)) return;
      setNotesOut(true);
      window.dispatchEvent(new Event(PAGE_NOTES_SWIPE_EVENT));
    };
    const up = () => { start = null; };
    body.addEventListener("touchstart", down, { passive: true });
    body.addEventListener("touchmove", move, { passive: true });
    body.addEventListener("touchend", up, { passive: true });
    body.addEventListener("touchcancel", up, { passive: true });
    return () => {
      body.removeEventListener("touchstart", down);
      body.removeEventListener("touchmove", move);
      body.removeEventListener("touchend", up);
      body.removeEventListener("touchcancel", up);
    };
  }, [bodyRef, sheet, marks]);
  const closeNotes = useCallback(() => setNotesOut(false), []);
  // Phones: the Notes button, bottom left, opens every note of the page as a list in a sheet that shares the screen with the page.
  const [listOpen, setListOpen] = useState(false);
  const closeList = useCallback(() => setListOpen(false), []);
  useEffect(() => { setListOpen(false); }, [documentId, sheet]);
  // The list and the pills are two ways to see the same notes: a swipe on the page while the list is open brings no pills in under it.
  useEffect(() => { if (listOpen && notesOut) setNotesOut(false); }, [listOpen, notesOut]);
  const { overlayOpen } = useMobileKeyboard();
  // Several documents sit side by side in the phone's row: only the one on screen shows its Notes button and pills.
  const [onScreen, setOnScreen] = useState(true);
  useEffect(() => {
    const panel = sheet && marks ? bodyRef.current?.closest<HTMLElement>(".document-panel") : null;
    if (!panel || typeof IntersectionObserver === "undefined") return;
    const watch = new IntersectionObserver(([entry]) => setOnScreen(entry.intersectionRatio > 0.5), { threshold: [0, 0.5, 1] });
    watch.observe(panel);
    return () => watch.disconnect();
  }, [sheet, marks, bodyRef]);
  useEffect(() => { if (!onScreen) { setNotesOut(false); setListOpen(false); } }, [onScreen]);
  // A note opened from the page (a tap on its passage or its tab) takes the list's place.
  useEffect(() => { if (openId) setListOpen(false); }, [openId]);

  // A bubble's note opens in the margin, out to the right over the bubble, never over the page.
  // When the room right of the margin is too narrow for it, the margin itself widens (the page
  // gives up that much width while the note is open), down to a page no narrower than PAGE_MIN_WIDTH.
  const [widenBy, setWidenBy] = useState(0);
  const widenRef = useRef(0);
  const [openNoteWidth, setOpenNoteWidth] = useState(noteWidth);
  const openItem = items.find((item) => item.id === openId);
  const itemWidth = (item?: DocumentMarginItem) => (item?.width ?? noteWidth) + (item?.extraWidth ?? 0);
  // All open: the margin makes room for the widest note.
  const wantWidth = beside ? Math.max(noteWidth, ...items.filter((item) => isShown(item.id)).map(itemWidth)) : itemWidth(openItem);
  const widening = beside ? Boolean(shownKey) : Boolean(openId);
  useLayoutEffect(() => {
    const aside = asideRef.current;
    if (!marks || !widening || sheet || !aside) { widenRef.current = 0; setWidenBy(0); setOpenNoteWidth(wantWidth); return; }
    // Full screen: the margin's own edge sets its width; the notes fill it.
    if (fixedWidth) { widenRef.current = 0; setWidenBy(0); setOpenNoteWidth(Math.max(0, width - FIXED_NOTE_INSET)); return; }
    const measure = () => {
      const current = widenRef.current;
      // Room from the margin's left edge to the window (or the next document), as if not widened.
      const room = freeRoomRight(aside, 8) + aside.offsetWidth - current;
      const fit = openNoteFit(room, (bodyRef.current?.clientWidth ?? 0) + current, wantWidth);
      widenRef.current = fit.widen;
      setWidenBy(fit.widen);
      setOpenNoteWidth(fit.width);
    };
    measure();
    // A document opened, closed or resized beside this one changes the room, so watch the row too.
    const row = aside.closest(".panel-slot")?.parentElement ?? null;
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    const mutate = typeof MutationObserver === "undefined" || !row ? null : new MutationObserver(() => {
      resize?.disconnect();
      for (const slot of row.children) if (!slot.contains(aside)) resize?.observe(slot);
      measure();
    });
    if (row) { for (const slot of row.children) if (!slot.contains(aside)) resize?.observe(slot); mutate?.observe(row, { childList: true }); }
    window.addEventListener("resize", measure);
    return () => { window.removeEventListener("resize", measure); resize?.disconnect(); mutate?.disconnect(); };
  }, [marks, widening, sheet, wantWidth, width, fixedWidth]);
  useEffect(() => { onWidenChange?.(widenBy); }, [widenBy]);
  // Shown notes hang past the margin into the room on the right. The document's right resize edge moves out past
  // them (--margin-note-overhang on its frame), so it never sits across a note's words, grabbing clicks meant for them.
  useLayoutEffect(() => {
    const aside = asideRef.current;
    const frame = aside?.closest<HTMLElement>(".conversation-tree-expanded");
    if (!aside || !frame) return;
    if (!beside || !shownKey) { frame.style.removeProperty("--margin-note-overhang"); return; }
    const right = aside.getBoundingClientRect().right;
    const notes = [...aside.querySelectorAll<HTMLElement>(".document-margin-mark-note.is-shown")];
    const overhang = Math.max(0, ...notes.map((note) => Math.ceil(note.getBoundingClientRect().right - right)));
    if (overhang) frame.style.setProperty("--margin-note-overhang", `${overhang}px`);
    else frame.style.removeProperty("--margin-note-overhang");
    return () => { frame.style.removeProperty("--margin-note-overhang"); };
  }, [beside, shownKey, openNoteWidth, wantWidth, widenBy, width, itemKey]);
  // The open note grows as you write in it (and when you resize it): lay out again so the page can scroll to its end.
  useEffect(() => {
    if (!marks || !openId || beside || sheet || typeof ResizeObserver === "undefined") return;
    const note = itemRefs.current[openId]?.parentElement?.querySelector<HTMLElement>(":scope > .document-margin-mark-note");
    if (!note) return;
    const observer = new ResizeObserver(schedule);
    observer.observe(note);
    return () => observer.disconnect();
  }, [marks, openId, beside, sheet, schedule]);
  // Marks mode: a note chosen elsewhere (Children menu, search, a new question) opens from its dot.
  useEffect(() => {
    const active = marks && activeId ? items.find((item) => item.id === activeId) : undefined;
    if (!active) return;
    // A side document put away while it had the caret rests as its title; only a click opens it here.
    if (!beside) setOpenId(active.id); else if (active.kind !== "document") show(active.id);
  }, [marks, beside, activeId, activeNoteKey, itemKey]);
  // A note that arrives while the page is open (one you just started, a question from the AI) shows open.
  // A side document put away into the margin rests as its title.
  const knownIds = useRef<Set<string> | null>(null);
  useEffect(() => {
    const known = knownIds.current;
    knownIds.current = new Set(items.map((item) => item.id));
    if (!known || !beside) return;
    for (const item of items) if (!known.has(item.id) && item.kind !== "document") show(item.id);
  }, [itemKey, beside]);
  useEffect(() => { if (beside) setOpenId(null); }, [beside]);
  useEffect(() => { if (!marks) setOpenId(null); }, [marks]);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  // Jump to context, the same wherever its button is: the note shows open beside its passage (on a phone, in its
  // sheet under the page), the page scrolls to the passage and the passage stays lit for a moment.
  const [jumpedId, setJumpedId] = useState<string | null>(null);
  const jumpTimers = useRef<number[]>([]);
  useEffect(() => () => { for (const timer of jumpTimers.current) window.clearTimeout(timer); }, []);
  const jumpTo = useCallback((id: string) => {
    const item = itemsRef.current.find((each) => each.id === id);
    if (!item) return;
    for (const timer of jumpTimers.current) window.clearTimeout(timer);
    jumpTimers.current = [];
    setListOpen(false);
    // A side document open as a page beside this one: its place is that page.
    if (item.beside) { setJumpedId(null); item.onOpenBeside?.(); return; }
    if (sheet) { setNotesOut(false); setOpenId(id); } else if (beside) show(id);
    setJumpedId(id);
    jumpTimers.current = [
      // Once the note has opened (the margin widens for it, a phone's sheet slides up), so the passage is found where it ends up.
      window.setTimeout(() => { const body = bodyRef.current; if (body) scrollToPassage(body, id, item.anchored, sheet); }, sheet ? 320 : 80),
      window.setTimeout(() => setJumpedId((current) => current === id ? null : current), JUMP_LIT_MS),
    ];
  }, [bodyRef, sheet, beside, show]);
  useEffect(() => {
    if (!marks || !openId) return;
    const close = (event: PointerEvent) => { if (!keepsNoteOpen(asideRef.current, event.target)) setOpenId(null); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !(asideRef.current?.contains(document.activeElement) || sheetRef.current?.contains(document.activeElement))) return;
      // Over a stack of notes on notes, Esc steps back one note; on the margin's own note, it closes it.
      const stack = itemsRef.current.find((item) => item.id === openId)?.stack;
      if (stack?.length) stack[stack.length - 1].onOpen(); else setOpenId(null);
    };
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", close, true); document.removeEventListener("keydown", escape); };
  }, [marks, openId]);

  /** Notes already drawn in place: only these glide when they move, so a new note doesn't fly in from the top. */
  const placedIds = useRef(new Set<string>());
  useEffect(() => { for (const id of Object.keys(placements)) placedIds.current.add(id); }, [placements]);
  useEffect(() => { if (!marks && activeId && items.some((item) => item.id === activeId)) setExpandedId(activeId); }, [marks, activeId, itemKey]);
  useEffect(() => { if (expandedId && !items.some((item) => item.id === expandedId)) setExpandedId(null); }, [expandedId, itemKey]);
  useEffect(() => {
    if (marks || !expandedId) return;
    const close = (event: PointerEvent) => { if (!keepsNoteOpen(asideRef.current, event.target)) setExpandedId(null); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape" && asideRef.current?.contains(document.activeElement)) setExpandedId(null); };
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", close, true); document.removeEventListener("keydown", escape); };
  }, [marks, expandedId]);
  // It grows into the free room right of the page, up to half again as wide, so the text never moves.
  const [expandBy, setExpandBy] = useState(0);
  useLayoutEffect(() => {
    const aside = asideRef.current;
    if (!expandedId || !aside || placements[expandedId]?.left !== undefined) { setExpandBy(0); return; }
    // A margin that scrolls by itself (beside an HTML page) clips sideways, so its note can't widen out.
    const measure = () => setExpandBy(scrollsItself(aside) ? 0 : Math.max(0, Math.min(Math.round(width * 0.5), Math.floor(freeRoomRight(aside)))));
    measure();
    // A document opened, closed or resized beside this one changes the room, so watch the row too.
    const row = aside.closest(".panel-slot")?.parentElement ?? null;
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    const mutate = typeof MutationObserver === "undefined" || !row ? null : new MutationObserver(() => {
      resize?.disconnect();
      for (const slot of row.children) resize?.observe(slot);
      measure();
    });
    if (row) { for (const slot of row.children) resize?.observe(slot); mutate?.observe(row, { childList: true }); }
    window.addEventListener("resize", measure);
    return () => { window.removeEventListener("resize", measure); resize?.disconnect(); mutate?.disconnect(); };
  }, [expandedId, width, placements[expandedId ?? ""]?.left]);

  // The passage of the note being read or pointed at stays lit in the text. The editor owns
  // its DOM and would undo a class added to the passage, so a scoped style rule lights it.
  const linkedId = hoverId ?? passageHoverId ?? jumpedId ?? (marks && !beside ? openId : null) ?? (activeId && items.some((item) => item.id === activeId) ? activeId : null);
  const escape = (value: string) => typeof CSS !== "undefined" && CSS.escape ? CSS.escape(value) : value.replace(/["\\]/g, "\\$&");
  const pendingRule = items.filter((item) => item.pending).map((item) =>
    `.document-panel-content:has(> .document-margin[data-margin-notes-for="${escape(documentId)}"]) > .document-body .message-anchor[data-annotation-branches*='"${escape(item.id)}"']`).join(",");
  const passage = (id: string) => `.document-panel-content:has(> .document-margin[data-margin-notes-for="${escape(documentId)}"]) > .document-body .message-anchor[data-annotation-branches*='"${escape(id)}"']`;
  // On a phone, the AI's notes underline their passages in the AI's ink.
  const aiRule = sheet ? items.filter((item) => item.ai).map((item) => passage(item.id)).join(",") : "";
  const linkedRule = (aiRule ? `${aiRule} { --note-ink: var(--quiet-ai-ink, var(--accent)); }` : "")
    + (linkedId ? `${passage(linkedId)} { background-color: var(--margin-linked-passage); box-shadow: 0 1.5px 0 var(--margin-linked-line); }` : "")
    // Placed after the hover rule so a passage being thought about keeps its wave.
    + (pendingRule ? `${pendingRule} { background: var(--margin-thinking-wave) 0 100% / var(--margin-thinking-at) 5px no-repeat; box-shadow: none; text-decoration: none; padding-bottom: 4px; animation: margin-note-thinking 9s cubic-bezier(.15,.7,.3,1) forwards; }` : "");

  // Choosing a note somewhere else (tabs, search, the Children menu) scrolls the text to it once.
  // Clicking into a note in the margin leaves the text where it is.
  const scrollTarget = useRef<string | null>(null);
  const pointerInside = useRef(0);
  useEffect(() => {
    const inMargin = Date.now() - pointerInside.current < 500 || (asideRef.current?.contains(document.activeElement) ?? false);
    scrollTarget.current = activeId && !inMargin ? activeId : null;
  }, [activeId]);
  const placementsRef = useRef(placements);
  placementsRef.current = placements;
  useEffect(() => {
    const id = scrollTarget.current, body = bodyRef.current, placement = id ? placements[id] : undefined;
    if (!id || !body || !placement) return;
    const reveal = () => {
      const placed = placementsRef.current[id];
      if (scrollTarget.current !== id || !placed) return;
      scrollTarget.current = null;
      const top = Math.min(placed.top, placed.anchorTop ?? placed.top);
      const bottom = placed.top + (itemRefs.current[id]?.offsetHeight ?? 0);
      const scroller = asideRef.current && scrollsItself(asideRef.current) ? asideRef.current : body;
      if (top < scroller.scrollTop || bottom > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = Math.max(0, top - 24);
      syncScroll();
    };
    // A note on a passage whose mark isn't drawn yet (a PDF marks its passages a moment after the note is
    // made) would be taken for a note on the whole document, and the page thrown back to its start. It
    // waits for the mark; only a note whose passage really is gone is shown at the top.
    if (placement.anchorTop === null && items.some((item) => item.id === id && item.anchored)) {
      const timer = window.setTimeout(reveal, 700);
      return () => window.clearTimeout(timer);
    }
    reveal();
  }, [activeId, placements]);

  /** The highest shown note: every note under it gets the faint rule that separates it from the one above. */
  const topShown = Math.min(...Object.values(placements).map((placement) => placement.top));
  if (marks) return <aside className={`document-margin is-marks${fixedWidth ? " is-fixed-width" : ""}${sheet ? " is-phone" : ""}${tabsOut ? " has-tabs-out" : ""}${sheet && (notesOut || listOpen) ? " has-notes-out" : ""}`} ref={asideRef} aria-label={label} data-margin-notes-for={documentId}
    style={{ width: width + widenBy, flexBasis: width + widenBy, ...(tabPeek !== null ? { "--tab-peek": `${tabPeek}px` } : {}) } as CSSProperties}
    onPointerDownCapture={() => { pointerInside.current = Date.now(); }}
    onWheel={(event) => {
      const body = bodyRef.current;
      if (!body || scrollsInside(event.target, event.currentTarget, event.deltaY)) return;
      body.scrollTop += event.deltaY;
    }}>
    {linkedRule ? <style>{linkedRule}</style> : null}
    {sheet && onScreen && items.length ? createPortal(<>
      {notesOut && !sheetFull && !listOpen ? <PhoneNotePills bodyRef={bodyRef} label={label} openId={openId} onOpen={setOpenId} onClose={closeNotes}
        entries={items.map((item) => ({ id: item.id, name: bubbleText(item), ai: item.ai, pending: item.pending, document: item.kind === "document" }))} /> : null}
      {/* The list of every note, in page order: notes about the whole page first. */}
      {listOpen && !openId ? <PhoneNotesList label={`${label}, as a list`} rest={noteSheetRest} onJump={jumpTo} onClose={closeList}
        rows={orderNoteRows(items.map((item) => ({ id: item.id, name: bubbleText(item), ai: item.ai, pending: item.pending, document: item.kind === "document",
          whole: !item.anchored, quote: item.quote, text: item.text, top: item.anchored ? placements[item.id]?.anchorTop ?? null : null })))} /> : null}
      {/* The button says how many notes the page has and opens their list; a swipe left on the page still brings the pills in. */}
      {!openId && !overlayOpen && !listOpen ? <PhoneNotesButton count={items.length} out={false} onToggle={() => { setNotesOut(false); setListOpen(true); }} /> : null}
    </>, asideRef.current?.closest(".app-shell") ?? document.body) : null}
    {/* With the titles out, a tap anywhere else (even inside an HTML page, whose taps never reach
        this document) lands here and tucks them back into the margin. */}
    {tabsOut ? <div className="document-margin-tabs-backdrop" aria-hidden="true" onPointerDown={() => setTabsOut(false)} /> : null}
    <div className="document-margin-track" ref={trackRef} style={{ height }}>
      {/* Every note has a line to its passage, so the page reads a little like a graph. A note resting as its title
          has a faint one that stays in the gutter beside the page; the open note's is solid and goes on, under the
          passage's first line, to the passage itself. A note about the whole page points at the page's edge.
          No line runs through the text. */}
      {beside ? <svg className="document-margin-links is-shown-links" width={1} height={height} aria-hidden="true">
        {items.map((item) => {
          const placement = placements[item.id];
          if (!placement) return null;
          // On a touch screen the slots start further left, and the lines end where the notes are.
          const slotShift = slotLeft - SLOT_LEFT;
          const lit = item.id === linkedId;
          const anchorTop = placement.anchorTop;
          if (!isShown(item.id)) {
            const passageY = anchorTop === null ? null : placement.line?.y ?? anchorTop + 10;
            return <g key={item.id} className={`is-resting${lit ? " is-linked" : ""}`}>
              <path d={gutterLinePath(gutterX, passageY, { x: TITLE_DOT.x + slotShift, y: placement.top + TITLE_DOT.y })} />
            </g>;
          }
          const note = { x: SHOWN_HEAD.x - 3 + slotShift, y: placement.top + SHOWN_HEAD.y };
          const line = placement.line;
          // A passage whose words can't be measured (a spot on a PDF page): the line stops at the page's edge, level with it.
          const looseY = anchorTop !== null && !line ? anchorTop + 10 : null;
          const passage = line ? { end: line.end + 3, bottom: line.bottom ?? line.y + 9 } : null;
          const tip = looseY !== null ? { x: Math.min(gutterX, note.x), y: looseY } : passageLineEnd(gutterX, passage, note);
          return <g key={item.id} className={`is-open${lit ? " is-linked" : ""}`}>
            <path d={looseY !== null ? gutterLinePath(gutterX, looseY, note) : passageLinePath(gutterX, passage, note)} />
            <path d={arrowHeadPath(tip)} />
            <circle cx={note.x} cy={note.y} r={2.25} />
          </g>;
        })}
      </svg> : null}
      {items.map((item) => {
        const placement = placements[item.id];
        const shownHere = isShown(item.id);
        const open = shownHere || (!beside && openId === item.id);
        const text = bubbleText(item);
        const kindName = item.kind === "document" ? "document" : "note";
        // On a phone a note on a passage has its passage underlined (a tap on it opens the note) and a tab at the
        // screen's edge, level with it, like the tab of a note about the whole page.
        const onPassage = sheet && placement?.anchorTop !== null && placement?.anchorTop !== undefined;
        return <div key={item.id} className={`document-margin-mark-slot${open ? " is-open" : ""}${onPassage ? " is-on-passage" : ""}${beside && placement && placement.top > topShown ? " has-note-above" : ""}`} style={{ top: placement?.top ?? 0, visibility: placement ? undefined : "hidden" }}>
          {/* On a phone, every note is a tab tucked part-way off the edge, showing the start of its title (see tabClick). */}
          {beside ? shownHere ? null : <button type="button" className={`document-margin-title${item.kind === "document" ? " is-document" : ""}${item.beside ? " is-beside" : ""}${item.ai ? " is-ai" : ""}${item.id === passageHoverId ? " is-pointed" : ""}${item.pending ? " is-pending" : ""}`}
            ref={(element) => { itemRefs.current[item.id] = element; }} data-margin-title-id={item.id}
            aria-expanded={item.beside ? undefined : false} aria-current={item.beside ? "true" : undefined}
            aria-label={item.beside ? `Open beside this page, go to it: ${text}` : `Open ${kindName}: ${text}`} title={text}
            onPointerEnter={() => setHoverId(item.id)} onPointerLeave={() => setHoverId((current) => current === item.id ? null : current)}
            onClick={(event) => {
              if (item.beside) { item.onOpenBeside?.(); return; }
              show(item.id);
              // From the keyboard, the caret goes into it so you can write at once.
              if (event.detail === 0) window.requestAnimationFrame(() => itemRefs.current[item.id]?.querySelector<HTMLElement>(".cm-content, [contenteditable=\"true\"]")?.focus());
            }}>
            <span className="document-margin-mark-dot" aria-hidden="true" />
            <span className="document-margin-title-text">{text}</span>
          </button> : <button type="button" className={`document-margin-mark${sheet ? " is-tab" : ""}${item.ai ? " is-ai" : ""}${open ? " is-open" : ""}${item.id === passageHoverId ? " is-pointed" : ""}${item.pending ? " is-pending" : ""}`}
            ref={(element) => { itemRefs.current[item.id] = element; }}
            aria-expanded={open} aria-label={sheet && !tabsOut ? `Show the titles of this page's notes: ${text}` : `${open ? "Close" : "Open"} note: ${text}`}
            onPointerEnter={() => setHoverId(item.id)} onPointerLeave={() => setHoverId((current) => current === item.id ? null : current)}
            {...(sheet ? { onPointerDown: tabPointerDown, onPointerMove: tabPointerMove, onClick: () => tabClick(item.id) }
              : { onClick: () => setOpenId((current) => current === item.id ? null : item.id) })}>
            <span className="document-margin-mark-dot" aria-hidden="true" />
            <span className="document-margin-mark-text">{text}</span>
          </button>}
          {/* A resting title's jump button shows while you point at the title (always, on a touch screen). */}
          {beside && !shownHere && !item.beside ? <JumpButton item={item} name={text} onTitle onJump={() => jumpTo(item.id)}
            onPointerEnter={() => setHoverId(item.id)} onPointerLeave={() => setHoverId((current) => current === item.id ? null : current)} /> : null}
          {open && sheet ? createPortal(<>{sideSheet ? <button type="button" className="note-sheet-strip" aria-label="Back to the page" onClick={() => setOpenId(null)} /> : null}<div className={`note-sheet${sideSheet ? " is-side" : ""}${sheetFull && sheetDrag === null ? " is-full" : ""}${sheetMin && sheetDrag === null ? " is-min" : ""}${sheetDrag !== null ? " is-dragging" : ""}`} ref={sheetRef} data-note-sheet
            data-sheet-mode={sideSheet ? "side" : sheetMode}
            style={sideSheet ? undefined : { height: sheetDrag !== null ? `${sheetDrag}px` : sheetMode === "free" ? `${sheetShare * 100}dvh` : undefined }}
            data-margin-note-id={item.id} data-mobile-keyboard-direct role="dialog" aria-label={`Note: ${item.label || "Margin note"}`}>
            {sideSheet ? <div className="note-sheet-top is-side">
              <button type="button" className="note-sheet-size" aria-label="Close the note" title="Close" onClick={() => setOpenId(null)}>
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" /></svg>
              </button>
            </div> : <div className="note-sheet-top" onPointerDown={sheetHandleDown} onPointerMove={sheetHandleMove} onPointerUp={sheetHandleEnd} onPointerCancel={sheetHandleEnd}
              onClick={sheetHandleClick}>
              {/* Minimizing takes the note off the screen; its passage (or the margin) opens it again. */}
              <button type="button" className="note-sheet-size is-min-button" aria-label="Minimize the note" title="Minimize"
                onClick={(event) => { event.stopPropagation(); setOpenId(null); }}>
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8h8" /></svg>
              </button>
              <button type="button" className="note-sheet-handle" aria-expanded={sheetFull}
                aria-label={sheetFull ? "Show the page above the note (or drag to resize)" : "Make the note full screen (or drag to resize)"}
><span aria-hidden="true" /></button>
              <button type="button" className="note-sheet-size is-max-button" aria-label={sheetFull ? "Restore the note" : "Maximize the note"} title={sheetFull ? "Restore" : "Maximize"}
                onClick={(event) => { event.stopPropagation(); setSheetMode((mode) => mode === "full" ? "free" : "full"); }}>
                <svg viewBox="0 0 16 16" aria-hidden="true">{sheetFull ? <path d="M6 3v3H3M10 3v3h3M6 13v-3H3M10 13v-3h3" /> : <path d="M3 6V3h3M13 6V3h-3M3 10v3h3M13 10v3h-3" />}</svg>
              </button>
            </div>}
            {sheetFull && !sideSheet ? <button type="button" className="note-sheet-back" onClick={() => setOpenId(null)}>‹ {label.replace(/^Notes for /, "")}</button> : null}
            <NoteStackStrips item={item} />
            <NoteHead item={item} onJump={() => jumpTo(item.id)} />
            <div className="note-sheet-body"><MobileKeyboardDirect>{item.node}</MobileKeyboardDirect></div>
          </div></>, asideRef.current?.closest(".app-shell") ?? document.body) : null}
          {/* All open, the note itself is what the margin lays out (its height keeps the next note below it). */}
          {open && !sheet ? <div className={`document-margin-mark-note is-right${shownHere ? " is-shown" : ""}${item.kind === "document" ? " is-document" : ""}`} data-margin-note-id={item.id} data-mobile-keyboard-direct
            ref={shownHere ? (element) => { itemRefs.current[item.id] = element; } : undefined}
            style={{ width: shownHere && !fixedWidth ? Math.min(openNoteWidth, itemWidth(item)) : openNoteWidth }}
            onPointerEnter={() => setHoverId(item.id)} onPointerLeave={() => setHoverId((current) => current === item.id ? null : current)}>
            <NoteStackStrips item={item} />
            <NoteHead item={item} onFold={shownHere ? () => fold(item.id) : undefined} onJump={() => jumpTo(item.id)} />
            <MobileKeyboardDirect>{item.node}</MobileKeyboardDirect>
            {item.kind === "document" && item.onOpenBeside ? <button type="button" className="document-margin-open-page"
              onClick={() => { setShown([]); item.onOpenBeside?.(); }}>Open as page</button> : null}
          </div> : null}
        </div>;
      })}
    </div>
  </aside>;

  const usesLeft = Boolean(left && Object.values(placements).some((placement) => placement.left !== undefined));
  return <aside className={`document-margin${usesLeft ? " has-left-notes" : ""}${fixedWidth ? " is-fixed-width" : ""}`} ref={asideRef} aria-label={label} data-margin-notes-for={documentId}
    style={{ width, flexBasis: width }}
    onPointerDownCapture={() => { pointerInside.current = Date.now(); }}
    onWheel={(event) => {
      const body = bodyRef.current;
      if (!body || scrollsInside(event.target, event.currentTarget, event.deltaY)) return;
      // A note's own body stops the wheel from reaching the margin, so the margin is moved here.
      (scrollsItself(event.currentTarget) ? event.currentTarget : body).scrollTop += event.deltaY;
    }}>
    {linkedRule ? <style>{linkedRule}</style> : null}
    <div className="document-margin-track" ref={trackRef} style={{ height }}>
      <svg className="document-margin-links" width={DOCUMENT_MARGIN_GUTTER} height={height} aria-hidden="true">
        {items.map((item) => {
          const placement = placements[item.id];
          if (!placement || placement.anchorTop === null || item.id !== expandedId) return null;
          // One smooth curve from the end of the passage's first line to the note's dot, level at both
          // ends, so it leaves the words and meets the note head on.
          const curve = (x1: number, y1: number, x2: number, y2: number) => {
            const bend = (x2 - x1) * 0.5;
            return `M${x1} ${y1} C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`;
          };
          const line = placement.line;
          const from = line?.y ?? placement.anchorTop + 10, to = placement.top + NOTE_DOT_Y;
          // A note on the left: from its right edge across to the start of the passage's line.
          const d = placement.left !== undefined && left
            ? curve(left.x + left.width + 4, to, (line?.start ?? left.textX) - 4, from)
            : curve(Math.min(line ? line.end + 6 : 0, DOCUMENT_MARGIN_GUTTER - 8), from, DOCUMENT_MARGIN_GUTTER + noteDotX(asideRef.current) - 5, to);
          return <path key={item.id} className={item.id === linkedId ? "is-linked" : undefined} d={d} />;
        })}
      </svg>
      {items.map((item) => {
        const placement = placements[item.id];
        const onLeft = placement?.left !== undefined && left;
        const folded = isFolded(item);
        return <div key={item.id} className={`document-margin-item${folded ? " is-folded" : ""}${item.ai ? " is-ai" : ""}${placement?.anchorTop === null ? " is-document-note" : ""}${item.id === expandedId ? " is-expanded" : ""}${item.id === passageHoverId ? " is-pointed" : ""}${onLeft ? " is-left" : ""}${placement && placedIds.current.has(item.id) ? "" : " is-placing"}`}
          data-margin-note-id={item.id} ref={(element) => { itemRefs.current[item.id] = element; }}
          onPointerDownCapture={() => setExpandedId(item.id)}
          style={{ top: placement?.top ?? 0, left: onLeft ? left.x : DOCUMENT_MARGIN_GUTTER, visibility: placement ? undefined : "hidden",
            ...(onLeft ? { right: "auto", width: left.width } : item.id === expandedId && expandBy ? { right: 10 - expandBy } : {}) }}
          onPointerEnter={() => setHoverId(item.id)} onPointerLeave={() => setHoverId((current) => current === item.id ? null : current)}>
          {folded ? <button type="button" className="document-margin-fold" title={item.label}
            aria-label={`Open note: ${item.label || "Margin note"}`} aria-expanded={false}
            onClick={(event) => {
              setExpandedId(item.id);
              // From the keyboard, the caret goes into the note so you can write or reply at once.
              if (event.detail === 0) window.requestAnimationFrame(() => itemRefs.current[item.id]?.querySelector<HTMLElement>(".cm-content, [contenteditable=\"true\"]")?.focus());
            }}>
            <span className="document-margin-fold-text">{item.label || (item.pending ? "Thinking…" : "Margin note")}</span>
          </button> : item.anchored ? null : <span className="document-margin-label">About this document</span>}
          {folded && item.onOpenBeside ? <button type="button" className="document-margin-fold-beside"
            aria-label={`Open beside the page: ${item.label || "Margin note"}`} title="Open beside" onClick={item.onOpenBeside}>
            <OpenBesideIcon size={14} />
          </button> : null}
          {/* A folded note stays mounted (CSS hides it), so it opens at once with its editor as it was. */}
          {folded ? null : <NoteStackStrips item={item} />}
          {item.node}
        </div>;
      })}
    </div>
  </aside>;
}
