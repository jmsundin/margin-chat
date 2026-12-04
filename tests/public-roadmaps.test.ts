import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { loadMigrations, migrateDatabase } from "../server/db/migrations.mjs";
import * as repository from "../server/db/publicGraphRepository.mjs";
import { createPublicGraphService, unsafeText } from "../server/publicGraph/index.mjs";
import { cleanLesson, validateDraftedRoadmap } from "../server/publicGraph/roadmaps.mjs";
import { matchApiRoute } from "../server/routes/registry.mjs";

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
    async summarize(topic: any) { calls.push(`summary:${topic.label}`); return `${topic.label} is a well-studied subject.`; },
  };
}


const draftReply = JSON.stringify({ title: "Understand rapamycin and ageing", stages: [
  { title: "Foundations", lessons: [{ label: "Longevity", description: "What ageing research studies." }, { label: "Autophagy", description: "How cells recycle." }] },
  { title: "The drug", lessons: [{ label: "Rapamycin", description: "An mTOR inhibitor." }, { label: "mTORC1 dosing schedules", description: "How often.", optional: true }, { label: "Autophagy", description: "Repeat." }] },
] });
const lessonReply = "Rapamycin is a drug that blocks a growth signal in cells. See [the paper](https://evil.example) and <b>this</b>.\n\n## Key ideas\n- It slows cell growth.\n- It is studied for ageing.\n- `code` goes away.\n\n## Check yourself\n1. What does it block?";

function createService(database: any, { calls = [] as string[], chats = [] as any[], reply = draftReply } = {}) {
  return createPublicGraphService({
    database,
    sources: fakeSources(calls) as any,
    executeChatReply: async (args: any) => { chats.push(args); return { reply: args.operation === "public-graph-lesson" ? lessonReply : reply }; },
  });
}

