import { useEffect, useId, useRef, useState, type HTMLAttributes } from "react";
import "./MarginDocumentFrame.css";

export type MarginDocumentSize = { width: number; height: number };
const DEFAULT_SIZE = { width: 280, height: 380 };
const MIN_SIZE = { width: 220, height: 180 };
const MAX_SIZE = { width: 640, height: 1000 };
/** A note that fits its content and was never made shorter grows with every line (no height cap). */
export function capsHeight(size?: MarginDocumentSize) {
  return Boolean(size && Number.isFinite(size.height) && size.height < MAX_SIZE.height);
}

export function getMarginDocumentSize(size?: MarginDocumentSize): MarginDocumentSize {
  return {
    width: Math.round(Math.max(MIN_SIZE.width, Math.min(MAX_SIZE.width, Number.isFinite(size?.width) ? size!.width : DEFAULT_SIZE.width))),
    height: Math.round(Math.max(MIN_SIZE.height, Math.min(MAX_SIZE.height, Number.isFinite(size?.height) ? size!.height : DEFAULT_SIZE.height))),
  };
}

type Props = Omit<HTMLAttributes<HTMLDivElement>, "onResize"> & {
  size?: MarginDocumentSize;
  label?: string;
  onResize: (size: MarginDocumentSize) => void;
  onResizePreview?: (size: MarginDocumentSize | null) => void;
  /** Grow with the note's content, up to its saved height (in a document's margin). */
  fitContent?: boolean;
  /** Opens the note beside its page: ⌘↵ (Ctrl+Enter) from anywhere in the note. Its header has the button. */
  onOpen?: () => void;
};

