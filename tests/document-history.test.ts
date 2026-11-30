import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { loadMigrations, migrateDatabase } from "../server/db/migrations.mjs";
import * as repository from "../server/db/documentHistoryRepository.mjs";
import { createDocumentHistoryService } from "../server/documentHistory/index.mjs";
import { setApiTransport } from "../client/src/lib/apiTransport";
import { loadDocumentHistory, onDocumentHistoryChange, recordDocumentHistory, startDocumentHistorySync } from "../client/src/lib/documentHistory";
import { sortByRecentlyViewed } from "../client/src/lib/sidebarDocumentOrder";
import { searchLocalVault } from "../client/src/lib/vaultSearch";

const databases: PGlite[] = [];
afterEach(async () => { await Promise.all(databases.splice(0).map((database) => database.close())); });

const NOW = Date.UTC(2026, 10, 30, 12);

async function serviceWithDatabase() {
  const pg = new PGlite({ extensions: { vector } });
  databases.push(pg);
  const client = { async query(sql: string, values?: unknown[]) {
    const result = values === undefined && sql.includes(";") ? (await pg.exec(sql)).at(-1)! : await pg.query(sql, values);
    return { ...result, rowCount: result.rows.length || (result as { affectedRows?: number }).affectedRows || 0 };
  } };
  await migrateDatabase(client, { migrations: await loadMigrations() });
  await pg.query("insert into marginchat_users (id,email,password_hash,display_name) values ('u1','u1@example.test','hash','U1'), ('u2','u2@example.test','hash','U2')");
  return createDocumentHistoryService({ now: () => NOW, database: {
    readDocumentHistory: (args: any) => repository.readDocumentHistory(client, args),
    recordDocumentHistory: (args: any) => repository.recordDocumentHistory(client, args),
  } });
}

describe("document history on the account", () => {
  test("keeps the later time from each device, never goes back, and stays private to the account", async () => {
    const service = await serviceWithDatabase();
    expect(await service.read({ userId: "u1" })).toEqual({ viewed: {} });
    // The phone opens a and b; the computer opened a later and b earlier.
    await service.record({ userId: "u1", body: { viewed: { a: NOW - 5000, b: NOW - 1000 } } });
    expect(await service.record({ userId: "u1", body: { viewed: { a: NOW - 2000, b: NOW - 9000 } } }))
      .toEqual({ viewed: { b: NOW - 1000, a: NOW - 2000 } });
    // Newest first.
    expect(Object.keys((await service.read({ userId: "u1" })).viewed)).toEqual(["b", "a"]);
    expect(await service.read({ userId: "u2" })).toEqual({ viewed: {} });
  }, 30_000);

  test("clamps a fast clock, skips broken times, and refuses bad sends", async () => {
    const service = await serviceWithDatabase();
    const result = await service.record({ userId: "u1", body: { viewed: { ahead: NOW + 86_400_000, old: 5, ok: NOW } } });
    expect(result.viewed).toEqual({ ahead: NOW + 5 * 60 * 1000, ok: NOW });
    await expect(service.record({ userId: "u1", body: { viewed: { a: "yesterday" } } })).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.record({ userId: "u1", body: { viewed: [] } })).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.record({ userId: "u1", body: { viewed: { ["x".repeat(600)]: NOW } } })).rejects.toMatchObject({ statusCode: 400 });
    const many = Object.fromEntries(Array.from({ length: 501 }, (_, index) => [`d${index}`, NOW]));
    await expect(service.record({ userId: "u1", body: { viewed: many } })).rejects.toMatchObject({ statusCode: 413 });
  }, 30_000);

  test("remembers the newest thousand", async () => {
    const service = await serviceWithDatabase();
    for (let page = 0; page < 3; page++) {
      const viewed = Object.fromEntries(Array.from({ length: 400 }, (_, index) => [`d${page * 400 + index}`, NOW - 1_000_000 + page * 400 + index]));
      await service.record({ userId: "u1", body: { viewed } });
    }
    const { viewed } = await service.read({ userId: "u1" });
    expect(Object.keys(viewed).length).toBe(1000);
    expect(viewed.d1199).toBe(NOW - 1_000_000 + 1199);
    expect(viewed.d199).toBeUndefined();
  }, 30_000);
});

