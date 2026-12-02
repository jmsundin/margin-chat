import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { loadMigrations, migrateDatabase } from "../server/db/migrations.mjs";
import * as repository from "../server/db/publicGraphRepository.mjs";
import { createPublicGraphService, validateGeneratedTopics } from "../server/publicGraph/index.mjs";
import { articleLinks, createPublicGraphSources } from "../server/publicGraph/sources.mjs";
import { createApiHandler } from "../server/routes/api.mjs";

const member = { id: "member", displayName: "Member", role: "member", billing: { hasAccess: true } };
const reader = { id: "reader", displayName: "Reader", role: "member", billing: { hasAccess: false } };
const admin = { id: "admin", displayName: "Admin", role: "admin", billing: { hasAccess: false } };

async function createDatabase() {
  const pg = new PGlite({ extensions: { vector } });
  const client = {
    async query(sql: string, params?: unknown[]) {
      const result = params === undefined && sql.includes(";") ? (await pg.exec(sql)).at(-1) ?? { rows: [] } : await pg.query(sql, params);
      return { ...result, rowCount: result.rows.length || (result as any).affectedRows || 0 };
    },
  };
  await migrateDatabase(client, { migrations: await loadMigrations() });
  for (const user of [member, reader, admin]) {
    await client.query("insert into marginchat_users (id, email, password_hash, display_name, role) values ($1, $2, 'x', $3, $4)", [user.id, `${user.id}@example.com`, user.displayName, user.role]);
  }
  const database = Object.fromEntries(Object.entries(repository).map(([name, operation]) => [name, (args: any) => (operation as any)(client, args)]));
  return { client, database: database as any };
}

const topics: Record<string, { label: string; description: string }> = {
  Q1: { label: "Longevity", description: "long life" },
  Q2: { label: "Rapamycin", description: "drug" },
  Q3: { label: "Autophagy", description: "cell process" },
  Q4: { label: "Senolytic", description: "drug class" },
  Q5: { label: "Caloric restriction", description: "diet" },
};

