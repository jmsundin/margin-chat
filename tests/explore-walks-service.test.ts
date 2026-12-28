import { describe, expect, test } from "bun:test";
import { createExploreWalksService, EXPLORE_WALK_LIMITS, validateExploreWalk } from "../server/explore/walks.mjs";

const member = { id: "member" }, other = { id: "other" };
const item = (id: string, parent: string | null = null) => ({ id, label: id, detail: "", via: "Wikipedia", parent: parent ? { kind: "item", id: parent } : null,
  source: { kind: "topic", topic: { id: id.slice(6), label: id, description: "", aliases: [] } }, exploredAt: "2026-12-28T03:00:00.000Z", onMap: true, batchId: "b1" });
const exploration = (count = 3) => ({ version: 1, pages: {}, expansions: {}, batches: { b1: { id: "b1", title: "Aging", createdAt: "2026-12-28T03:00:00.000Z" } },
  items: Object.fromEntries(Array.from({ length: count }, (_, index) => [`topic:Q${index + 1}`, item(`topic:Q${index + 1}`, index ? "topic:Q1" : null)])) });
const body = (count = 3) => ({ title: "  Aging  ", summary: { startId: "topic:Q1", startLabel: "Aging", steps: 3, articles: 9999, ai: true, extra: "dropped" },
  walk: { exploration: exploration(count), links: [["topic:Q2", "topic:Q3"]], extra: "dropped" } });

/** An in-memory stand-in for the walks table, scoped by owner like the real queries. */
function memory() {
  const rows = new Map<string, any>();
  let clock = 0;
  const meta = ({ walk: _walk, userId: _userId, ...rest }: any) => rest;
  return {
    rows,
    listExploreWalks: async ({ userId, limit }: any) => [...rows.values()].filter((row) => row.userId === userId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, limit).map(meta),
    countExploreWalks: async ({ userId }: any) => [...rows.values()].filter((row) => row.userId === userId).length,
    readExploreWalk: async ({ userId, id }: any) => { const row = rows.get(id); return row?.userId === userId ? (({ userId: _userId, ...rest }: any) => rest)(row) : null; },
    createExploreWalk: async ({ userId, id, title, summary, walk }: any) => { const at = `2026-12-28T03:00:${String(clock++).padStart(2, "0")}.000Z`; rows.set(id, { id, userId, title, summary, walk, createdAt: at, updatedAt: at }); return meta(rows.get(id)); },
    updateExploreWalk: async ({ userId, id, title, summary, walk }: any) => {
      const row = rows.get(id);
      if (row?.userId !== userId) return null;
      Object.assign(row, { title, summary, walk, updatedAt: `2026-12-28T03:00:${String(clock++).padStart(2, "0")}.000Z` });
      return meta(row);
    },
    deleteExploreWalk: async ({ userId, id }: any) => rows.get(id)?.userId === userId ? rows.delete(id) : false,
  };
}
function service() {
  const database = memory();
  let next = 0;
  const walks = createExploreWalksService({ database, createId: () => `00000000-0000-4000-8000-${String(++next).padStart(12, "0")}` });
  return { database, walks };
}