/** A browser with storage, events and an account that keeps the later time, like the server. */
function fakeBrowser(account: Record<string, number>) {
  const store = new Map<string, string>();
  const windowEvents = new EventTarget();
  const documentEvents = new EventTarget();
  const sent: Array<Record<string, number>> = [];
  const globals = globalThis as Record<string, unknown>;
  const previous = { localStorage: globals.localStorage, window: globals.window, document: globals.document };
  globals.localStorage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); }, removeItem: (key: string) => store.delete(key) };
  globals.window = { addEventListener: windowEvents.addEventListener.bind(windowEvents), removeEventListener: windowEvents.removeEventListener.bind(windowEvents), dispatchEvent: windowEvents.dispatchEvent.bind(windowEvents) };
  globals.document = { visibilityState: "visible", addEventListener: documentEvents.addEventListener.bind(documentEvents), removeEventListener: documentEvents.removeEventListener.bind(documentEvents) };
  let online = true;
  setApiTransport({ fetch: (async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (!online) throw new TypeError("Failed to fetch");
    if (init?.method === "POST") {
      const viewed = JSON.parse(String(init.body)).viewed as Record<string, number>;
      sent.push(viewed);
      for (const [id, at] of Object.entries(viewed)) account[id] = Math.max(account[id] ?? 0, at);
    }
    return new Response(JSON.stringify({ viewed: { ...account } }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch });
  return {
    store, sent, windowEvents,
    setOnline(value: boolean) { online = value; },
    restore() { Object.assign(globals, previous); setApiTransport(null); },
  };
}

const settle = (ms = 0) => new Promise((done) => setTimeout(done, ms));

describe("document history on a device", () => {
  let browser: ReturnType<typeof fakeBrowser> | null = null;
  let stop: (() => void) | null = null;
  beforeEach(() => { browser = null; stop = null; });
  afterEach(() => { stop?.(); browser?.restore(); });

  test("another device's history arrives and reorders Recently viewed the same way", async () => {
    browser = fakeBrowser({ phone: NOW });
    browser.store.set("margin-chat:document-history:u1", JSON.stringify({ desk: NOW - 60_000 }));
    let arrived = 0;
    const off = onDocumentHistoryChange("u1", () => arrived++);
    stop = startDocumentHistorySync("u1");
    await settle(10);
    expect(arrived).toBe(1);
    const history = loadDocumentHistory("u1");
    expect(history.get("phone")).toBe(NOW);
    const docs = [{ id: "desk", updatedAt: "2026-01-01T00:00:00Z", createdAt: "2026-01-01T00:00:00Z" },
      { id: "phone", updatedAt: "2026-01-01T00:00:00Z", createdAt: "2026-01-01T00:00:00Z" },
      { id: "never", updatedAt: "2026-11-30T00:00:00Z", createdAt: "2026-01-01T00:00:00Z" }];
    expect(sortByRecentlyViewed(docs, history).map((doc) => doc.id)).toEqual(["phone", "desk", "never"]);
    // What only this device had goes up.
    await settle(1700);
    expect(browser.sent).toEqual([{ desk: NOW - 60_000 }]);
    off();
  });

  test("opening a document sends it, and opening it while offline sends it once back online", async () => {
    browser = fakeBrowser({});
    stop = startDocumentHistorySync("u1");
    await settle(10);
    let here = 0;
    const off = onDocumentHistoryChange("u1", () => here++, { alsoHere: true });
    recordDocumentHistory("u1", ["a"], NOW);
    expect(here).toBe(1);
    await settle(1700);
    expect(browser.sent).toEqual([{ a: NOW }]);
    browser.setOnline(false);
    recordDocumentHistory("u1", ["b"], NOW + 1000);
    await settle(1700);
    expect(browser.sent.length).toBe(1);
    browser.setOnline(true);
    recordDocumentHistory("u1", ["c"], NOW + 2000);
    await settle(1700);
    expect(browser.sent.at(-1)).toEqual({ c: NOW + 2000, b: NOW + 1000 });
    off();
  }, 15_000);

  test("a device's own order from before syncing seeds the account", async () => {
    browser = fakeBrowser({});
    browser.store.set("margin-chat:vault-opened:u1", JSON.stringify({ old: NOW - 10_000, newer: NOW - 1000 }));
    stop = startDocumentHistorySync("u1");
    await settle(1700);
    expect(browser.sent).toEqual([{ newer: NOW - 1000, old: NOW - 10_000 }]);
  });

  test("the search box's recent documents follow the same order", () => {
    browser = fakeBrowser({});
    const doc = (id: string, updatedAt: string) => ({ id, title: id, createdAt: "2026-01-01T00:00:00Z", updatedAt, messages: [] }) as any;
    const conversations = { a: doc("a", "2026-11-29T00:00:00Z"), b: doc("b", "2026-01-02T00:00:00Z") };
    const request = { query: "", scope: "all" as const };
    expect(searchLocalVault(request, { conversations }).documents.map((hit) => hit.title)).toEqual(["a", "b"]);
    expect(searchLocalVault(request, { conversations, viewedAt: new Map([["b", NOW]]) }).documents.map((hit) => hit.title)).toEqual(["b", "a"]);
  });
});