export default function MarginDocumentFrame({ size, label = "margin note", onResize, onResizePreview, fitContent = false, onOpen, className = "", style, children, ...props }: Props) {
  const instructionsId = useId();
  const [preview, setPreview] = useState<MarginDocumentSize | null>(null);
  const renderedSize = preview ?? getMarginDocumentSize(size);
  // Fitting its content, a note has no height cap until someone drags it shorter.
  const capped = preview ? preview.height < MAX_SIZE.height : capsHeight(size);
  const callbacks = useRef({ onResize, onResizePreview });
  callbacks.current = { onResize, onResizePreview };
  const drag = useRef<{
    pointerId: number; x: number; y: number; start: MarginDocumentSize; next: MarginDocumentSize;
    /** Fitting its content with no cap: a drag only sideways keeps it growing with its lines. */
    grows: boolean;
    /** -1 for the left edge: dragging it left makes the note wider. */
    direction: 1 | -1;
    element: HTMLElement; cursor: string; userSelect: string;
  } | null>(null);

  useEffect(() => {
    const finish = (commit: boolean) => {
      const current = drag.current;
      if (!current) return;
      drag.current = null;
      if (current.element.hasPointerCapture?.(current.pointerId)) current.element.releasePointerCapture(current.pointerId);
      document.body.style.cursor = current.cursor;
      document.body.style.userSelect = current.userSelect;
      const next = current.grows && Math.abs(current.next.height - current.start.height) < 12 ? { ...current.next, height: MAX_SIZE.height } : current.next;
      if (commit && (current.next.width !== current.start.width || current.next.height !== current.start.height)) callbacks.current.onResize(next);
      callbacks.current.onResizePreview?.(null);
      setPreview(null);
    };
    const move = (event: PointerEvent) => {
      const current = drag.current;
      if (!current || current.pointerId !== event.pointerId) return;
      event.preventDefault();
      // Its edges change only its width; a note that fits its lines keeps growing with them.
      current.next = getMarginDocumentSize({ width: current.start.width + (event.clientX - current.x) * current.direction, height: current.start.height });
      setPreview(current.next);
      callbacks.current.onResizePreview?.(current.next);
    };
    const end = (event: PointerEvent) => { if (event.pointerId === drag.current?.pointerId) finish(true); };
    const cancel = (event: PointerEvent) => { if (event.pointerId === drag.current?.pointerId) finish(false); };
    const blur = () => finish(false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("lostpointercapture", cancel);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("lostpointercapture", cancel);
      window.removeEventListener("blur", blur);
      finish(false);
    };
  }, []);

  return <div {...props} onKeyDown={(event) => {
    props.onKeyDown?.(event);
    // A code cell runs on ⌘↵ and claims the key first; anywhere else in the note it opens the note beside.
    if (!onOpen || event.defaultPrevented || event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    onOpen();
  }} className={`margin-document margin-document-frame${preview ? " is-resizing" : ""}${fitContent ? " is-fit-content" : ""}${fitContent && capped ? " is-capped" : ""}${className ? ` ${className}` : ""}`}
    style={{ ...style, width: renderedSize.width, ...(fitContent && !preview ? { height: "auto", maxHeight: capped ? renderedSize.height : "none" } : { height: renderedSize.height, maxHeight: "none" }) }}>
    {children}
    {(["left", "right"] as const).map((edge) => <div key={edge} role="separator" aria-orientation="vertical" tabIndex={0}
      className={`margin-document-resize-edge is-${edge}`} data-note-resize-edge={edge}
      aria-label={`Resize ${label} from the ${edge}`} aria-describedby={instructionsId}
      aria-valuemin={MIN_SIZE.width} aria-valuemax={MAX_SIZE.width} aria-valuenow={renderedSize.width}
      title={`Drag the ${edge} edge to make the note wider or narrower. Double-click to reset.`}
      onPointerDown={(event) => {
        if (event.button !== 0 || event.isPrimary === false || drag.current) return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture?.(event.pointerId);
        // A note that fits its content starts the drag from the size it shows.
        const frame = event.currentTarget.parentElement;
        const start = fitContent && frame ? getMarginDocumentSize({ width: frame.offsetWidth || renderedSize.width, height: frame.offsetHeight || renderedSize.height }) : renderedSize;
        drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, start, next: start, grows: fitContent && !capped, direction: edge === "left" ? -1 : 1, element: event.currentTarget, cursor: document.body.style.cursor, userSelect: document.body.style.userSelect };
        document.body.style.cursor = "col-resize";
        document.body.style.userSelect = "none";
        setPreview(start);
      }}
      onKeyDown={(event) => {
        if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        const step = event.shiftKey ? 80 : 20;
        // The left edge moves the other way: ← widens the note from its left.
        const wider = edge === "left" ? "ArrowLeft" : "ArrowRight", narrower = edge === "left" ? "ArrowRight" : "ArrowLeft";
        // A note growing with its lines keeps growing when only its width changes.
        const tall = fitContent && !capped ? MAX_SIZE.height : renderedSize.height;
        const shown = event.currentTarget.parentElement?.offsetHeight || renderedSize.height;
        const next = event.key === "Home" ? MIN_SIZE : event.key === "End" ? MAX_SIZE : {
          width: renderedSize.width + (event.key === wider ? step : event.key === narrower ? -step : 0),
          height: event.key === "ArrowDown" ? Math.min(tall, shown) + step : event.key === "ArrowUp" ? Math.min(tall, shown) - step : tall,
        };
        onResize(getMarginDocumentSize(next));
      }}
      // Double-click resets: a note that fits its content grows with its lines again.
      onDoubleClick={(event) => { event.preventDefault(); event.stopPropagation(); onResize(fitContent ? { width: DEFAULT_SIZE.width, height: MAX_SIZE.height } : { ...DEFAULT_SIZE }); }} />)}
    <span id={instructionsId} className="margin-document-resize-instructions">{renderedSize.width} pixels wide, {renderedSize.height} pixels tall. Drag either side edge to change the width, or use the arrow keys. Hold Shift for larger steps. Home sets the minimum size; End sets the maximum.</span>
  </div>;
}
