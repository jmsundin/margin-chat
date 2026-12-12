/**
 * While any divider (a role="separator" edge, or the document sheet's edge) is being dragged, marks the page with
 * `html.is-dragging-divider`, which turns off pointer events in frames. Otherwise a drag that crosses an HTML page,
 * a PDF or an embed is swallowed by the frame and the resize stops halfway, which made dragging feel unreliable.
 */
const DIVIDER = '[role="separator"], .document-sheet-handle';
const CLASS = "is-dragging-divider";

export function startDividerDragGuard(target: Document = document): () => void {
  const root = target.documentElement;
  let pointerId: number | null = null;
  const end = (event?: Event) => {
    if (pointerId === null) return;
    if (event instanceof PointerEvent && event.pointerId !== pointerId) return;
    pointerId = null;
    root.classList.remove(CLASS);
  };
  const begin = (event: PointerEvent) => {
    if (event.button !== 0 || !(event.target instanceof Element) || !event.target.closest(DIVIDER)) return;
    pointerId = event.pointerId;
    root.classList.add(CLASS);
  };
  const view = target.defaultView ?? window;
  target.addEventListener("pointerdown", begin, true);
  view.addEventListener("pointerup", end, true);
  view.addEventListener("pointercancel", end, true);
  view.addEventListener("blur", end);
  return () => {
    target.removeEventListener("pointerdown", begin, true);
    view.removeEventListener("pointerup", end, true);
    view.removeEventListener("pointercancel", end, true);
    view.removeEventListener("blur", end);
    end();
  };
}
