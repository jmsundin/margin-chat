/**
 * Pages saved from Chrome (the extension's Save all tabs, tabs left unopened, and pages read and then
 * forgotten) are a checklist in the "Saved tabs" document. One comes back at a time on the Rediscover
 * card, on every device, until it is ticked off there or in the document itself.
 */
import { SAVED_TABS_ID_PREFIX, parseSavedTabs, savedTabKey, tickSavedTab } from "@margin-chat/capture-contracts";
import type { AppState, Conversation } from "../types";
import { getEditableDocument, updateDocumentBlock } from "./editableDocument";
import { dayNumber, describeAge, type AnswerGaps, type RediscoverLog } from "./rediscover";

export const isSavedTabsDocument = (id: string) => id.startsWith(SAVED_TABS_ID_PREFIX);
/** A page opened more recently than this is still on the person's mind. */
export const TAB_MIN_UNSEEN_DAYS = 2;
/** Pages are left for days, not months, so they come back sooner than notes do. */
export const TAB_GAPS: AnswerGaps = { glad: 7, notNow: 4, ignored: 3 };

export interface SavedTabPick { key: string; url: string; title: string; host: string; lastSeen: string | null; conversationId: string }

/** A short, stable name for a page in the synced answers, which have little room. */
export function savedTabLogKey(url: string): string {
  let hash = 2166136261;
  for (const character of savedTabKey(url)) hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619);
  return `tab:${(hash >>> 0).toString(36)}`;
}

/** The page to bring back: ones not shown before first, then the most recently left. */
export function pickSavedTab(state: Pick<AppState, "conversations">, log: RediscoverLog, now: number): SavedTabPick | null {
  const today = dayNumber(now);
  let best: { shown: boolean; seenDay: number; pick: SavedTabPick } | null = null;
  for (const conversation of Object.values(state.conversations)) {
    if (!isSavedTabsDocument(conversation.id)) continue;
    const entries = getEditableDocument(conversation).blocks.flatMap((block) => parseSavedTabs(block.content));
    // Saved more than once: ticked anywhere means done, and the latest visit counts.
    const pages = new Map<string, (typeof entries)[number]>();
    for (const entry of entries) {
      const known = pages.get(savedTabKey(entry.url));
      pages.set(savedTabKey(entry.url), known ? { ...entry, done: known.done || entry.done, lastOpened: [known.lastOpened, entry.lastOpened].filter((day): day is string => !!day).sort().at(-1) } : entry);
    }
    for (const page of pages.values()) {
      if (page.done) continue;
      const seenDay = page.lastOpened ? dayNumber(Date.parse(`${page.lastOpened}T12:00:00Z`)) : 0;
      if (today - seenDay < TAB_MIN_UNSEEN_DAYS) continue;
      const key = savedTabLogKey(page.url);
      const answered = log.notes[key];
      if (answered && (answered.gap < 0 || answered.due > today)) continue;
      const shown = !!answered;
      if (best && (best.shown === shown ? best.seenDay >= seenDay : !best.shown)) continue;
      best = { shown, seenDay, pick: { key, url: page.url, title: page.title, host: new URL(page.url).hostname.replace(/^www\./u, ""),
        lastSeen: seenDay ? describeAge(today - seenDay) : null, conversationId: conversation.id } };
    }
  }
  return best?.pick ?? null;
}

/** The document with this page ticked off wherever it is listed; the same object when it isn't. */
export function finishSavedTab(conversation: Conversation, url: string): Conversation {
  return getEditableDocument(conversation).blocks.reduce((next, block) => {
    const content = tickSavedTab(block.content, url);
    return content === block.content ? next : updateDocumentBlock(next, block.id, content);
  }, conversation);
}

/** `?document=<id>`: the extension's link to the document it saved to. */
export function readDocumentLink(search: string): string | null {
  const id = new URLSearchParams(search).get("document");
  return id && /^[a-zA-Z0-9_-]{1,100}$/u.test(id) ? id : null;
}
