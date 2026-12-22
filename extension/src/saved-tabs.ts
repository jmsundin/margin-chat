import {
  SAVED_TABS_API_PATH, SAVED_TABS_LIMITS, parseSavedTabsReceipt, savedTabKey, savedTabUrl, type SavedTab, type SavedTabsReceipt,
} from "@margin-chat/capture-contracts";
import { captureRequest } from "./network";
import { cleanHistoryUrl, forgottenPages, isPrivatePage, readHistoryPages } from "./history-clusters";
import { getSettings, type ConnectionSettings } from "./storage";

/** Asked for together, only when the person turns this on; nothing here runs without them. */
export const TAB_PERMISSIONS = ["tabs", "history", "tabGroups", "favicon"] as chrome.runtime.ManifestPermissions[];
export const TABS_ALARM = "margin-forgotten-tabs";
export const TABS_PAGE = "tabs.html";
const DAY_MS = 86_400_000;
const PREFERENCES_KEY = "tabPreferences";
/** Pages remembered here to show what to come back to; the vault document has them all. */
const MAX_REMEMBERED = 600;

export interface TabPreferences {
  /** Save tabs left unopened for `days` days. The tab stays open. */
  keepForgotten: boolean;
  days: number;
  /** Once a day, save one page that was read several times and then left. */
  bringBack: boolean;
}
export const DEFAULT_TAB_PREFERENCES: TabPreferences = { keepForgotten: true, days: 2, bringBack: true };
export const FORGOTTEN_DAY_CHOICES = [1, 2, 3, 7, 14] as const;

export async function readTabPreferences(): Promise<TabPreferences> {
  const stored = (await chrome.storage.local.get(PREFERENCES_KEY))[PREFERENCES_KEY] as Partial<TabPreferences> | undefined;
  return {
    keepForgotten: stored?.keepForgotten ?? DEFAULT_TAB_PREFERENCES.keepForgotten,
    days: FORGOTTEN_DAY_CHOICES.includes(stored?.days as 2) ? stored!.days! : DEFAULT_TAB_PREFERENCES.days,
    bringBack: stored?.bringBack ?? DEFAULT_TAB_PREFERENCES.bringBack,
  };
}
export const saveTabPreferences = (preferences: TabPreferences) => chrome.storage.local.set({ [PREFERENCES_KEY]: preferences });
export const hasTabAccess = async () => await chrome.permissions?.contains({ permissions: TAB_PERMISSIONS }).catch(() => false) ?? false;