describe("public roadmaps", () => {
  test("a roadmap picked from public topics is shared with everyone, in order, without its maker", async () => {
    const { client, database } = await createDatabase();
    const service = createService(database);
    const a = await service.openTopic({ payload: { wikidataId: "Q1" }, address: "a" });
    const b = await service.openTopic({ payload: { wikidataId: "Q3" }, address: "a" });
    await expect(service.createRoadmap({ payload: { title: "One", topicIds: [a.node.id] }, address: "a" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.createRoadmap({ payload: { title: "See https://evil.example", topicIds: [a.node.id, b.node.id] }, address: "a" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.createRoadmap({ payload: { title: "Bad", topicIds: [a.node.id, "00000000-0000-4000-8000-000000000000"] }, address: "a" })).rejects.toMatchObject({ statusCode: 400 });
    const made = await service.createRoadmap({ payload: { title: "  Longevity   basics ", topicIds: [b.node.id, a.node.id] }, address: "a" });
    expect(made.roadmap).toMatchObject({ title: "Longevity basics", madeBy: "picked", stepCount: 2 });
    expect(made.roadmap.stages).toEqual([{ title: "Steps", steps: [{ nodeId: b.node.id, optional: false }, { nodeId: a.node.id, optional: false }] }]);
    expect(made.nodes.map((node: any) => node.label).sort()).toEqual(["Autophagy", "Longevity"]);
    expect((await service.listRoadmaps()).roadmaps.map((item: any) => item.title)).toEqual(["Longevity basics"]);
    const columns = (await client.query("select column_name from information_schema.columns where table_name in ('marginchat_public_graph_roadmaps', 'marginchat_public_graph_lessons')")).rows.map((row: any) => row.column_name);
    expect(columns.some((name: string) => /user|author|address/u.test(name))).toBe(false);

    // An admin hides it for everyone; a hidden topic drops out of roadmaps.
    await expect(service.setRoadmapHidden({ id: made.roadmap.id, payload: {}, user: member })).rejects.toMatchObject({ statusCode: 403 });
    await service.setHidden({ id: a.node.id, payload: {}, user: admin });
    expect((await service.readRoadmap({ id: made.roadmap.id, user: null })).roadmap.stages[0].steps.map((step: any) => step.nodeId)).toEqual([b.node.id]);
    await service.setRoadmapHidden({ id: made.roadmap.id, payload: {}, user: admin });
    expect((await service.listRoadmaps()).roadmaps).toEqual([]);
    await expect(service.readRoadmap({ id: made.roadmap.id, user: null })).rejects.toMatchObject({ statusCode: 404 });
  }, 30_000);

  test("AI drafts a roadmap from a goal for accounts with AI; lessons join Wikipedia topics", async () => {
    const { database } = await createDatabase();
    const chats: any[] = [];
    const service = createService(database, { chats });
    await expect(service.draftRoadmap({ payload: { goal: "Learn rapamycin" }, user: null, address: "a" })).rejects.toMatchObject({ statusCode: 401 });
    await expect(service.draftRoadmap({ payload: { goal: "Learn rapamycin" }, user: reader, address: "a" })).rejects.toMatchObject({ statusCode: 402 });
    const start = await service.openTopic({ payload: { wikidataId: "Q2" }, address: "a" });
    const progress: string[] = [];
    const made = await service.draftRoadmap({ payload: { goal: "Learn rapamycin", topicId: start.node.id }, user: member, address: "a", onProgress: (m: string) => progress.push(m) });
    expect(chats[0].operation).toBe("public-graph-roadmap");
    expect(JSON.parse(chats[0].payload.messages[1].content)).toEqual({ goal: "Learn rapamycin", startingTopic: { label: "Rapamycin", description: "drug" } });
    expect(progress.length).toBeGreaterThan(0);
    expect(made.roadmap).toMatchObject({ title: "Understand rapamycin and ageing", madeBy: "ai", stepCount: 4 });
    const byId = Object.fromEntries(made.nodes.map((node: any) => [node.id, node]));
    expect(made.roadmap.stages.map((stage: any) => [stage.title, stage.steps.map((step: any) => [byId[step.nodeId].label, byId[step.nodeId].source, step.optional])])).toEqual([
      ["Foundations", [["Longevity", "wikipedia", false], ["Autophagy", "wikipedia", false]]],
      ["The drug", [["Rapamycin", "wikipedia", false], ["mTORC1 dosing schedules", "ai", true]]],
    ]);
    // The drafted Rapamycin lesson is the topic already in the graph.
    expect(made.roadmap.stages[1].steps[0].nodeId).toBe(start.node.id);
  }, 30_000);

  test("a lesson shows Wikipedia's summary; AI writes it once for everyone, cleaned of links and HTML", async () => {
    const { database } = await createDatabase();
    const calls: string[] = [];
    const chats: any[] = [];
    const service = createService(database, { calls, chats });
    const topic = await service.openTopic({ payload: { wikidataId: "Q2" }, address: "a" });
    const first = await service.readLesson({ id: topic.node.id, address: "a" });
    expect(first).toMatchObject({ summary: "Rapamycin is a well-studied subject.", lesson: null });
    await service.readLesson({ id: topic.node.id, address: "a" });
    expect(calls.filter((call) => call.startsWith("summary:"))).toHaveLength(1);
    await expect(service.writeLesson({ id: topic.node.id, user: null })).rejects.toMatchObject({ statusCode: 401 });
    const [written, again] = await Promise.all([
      service.writeLesson({ id: topic.node.id, user: member }),
      service.writeLesson({ id: topic.node.id, user: member }),
    ]);
    expect(chats.filter((chat) => chat.operation === "public-graph-lesson")).toHaveLength(1);
    expect(JSON.parse(chats[0].payload.messages[1].content).wikipediaSummary).toBe("Rapamycin is a well-studied subject.");
    expect(written.lesson).toContain("## Key ideas");
    expect(written.lesson).not.toMatch(/https?:|<b>|`/u);
    expect(written.lesson).toContain("See the paper and this.");
    expect(again.lesson).toBe(written.lesson);
    // Anyone, signed out too, reads it afterwards without another AI call.
    expect((await service.writeLesson({ id: topic.node.id, user: null })).lesson).toBe(written.lesson);
    expect((await service.readLesson({ id: topic.node.id, address: "b" })).lesson).toBe(written.lesson);
  }, 30_000);

  test("validates AI drafts and cleans lessons", () => {
    expect(() => validateDraftedRoadmap("nope", { unsafeText })).toThrow();
    expect(() => validateDraftedRoadmap(JSON.stringify({ title: "<script>", stages: [{ title: "A", lessons: [{ label: "X" }, { label: "Y" }] }] }), { unsafeText })).toThrow();
    expect(() => validateDraftedRoadmap(JSON.stringify({ title: "T", stages: [{ title: "A", lessons: [{ label: "Only" }] }] }), { unsafeText })).toThrow();
    const many = { title: "T", stages: Array.from({ length: 10 }, (_, s) => ({ title: `S${s}`, lessons: Array.from({ length: 6 }, (_, l) => ({ label: `L${s}-${l}` })) })) };
    const drafted = validateDraftedRoadmap(JSON.stringify(many), { unsafeText });
    expect(drafted.stages).toHaveLength(7);
    expect(drafted.stages.flatMap((stage: any) => stage.lessons)).toHaveLength(40);
    expect(cleanLesson("```markdown\nHi ![img](x.png) www.evil.example **bold**\n```")).toBe("Hi   **bold**");
  });

  test("routes: roadmaps and lessons", () => {
    expect(matchApiRoute("GET", "/api/public-graph/roadmaps")?.id).toBe("publicGraphRoadmaps");
    expect(matchApiRoute("POST", "/api/public-graph/roadmaps")?.id).toBe("publicGraphRoadmapCreate");
    expect(matchApiRoute("POST", "/api/public-graph/roadmaps/draft")?.id).toBe("publicGraphRoadmapDraft");
    expect(matchApiRoute("GET", "/api/public-graph/roadmaps/00000000-0000-4000-8000-000000000000")?.id).toBe("publicGraphRoadmap");
    expect(matchApiRoute("POST", "/api/public-graph/roadmaps/00000000-0000-4000-8000-000000000000/hide")?.id).toBe("publicGraphRoadmapHide");
    expect(matchApiRoute("GET", "/api/public-graph/topics/00000000-0000-4000-8000-000000000000/lesson")?.id).toBe("publicGraphLesson");
    expect(matchApiRoute("POST", "/api/public-graph/topics/00000000-0000-4000-8000-000000000000/lesson")?.id).toBe("publicGraphLessonWrite");
  });
});