function fakeSources(calls: string[] = []) {
  return {
    async searchWikipedia(query: string) { calls.push(`search:${query}`); return [{ wikidataId: "Q2", label: "Rapamycin", description: "drug" }]; },
    async describeTopic(id: string) { calls.push(`describe:${id}`); return topics[id] ? { wikidataId: id, ...topics[id], hasArticle: true } : null; },
    async resolveTitles(titles: string[]) {
      return titles.map((title) => {
        const id = Object.keys(topics).find((key) => topics[key].label === title);
        return id ? { asked: title, wikidataId: id, ...topics[id] } : null;
      });
    },
    async wikipediaChildren(topic: any) {
      calls.push(`wikipedia:${topic.label}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
      return ["Q2", "Q3", "Q4"].filter((id) => id !== topic.wikidataId).map((id) => ({ wikidataId: id, ...topics[id], relation: "" }));
    },
    async wikidataChildren(topic: any) { calls.push(`wikidata:${topic.label}`); return []; },
  };
}

const aiReply = JSON.stringify({ topics: [
  { label: "Autophagy", relation: "promotes", description: "Cells recycle parts." },
  { label: "mTORC1 inhibition", relation: "mechanism", description: "Blocks a growth signal." },
  { label: "Rapamycin", relation: "is", description: "Repeat of the topic." },
  { label: "Dosing in humans", relation: "open question", description: "How much and how often." },
] });

function createService(database: any, { calls = [] as string[], chats = [] as any[], reply = aiReply } = {}) {
  return createPublicGraphService({
    database,
    sources: fakeSources(calls) as any,
    executeChatReply: async (args: any) => { chats.push(args); return { reply }; },
  });
}

describe("shared public topic graph", () => {
  test("opens a topic by Wikidata ID, expands it once for everyone, and never stores who expanded it", async () => {
    const { client, database } = await createDatabase();
    const calls: string[] = [];
    const service = createService(database, { calls });
    const opened = await service.openTopic({ payload: { wikidataId: "q1" }, address: "1.1.1.1" });
    expect(opened.node).toMatchObject({ label: "Longevity", wikidataId: "Q1", source: "wikipedia" });
    expect(opened.node).not.toHaveProperty("topicKey");
    expect(opened.children).toEqual([]);
    // Opening it again finds the same node.
    expect((await service.openTopic({ payload: { wikidataId: "Q1" }, address: "1.1.1.1" })).node.id).toBe(opened.node.id);

    // Two people expand at once: one Wikipedia read, both see the children.
    const [first, second] = await Promise.all([
      service.expand({ id: opened.node.id, payload: { source: "wikipedia" }, user: null, address: "2.2.2.2" }),
      service.expand({ id: opened.node.id, payload: { source: "wikipedia" }, user: reader, address: "3.3.3.3" }),
    ]);
    expect(calls.filter((call) => call.startsWith("wikipedia:"))).toHaveLength(1);
    expect(first.children.map((child: any) => child.label)).toEqual(["Rapamycin", "Autophagy", "Senolytic"]);
    expect(second.children).toEqual(first.children);
    expect(first.expanded).toEqual(["wikipedia"]);
    // Later expansions read the stored children.
    await service.expand({ id: opened.node.id, payload: { source: "wikipedia" }, user: null, address: "2.2.2.2" });
    expect(calls.filter((call) => call.startsWith("wikipedia:"))).toHaveLength(1);

    // A child knows its parent.
    const rapamycin = first.children[0];
    const read = await service.readNode({ id: rapamycin.id, user: null });
    expect(read.parents.map((parent: any) => parent.label)).toEqual(["Longevity"]);

    const columns = (await client.query("select column_name from information_schema.columns where table_name in ('marginchat_public_graph_nodes', 'marginchat_public_graph_edges', 'marginchat_public_graph_expansions')")).rows.map((row: any) => row.column_name);
    expect(columns.some((name: string) => /user|author/u.test(name))).toBe(false);
  }, 30_000);

  test("AI expansion needs a paying account, joins real articles and keeps the rest as AI topics", async () => {
    const { database } = await createDatabase();
    const chats: any[] = [];
    const service = createService(database, { chats });
    const root = await service.openTopic({ payload: { wikidataId: "Q2" }, address: "a" });
    await expect(service.expand({ id: root.node.id, payload: { source: "ai" }, user: null, address: "a" })).rejects.toMatchObject({ statusCode: 401 });
    await expect(service.expand({ id: root.node.id, payload: { source: "ai" }, user: reader, address: "a" })).rejects.toMatchObject({ statusCode: 402 });
    const progress: string[] = [];
    const expanded = await service.expand({ id: root.node.id, payload: { source: "ai" }, user: member, address: "a", onProgress: (message: string) => progress.push(message) });
    expect(chats).toHaveLength(1);
    expect(chats[0].operation).toBe("public-graph-expansion");
    expect(chats[0].payload.ai).toMatchObject({ contextScope: "conversation", selectedConversationIds: [] });
    expect(progress.length).toBeGreaterThan(0);
    expect(expanded.children.map((child: any) => [child.label, child.source, child.wikidataId, child.relation])).toEqual([
      ["Autophagy", "wikipedia", "Q3", "promotes"],
      ["mTORC1 inhibition", "ai", null, "mechanism"],
      ["Dosing in humans", "ai", null, "open question"],
    ]);
    // The Wikipedia node and the AI suggestion are the same topic.
    const autophagy = await service.openTopic({ payload: { wikidataId: "Q3" }, address: "a" });
    expect(autophagy.node.id).toBe(expanded.children[0].id);
    expect(autophagy.parents.map((parent: any) => parent.label)).toEqual(["Rapamycin"]);
  }, 30_000);

  test("rejects unsafe or malformed AI topics", () => {
    const topic = { label: "Rapamycin" };
    expect(() => validateGeneratedTopics("not json", { topic })).toThrow();
    expect(() => validateGeneratedTopics(JSON.stringify({ topics: [{ label: "See https://evil.example" }, { label: "B" }] }), { topic })).toThrow();
    expect(() => validateGeneratedTopics(JSON.stringify({ topics: [{ label: "<b>x</b>" }, { label: "B" }] }), { topic })).toThrow();
    expect(() => validateGeneratedTopics(JSON.stringify({ topics: [{ label: "Only one" }] }), { topic })).toThrow();
    expect(validateGeneratedTopics(JSON.stringify({ topics: Array.from({ length: 10 }, (_, i) => ({ label: `T${i}` })) }), { topic })).toHaveLength(8);
  });

  test("admins hide topics from everyone; a hidden topic leaves its parent's children", async () => {
    const { database } = await createDatabase();
    const service = createService(database);
    const root = await service.openTopic({ payload: { wikidataId: "Q1" }, address: "a" });
    const expanded = await service.expand({ id: root.node.id, payload: { source: "wikipedia" }, user: null, address: "a" });
    const target = expanded.children[1];
    await expect(service.setHidden({ id: target.id, payload: { hidden: true }, user: member })).rejects.toMatchObject({ statusCode: 403 });
    await service.setHidden({ id: target.id, payload: { hidden: true }, user: admin });
    expect((await service.readNode({ id: root.node.id, user: null })).children.map((child: any) => child.label)).toEqual(["Rapamycin", "Senolytic"]);
    await expect(service.readNode({ id: target.id, user: null })).rejects.toMatchObject({ statusCode: 404 });
    expect((await service.readNode({ id: target.id, user: admin })).node.hidden).toBe(true);
    expect((await service.search({ query: "Autoph", address: "a" })).shared).toEqual([]);
    // Hidden Rapamycin isn't offered again as a Wikipedia match, and can't be opened by its ID.
    const rapamycin = expanded.children.find((child: any) => child.label === "Rapamycin");
    expect((await service.search({ query: "Rapa", address: "a" })).wikipedia).toHaveLength(0);
    await service.setHidden({ id: rapamycin.id, payload: { hidden: true }, user: admin });
    const afterHide = await service.search({ query: "Rapa", address: "a" });
    expect([afterHide.shared, afterHide.wikipedia]).toEqual([[], []]);
    await expect(service.openTopic({ payload: { wikidataId: "Q2" }, address: "a" })).rejects.toMatchObject({ statusCode: 404 });
  }, 30_000);

  test("keeps each person's trail private and lists recent expansions", async () => {
    const { database } = await createDatabase();
    const service = createService(database);
    const root = await service.openTopic({ payload: { wikidataId: "Q1" }, address: "a" });
    await service.expand({ id: root.node.id, payload: { source: "wikipedia" }, user: null, address: "a" });
    await expect(service.recordTrail({ user: null, payload: { nodeId: root.node.id, action: "open" } })).rejects.toMatchObject({ statusCode: 401 });
    await service.recordTrail({ user: member, payload: { nodeId: root.node.id, action: "open" } });
    await service.recordTrail({ user: member, payload: { nodeId: root.node.id, action: "expand", source: "wikipedia" } });
    await expect(service.recordTrail({ user: member, payload: { nodeId: root.node.id, action: "delete" } })).rejects.toMatchObject({ statusCode: 400 });
    const trail = await service.readTrail({ user: member });
    expect(trail.steps.map((step: any) => [step.action, step.source, step.node.label])).toEqual([["expand", "wikipedia", "Longevity"], ["open", null, "Longevity"]]);
    expect((await service.readTrail({ user: reader })).steps).toEqual([]);
    await service.clearTrail({ user: member });
    expect((await service.readTrail({ user: member })).steps).toEqual([]);
    expect((await service.recent()).topics.map((node: any) => node.label)).toEqual(["Longevity"]);
  }, 30_000);

  test("search lists shared topics first and leaves out their Wikipedia duplicates", async () => {
    const { database } = await createDatabase();
    const service = createService(database);
    await service.openTopic({ payload: { wikidataId: "Q2" }, address: "a" });
    const found = await service.search({ query: "rapa", address: "a" });
    expect(found.shared.map((node: any) => node.label)).toEqual(["Rapamycin"]);
    expect(found.wikipedia).toEqual([]);
    await expect(service.search({ query: "x", address: "a" })).rejects.toMatchObject({ statusCode: 400 });
  }, 30_000);

  test("limits how often one address can expand", async () => {
    const { database } = await createDatabase();
    const service = createPublicGraphService({ database, sources: fakeSources() as any, executeChatReply: async () => ({ reply: aiReply }),
      limits: { publicGraphExpansionsByAddress: { max: 1, windowMs: 60_000 } } });
    const one = await service.openTopic({ payload: { wikidataId: "Q1" }, address: "a" });
    const two = await service.openTopic({ payload: { wikidataId: "Q5" }, address: "a" });
    await service.expand({ id: one.node.id, payload: { source: "wikipedia" }, user: null, address: "a" });
    await expect(service.expand({ id: two.node.id, payload: { source: "wikipedia" }, user: null, address: "a" })).rejects.toMatchObject({ statusCode: 429 });
    // Reading an already expanded topic is never limited.
    await service.expand({ id: one.node.id, payload: { source: "wikipedia" }, user: null, address: "a" });
  }, 30_000);
});

describe("public graph sources", () => {
  test("reads article links in order, without templates, references or reference sections", () => {
    const wikitext = `{{Infobox drug|name=[[Hidden]]}}'''Rapamycin''' is a [[macrolide]] that inhibits [[mTOR|the mTOR pathway]].<ref>[[Cited]]</ref> See [[File:x.png]] and [[Autophagy#Mechanism|autophagy]].
== Uses ==
Used in [[transplant rejection]] and [[macrolide]] again.
== References ==
[[Not this]]`;
    expect(articleLinks(wikitext)).toEqual(["Macrolide", "MTOR", "Autophagy", "Transplant rejection"]);
  });

  test("turns Wikidata statements into named children with their relation", async () => {
    const responses: Record<string, any> = {
      claims: { entities: { Q2: { claims: {
        P31: [{ mainsnak: { datatype: "wikibase-item", datavalue: { value: { id: "Q12140" } } } }],
        P279: [{ mainsnak: { datatype: "wikibase-item", datavalue: { value: { id: "Q422248" } } } }, { rank: "deprecated", mainsnak: { datatype: "wikibase-item", datavalue: { value: { id: "Q9" } } } }],
        P373: [{ mainsnak: { datatype: "string", datavalue: { value: "Sirolimus" } } }],
      } } } },
      labels: { entities: {
        Q12140: { labels: { en: { value: "medication" } }, descriptions: { en: { value: "substance used to treat" } }, sitelinks: { enwiki: { title: "Medication" } } },
        Q422248: { labels: { en: { value: "macrolide" } }, descriptions: {}, sitelinks: {} },
        P31: { labels: { en: { value: "instance of" } } },
        P279: { labels: { en: { value: "subclass of" } } },
      } },
    };
    const fetchImpl = async (url: URL) => {
      const props = url.searchParams.get("props");
      return new Response(JSON.stringify(props === "claims" ? responses.claims : responses.labels));
    };
    const sources = createPublicGraphSources({ fetchImpl: fetchImpl as any });
    const children = await sources.wikidataChildren({ wikidataId: "Q2", label: "Rapamycin" });
    expect(children).toEqual([
      { wikidataId: "Q422248", label: "macrolide", description: "", relation: "subclass of" },
      { wikidataId: "Q12140", label: "Medication", description: "substance used to treat", relation: "instance of" },
    ]);
  });
});

describe("public graph API", () => {
  let server: Server;
  let origin = "";
  const users: Record<string, any> = { member, reader, admin };
  beforeAll(async () => {
    const { database } = await createDatabase();
    server = createServer(createApiHandler({
      runtimeConfig: { host: "127.0.0.1", port: 0 },
      authService: { getAuthContext: async (request: any) => ({ user: users[request.headers["x-test-user"]] ?? null }) },
      publicGraphService: createService(database),
      database,
    } as any));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(server.address() as any).port}`;
  }, 30_000);
  afterAll(async () => { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); });

  test("signed-out visitors open, expand and read topics; trails need an account", async () => {
    const json = { "Content-Type": "application/json" };
    const opened = await fetch(`${origin}/api/public-graph/topics`, { method: "POST", headers: json, body: JSON.stringify({ wikidataId: "Q1" }) });
    expect(opened.status).toBe(200);
    const { node } = await opened.json();
    const expand = await fetch(`${origin}/api/public-graph/topics/${node.id}/expand`, { method: "POST", headers: json, body: JSON.stringify({ source: "wikipedia" }) });
    const events = (await expand.text()).trim().split("\n").map((line) => JSON.parse(line));
    expect(events.at(-1)).toMatchObject({ type: "done", topic: { node: { id: node.id }, expanded: ["wikipedia"] } });
    expect(events.at(-1).topic.children).toHaveLength(3);
    const read = await fetch(`${origin}/api/public-graph/topics/${node.id}`);
    expect(read.headers.get("cache-control")).toContain("public");
    expect((await read.json()).children).toHaveLength(3);
    const ai = await fetch(`${origin}/api/public-graph/topics/${node.id}/expand`, { method: "POST", headers: json, body: JSON.stringify({ source: "ai" }) });
    expect(ai.status).toBe(401);
    expect((await fetch(`${origin}/api/public-graph/trail`)).status).toBe(401);
    const recorded = await fetch(`${origin}/api/public-graph/trail`, { method: "POST", headers: { ...json, "X-Test-User": "member" }, body: JSON.stringify({ nodeId: node.id, action: "open" }) });
    expect(recorded.status).toBe(200);
    expect((await (await fetch(`${origin}/api/public-graph/trail`, { headers: { "X-Test-User": "member" } })).json()).steps).toHaveLength(1);
    const crossSite = await fetch(`${origin}/api/public-graph/topics`, { method: "POST", headers: { ...json, "Sec-Fetch-Site": "cross-site" }, body: JSON.stringify({ wikidataId: "Q1" }) });
    expect(crossSite.status).toBe(403);
  });
});

describe("the graph one visitor has open", () => {
  const node = (id: string, label: string, extra: Record<string, unknown> = {}) => ({ id, wikidataId: null, label, description: "", source: "wikipedia" as const, createdAt: "", ...extra });
  const edge = (id: string, label: string, via: "wikipedia" | "wikidata" | "ai") => ({ ...node(id, label), via, relation: "" });
  const ids = Array.from({ length: 9 }, (_, i) => `00000000-0000-4000-8000-00000000000${i}`);
  test("opens expansions around a topic, cross-links repeats, and closes only what hung from it", async () => {
    const lib = await import("../client/src/lib/publicTopicGraph");
    const root = { node: node(ids[0], "Longevity"), children: [edge(ids[1], "Rapamycin", "wikipedia"), edge(ids[2], "Autophagy", "wikipedia")], parents: [], expanded: ["wikipedia" as const] };
    let scene = lib.openChildren(lib.startScene(root), root, "wikipedia");
    expect(lib.treeChildren(scene, ids[0])).toEqual([ids[1], ids[2]]);
    const rapamycin = { node: node(ids[1], "Rapamycin"), children: [edge(ids[2], "Autophagy", "ai"), edge(ids[3], "mTOR", "ai")], parents: [], expanded: ["ai" as const] };
    scene = lib.openChildren(scene, rapamycin, "ai");
    // Autophagy is already on screen under Longevity: a cross link, not a copy.
    expect(lib.treeChildren(scene, ids[1])).toEqual([ids[3]]);
    expect(lib.sceneEdges(scene).find((item) => item.to === ids[2] && item.from === ids[1])?.cross).toBe(true);
    expect(lib.pathTo(scene, ids[3])).toEqual([ids[0], ids[1], ids[3]]);
    const positions = lib.layoutScene(scene);
    expect(positions[ids[0]]).toEqual({ x: 0, y: 0 });
    expect(Object.keys(positions).sort()).toEqual([ids[0], ids[1], ids[2], ids[3]].sort());
    // Closing Longevity's Wikipedia topics removes Rapamycin and what hung from it.
    scene = lib.closeChildren(scene, ids[0], "wikipedia");
    expect(lib.onScreen(scene, ids[1])).toBe(false);
    expect(lib.onScreen(scene, ids[3])).toBe(false);
    expect(Object.keys(lib.layoutScene(scene))).toEqual([ids[0]]);
  });

  test("a hidden topic leaves the screen with what hung from it", async () => {
    const lib = await import("../client/src/lib/publicTopicGraph");
    const root = { node: node(ids[0], "Longevity"), children: [edge(ids[1], "Rapamycin", "wikipedia"), edge(ids[2], "Autophagy", "wikipedia")], parents: [], expanded: ["wikipedia" as const] };
    let scene = lib.openChildren(lib.startScene(root), root, "wikipedia");
    scene = lib.openChildren(scene, { node: node(ids[1], "Rapamycin"), children: [edge(ids[3], "mTOR", "ai")], parents: [], expanded: ["ai" as const] }, "ai");
    scene = lib.dropTopic(scene, ids[1]);
    expect(lib.treeChildren(scene, ids[0])).toEqual([ids[2]]);
    expect(lib.onScreen(scene, ids[3])).toBe(false);
    expect(lib.sceneEdges(scene).map((item) => item.to)).toEqual([ids[2]]);
    expect(lib.dropTopic(scene, ids[0]).rootId).toBeNull();
  });

  test("keeps a signed-out visitor's trail in this browser, newest first, and clears it", async () => {
    const { localPublicGraphTrail } = await import("../client/src/lib/publicGraphApi");
    const store = new Map<string, string>();
    const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); }, removeItem: (key: string) => { store.delete(key); } };
    const trail = localPublicGraphTrail(storage);
    await trail.record({ node: node(ids[0], "Longevity"), action: "open", source: null });
    await trail.record({ node: node(ids[0], "Longevity"), action: "expand", source: "wikipedia" });
    const steps = await trail.read();
    expect(steps.map((step) => step.action)).toEqual(["expand", "open"]);
    expect(typeof steps[0].visitedAt).toBe("string");
    // A damaged entry is skipped, not fatal.
    store.set("margin-chat:public-graph-trail", JSON.stringify([{ nope: 1 }, ...steps]));
    expect(await trail.read()).toHaveLength(2);
    await trail.clear();
    expect(await trail.read()).toEqual([]);
  });
});
