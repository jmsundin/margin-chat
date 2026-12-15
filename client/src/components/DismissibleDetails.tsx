import { useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef } from "react";
import { useOutsideDismiss } from "../lib/useOutsideDismiss";

/** How close an open menu may come to the edge of the screen. */
const EDGE = 8;

/**
 * Slides a menu's panel sideways just enough to stay on screen. Menus open from their button, so one near
 * the right edge of a phone would otherwise run off it. Only panels the page lays out on their own (absolute
 * or fixed) are moved.
 */
export function keepPanelOnScreen(details: HTMLDetailsElement, viewportWidth?: number) {
  const view = details.ownerDocument.defaultView;
  const width = viewportWidth ?? view?.innerWidth ?? 0;
  for (const panel of Array.from(details.children) as HTMLElement[]) {
    if (panel.tagName === "SUMMARY" || !panel.style) continue;
    panel.style.translate = "";
    panel.style.maxHeight = ""; panel.style.overflowY = "";
    if (!details.open || !view || !width) continue;
    const position = view.getComputedStyle(panel).position;
    if (position !== "absolute" && position !== "fixed") continue;
    const box = panel.getBoundingClientRect();
    if (!box.width) continue;
    const overRight = box.right - (width - EDGE);
    const overLeft = EDGE - box.left;
    const shift = overRight > 0 ? -Math.min(overRight, Math.max(0, box.left - EDGE)) : overLeft > 0 ? overLeft : 0;
    if (shift) panel.style.translate = `${Math.round(shift)}px 0`;
    // A menu inside a short pane that clips (the map above a document on a phone) would lose its last rows:
    // it scrolls inside the room it has instead.
    fitPanelHeight(panel, box);
  }
}

/** Caps a floating panel's height to the room above the screen's bottom or the parent that clips it, so it scrolls instead of losing its last rows. */
export function fitPanelHeight(panel: HTMLElement, box = panel.getBoundingClientRect()) {
  const view = panel.ownerDocument.defaultView;
  if (!view || !box.height) return;
  const room = roomBelow(panel, view) - box.top;
  if (box.bottom > box.top + room && room >= 120) { panel.style.maxHeight = `${Math.floor(room)}px`; panel.style.overflowY = "auto"; }
}

/** The lowest point a panel can reach before the screen or a parent that clips it cuts it off. */
function roomBelow(panel: HTMLElement, view: Window): number {
  let bottom = (view.innerHeight || Infinity) - EDGE;
  for (let parent = panel.parentElement; parent; parent = parent.parentElement) {
    const style = view.getComputedStyle(parent);
    if (!/hidden|auto|scroll|clip/.test(`${style.overflowY} ${style.overflow}`)) continue;
    bottom = Math.min(bottom, parent.getBoundingClientRect().bottom - EDGE);
    break;
  }
  return bottom;
}

/** Native details behavior for menus, with outside dismissal while open. */
export default function DismissibleDetails({ onToggle, onKeyDown, ...props }: ComponentPropsWithoutRef<"details">) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(Boolean(props.open));
  useOutsideDismiss(open, () => {
    if (ref.current) ref.current.open = false;
    setOpen(false);
  }, ref);

  useLayoutEffect(() => {
    const details = ref.current;
    if (!details) return;
    keepPanelOnScreen(details);
    if (!open) return;
    const refit = () => keepPanelOnScreen(details);
    window.addEventListener("resize", refit);
    return () => window.removeEventListener("resize", refit);
  }, [open]);

  return <details {...props} ref={ref}
    onToggle={(event) => { setOpen(event.currentTarget.open); onToggle?.(event); }}
    onKeyDown={(event) => {
      onKeyDown?.(event);
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.stopPropagation();
        event.currentTarget.open = false;
        event.currentTarget.querySelector<HTMLElement>("summary")?.focus();
      }
    }} />;
}
