/**
 * The ⋯ document menu's shortcut row: up to four actions you use most, learned from your clicks.
 *
 * Each click adds to an action's score, and older clicks count for less (a half-life of two weeks),
 * so the row follows both how often and how recently you use something. The list under the row
 * never moves; the row holds copies. To keep muscle memory, the row only changes when the menu is
 * opened at least a day after it last changed, and a newcomer must clearly beat the weakest action
 * in the row (by a quarter) to take its place, so near-ties never shuffle it. Saved to the account,
 * so every device learns together.
 */
import { onSyncedSettingChange, writeSyncedSetting } from "./interfaceSettings";

export type MenuShortcut = "readAloud" | "map" | "history" | "fullScreen" | "pin" | "rename" | "minimize" | "close" | "ask" | "review";
export const DEFAULT_SHORTCUTS: readonly MenuShortcut[] = ["readAloud", "map", "history", "fullScreen"];
export const SHORTCUT_COUNT = 4;

const KEY = "margin-chat:document-menu-usage";
const HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000;
const SETTLE_MS = 24 * 60 * 60 * 1000;
const MARGIN = 1.25;
const KNOWN = new Set<string>(["readAloud", "map", "history", "fullScreen", "pin", "rename", "minimize", "close", "ask", "review"]);

export interface MenuUsage {
  /** Decayed click score per action, as of `at`. */
  scores: Partial<Record<MenuShortcut, number>>;
  at: number;
  /** The row as last settled, and when. */
  row: MenuShortcut[];
  rowAt: number;
}

export function parseMenuUsage(raw: string | null): MenuUsage {
  let value: Partial<MenuUsage> = {};
  try { value = raw ? JSON.parse(raw) ?? {} : {}; } catch { value = {}; }
  const scores: MenuUsage["scores"] = {};
  for (const [key, score] of Object.entries(value.scores ?? {})) if (KNOWN.has(key) && typeof score === "number" && score > 0) scores[key as MenuShortcut] = score;
  const row = Array.isArray(value.row) ? value.row.filter((key): key is MenuShortcut => KNOWN.has(key)).slice(0, SHORTCUT_COUNT) : [];
  return { scores, at: typeof value.at === "number" ? value.at : 0, row: row.length ? row : [...DEFAULT_SHORTCUTS], rowAt: typeof value.rowAt === "number" ? value.rowAt : 0 };
}

function decayed(usage: MenuUsage, now: number): MenuUsage["scores"] {
  const factor = usage.at ? Math.pow(0.5, Math.max(0, now - usage.at) / HALF_LIFE_MS) : 1;
  const scores: MenuUsage["scores"] = {};
  for (const [key, score] of Object.entries(usage.scores)) if (score * factor >= 0.05) scores[key as MenuShortcut] = score * factor;
  return scores;
}

/** One click on an action. */
export function recordUse(usage: MenuUsage, action: MenuShortcut, now: number): MenuUsage {
  const scores = decayed(usage, now);
  scores[action] = (scores[action] ?? 0) + 1;
  return { ...usage, scores, at: now };
}

/**
 * The row to show now. Unchanged within a day of the last change; after that, each slot held by the
 * weakest action goes to a stronger one only when it scores at least a quarter more. Order stays put
 * for actions that keep their place, so a shortcut never jumps from one slot to another.
 */
export function settleRow(usage: MenuUsage, now: number): MenuUsage {
  if (usage.rowAt && now - usage.rowAt < SETTLE_MS) return usage;
  const scores = decayed(usage, now);
  const score = (key: MenuShortcut) => scores[key] ?? 0;
  const row = [...usage.row];
  const challengers = (Object.keys(scores) as MenuShortcut[]).filter((key) => !row.includes(key)).sort((a, b) => score(b) - score(a));
  for (const challenger of challengers) {
    const weakest = row.reduce((low, key, index) => score(key) < score(row[low]!) ? index : low, 0);
    if (score(challenger) < Math.max(1, score(row[weakest]!) * MARGIN)) break;
    row[weakest] = challenger;
  }
  return { ...usage, row, rowAt: now };
}

let cached: { raw: string | null; usage: MenuUsage } | null = null;
export function readMenuUsage(): MenuUsage {
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { return cached?.usage ?? parseMenuUsage(null); }
  if (!cached || cached.raw !== raw) cached = { raw, usage: parseMenuUsage(raw) };
  return cached.usage;
}

function save(usage: MenuUsage) {
  const raw = JSON.stringify(usage);
  cached = { raw, usage };
  writeSyncedSetting(KEY, raw);
}

/** Settles the row as the menu opens (at most once a day) and returns the shortcuts to show. */
export function openMenuRow(now = Date.now()): MenuShortcut[] {
  const current = readMenuUsage();
  const next = settleRow(current, now);
  if (next !== current) save(next);
  return next.row;
}

export function noteMenuUse(action: MenuShortcut, now = Date.now()) {
  save(recordUse(readMenuUsage(), action, now));
}

export function onMenuUsageChange(listener: () => void) { return onSyncedSettingChange([KEY], listener); }
