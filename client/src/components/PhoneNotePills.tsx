import { useCallback, useEffect, useLayoutEffect, useState, type RefObject } from "react";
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

type Pill = { id: string; top: number };

/** Where each note's pill goes: level with its passage if that is on screen, notes about the whole document first. */
export function placePills(spots: { id: string; top: number | null }[], from: number, to: number): Pill[] {
  const loose = spots.filter((spot) => spot.top === null);
  const tied = spots.filter((spot): spot is { id: string; top: number } => spot.top !== null && spot.top >= from - 8 && spot.top <= to)
    .sort((a, b) => a.top - b.top);
  const pills: Pill[] = [];
  let next = from;
  for (const spot of loose) { pills.push({ id: spot.id, top: next }); next += PILL_STEP; }
  for (const spot of tied) { const top = Math.max(spot.top, next); pills.push({ id: spot.id, top }); next = top + PILL_STEP; }
  return pills.filter((pill) => pill.top <= to);
}

/**
 * Phones: the page's margin notes as pills over the page's right edge, each level with its passage, brought in by a
 * swipe left on the page (the title's swipe goes to side documents). The page keeps its width under them and stays
 * in use. A tap on a pill opens its note under the page. A swipe right or Escape puts them away. (The Notes button
 * opens the notes as a list instead: see PhoneNotesList.)
 */
export default function PhoneNotePills({ bodyRef, entries, label, openId, onOpen, onClose }: {
  bodyRef: RefObject<HTMLDivElement | null>;
  entries: PhoneNoteEntry[];
  label: string;
  /** The note open under the page, if any: its pill is lit. */
  openId: string | null;
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const [pills, setPills] = useState<Pill[]>([]);
  const [elsewhere, setElsewhere] = useState<{ count: number; top: number; at: number } | null>(null);

  const measure = useCallback(() => {
    const body = bodyRef.current;
    if (!body) return;
    const view = body.getBoundingClientRect();
    const header = document.querySelector<HTMLElement>(".document-workspace > .document-workspace-header")?.getBoundingClientRect();
    const sheet = document.querySelector<HTMLElement>(".note-sheet:not(.is-side)")?.getBoundingClientRect();
    const from = Math.max(view.top, header && header.bottom > 0 ? header.bottom : 0) + 8;
    const to = Math.min(view.bottom, sheet?.top ?? window.innerHeight) - 48;
    let nearest: { top: number; away: number } | null = null;
    const spots = entries.map((entry) => {
      const anchor = body.querySelector<HTMLElement>(`[data-annotation-branches*='"${escapeId(entry.id)}"']`);
      const rect = anchor?.getBoundingClientRect();
      if (!anchor || !rect || (rect.width === 0 && rect.height === 0 && !anchor.classList.contains("vault-pdf-page-spot"))) return { id: entry.id, top: null };
      const away = rect.top < from ? from - rect.top : rect.top > to ? rect.top - to : 0;
      if (away && (!nearest || away < nearest.away)) nearest = { top: rect.top - view.top + body.scrollTop, away };
      return { id: entry.id, top: rect.top - 6 };
    });
    const placed = placePills(spots, from, to);
    setPills(placed);
    const near = nearest as { top: number; away: number } | null;
    setElsewhere(!placed.length && near ? { count: entries.length, top: near.top, at: Math.round((from + to) / 2) } : null);
  }, [bodyRef, entries]);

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
    // The note under the page changes height as it opens or is dragged; the pills stay clear of it.
    const settle = window.setInterval(tick, 400);
    return () => { body.removeEventListener("scroll", tick); window.removeEventListener("resize", tick); window.clearInterval(settle); cancelAnimationFrame(frame); };
  }, [bodyRef, measure]);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape" && !openId) onClose(); };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [openId, onClose]);

  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  return <div className="phone-note-pills" role="group" aria-label={label} data-note-sheet>
    {pills.map((pill) => {
      const entry = byId.get(pill.id);
      if (!entry) return null;
      return <button key={pill.id} type="button" className={`phone-note-pill${entry.ai ? " is-ai" : ""}${openId === pill.id ? " is-open" : ""}`}
        style={{ top: pill.top }} data-phone-note-id={pill.id} aria-pressed={openId === pill.id} onClick={() => onOpen(pill.id)}>
        {NOTE_ICON}<span>{entry.pending ? "Thinking…" : entry.name}</span>
      </button>;
    })}
    {elsewhere && !openId ? <button type="button" className="phone-note-pill is-elsewhere" style={{ top: elsewhere.at }}
      onClick={() => { const body = bodyRef.current; if (body) body.scrollTo({ top: Math.max(0, elsewhere.top - body.clientHeight / 3), behavior: "smooth" }); }}>
      {NOTE_ICON}<span>No notes here · go to the nearest</span>
    </button> : null}
    {!pills.length && !elsewhere && !openId ? <span className="phone-note-pill is-elsewhere" style={{ top: 120 }}>{NOTE_ICON}<span>No margin notes yet</span></span> : null}
  </div>;
}

/**
 * Phones: the button, bottom left, that says how many notes the page has and opens them as a list (PhoneNotesList).
 * `out` lights it while what it opens is showing. It leaves with the header on the way down a page.
 */
export function PhoneNotesButton({ count, out, onToggle }: { count: number; out: boolean; onToggle: () => void }) {
  return <button type="button" className={`phone-notes-button${out ? " is-out" : ""}`} aria-pressed={out}
    aria-label={out ? "Hide the margin notes" : `List the margin notes (${count})`} onClick={onToggle}>
    {NOTE_ICON}<span>Notes · {count}</span>
  </button>;
}
