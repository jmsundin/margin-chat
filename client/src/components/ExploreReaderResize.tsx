import { useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent } from "react";

const STORAGE_KEY = "margin-explore-reader-width";
const MIN_READER = 300;
/** Dragging can widen the reader until only this much of Explore is left beside it. */
const MIN_EXPLORE = 240;

function readWidth(): number | null {
  try {
    const width = Number(localStorage.getItem(STORAGE_KEY));
    return Number.isFinite(width) && width > 0 ? width : null;
  } catch { return null; }
}

/**
 * The divider between Explore and the reader beside it (a Wikipedia article, Topic details or a
 * note): drag it, or use the arrow keys, to make the reader wider or narrower, like a document
 * beside the map. The width is remembered on this device.
 */
export default function ExploreReaderResize() {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; x: number; width: number } | null>(null);
  const host = () => ref.current?.parentElement ?? null;
  const reader = () => ref.current?.nextElementSibling as HTMLElement | null;
  const clampWidth = (width: number) => {
    const available = host()?.clientWidth ?? 1000;
    return Math.round(Math.max(MIN_READER, Math.min(Math.max(MIN_READER, available - MIN_EXPLORE), width)));
  };
  const apply = (width: number, save = false) => {
    const next = clampWidth(width);
    host()?.style.setProperty("--explore-reader-width", `${next}px`);
    ref.current?.setAttribute("aria-valuenow", String(next));
    if (save) { try { localStorage.setItem(STORAGE_KEY, String(next)); } catch { /* Kept for this visit. */ } }
  };
  useLayoutEffect(() => {
    const saved = readWidth();
    if (saved) apply(saved);
    const element = host();
    return () => { element?.style.removeProperty("--explore-reader-width"); };
  }, []);

  return <div ref={ref} className="explore-reader-resize" role="separator" tabIndex={0} aria-orientation="vertical" aria-label="Resize the panel"
    title="Drag to resize; use Left and Right arrow keys" data-graph-ui="true"
    onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { pointerId: event.pointerId, x: event.clientX, width: reader()?.getBoundingClientRect().width ?? MIN_READER };
      event.currentTarget.classList.add("is-dragging");
    }}
    onPointerMove={(event) => {
      const start = drag.current;
      if (!start || start.pointerId !== event.pointerId) return;
      apply(start.width - (event.clientX - start.x));
    }}
    onPointerUp={(event) => {
      const start = drag.current;
      if (!start || start.pointerId !== event.pointerId) return;
      drag.current = null;
      event.currentTarget.classList.remove("is-dragging");
      apply(start.width - (event.clientX - start.x), true);
    }}
    onPointerCancel={(event) => { drag.current = null; event.currentTarget.classList.remove("is-dragging"); }}
    onDoubleClick={() => { host()?.style.removeProperty("--explore-reader-width"); try { localStorage.removeItem(STORAGE_KEY); } catch { /* Nothing saved. */ } }}
    onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const width = reader()?.getBoundingClientRect().width ?? MIN_READER;
      apply(width + (event.key === "ArrowLeft" ? 1 : -1) * (event.shiftKey ? 80 : 24), true);
    }} />;
}