export interface OpenTab extends SavedTab { id: number; pinned: boolean; active: boolean; lastAccessed: number }
/** The person's own day, not UTC's. */
export function localDay(time: number): string {
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export async function readOpenTabs(): Promise<OpenTab[]> {
  const [tabs, groups] = await Promise.all([
    chrome.tabs.query({}),
    chrome.tabGroups?.query({}).catch(() => []) ?? [],
  ]);
  const names = new Map(groups.map((group) => [group.id, group.title?.trim() ?? ""]));
  return tabs.flatMap((tab): OpenTab[] => {
    const url = tab.incognito || typeof tab.id !== "number" ? null : savedTabUrl(tab.url);
    if (!url) return [];
    const group = names.get(tab.groupId ?? -1);
    const lastAccessed = tab.lastAccessed ?? 0;
    return [{ id: tab.id!, url, title: tab.title?.trim() || new URL(url).hostname, pinned: tab.pinned, active: tab.active, lastAccessed,
      ...(group ? { group } : {}), ...(lastAccessed ? { lastOpened: localDay(lastAccessed) } : {}) }];
  });
}

export interface RememberedPage { url: string; title: string; savedAt: number; lastOpened?: string }
const rememberedKey = (connectionId: string) => `savedTabs:${connectionId}`;
export async function readRemembered(connectionId: string): Promise<RememberedPage[]> {
  const key = rememberedKey(connectionId);
  return ((await chrome.storage.local.get(key))[key] as RememberedPage[] | undefined) ?? [];
}

const toSaved = ({ url, title, group, lastOpened }: SavedTab): SavedTab => ({ url, title, ...(group ? { group } : {}), ...(lastOpened ? { lastOpened } : {}) });

/** Adds pages to the Saved tabs document, then remembers them here. Throws unless the server confirms every page. */
export async function savePages(settings: ConnectionSettings, tabs: readonly SavedTab[], heading: string, onlyNew = false): Promise<SavedTabsReceipt> {
  if (!settings.token.startsWith("mc_workspace_")) throw new Error("Sign in again in Settings to save tabs to your workspace.");
  if (!tabs.length) throw new Error("There are no web pages to save.");
  let documentId = "", added = 0, alreadySaved = 0;
  for (let start = 0; start < tabs.length; start += SAVED_TABS_LIMITS.tabs) {
    const part = tabs.slice(start, start + SAVED_TABS_LIMITS.tabs).map(toSaved);
    const saved = await captureRequest(settings, SAVED_TABS_API_PATH, parseSavedTabsReceipt, { schemaVersion: 1, heading, onlyNew, tabs: part });
    documentId = saved.documentId; added += saved.added; alreadySaved += saved.alreadySaved;
  }
  const fresh = new Map(tabs.map((tab) => [savedTabKey(tab.url), { url: tab.url, title: tab.title, savedAt: Date.now(), ...(tab.lastOpened ? { lastOpened: tab.lastOpened } : {}) }]));
  const older = (await readRemembered(settings.connectionId)).filter((page) => !fresh.has(savedTabKey(page.url)));
  await chrome.storage.local.set({ [rememberedKey(settings.connectionId)]: [...fresh.values(), ...older].slice(0, MAX_REMEMBERED) });
  return { ok: true, documentId, added, alreadySaved };
}

export const allTabsHeading = (now = new Date()) => now.toLocaleString("en-US", { dateStyle: "full", timeStyle: "short" });
export const comeBackHeading = (now = new Date()) => `Pages to come back to · ${now.toLocaleString("en-US", { month: "long", year: "numeric" })}`;

/** Tabs nobody has looked at for `days` days, without pages that shouldn't be saved unasked. */
export function forgottenTabs(tabs: readonly OpenTab[], days: number, now = Date.now()): OpenTab[] {
  return tabs.filter((tab) => !tab.active && tab.lastAccessed > 0 && now - tab.lastAccessed >= days * DAY_MS && !isPrivatePage(tab.url));
}

/** One page read on two different days or more, then left alone, that isn't saved yet. */
export async function pickForgottenPage(known: ReadonlySet<string>, now = Date.now()): Promise<SavedTab | null> {
  const items = await chrome.history.search({ text: "", startTime: now - 90 * DAY_MS, maxResults: 10_000 });
  for (const page of forgottenPages(readHistoryPages(items), now).filter((page) => !known.has(savedTabKey(page.url))).slice(0, 40)) {
    // A page's address was cleaned of campaign tags; look its visits up by the address Chrome has.
    const original = items.find((item) => cleanHistoryUrl(item.url) === page.url)?.url ?? page.url;
    const days = new Set((await chrome.history.getVisits({ url: original })).flatMap((visit) => visit.visitTime ? [localDay(visit.visitTime)] : []));
    if (days.size >= 2) return { url: page.url, title: page.title, lastOpened: localDay(page.lastVisit) };
  }
  return null;
}

let checking: Promise<void> | null = null;
/** The background's regular look. Quiet when signed out, offline or switched off: the next one tries again. */
export function keepForgotten(now = Date.now()): Promise<void> {
  return checking ??= check(now).finally(() => { checking = null; });
}
async function check(now: number) {
  const [settings, preferences] = await Promise.all([getSettings(), readTabPreferences()]);
  if (!settings?.token.startsWith("mc_workspace_") || !(preferences.keepForgotten || preferences.bringBack) || !await hasTabAccess()) return;
  const known = new Set((await readRemembered(settings.connectionId)).map((page) => savedTabKey(page.url)));
  const pages: SavedTab[] = preferences.keepForgotten
    ? forgottenTabs(await readOpenTabs(), preferences.days, now).filter((tab) => !known.has(savedTabKey(tab.url))) : [];
  const dayKey = `broughtBack:${settings.connectionId}`;
  const today = localDay(now);
  let picked = false;
  if (preferences.bringBack && (await chrome.storage.local.get(dayKey))[dayKey] !== today) {
    picked = true;
    const page = await pickForgottenPage(new Set([...known, ...pages.map((item) => savedTabKey(item.url))]), now);
    if (page) pages.push(page);
  }
  if (pages.length) await savePages(settings, pages, comeBackHeading(new Date(now)), true);
  // Only once it is saved, so a lost connection doesn't use up the day.
  if (picked) await chrome.storage.local.set({ [dayKey]: today });
}
