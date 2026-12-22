import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { forgottenTabs, keepForgotten, localDay, readOpenTabs, readRemembered, savePages, saveTabPreferences } from "../src/saved-tabs";
import type { ConnectionSettings } from "../src/storage";

const NOW = Date.parse("2026-12-22T15:00:00Z");
const DAY = 86_400_000;
const connection: ConnectionSettings = { serverUrl: "https://margin.example", token: `mc_workspace_${"A".repeat(43)}`, connectionId: "one", displayName: "Reader" };
const originalFetch = globalThis.fetch;
let storage: Record<string, unknown>;
let requests: any[];
let allowed: boolean;
let status: number;
let tabs: any[];
let visits: Record<string, number[]>;
let historyItems: any[];

const tab = (id: number, url: string, daysAgo: number, extra = {}) => ({ id, url, title: `Tab ${id}`, pinned: false, active: false, incognito: false, groupId: -1, lastAccessed: NOW - daysAgo * DAY, ...extra });
beforeEach(() => {
  storage = { connection }; requests = []; allowed = true; status = 200; visits = {}; historyItems = [];
  tabs = [tab(1, "https://www.acquisition.com/training/scaling", 3, { groupId: 7 }), tab(2, "https://news.test/today", 0.2), tab(3, "https://bank.test/login", 5),
    tab(4, "chrome://settings/", 5), tab(5, "https://looking.test/at", 4, { active: true }), tab(6, "https://secret.test/x", 5, { incognito: true })];
  Object.defineProperty(globalThis, "chrome", { configurable: true, writable: true, value: {
    storage: { local: {
      async get(key: string) { return { [key]: structuredClone(storage[key]) }; },
      async set(value: object) { Object.assign(storage, structuredClone(value)); },
    } },
    permissions: { async contains() { return allowed; } },
    tabs: { async query() { return tabs; } },
    tabGroups: { async query() { return [{ id: 7, title: "Sales" }]; } },
    history: { async search() { return historyItems; }, async getVisits({ url }: { url: string }) { return (visits[url] ?? []).map((days) => ({ visitTime: NOW - days * DAY })); } },
  } });
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    requests.push({ url, body, authorization: new Headers(init.headers).get("Authorization") });
    return status === 200 ? Response.json({ ok: true, documentId: "saved-tabs-x", added: body.tabs.length, alreadySaved: 0 }) : Response.json({ error: "No." }, { status });
  }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = originalFetch; Reflect.deleteProperty(globalThis, "chrome"); });

describe("tabs left unopened", () => {
  test("only ordinary pages in normal windows are read, with their group and day", async () => {
    const open = await readOpenTabs();
    expect(open.map((item) => item.id)).toEqual([1, 2, 3, 5]);
    expect(open[0]).toMatchObject({ group: "Sales", lastOpened: localDay(NOW - 3 * DAY) });
    expect(forgottenTabs(open, 2, NOW).map((item) => item.id)).toEqual([1]);
    expect(forgottenTabs(open, 7, NOW)).toEqual([]);
  });
  test("are saved once, in the month's list, without being closed", async () => {
    await keepForgotten(NOW);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ url: "https://margin.example/api/v1/saved-tabs", authorization: `Bearer ${connection.token}`,
      body: { schemaVersion: 1, heading: "Pages to come back to · December 2026", onlyNew: true, tabs: [{ url: tabs[0].url, title: "Tab 1", group: "Sales", lastOpened: localDay(NOW - 3 * DAY) }] } });
    await keepForgotten(NOW + DAY / 8);
    expect(requests).toHaveLength(1);
  });
  test("nothing is read or sent without permission, sign-in or the switches", async () => {
    allowed = false; await keepForgotten(NOW);
    allowed = true; storage.connection = { ...connection, token: `mc_extension_${"A".repeat(43)}` }; await keepForgotten(NOW);
    storage.connection = connection; await saveTabPreferences({ keepForgotten: false, bringBack: false, days: 2 }); await keepForgotten(NOW);
    expect(requests).toEqual([]);
  });
  test("a failed save remembers nothing, so the next look tries again", async () => {
    status = 503;
    await expect(keepForgotten(NOW)).rejects.toThrow("No.");
    expect(await readRemembered("one")).toEqual([]);
    status = 200; await keepForgotten(NOW);
    expect(requests).toHaveLength(2);
  });
});

test("one page a day comes back from history: read on different days, then left", async () => {
  tabs = [];
  const item = (url: string, visitCount: number) => ({ url, title: url, visitCount, lastVisitTime: NOW - 20 * DAY });
  historyItems = [item("https://a.test/one-sitting", 9), item("https://a.test/course?utm_source=mail", 5), item("https://a.test/second", 4)];
  visits = { "https://a.test/one-sitting": [20, 20.001], "https://a.test/course?utm_source=mail": [20, 24], "https://a.test/second": [20, 26] };
  await keepForgotten(NOW);
  expect(requests.map((request) => request.body.tabs.map((page: any) => page.url))).toEqual([["https://a.test/course"]]);
  await keepForgotten(NOW + 3_600_000);
  expect(requests).toHaveLength(1);
  await keepForgotten(NOW + DAY);
  expect(requests[1].body.tabs[0].url).toBe("https://a.test/second");
});

test("a very long tab list is saved in parts and counted together", async () => {
  const many = Array.from({ length: 620 }, (_, index) => ({ url: `https://a.test/${index}`, title: "A" }));
  expect(await savePages(connection, many, "All")).toMatchObject({ added: 620 });
  expect(requests.map((request) => request.body.tabs.length)).toEqual([500, 120]);
});
