import { useEffect, type RefObject } from "react";

/** How close to the bottom edge the newest words are kept while following, in pixels. */
const FOLLOW_GAP = 32;
/** A scroll this soon after a wheel, touch or key is the person's, not the page growing. */
const INTENT_MS = 600;

/**
 * While AI writes into the page, keep its newest words in view the way a chat app does: the page follows the
 * answer only while its end is on screen. Scrolling up to read, or clicking into the text to edit it, stops the
 * following; scrolling back down to where the words are arriving starts it again. Nothing here moves the caret.
 */
export function useFollowStream(scrollRef: RefObject<HTMLElement | null>, streaming: boolean, endSelector = ".is-streaming") {
  useEffect(() => {
    const body = scrollRef.current;
    if (!streaming || !body) return;
    let following = true;
    let intentAt = 0;
    let frame = 0;
    const end = () => {
      const lines = body.querySelectorAll<HTMLElement>(endSelector);
      return lines.length ? lines[lines.length - 1] : null;
    };
    /** Whether the newest words show inside the scroller now. */
    const endInView = () => {
      const last = end();
      if (!last) return false;
      const box = last.getBoundingClientRect(), view = body.getBoundingClientRect();
      return box.bottom <= view.bottom + 4 && box.bottom >= view.top;
    };
    let lastTop = body.scrollTop;
    let touchY: number | null = null;
    const intent = () => { intentAt = Date.now(); };
    // Any move up by the person stops following at once, before the next frame could pull the page back down.
    const onScroll = () => {
      const top = body.scrollTop;
      if (Date.now() - intentAt < INTENT_MS) following = top < lastTop - 1 ? false : endInView();
      lastTop = top;
    };
    const onWheel = (event: WheelEvent) => { intent(); if (event.deltaY < 0) following = false; };
    const onTouchStart = (event: TouchEvent) => { intent(); touchY = event.touches[0]?.clientY ?? null; };
    const onTouchMove = (event: TouchEvent) => {
      intent();
      const y = event.touches[0]?.clientY;
      // A finger moving down drags the page up, towards earlier text.
      if (y !== undefined && touchY !== null && y > touchY + 2) following = false;
      if (y !== undefined) touchY = y;
    };
    const onKey = (event: KeyboardEvent) => { if (["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "].includes(event.key)) intent(); };
    // Clicking or tapping into the text to edit it holds the page still under the caret.
    const onPointer = (event: PointerEvent) => {
      intent();
      if ((event.target as Element | null)?.closest?.(".cm-content, [contenteditable='true']")) following = false;
    };
    const step = () => {
      frame = 0;
      if (!following) return;
      const last = end();
      if (!last) return;
      const bottom = last.getBoundingClientRect().bottom, edge = body.getBoundingClientRect().bottom - FOLLOW_GAP;
      if (bottom > edge) { body.scrollTop += Math.ceil(bottom - edge); lastTop = body.scrollTop; }
    };
    body.addEventListener("scroll", onScroll, { passive: true });
    body.addEventListener("wheel", onWheel, { passive: true });
    body.addEventListener("touchstart", onTouchStart, { passive: true });
    body.addEventListener("touchmove", onTouchMove, { passive: true });
    body.addEventListener("keydown", onKey);
    body.addEventListener("pointerdown", onPointer);
    // The page is checked once per frame in which the text grew, not on every frame.
    const schedule = () => { if (following && !frame) frame = window.requestAnimationFrame(step); };
    const grows = typeof MutationObserver === "undefined" ? null : new MutationObserver(schedule);
    grows?.observe(body, { childList: true, subtree: true, characterData: true });
    schedule();
    return () => {
      grows?.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      body.removeEventListener("scroll", onScroll);
      body.removeEventListener("wheel", onWheel);
      body.removeEventListener("touchstart", onTouchStart);
      body.removeEventListener("touchmove", onTouchMove);
      body.removeEventListener("keydown", onKey);
      body.removeEventListener("pointerdown", onPointer);
    };
  }, [scrollRef, streaming, endSelector]);
}
