import { useLayoutEffect, type RefObject } from "react";

/**
 * A board alone on a computer screen fills the whole screen, and the app's buttons (sidebar, views,
 * search on the left; mode, ⋮ and × on the right) float over its top corners. The board's own top row
 * (menu, drawing tools, AI diagrams, Library) moves in from each side just far enough to sit beside
 * them on one line, so nothing covers anything. The room is written as CSS variables on the canvas.
 * When the window is too narrow for both on one line, the board's row drops just below the buttons instead
 * (data-board-row="below").
 */
const FLOATING = ".document-workspace-header button, .document-workspace-header [role='group'], .document-workspace-header .workspace-mode-control, .is-board-screen .document-panel > .document-header button, .is-board-screen .document-panel > .document-header .document-mode-switch";
const BAND = 72;
const GAP = 12;

type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number };

/** How far in from each side of the board the floating buttons reach, along its top edge. */
export function boardClearance(board: Box, items: Box[]) {
  const middle = board.left + board.width / 2;
  let left = 0, right = 0;
  for (const item of items) {
    if (!item.width || !item.height || item.bottom <= board.top || item.top >= board.top + BAND) continue;
    if (item.right <= board.left || item.left >= board.right) continue;
    if (item.left + item.width / 2 < middle) left = Math.max(left, Math.ceil(item.right - board.left + GAP));
    else right = Math.max(right, Math.ceil(board.right - item.left + GAP));
  }
  return { left, right };
}

/** The lowest edge of the floating buttons along the board's top, for a row that drops below them. */
export function boardClearanceBottom(board: Box, items: Box[]) {
  let bottom = 0;
  for (const item of items) if (item.width && item.height && item.bottom > board.top && item.top < board.top + BAND && item.right > board.left && item.left < board.right) bottom = Math.max(bottom, Math.ceil(item.bottom - board.top + 6));
  return bottom;
}

const overlap = (a: Box, b: Box) => a.width > 0 && b.width > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** True when any two of these boxes cover each other. */
export function anyOverlap(boxes: Box[]) {
  return boxes.some((a, index) => boxes.slice(index + 1).some((b) => overlap(a, b)));
}

/**
 * Whether the board's row would fit on the buttons' line. Excalidraw lays that row out as a grid in the room
 * between the buttons: columns 1fr 2fr 1fr with 2rem gaps (1fr 1fr 1fr and 3rem on screens 1536px and wider),
 * the menu at the start of the first, the tools centred in the middle, AI diagrams and Library at the end.
 */
export function rowFits(width: number, room: { left: number; right: number }, parts: { left: number; middle: number; right: number }, wide = false, spare = 0) {
  const pad = 16, gap = wide ? 48 : 32;
  const available = width - Math.max(pad, room.left) - Math.max(pad, room.right);
  const unit = (available - 2 * gap) / (wide ? 3 : 4);
  const side = unit, middle = wide ? unit : 2 * unit;
  if (side <= 0) return false;
  const spill = Math.max(0, (parts.middle - middle) / 2);
  return parts.left + spill + 8 + spare <= side + gap && parts.right + spill + 8 + spare <= side + gap;
}

export function useBoardScreenClearance(canvas: RefObject<HTMLElement | null>, active: boolean) {
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const clear = () => {
      for (const name of ["--board-clear-left", "--board-clear-right", "--board-clear-top"]) element.style.removeProperty(name);
      delete element.dataset.boardRow;
    };
    if (!active) { clear(); return; }
    let frame = 0;
    let below = false;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const board = element.querySelector<HTMLElement>(".document-board");
        if (!board) return clear();
        const items = Array.from(document.querySelectorAll(FLOATING)).filter((item) => !board.contains(item)).map((item) => item.getBoundingClientRect());
        const box = board.getBoundingClientRect();
        const room = boardClearance(box, items);
        element.style.setProperty("--board-clear-left", `${room.left}px`);
        element.style.setProperty("--board-clear-right", `${room.right}px`);
        element.style.setProperty("--board-clear-top", `${boardClearanceBottom(box, items)}px`);
        const row = board.querySelector(".App-menu_top");
        const left = row?.querySelector(".App-menu_top__left")?.getBoundingClientRect();
        const middle = row?.querySelector(".App-toolbar-container")?.getBoundingClientRect();
        // That corner stretches across its column, so its width is what its buttons span.
        const corner = Array.from(row?.querySelector(".layer-ui__wrapper__top-right")?.children ?? []).map((item) => item.getBoundingClientRect()).filter((item) => item.width);
        const right = corner.length ? new DOMRect(Math.min(...corner.map((item) => item.left)), Math.min(...corner.map((item) => item.top)),
          Math.max(...corner.map((item) => item.right)) - Math.min(...corner.map((item) => item.left)), Math.max(...corner.map((item) => item.bottom)) - Math.min(...corner.map((item) => item.top))) : undefined;
        if (!left || !middle || !right) return;
        if (below) {
          // Back up on the buttons' line only with room to spare, so it doesn't flip back and forth at the edge.
          if (!rowFits(box.width, room, { left: left.width, middle: middle.width, right: right.width }, window.innerWidth >= 1536, 8)) return;
          below = false;
          delete element.dataset.boardRow;
          measure();
        } else if (anyOverlap([left, middle, right]) || [left, middle, right].some((part) => items.some((item) => overlap(part, item)))) {
          below = true;
          element.dataset.boardRow = "below";
        }
      });
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(element);
    // Buttons come and go (the sidebar opens, a hint shows): look again when the headers change.
    const changes = new MutationObserver(measure);
    for (const header of document.querySelectorAll(".document-workspace-header, .document-workspace-toolbar")) changes.observe(header, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden"] });
    const panelHeader = element.querySelector(".document-panel > .document-header");
    if (panelHeader) { changes.observe(panelHeader, { childList: true, subtree: true }); resize.observe(panelHeader); }
    const board = element.querySelector(".document-board");
    if (board) changes.observe(board, { childList: true });
    window.addEventListener("resize", measure);
    return () => { cancelAnimationFrame(frame); resize.disconnect(); changes.disconnect(); window.removeEventListener("resize", measure); clear(); };
  }, [canvas, active]);
}
