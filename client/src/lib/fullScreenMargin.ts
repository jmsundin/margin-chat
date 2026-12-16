import { writeSyncedSetting } from "./interfaceSettings";

/**
 * How wide the margin is beside a document in full screen (thread "Keep margin resize edge in full screen").
 * Full screen gives the document the whole window, so the edge between the page (or PDF) and its margin
 * splits that room: drag it left for more margin, right for more page. The width is kept on the account,
 * so every full screen document opens with the margin the same width. Unset, the margin is as wide as its notes.
 */
export const FULL_SCREEN_MARGIN_SETTING = "margin-chat:full-screen-margin" as const;
/** The narrowest margin a drag leaves: room for a note's title and a few words a line. */
export const FULL_SCREEN_MARGIN_MIN = 200;
/** The narrowest page (or PDF) a drag leaves beside the margin. */
export const FULL_SCREEN_PAGE_MIN = 320;

export function readFullScreenMarginWidth(): number | null {
  let value: string | null = null;
  try { value = localStorage.getItem(FULL_SCREEN_MARGIN_SETTING); } catch { /* Private windows start at the notes' width. */ }
  const width = Number(value);
  return value && Number.isFinite(width) && width > 0 ? Math.round(width) : null;
}

/** Saves the width, or forgets it (null) so the margin goes back to its notes' width. */
export function writeFullScreenMarginWidth(width: number | null) {
  writeSyncedSetting(FULL_SCREEN_MARGIN_SETTING, width === null ? "" : String(Math.round(width)));
}

/** A margin width that leaves the page at least FULL_SCREEN_PAGE_MIN of the `room` the two share. */
export function clampFullScreenMargin(width: number, room: number): number {
  const most = Math.max(FULL_SCREEN_MARGIN_MIN, room - FULL_SCREEN_PAGE_MIN);
  return Math.round(Math.min(most, Math.max(FULL_SCREEN_MARGIN_MIN, width)));
}
