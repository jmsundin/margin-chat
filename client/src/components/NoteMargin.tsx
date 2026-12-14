import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** The width a note's own margin adds to the open note, so the notes on it sit beside its text. */
export const NOTE_MARGIN_WIDTH = 112;
/** How wide a note on a note grows when it unfolds where its mark was. */
export const UNFOLDED_NOTE_WIDTH = 248;
const CHIP_GAP = 4;

export interface NoteMarginChild {
  id: string;
  label: string;
  pending: boolean;
  onOpen: () => void;
  /** The note itself, when it is unfolded in place of its mark. */
  unfolded?: ReactNode;
  /** Its name over the unfolded note; a click there folds it back into its mark. */
  title?: string;
  onFold?: () => void;
}

/** Whether a highlighted passage in the note belongs to the given note on it. */
function anchorFor(frame: HTMLElement, id: string) {
  return [...frame.querySelectorAll<HTMLElement>("[data-annotation-branches]")].find((element) => {
    try { return (JSON.parse(element.dataset.annotationBranches ?? "[]") as unknown[]).includes(id); } catch { return false; }
  });
}

/**
 * A margin note's own margin: the note's text on the left and, beside it, a narrow column with a
 * small mark for each note on it, level with the line that note answers, just as the page's notes sit
 * beside the page. A curve ties each mark to its line. Notes about the whole note come first, at the top.
 */
export default function NoteMargin({ note, items, columnWidth = NOTE_MARGIN_WIDTH }: { note: ReactNode; items: NoteMarginChild[]; columnWidth?: number }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const chipRefs = useRef<Record<string, HTMLElement | null>>({});
  const [places, setPlaces] = useState<Record<string, { top: number; lineY: number | null; lineEnd: number }>>({});
  const [columnHeight, setColumnHeight] = useState(0);
  const key = items.map((item) => `${item.id}${item.unfolded ? "+" : ""}`).join("|");
  useLayoutEffect(() => {
    const root = rootRef.current, text = textRef.current;
    if (!root || !text) return;
    const measure = () => {
      const base = root.getBoundingClientRect();
      const wanted = items.map((item, index) => {
        const anchor = anchorFor(text, item.id);
        const rect = anchor?.getClientRects()[0];
        return { id: item.id, index, lineY: rect ? rect.top + rect.height / 2 - base.top : null, lineEnd: rect ? anchor!.getBoundingClientRect().right - base.left : 0 };
      }).sort((a, b) => (a.lineY ?? -1) - (b.lineY ?? -1) || a.index - b.index);
      const next: typeof places = {};
      let floor = 0;
      for (const entry of wanted) {
        const height = chipRefs.current[entry.id]?.offsetHeight ?? 24;
        const top = Math.max(floor, entry.lineY === null ? 0 : entry.lineY - height / 2);
        next[entry.id] = { top, lineY: entry.lineY, lineEnd: entry.lineEnd };
        floor = top + height + CHIP_GAP;
      }
      setPlaces((current) => JSON.stringify(current) === JSON.stringify(next) ? current : next);
      // An unfolded note can run below the note's own text: the note grows to hold it.
      setColumnHeight(Math.max(0, floor - CHIP_GAP));
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(text);
    // An unfolded note grows as it is written in (or as the AI answers), pushing the marks below it down.
    for (const item of items) { const element = chipRefs.current[item.id]; if (element) observer?.observe(element); }
    return () => observer?.disconnect();
  }, [key]);
  const width = rootRef.current?.offsetWidth ?? 0;
  const gutterX = Math.max(0, width - columnWidth);
  return <div className="note-margin" ref={rootRef}>
    <div className="note-margin-text" ref={textRef}>{note}</div>
    <div className="note-margin-column" role="group" aria-label="Notes on this note"
      style={{ flexBasis: columnWidth === NOTE_MARGIN_WIDTH ? undefined : columnWidth, minHeight: columnHeight || undefined }}>
      {items.map((item) => {
        const place = { top: places[item.id]?.top ?? 0, visibility: places[item.id] ? undefined : "hidden" as const };
        const ref = (element: HTMLElement | null) => { chipRefs.current[item.id] = element; };
        // Unfolded, the mark grows into the note right where it sat: its name on top (click to fold), the note below.
        if (item.unfolded) return <div key={item.id} ref={ref} className="note-margin-unfolded" style={place} data-unfolded-note-id={item.id}>
          <button type="button" className="note-margin-unfolded-head" aria-expanded="true" onClick={item.onFold}
            aria-label={`Fold note on this note: ${item.title || item.label}`} title="Fold back into its mark">
            <span className={`note-margin-mark-dot${item.pending ? " is-pending" : ""}`} aria-hidden="true" />
            <span className="note-margin-unfolded-title">{item.title || item.label}</span>
          </button>
          {item.unfolded}
        </div>;
        return <button key={item.id} type="button" ref={ref}
          className={`note-margin-mark${item.pending ? " is-pending" : ""}`} style={place} aria-expanded="false"
          title={item.label} aria-label={`Open note on this note: ${item.label}`} onClick={item.onOpen}>
          <span className="note-margin-mark-dot" aria-hidden="true" /><span className="note-margin-mark-text">{item.label}</span>
        </button>;
      })}
    </div>
    <svg className="note-margin-links" aria-hidden="true" width="100%" height="100%">
      {items.map((item) => {
        const place = places[item.id];
        if (!place || place.lineY === null || !width) return null;
        const x1 = Math.min(place.lineEnd + 4, gutterX - 4), x2 = gutterX + 6, y1 = place.lineY, y2 = place.top + 12;
        const bend = (x2 - x1) * 0.5;
        return <path key={item.id} d={`M${x1} ${y1} C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`} />;
      })}
    </svg>
  </div>;
}
