import { useCallback, useEffect, useLayoutEffect, useState, type CSSProperties, type RefObject } from "react";
import "./PhoneNotePills.css";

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

const NOTE_ICON = <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 2.5h9v8l-3 3h-6z" /><path d="M6 6h4M6 8.5h2.5" /></svg>;
/** The least room between two pills' tops, so notes on neighbouring lines don't cover each other. */
const PILL_STEP = 42;
/** Tucked pills are slimmer, so they can sit closer. */
const PEEK_STEP = 34;
/** How much of a tucked pill shows past the page's edge: the margin beside the text, within these bounds. */
export const PEEK_MIN_PX = 22;
export const PEEK_MAX_PX = 30;

/** How much of a tucked pill shows: the room right of the page's text, less a small gap, kept finger-sized. */
export function peekWidth(edgeRight: number, textRight: number): number {
  return Math.min(PEEK_MAX_PX, Math.max(PEEK_MIN_PX, Math.round(edgeRight - textRight - 4)));
}

type Pill = { id: string; top: number };

/** Where each note's pill goes: level with its passage if that is on screen, notes about the whole document first. */
export function placePills(spots: { id: string; top: number | null }[], from: number, to: number, step = PILL_STEP): Pill[] {
  const loose = spots.filter((spot) => spot.top === null);
  const tied = spots.filter((spot): spot is { id: string; top: number } => spot.top !== null && spot.top >= from - 8 && spot.top <= to)
    .sort((a, b) => a.top - b.top);
  const pills: Pill[] = [];
  let next = from;
  for (const spot of loose) { pills.push({ id: spot.id, top: next }); next += step; }
  for (const spot of tied) { const top = Math.max(spot.top, next); pills.push({ id: spot.id, top }); next = top + step; }
  return pills.filter((pill) => pill.top <= to);
}

/**
 * Phones: the page's margin notes as pills at the page's right edge, each level with its passage. Tucked (the usual
 * state) each pill pops out only slightly past the edge, in the margin beside the text, and a tap opens its note under
 * the page. A swipe left on the page (the title's swipe goes to side documents) slides them all out to show their
 * titles; a tap on a title opens that note and tucks them back. A swipe right, a tap elsewhere or Escape tucks them too.
 * Notes about the whole page (no passage) keep their own edge tab in the margin while tucked, and join the titles when out.
 */
