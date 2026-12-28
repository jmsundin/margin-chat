import { afterEach, describe, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { loadMigrations, migrateDatabase } from "../server/db/migrations.mjs";
import * as repository from "../server/db/exploreWalkRepository.mjs";
import { buildAccountExport } from "../server/account/accountExport.mjs";
import { createExploreWalksService, validateExploreWalk } from "../server/explore/walks.mjs";
import { setApiTransport } from "../client/src/lib/apiTransport";
import { deleteSavedWalk, listSavedWalks, readSavedWalk, savedWalkLine, saveWalk } from "../client/src/lib/exploreWalksApi";
import { addExplored, emptyExploration, topicItem, type ExploredBatch, type MapExploration } from "../client/src/lib/mapExploration";
import { addRoot, addSavedWalk, childrenIndex, removeBranch, rootOf, treeDepth, walkTree, walkTreeSignature } from "../client/src/lib/topicExplorer";
import type { PublicTopic } from "../client/src/lib/publicKnowledge";

const at = "2026-12-28T03:00:00.000Z";
const topic = (id: string, label: string): PublicTopic => ({ id, aliases: [], label, description: `${label} description`, wikidataUrl: `https://www.wikidata.org/wiki/${id}`,
  wikipediaUrl: `https://en.wikipedia.org/wiki/${label.replace(/ /g, "_")}`, retrievedAt: at });
const batch: ExploredBatch = { id: "explore-1", title: "Aging", createdAt: at };
const under = (state: MapExploration, parent: string, id: string, label: string) =>
  addExplored(state, batch, [topicItem(topic(id, label), { parent: { kind: "item", id: `topic:${parent}` }, batchId: batch.id, exploredAt: at })]);

/** Aging › (Senescence › SASP, Longevity) and a second starting topic, Organoid › Stem cell. */
function map() {
  let state = addRoot(emptyExploration(), topic("Q1", "Aging"), batch);
  state = under(state, "Q1", "Q2", "Senescence");
  state = under(state, "Q2", "Q3", "SASP");
  state = under(state, "Q1", "Q4", "Longevity");
  state = addRoot(state, topic("Q5", "Organoid"), { ...batch, id: "explore-2" });
  state = addExplored(state, { ...batch, id: "explore-2" }, [topicItem(topic("Q6", "Stem cell"), { parent: { kind: "item", id: "topic:Q5" }, batchId: "explore-2", exploredAt: at })]);
  return { ...state, expansions: { "item:topic:Q1": { nextOffset: 12, hasMore: true }, "item:topic:Q5": { nextOffset: 12, hasMore: false } } };
}

describe("a walk's tree on the explore map", () => {
  test("finds the starting topic of any branch and takes only that tree", () => {
    const state = map();
    expect(rootOf(state, "topic:Q3")).toBe("topic:Q1");
    expect(rootOf(state, "topic:Q1")).toBe("topic:Q1");
    expect(rootOf(state, "topic:Q6")).toBe("topic:Q5");
    expect(rootOf(state, "topic:Q99")).toBeNull();
    const tree = walkTree(state, "topic:Q1");
    expect(Object.keys(tree.items).sort()).toEqual(["topic:Q1", "topic:Q2", "topic:Q3", "topic:Q4"]);
    expect(Object.keys(tree.batches)).toEqual(["explore-1"]);
    expect(tree.expansions).toEqual({ "item:topic:Q1": { nextOffset: 12, hasMore: true } });
    expect(treeDepth(tree, "topic:Q1")).toBe(2);
    expect(treeDepth(walkTree(state, "topic:Q5"), "topic:Q5")).toBe(1);
    // A branch saved on its own starts at that branch.
    expect(walkTree(state, "topic:Q2").items["topic:Q2"].parent).toBeNull();
    expect(Object.keys(walkTree(state, "topic:Q99").items)).toEqual([]);
    // What a tree holds passes the server's check as it is.
    expect(validateExploreWalk({ title: "Aging", walk: { exploration: tree, links: [] } }).summary.articles).toBe(4);
  });

  test("the signature changes when a topic or a link comes or goes, and not otherwise", () => {
    const state = map();
    const tree = walkTree(state, "topic:Q1");
    const signature = walkTreeSignature(tree, []);
    expect(walkTreeSignature(walkTree(map(), "topic:Q1"), [])).toBe(signature);
    expect(walkTreeSignature(walkTree(under(state, "Q4", "Q7", "Blue zone"), "topic:Q1"), [])).not.toBe(signature);
    expect(walkTreeSignature(walkTree(removeBranch(state, "topic:Q3"), "topic:Q1"), [])).not.toBe(signature);
    expect(walkTreeSignature(tree, [["topic:Q3", "topic:Q4"]])).not.toBe(signature);
    // Swapping one topic for another keeps the count but not the signature.
    expect(walkTreeSignature(walkTree(under(removeBranch(state, "topic:Q3"), "Q2", "Q8", "Telomere"), "topic:Q1"), [])).not.toBe(signature);
  });

  test("opening a saved walk adds what is missing and moves nothing that is already there", () => {
    const state = map();
    const saved = walkTree(under(state, "Q4", "Q7", "Blue zone"), "topic:Q1");
    // On this map Longevity was moved under Organoid by hand, and SASP was removed.
    let current = removeBranch(removeBranch(state, "topic:Q3"), "topic:Q4");
    current = under(current, "Q5", "Q4", "Longevity");
    const { state: next, added } = addSavedWalk(current, saved);
    expect(added).toBe(2);
    expect(next.items["topic:Q4"].parent).toEqual({ kind: "item", id: "topic:Q5" });
    expect(next.items["topic:Q3"].parent).toEqual({ kind: "item", id: "topic:Q2" });
    expect(childrenIndex(next).childrenOf("topic:Q4")).toEqual(["topic:Q7"]);
    for (const id of Object.keys(current.items)) expect(next.items[id]).toBe(current.items[id]);
    expect(next.expansions["item:topic:Q1"]).toEqual({ nextOffset: 12, hasMore: true });
    // Opening it again changes nothing.
    expect(addSavedWalk(next, saved)).toEqual({ state: next, added: 0 });
  });
});

describe("saved walks in the database", () => {
  const databases: PGlite[] = [];
  afterEach(async () => { await Promise.all(databases.splice(0).map((database) => database.close())); });
  async function open() {
    const pg = new PGlite({ extensions: { vector } });
    databases.push(pg);
    const client = { async query(sql: string, values?: unknown[]) {
      const result = values === undefined && sql.includes(";") ? (await pg.exec(sql)).at(-1)! : await pg.query(sql, values);
      return { ...result, rowCount: result.rows.length || (result as { affectedRows?: number }).affectedRows || 0 };
    } };
    await migrateDatabase(client, { migrations: await loadMigrations() });
    await pg.query("insert into marginchat_users (id,email,password_hash,display_name) values ('u1','u1@example.test','hash','U1'), ('u2','u2@example.test','hash','U2')");
    const database = Object.fromEntries(Object.entries(repository).map(([name, operation]) => [name, (args: any) => (operation as any)(client, args)])) as any;
    return { pg, database, walks: createExploreWalksService({ database }) };
  }
  const body = (title = "Aging", root = "topic:Q1") => ({ title, summary: { startId: root, startLabel: title, steps: 2, ai: true }, walk: { exploration: walkTree(map(), root), links: [["topic:Q3", "topic:Q4"]] } });

  test("a walk is saved, listed, opened, saved over and deleted, and only its owner ever sees it", async () => {
    const { walks, pg, database } = await open();
    const u1 = { id: "u1" }, u2 = { id: "u2" };
    const aging = (await walks.create({ user: u1, body: body() })).walk;
    const organoid = (await walks.create({ user: u1, body: body("Organoid", "topic:Q5") })).walk;
    await walks.create({ user: u2, body: body("Someone else's") });
    expect(aging).toMatchObject({ title: "Aging", summary: { startId: "topic:Q1", startLabel: "Aging", steps: 2, articles: 4, ai: true } });
    expect(aging.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(Number.isNaN(Date.parse(aging.createdAt))).toBe(false);
    expect((await walks.list({ user: u1 })).walks.map((walk: any) => walk.title).sort()).toEqual(["Aging", "Organoid"]);
    const read = (await walks.read({ user: u1, id: aging.id })).walk;
    expect(Object.keys(read.walk.exploration.items).sort()).toEqual(["topic:Q1", "topic:Q2", "topic:Q3", "topic:Q4"]);
    expect(read.walk.links).toEqual([["topic:Q3", "topic:Q4"]]);
    await expect(walks.read({ user: u2, id: aging.id })).rejects.toMatchObject({ statusCode: 404 });
    await expect(walks.update({ user: u2, id: aging.id, body: body("Taken over") })).rejects.toMatchObject({ statusCode: 404 });
    await expect(walks.remove({ user: u2, id: aging.id })).rejects.toMatchObject({ statusCode: 404 });
    // Saving over it replaces the map and moves it to the top; the other walk is untouched.
    await pg.query("update marginchat_explore_walks set updated_at = updated_at - interval '1 hour'");
    const grown = { ...body(), walk: { exploration: walkTree(under(map(), "Q4", "Q7", "Blue zone"), "topic:Q1"), links: [] } };
    expect((await walks.update({ user: u1, id: aging.id, body: grown })).walk).toMatchObject({ id: aging.id, summary: { articles: 5 }, createdAt: aging.createdAt });
    expect((await walks.list({ user: u1 })).walks.map((walk: any) => walk.id)).toEqual([aging.id, organoid.id]);
    expect(Object.keys((await walks.read({ user: u1, id: organoid.id })).walk.walk.exploration.items)).toHaveLength(2);
    // The account download holds every walk with its map, and only this account's.
    const exported = await buildAccountExport({ database: { exportExploreWalks: database.exportExploreWalks }, user: { id: "u1" } });
    expect(exported.exploreWalks.map((walk: any) => walk.title)).toEqual(["Aging", "Organoid"]);
    expect(Object.keys(exported.exploreWalks[0].walk.exploration.items)).toHaveLength(5);
    expect(await walks.remove({ user: u1, id: aging.id })).toEqual({ ok: true });
    expect((await walks.list({ user: u1 })).walks.map((walk: any) => walk.title)).toEqual(["Organoid"]);
    expect((await walks.list({ user: u2 })).walks).toHaveLength(1);
    // Deleting the account takes its walks with it.
    await pg.query("delete from marginchat_users where id = 'u1'");
    expect((await pg.query("select count(*)::int as count from marginchat_explore_walks")).rows[0]).toEqual({ count: 1 });
  }, 60_000);
});

describe("saved walks from the client", () => {
  afterEach(() => setApiTransport(null));
  const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const meta = { id: "11111111-1111-4111-8111-111111111111", title: "Aging", summary: { startId: "topic:Q1", startLabel: "Aging", steps: 2, articles: 4, ai: true }, createdAt: at, updatedAt: at };

  test("saves a new walk with POST and over a saved one with PUT, sending the tree and its links", async () => {
    const sent: any[] = [];
    setApiTransport({ fetch: (async (input: any, init: any) => { sent.push({ input, init }); return respond(200, { walk: meta }); }) as any });
    const input = { title: "Aging", summary: meta.summary, exploration: walkTree(map(), "topic:Q1"), links: [["topic:Q3", "topic:Q4"]] as Array<[string, string]> };
    expect(await saveWalk("u1", input)).toEqual(meta);
    expect(await saveWalk("u1", input, meta.id)).toEqual(meta);
    expect(sent.map((call) => [call.init.method, call.input])).toEqual([["POST", "/api/explore/walks"], ["PUT", `/api/explore/walks/${meta.id}`]]);
    expect(sent[0].init.headers["X-Margin-Vault-User"]).toBe("u1");
    expect(validateExploreWalk(JSON.parse(sent[0].init.body)).summary.articles).toBe(4);
  });

  test("lists walks, opens one as a map, and deletes one", async () => {
    const tree = walkTree(map(), "topic:Q1");
    const calls: string[] = [];
    setApiTransport({ fetch: (async (input: any, init: any = {}) => {
      calls.push(`${init.method ?? "GET"} ${input}`);
      if (init.method === "DELETE") return respond(200, { ok: true });
      return String(input).endsWith("/walks") ? respond(200, { walks: [meta, { nonsense: true }], limit: 50 })
        : respond(200, { walk: { ...meta, walk: { exploration: { ...tree, items: { ...tree.items, broken: { id: "broken" } } }, links: [["topic:Q3", "topic:Q4"], ["bad"]] } } });
    }) as any });
    expect(await listSavedWalks("u1")).toEqual({ walks: [meta], limit: 50 });
    const opened = await readSavedWalk("u1", meta.id);
    // Anything malformed in a stored map is dropped rather than put on the map.
    expect(Object.keys(opened.exploration.items).sort()).toEqual(["topic:Q1", "topic:Q2", "topic:Q3", "topic:Q4"]);
    expect(opened.links).toEqual([]);
    await deleteSavedWalk("u1", meta.id);
    expect(calls).toEqual(["GET /api/explore/walks", `GET /api/explore/walks/${meta.id}`, `DELETE /api/explore/walks/${meta.id}`]);
    expect(savedWalkLine(meta)).toContain("4 articles · 2 steps · AI picks");
  });

  test("passes on the server's reason when a walk cannot be saved or opened", async () => {
    setApiTransport({ fetch: (async () => respond(409, { error: "You have 50 saved walks, which is the most an account keeps." })) as any });
    await expect(saveWalk("u1", { title: "Aging", summary: meta.summary, exploration: walkTree(map(), "topic:Q1"), links: [] })).rejects.toMatchObject({ statusCode: 409, message: "You have 50 saved walks, which is the most an account keeps." });
    setApiTransport({ fetch: (async () => respond(200, { walk: { ...meta, walk: { exploration: "nope" } } })) as any });
    await expect(readSavedWalk("u1", meta.id)).rejects.toThrow("could not be read");
    // A walk already deleted elsewhere counts as deleted.
    setApiTransport({ fetch: (async () => respond(404, { error: "That walk is no longer in your walks." })) as any });
    await deleteSavedWalk("u1", meta.id);
  });
});
