import { useEffect } from "react";

/** Same width as the phone layout in MobileKeyboard; tablets and computers keep the header in place. */
const PHONE_QUERY = "(max-width: 700px)";
/** Near the top of a page the header always shows. */
const SHOW_NEAR_TOP = 80;
/** Small scrolls (a finger settling, CodeMirror re-measuring lines) don't move the header. */
const MIN_MOVE = 12;
export const PHONE_HEADER_ATTRIBUTE = "data-phone-header";
/** Document bodies whose next scroll comes from zooming, not from the reader. */
const zoomScrolls = new WeakSet<HTMLElement>();

/**
 * Call just before moving `scroller` to keep a zoomed spot in place: that jump neither tucks
 * the header away nor brings it back, which would shift the page out from under the fingers.
 */
export function markZoomScroll(scroller: HTMLElement) {
  zoomScrolls.add(scroller);
}

/**
 * On phones the document header slides away while the reader scrolls down a page and comes
 * back as soon as they scroll up, like a browser's address bar. It marks the body with
 * data-phone-header="tucked" and keeps the header's height in --phone-header-height (the header floats over
 * the page, which is padded by that much); CSS does the rest.
 * `resetKey` (the open document) brings the header back when another page opens.
 */
export function usePhoneHeaderTuck(resetKey: string) {
  useEffect(() => {
    const body = document.body;
    body.removeAttribute(PHONE_HEADER_ATTRIBUTE);
    const phone = window.matchMedia?.(PHONE_QUERY);
    if (!phone) return undefined;
    const last = new WeakMap<HTMLElement, number>();
    // Touching the body's attributes restyles the whole page, so it changes only when the header really moves,
    // not on every scroll event on the way down.
    let tucked = false;
    const show = () => { if (!tucked) return; tucked = false; body.removeAttribute(PHONE_HEADER_ATTRIBUTE); };
    // The page is padded by the floating header's height, so that height is kept up to date (the title can wrap, dots can appear).
    let watched: HTMLElement | null = null;
    let height = -1;
    const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => measure());
    function measure() {
      const header = document.querySelector<HTMLElement>(".document-workspace > .document-workspace-header");
      if (header !== watched) { if (watched) sizes?.unobserve(watched); watched = header; if (header) sizes?.observe(header); }
      // An open drop-down grows the header over the page; the page keeps the room of the closed header.
      if (header?.classList.contains("is-open") || document.querySelector(".document-header-backdrop")) return;
      const next = header?.offsetHeight ?? 0;
      if (!next || next === height) return;
      height = next;
      body.style.setProperty("--phone-header-height", `${next}px`);
    }
    const frame = requestAnimationFrame(measure);
    const onScroll = (event: Event) => {
      const target = event.target;
      if (!phone.matches || !(target instanceof HTMLElement) || !target.classList.contains("document-body")) return;
      const top = target.scrollTop;
      const previous = last.get(target);
      if (zoomScrolls.delete(target) || previous === undefined) { last.set(target, top); return; }
      if (top < SHOW_NEAR_TOP) { last.set(target, top); show(); return; }
      if (Math.abs(top - previous) < MIN_MOVE) return;
      last.set(target, top);
      if (top < previous) { show(); return; }
      if (tucked) return;
      const header = target.closest(".document-workspace")?.querySelector<HTMLElement>(".document-workspace-header");
      if (!header?.offsetHeight) return;
      if (header !== watched) measure();
      body.setAttribute(PHONE_HEADER_ATTRIBUTE, "tucked");
      tucked = true;
    };
    const onChange = () => { if (!phone.matches) show(); };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    phone.addEventListener?.("change", onChange);
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      phone.removeEventListener?.("change", onChange);
      cancelAnimationFrame(frame);
      sizes?.disconnect();
      body.removeAttribute(PHONE_HEADER_ATTRIBUTE);
    };
  }, [resetKey]);
}