export default function PhoneNotePills({ bodyRef, entries, label, openId, out, onOpen, onClose }: {
  bodyRef: RefObject<HTMLDivElement | null>;
  entries: PhoneNoteEntry[];
  label: string;
  /** The note open under the page, if any: its pill is lit. */
  openId: string | null;
  /** Titles shown (after a swipe left), or tucked to a slight peek. */
  out: boolean;
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const [pills, setPills] = useState<Pill[]>([]);
  const [peek, setPeek] = useState(PEEK_MIN_PX);
  const [elsewhere, setElsewhere] = useState<{ count: number; top: number; at: number } | null>(null);

  const measure = useCallback(() => {
    const body = bodyRef.current;
    if (!body) return;
    const view = body.getBoundingClientRect();
    const header = document.querySelector<HTMLElement>(".document-workspace > .document-workspace-header")?.getBoundingClientRect();
    const sheet = document.querySelector<HTMLElement>(".note-sheet:not(.is-side)")?.getBoundingClientRect();
    const from = Math.max(view.top, header && header.bottom > 0 ? header.bottom : 0) + 8;
    const to = Math.min(view.bottom, sheet?.top ?? window.innerHeight) - 40;
    let nearest: { top: number; away: number } | null = null;
    const spots = entries.map((entry) => {
      const anchor = body.querySelector<HTMLElement>(`[data-annotation-branches*='"${escapeId(entry.id)}"']`);
      const rect = anchor?.getBoundingClientRect();
      if (!anchor || !rect || (rect.width === 0 && rect.height === 0 && !anchor.classList.contains("vault-pdf-page-spot"))) return { id: entry.id, top: null };
      const away = rect.top < from ? from - rect.top : rect.top > to ? rect.top - to : 0;
      if (away && (!nearest || away < nearest.away)) nearest = { top: rect.top - view.top + body.scrollTop, away };
      return { id: entry.id, top: rect.top - (out ? 6 : 3) };
    });
    // Tucked, a note about the whole page is already a tab in the margin: only notes on a passage peek here.
    const placed = placePills(out ? spots : spots.filter((spot) => spot.top !== null), from, to, out ? PILL_STEP : PEEK_STEP);
    setPills(placed);
    const near = nearest as { top: number; away: number } | null;
    setElsewhere(!placed.length && near ? { count: entries.length, top: near.top, at: Math.round((from + to) / 2) } : null);
    const line = body.querySelector<HTMLElement>(".cm-line, .live-document-block, p");
    const lineRect = line?.getBoundingClientRect();
    if (lineRect && lineRect.width > 0) {
      const textRight = lineRect.right - (parseFloat(getComputedStyle(line!).paddingRight) || 0);
      setPeek(peekWidth(Math.min(view.right, document.documentElement.clientWidth), textRight));
    }
  }, [bodyRef, entries, out]);

  useLayoutEffect(measure, [measure, openId]);
  // A note opened under the page covers the lower part of it: its passage is brought up into what still shows.
  useEffect(() => {
    if (!openId) return;
    const timer = window.setTimeout(() => {
      const body = bodyRef.current;
      const anchor = body?.querySelector<HTMLElement>(`[data-annotation-branches*='"${escapeId(openId)}"']`);
      const sheet = document.querySelector<HTMLElement>(".note-sheet:not(.is-side)")?.getBoundingClientRect();
      if (!body || !anchor || !sheet) return;
      const view = body.getBoundingClientRect(), rect = anchor.getBoundingClientRect();
      const header = document.querySelector<HTMLElement>(".document-workspace > .document-workspace-header")?.getBoundingClientRect();
      const from = Math.max(view.top, header && header.bottom > 0 ? header.bottom : 0) + 8, to = sheet.top - 48;
      if (to <= from || (rect.top >= from && rect.top <= to)) return;
      body.scrollBy({ top: rect.top - (from + (to - from) / 3), behavior: "smooth" });
    }, 320);
    return () => window.clearTimeout(timer);
  }, [openId, bodyRef]);
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    let frame = 0;
    const tick = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; measure(); }); };
    body.addEventListener("scroll", tick, { passive: true });
    window.addEventListener("resize", tick);
    // The note under the page changes height as it opens or is dragged, and the editor lays out late; the pills keep up.
    const settle = window.setInterval(tick, 400);
    return () => { body.removeEventListener("scroll", tick); window.removeEventListener("resize", tick); window.clearInterval(settle); cancelAnimationFrame(frame); };
  }, [bodyRef, measure]);

  // With the titles out, Escape or a tap anywhere but a pill tucks them back (a scroll doesn't: no click comes of it).
  useEffect(() => {
    if (!out) return;
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape" && !openId) onClose(); };
    const tap = (event: MouseEvent) => { if (!(event.target instanceof Element && event.target.closest(".phone-note-pill"))) onClose(); };
    document.addEventListener("keydown", escape);
    document.addEventListener("click", tap, true);
    return () => { document.removeEventListener("keydown", escape); document.removeEventListener("click", tap, true); };
  }, [out, openId, onClose]);

  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  return <div className={`phone-note-pills${out ? " is-out" : ""}`} role="group" aria-label={label} data-note-sheet style={{ "--peek": `${peek}px` } as CSSProperties}>
    {pills.map((pill) => {
      const entry = byId.get(pill.id);
      if (!entry) return null;
      const name = entry.pending ? "Thinking…" : entry.name;
      return <button key={pill.id} type="button" className={`phone-note-pill${entry.ai ? " is-ai" : ""}${openId === pill.id ? " is-open" : ""}`}
        style={{ top: pill.top }} data-phone-note-id={pill.id} aria-pressed={openId === pill.id} aria-label={`Open note: ${name}`} onClick={() => onOpen(pill.id)}>
        {NOTE_ICON}<span>{name}</span>
      </button>;
    })}
    {out && elsewhere && !openId ? <button type="button" className="phone-note-pill is-elsewhere" style={{ top: elsewhere.at }}
      onClick={() => { const body = bodyRef.current; if (body) body.scrollTo({ top: Math.max(0, elsewhere.top - body.clientHeight / 3), behavior: "smooth" }); }}>
      {NOTE_ICON}<span>No notes here · go to the nearest</span>
    </button> : null}
  </div>;
}
