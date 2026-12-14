/**
 * While any divider (a role="separator" edge, or the document sheet's edge) is being dragged, marks the page with
 * `html.is-dragging-divider`, which turns off pointer events in frames. Otherwise a drag that crosses an HTML page,
 * a PDF or an embed is swallowed by the frame and the resize stops halfway, which made dragging feel unreliable.
 *
 * It also keeps two quick drags from counting as a double-click. A divider resets its size on double-click, and the
 * browser counts any two presses on the same spot within the system's double-click time as one, drags included:
 * letting go of an edge and grabbing it again straight away to adjust it reset the document to its default width,
 * so the edge seemed to jump back instead of staying where it was put. Only two presses that did not move reset.
 */
const DIVIDER = '[role="separator"], .document-sheet-handle';
const CLASS = "is-dragging-divider";
/** How far a press may move, in CSS pixels, and still count as a click rather than a drag. */
export const DIVIDER_CLICK_SLOP_PX = 4;

export function startDividerDragGuard(target: Document = document): () => void {
  const root = target.documentElement;
  let pointerId: number | null = null;
  let start = { x: 0, y: 0 };
  let moved = false;
  /** Whether each of the last two presses on a divider was dragged, newest last. */
  let recent: boolean[] = [];
  const end = (event?: Event) => {
    if (pointerId === null) return;
    if (event instanceof PointerEvent && event.pointerId !== pointerId) return;
    if (event instanceof PointerEvent) track(event);
    pointerId = null;
    recent = [...recent, moved].slice(-2);
    root.classList.remove(CLASS);
  };
  const begin = (event: PointerEvent) => {
    if (event.button !== 0 || !(event.target instanceof Element) || !event.target.closest(DIVIDER)) return;
    pointerId = event.pointerId;
    start = { x: event.clientX, y: event.clientY };
    moved = false;
    root.classList.add(CLASS);
  };
  const track = (event: PointerEvent) => {
    if (pointerId === null || event.pointerId !== pointerId || moved) return;
    moved = Math.hypot(event.clientX - start.x, event.clientY - start.y) > DIVIDER_CLICK_SLOP_PX;
  };
  // Runs before React's own listeners, so a divider's onDoubleClick never sees a double-click made of drags.
  const ignoreDoubleClickOfDrags = (event: MouseEvent) => {
    if (!(event.target instanceof Element) || !event.target.closest(DIVIDER) || !recent.some(Boolean)) return;
    event.stopPropagation();
    event.preventDefault();
  };
  const view = target.defaultView ?? window;
  target.addEventListener("pointerdown", begin, true);
  target.addEventListener("dblclick", ignoreDoubleClickOfDrags, true);
  view.addEventListener("pointermove", track, true);
  view.addEventListener("pointerup", end, true);
  view.addEventListener("pointercancel", end, true);
  view.addEventListener("blur", end);
  return () => {
    target.removeEventListener("pointerdown", begin, true);
    target.removeEventListener("dblclick", ignoreDoubleClickOfDrags, true);
    view.removeEventListener("pointermove", track, true);
    view.removeEventListener("pointerup", end, true);
    view.removeEventListener("pointercancel", end, true);
    view.removeEventListener("blur", end);
    end();
  };
}
