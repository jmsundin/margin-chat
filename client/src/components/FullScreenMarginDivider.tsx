import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { clampFullScreenMargin } from "../lib/fullScreenMargin";

const KEY_STEP_PX = 24;

interface Props {
  /** The margin's width now. */
  width: number;
  /** While dragging (and on each arrow key): the margin's new width. */
  onResize: (width: number) => void;
  /** When the drag ends: the width to keep, or null (double-click) to go back to the notes' width. */
  onCommit: (width: number | null) => void;
}

/**
 * The edge between a full screen document (or PDF) and its margin. Full screen fills the window, so
 * this edge shares that room out: drag left for a wider margin, right for a wider page.
 */
export default function FullScreenMarginDivider({ width, onResize, onCommit }: Props) {
  const drag = useRef<{ pointerId: number; x: number; width: number; latest: number; frame: number } | null>(null);
  const room = (element: HTMLElement) => element.parentElement?.clientWidth ?? window.innerWidth;
  const end = (event: PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state || state.pointerId !== event.pointerId) return;
    drag.current = null;
    cancelAnimationFrame(state.frame);
    event.currentTarget.classList.remove("is-dragging");
    document.body.style.removeProperty("cursor");
    if (state.latest !== state.width) onCommit(state.latest);
  };
  return <div className="full-screen-margin-divider" role="separator" tabIndex={0} aria-orientation="vertical"
    aria-label="Resize the margin beside this page" aria-valuenow={width}
    title="Drag to give the margin or the page more room. Double-click to reset."
    style={{ right: width - 7 }}
    onPointerDown={(event) => {
      if (event.button !== 0 || !event.isPrimary) return;
      event.preventDefault();
      event.stopPropagation();
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Moves still reach the edge while over it. */ }
      drag.current = { pointerId: event.pointerId, x: event.clientX, width, latest: width, frame: 0 };
      event.currentTarget.classList.add("is-dragging");
      document.body.style.setProperty("cursor", "col-resize");
    }}
    onPointerMove={(event) => {
      const state = drag.current;
      if (!state || state.pointerId !== event.pointerId) return;
      const next = clampFullScreenMargin(state.width - (event.clientX - state.x), room(event.currentTarget));
      if (next === state.latest) return;
      state.latest = next;
      cancelAnimationFrame(state.frame);
      state.frame = requestAnimationFrame(() => onResize(next));
    }}
    onPointerUp={end}
    onPointerCancel={end}
    onLostPointerCapture={end}
    onDoubleClick={() => onCommit(null)}
    onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const next = clampFullScreenMargin(width + (event.key === "ArrowLeft" ? KEY_STEP_PX : -KEY_STEP_PX), room(event.currentTarget));
      onResize(next);
      onCommit(next);
    }}
  />;
}