describe("saved walks", () => {
  test("keeps only what a walk is: its title, a few facts and its map", () => {
    const walk = validateExploreWalk(body());
    expect(walk.title).toBe("Aging");
    // The article count is counted here, never taken on trust.
    expect(walk.summary).toEqual({ startId: "topic:Q1", startLabel: "Aging", steps: 3, articles: 3, ai: true });
    expect(Object.keys(walk.walk)).toEqual(["exploration", "links"]);
    expect(walk.walk.links).toEqual([["topic:Q2", "topic:Q3"]]);
  });

  test("refuses walks that are empty, malformed or too large", () => {
    const good = body();
    for (const bad of [
      null, [], { ...good, title: "   " }, { ...good, walk: null }, { ...good, walk: { exploration: { version: 2, items: {} } } },
      { ...good, walk: { exploration: exploration(0) } }, { ...good, walk: { exploration: exploration(), links: [["a"]] } },
      { ...good, walk: { exploration: exploration(), links: Array(EXPLORE_WALK_LIMITS.maxLinks + 1).fill(["a", "b"]) } },
    ]) expect(() => validateExploreWalk(bad)).toThrow();
    expect(() => validateExploreWalk(body(EXPLORE_WALK_LIMITS.maxItems + 1))).toThrow(`at most ${EXPLORE_WALK_LIMITS.maxItems} articles`);
    const heavy = body();
    (heavy.walk.exploration.items["topic:Q1"] as any).detail = "x".repeat(EXPLORE_WALK_LIMITS.maxWalkBytes);
    expect(() => validateExploreWalk(heavy)).toThrow("too large");
    // A walk without links is fine.
    expect(validateExploreWalk({ ...good, walk: { exploration: exploration() } }).walk.links).toEqual([]);
  });

  test("saves, lists newest first, reads back, updates and deletes, each account seeing only its own", async () => {
    const { walks } = service();
    await expect(walks.list({ user: null })).rejects.toMatchObject({ statusCode: 401 });
    const first = (await walks.create({ user: member, body: body() })).walk;
    const second = (await walks.create({ user: member, body: { ...body(), title: "Organoid" } })).walk;
    await walks.create({ user: other, body: { ...body(), title: "Someone else's" } });
    expect((await walks.list({ user: member })).walks.map((walk: any) => walk.title)).toEqual(["Organoid", "Aging"]);
    expect((await walks.list({ user: member })).walks[0]).not.toHaveProperty("walk");
    expect((await walks.list({ user: member })).limit).toBe(EXPLORE_WALK_LIMITS.maxWalks);
    const read = (await walks.read({ user: member, id: first.id })).walk;
    expect(Object.keys(read.walk.exploration.items)).toHaveLength(3);
    // Walking further saves over the same walk, which moves it to the top of the list.
    const updated = (await walks.update({ user: member, id: first.id, body: body(5) })).walk;
    expect(updated).toMatchObject({ id: first.id, summary: { articles: 5 } });
    expect((await walks.list({ user: member })).walks.map((walk: any) => walk.id)).toEqual([first.id, second.id]);
    // Another account cannot read, change or delete it, and a made-up id is simply not found.
    await expect(walks.read({ user: other, id: first.id })).rejects.toMatchObject({ statusCode: 404 });
    await expect(walks.update({ user: other, id: first.id, body: body() })).rejects.toMatchObject({ statusCode: 404 });
    await expect(walks.remove({ user: other, id: first.id })).rejects.toMatchObject({ statusCode: 404 });
    await expect(walks.read({ user: member, id: "not-an-id" })).rejects.toMatchObject({ statusCode: 404 });
    expect(await walks.remove({ user: member, id: first.id })).toEqual({ ok: true });
    await expect(walks.read({ user: member, id: first.id })).rejects.toMatchObject({ statusCode: 404 });
    expect((await walks.list({ user: member })).walks.map((walk: any) => walk.title)).toEqual(["Organoid"]);
    expect((await walks.list({ user: other })).walks).toHaveLength(1);
  });

  test("at the limit a new walk is refused and nothing is deleted to make room", async () => {
    const { walks, database } = service();
    for (let index = 0; index < EXPLORE_WALK_LIMITS.maxWalks; index += 1) await walks.create({ user: member, body: { ...body(), title: `Walk ${index}` } });
    await expect(walks.create({ user: member, body: body() })).rejects.toMatchObject({ statusCode: 409 });
    expect(database.rows.size).toBe(EXPLORE_WALK_LIMITS.maxWalks);
    // Saving over an existing walk still works at the limit, and so does another account.
    const any = (await walks.list({ user: member })).walks[0];
    await walks.update({ user: member, id: any.id, body: body(4) });
    await walks.create({ user: other, body: body() });
  });
});
