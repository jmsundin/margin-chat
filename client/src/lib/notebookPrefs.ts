/**
 * How the AI thinks with you, and where its questions and your notes show (the Customise
 * window). Saved on this device and, when signed in, on the account, like the quiet page.
 *
 * - aiBehaviour "thinks": pressing Enter after a line or paragraph gets a short thought about it in the
 *   margin: an answer to a question the user asked, a read on a choice, or what a claim leaves out.
 *   "asks" (the default): the AI only answers what you ask. Thinks with you starts off, so nobody's
 *   typing sends a request they didn't ask for, and stays the way a person sets it. That choice is saved
 *   under its own name (THINKS_SETTING), apart from the rest: the rest is saved whole on every change,
 *   so its "thinks" (the default until December 2026) never showed that anyone chose it, and is no
 *   longer read. It is still written, so a window that hasn't updated yet follows the choice.
 * - marginMode "bubbles" (the default): a small bubble beside each passage with the note's first
 *   words; pointing at it shows more, clicking it opens the note. The margin stays narrow.
 *   "full": every note sits open in a wide right margin beside its passage (phones keep bubbles
 *   while the quiet page is on). Settings saved before bubbles ("right", "marks") read as bubbles,
 *   so everyone starts from the narrow margin.
 * - marginCards: beside the page, notes and side documents rest in the margin as titles and open where you
 *   click. "stay" (the default): each stays open until you fold it, and the margin scrolls with the page.
 *   "one": opening one folds the one before, so only one is open at a time.
 * - phoneNotesFrom: where an open note comes from on a phone. "bottom" (the default): a sheet from the
 *   bottom you can drag to any height. "side": a panel from the right that covers all but a thin strip
 *   of the page on the left; tapping that strip goes back to the page.
 * - proactive: no longer used (Thinks with you now asks on Enter); kept so saved settings still read.
 * - stance: how it leans: supportive, neutral or antagonistic.
 */
export type AIBehaviour = "thinks" | "asks";
export type MarginMode = "bubbles" | "full";
export type PhoneNotesFrom = "bottom" | "side";
export type MarginCards = "stay" | "one";
export type AIStance = "supportive" | "neutral" | "antagonistic";
export interface NotebookPrefs { aiBehaviour: AIBehaviour; marginMode: MarginMode; marginCards: MarginCards; phoneNotesFrom: PhoneNotesFrom; proactive: boolean; stance: AIStance }

import { onSyncedSettingChange, writeSyncedSetting } from "./interfaceSettings";

const KEY = "margin-chat:notebook";
/** Whether Thinks with you is on: "on" or "off", saved only when the person sets it. Unset reads as off. */
export const THINKS_SETTING = "margin-chat:thinks-with-you" as const;
export const DEFAULT_NOTEBOOK_PREFS: NotebookPrefs = { aiBehaviour: "asks", marginMode: "bubbles", marginCards: "stay", phoneNotesFrom: "bottom", proactive: false, stance: "supportive" };
const listeners = new Set<() => void>();
let cached: { raw: string | null; thinks: string | null; prefs: NotebookPrefs } | null = null;

/** `raw` is the saved settings; `thinks` is what THINKS_SETTING holds, which alone turns Thinks with you on. */
export function parseNotebookPrefs(raw: string | null, thinks: string | null = null): NotebookPrefs {
  let value: Partial<NotebookPrefs> = {};
  try { value = raw ? JSON.parse(raw) ?? {} : {}; } catch { value = {}; }
  return {
    aiBehaviour: thinks === "on" ? "thinks" : "asks",
    marginMode: (value.marginMode as string) === "full" ? "full" : "bubbles",
    marginCards: value.marginCards === "one" ? "one" : "stay",
    phoneNotesFrom: value.phoneNotesFrom === "side" ? "side" : "bottom",
    proactive: value.proactive === true,
    stance: value.stance === "neutral" || value.stance === "antagonistic" ? value.stance : "supportive",
  };
}

/** The same object until the saved value changes, as useSyncExternalStore needs. */
export function readNotebookPrefs(): NotebookPrefs {
  let raw: string | null, thinks: string | null;
  try { raw = localStorage.getItem(KEY); thinks = localStorage.getItem(THINKS_SETTING); }
  catch { return cached?.prefs ?? DEFAULT_NOTEBOOK_PREFS; }
  if (!cached || cached.raw !== raw || cached.thinks !== thinks) cached = { raw, thinks, prefs: parseNotebookPrefs(raw, thinks) };
  return cached.prefs;
}

export function saveNotebookPrefs(change: Partial<NotebookPrefs>) {
  const next = { ...readNotebookPrefs(), ...change };
  let thinks = cached?.thinks ?? null;
  // Only setting the AI's behaviour saves it as a choice; changing another setting leaves it unset.
  if (change.aiBehaviour) {
    thinks = next.aiBehaviour === "thinks" ? "on" : "off";
    writeSyncedSetting(THINKS_SETTING, thinks);
  }
  const raw = JSON.stringify(next);
  writeSyncedSetting(KEY, raw);
  cached = { raw, thinks, prefs: next };
  listeners.forEach((listener) => listener());
}

export function subscribeNotebookPrefs(listener: () => void): () => void {
  listeners.add(listener);
  const stop = onSyncedSettingChange([KEY, THINKS_SETTING], listener);
  return () => { listeners.delete(listener); stop(); };
}

const APPLE = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
/** The shortcut that turns Thinks with you on or off, as shown in menus. */
export const THINKS_SHORTCUT_LABEL = APPLE ? "⌥⌘T" : "Ctrl+Alt+T";

/** ⌥⌘T on a Mac, Ctrl+Alt+T elsewhere. Read from the key's position, since ⌥ changes the letter a Mac types. */
export function isThinksShortcut(event: Pick<KeyboardEvent, "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "isComposing">): boolean {
  return event.code === "KeyT" && event.altKey && !event.shiftKey && !event.isComposing && (event.metaKey || event.ctrlKey);
}
