import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import "./SheetBar.css";

interface SheetBarProps {
  className?: string;
  style?: CSSProperties;
  /** The sheet fills the screen: the right button restores it instead. */
  full: boolean;
  /** The sheet is put away and only this bar shows: the left button brings it back instead. */
  minimized?: boolean;
  minimizeLabel: string;
  /** What the left button says while the sheet is put away. */
  restoreLabel?: string;
  maximizeLabel: string;
  maximizeTitle: string;
  handleLabel: string;
  onMinimize(): void;
  onMaximize(): void;
  /** A plain tap on the bar, after a drag has been ruled out. */
  onTap?(event: ReactMouseEvent<HTMLElement>): void;
  onPointerDown?(event: ReactPointerEvent<HTMLElement>): void;
  onPointerMove?(event: ReactPointerEvent<HTMLElement>): void;
  onPointerUp?(event: ReactPointerEvent<HTMLElement>): void;
  onPointerCancel?(event: ReactPointerEvent<HTMLElement>): void;
}

/** True for a press on the bar's own buttons, which are plain taps and never start a drag. */
export function isSheetBarButton(target: EventTarget | null) {
  return Boolean((target as Element | null)?.closest?.(".note-sheet-size"));
}

/**
 * The bar along the top of a sheet on a phone: minimize on the left, a grip to drag the sheet to any height,
 * maximize on the right. A note's sheet over the page and the document's sheet under the map share it, so the
 * two split panes look and work the same.
 */
export default function SheetBar({ className, style, full, minimized = false, minimizeLabel, restoreLabel, maximizeLabel, maximizeTitle, handleLabel,
  onMinimize, onMaximize, onTap, onPointerDown, onPointerMove, onPointerUp, onPointerCancel }: SheetBarProps) {
  return <div className={className ? `note-sheet-top ${className}` : "note-sheet-top"} style={style}
    onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}
    onClick={onTap}>
    <button type="button" className="note-sheet-size is-min-button" aria-label={minimized ? restoreLabel ?? minimizeLabel : minimizeLabel} title={minimized ? "Show" : "Minimize"}
      onClick={(event) => { event.stopPropagation(); onMinimize(); }}>
      <svg viewBox="0 0 16 16" aria-hidden="true">{minimized ? <path d="M4 10l4-4 4 4" /> : <path d="M4 8h8" />}</svg>
    </button>
    <button type="button" className="note-sheet-handle" aria-expanded={full}
      aria-label={handleLabel}
><span aria-hidden="true" /></button>
    <button type="button" className="note-sheet-size is-max-button" aria-label={maximizeLabel} title={maximizeTitle}
      onClick={(event) => { event.stopPropagation(); onMaximize(); }}>
      <svg viewBox="0 0 16 16" aria-hidden="true">{full ? <path d="M6 3v3H3M10 3v3h3M6 13v-3H3M10 13v-3h3" /> : <path d="M3 6V3h3M13 6V3h-3M3 10v3h3M13 10v3h-3" />}</svg>
    </button>
  </div>;
}
