import type { CSSProperties } from "react";
import { useEffect, useState } from "react";
import { useVisualViewport } from "./useVisualViewport";

const PHONE = "(max-width: 640px)";

/**
 * A full-height fixed sheet on a phone (Ask, Answer from my vault) that stays inside the part of the
 * screen the keyboard leaves. iOS keeps fixed elements on the layout viewport and scrolls the page up
 * to show a focused field, which pushed the sheet's header off the top; pinning the sheet to the visual
 * viewport keeps its top visible and its box right above the keyboard.
 */
export function useKeyboardSafeSheet(enabled = true): CSSProperties | undefined {
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && window.matchMedia(PHONE).matches);
  useEffect(() => {
    const query = window.matchMedia(PHONE);
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const active = enabled && phone;
  const viewport = useVisualViewport(active);
  if (!active) return undefined;
  const keyboard = viewport.height < window.innerHeight - 100;
  return {
    top: Math.max(0, viewport.top),
    bottom: "auto",
    height: viewport.height,
    ...(keyboard ? { paddingBottom: 0 } : {}),
  };
}
