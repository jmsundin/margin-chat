import { useEffect, useRef, useState, type ReactNode } from "react";
import "./ResizableSidebar.css";

const SIDEBAR_STORAGE_KEY = "margin-chat-sidebar-width";

/**
 * A pane docked beside the page that the person drags wider or narrower: the navigation sidebar on the
 * left, and Ask on the right. Its width is kept on this device.
 */
export default function ResizableSidebar({ children, collapsed, mobile, onResizingChange, side = "left",
  storageKey = SIDEBAR_STORAGE_KEY, defaultWidth = 272, minWidth = 220, maxWidth = 480, label = "navigation sidebar", className = "" }: {
  children: ReactNode;
  collapsed: boolean;
  mobile: boolean;
  onResizingChange: (resizing: boolean) => void;
  /** Which edge of the window the pane sits on; its drag handle is on the other edge, next to the page. */
  side?: "left" | "right";
  storageKey?: string;
  defaultWidth?: number;
  minWidth?: number;
  /** Widest it goes; the page beside it always keeps some room too. */
  maxWidth?: number;
  label?: string;
  className?: string;
}) {
  const MIN_WIDTH = minWidth;
  const MAX_WIDTH = maxWidth;
  const DEFAULT_WIDTH = defaultWidth;
  const STORAGE_KEY = storageKey;
  const clampWidth = (width: number) => Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, width));
  const [width, setWidth] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(STORAGE_KEY) ?? DEFAULT_WIDTH);
      return Number.isFinite(saved) ? clampWidth(saved) : DEFAULT_WIDTH;
    } catch { return DEFAULT_WIDTH; }
  });
  const [resizing, setResizing] = useState(false);
  const drag = useRef<{ pointerId: number; x: number; width: number; element: HTMLDivElement; cursor: string; userSelect: string } | null>(null);
  const sideRef = useRef(side);
  sideRef.current = side;
  const resizingCallback = useRef(onResizingChange);
  resizingCallback.current = onResizingChange;

  function stopResize() {
    const current = drag.current;
    if (!current) return;
    drag.current = null;
    if (current.element.hasPointerCapture(current.pointerId)) current.element.releasePointerCapture(current.pointerId);
    document.body.style.cursor = current.cursor;
    document.body.style.userSelect = current.userSelect;
    setResizing(false);
    resizingCallback.current(false);
  }

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, String(width)); } catch { /* Keep the current session usable without storage. */ }
  }, [width]);

  useEffect(() => {
    const move = (event: PointerEvent) => {
      const current = drag.current;
      if (!current || current.pointerId !== event.pointerId) return;
      event.preventDefault();
      const moved = event.clientX - current.x;
      setWidth(clampWidth(current.width + (sideRef.current === "right" ? -moved : moved)));
    };
    const end = (event: PointerEvent) => { if (event.pointerId === drag.current?.pointerId) stopResize(); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    window.addEventListener("lostpointercapture", end);
    window.addEventListener("blur", stopResize);
    window.addEventListener("resize", stopResize);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("lostpointercapture", end);
      window.removeEventListener("blur", stopResize);
      window.removeEventListener("resize", stopResize);
      stopResize();
    };
  }, []);

  useEffect(() => { if (collapsed || mobile) stopResize(); }, [collapsed, mobile]);

  const grow = side === "right" ? "ArrowLeft" : "ArrowRight";
  return <div className={`workspace-sidebar-pane${side === "right" ? " is-right" : ""}${className ? ` ${className}` : ""}${collapsed ? " is-collapsed" : ""}${resizing ? " is-resizing" : ""}`} style={{ width, flexBasis: width }}>
    {children}
    {!collapsed && !mobile ? <div
      aria-label={`Resize ${label}`}
      aria-orientation="vertical"
      aria-valuemin={MIN_WIDTH}
      aria-valuemax={MAX_WIDTH}
      aria-valuenow={Math.round(width)}
      aria-valuetext={`${Math.round(width)} pixels wide`}
      className="sidebar-resize-handle"
      onDoubleClick={() => setWidth(DEFAULT_WIDTH)}
      onKeyDown={(event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        setWidth((current) => event.key === "Home" ? MIN_WIDTH : event.key === "End" ? MAX_WIDTH : clampWidth(current + (event.key === grow ? 24 : -24)));
      }}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary || drag.current) return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { pointerId: event.pointerId, x: event.clientX, width, element: event.currentTarget, cursor: document.body.style.cursor, userSelect: document.body.style.userSelect };
        document.body.style.cursor = "col-resize";
        document.body.style.userSelect = "none";
        setResizing(true);
        resizingCallback.current(true);
      }}
      role="separator"
      tabIndex={0}
      title={`Drag to resize the ${label}. Double-click to reset.`}
    ><span /></div> : null}
  </div>;
}
