import { afterEach, describe, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { loadMigrations, migrateDatabase } from "../server/db/migrations.mjs";
import { nearDocumentPassages } from "../server/db/passageRepository.mjs";
import { toWorkspaceEntityId } from "../server/db/repository.mjs";
import { createVaultPassageService, MAX_NEAR_TEXTS, PASSAGE_EMBEDDING_MODEL } from "../server/vault/passageIndex.mjs";

/**
 * Explore's "near your notes" marks against the real search index: topics from outside the vault
 * are compared with saved passages, read only.
 */
const databases: PGlite[] = [];
afterEach(async () => { await Promise.all(databases.splice(0).map((pg) => pg.close())); });

/** A unit vector of 512 dimensions pointing mostly along `axis`, leaning toward `lean` by `amount`. */
function direction(axis: number, lean = axis, amount = 0) {
  const values = new Array(512).fill(0);
  values[axis] = 1 - amount;
  values[lean] += amount;
  const length = Math.hypot(...values);
  return values.map((value) => value / length);
}

async function setUp() {
  const pg = new PGlite({ extensions: { vector } });
  databases.push(pg);
  const client = { async query(sql: string, values?: unknown[]) {
    const result = values === undefined && sql.includes(";") ? (await pg.exec(sql)).at(-1)! : await pg.query(sql, values);
    return { ...result, rowCount: result.rows.length || (result as { affectedRows?: number }).affectedRows || 0 };
  } };
  await migrateDatabase(client, { migrations: await loadMigrations() });
  await pg.query("insert into marginchat_users (id,email,password_hash,display_name) values ('u1','u1@example.test','hash','U1')");
  await pg.query("insert into marginchat_app_sessions (id, user_id) values ('s1', 'u1')");
  let hash = 0;
  const add = async (id: string, title: string, passages: Array<{ text: string; vector: number[] }>, kind: "conversation" | "vault-file" = "conversation") => {
    const sourceId = kind === "conversation" ? toWorkspaceEntityId("s1", id) : id;
    await pg.query(`insert into marginchat_vault_passage_sources (session_id, source_kind, source_id, item_kind, title, fingerprint, passage_count)
      values ('s1', $4, $1, $5, $2, 'f', $3)`, [sourceId, title, passages.length, kind, kind === "conversation" ? "document" : "file"]);
    for (const [index, passage] of passages.entries()) {
      hash += 1;
      await pg.query(`insert into marginchat_vault_passages (session_id, source_kind, source_id, content_hash, passage_index, title, content, embedding_model, embedding)
        values ('s1', $8, $1, $2, $3, $4, $5, $6, $7::halfvec)`,
        [sourceId, hash.toString(16).padStart(32, "0"), index, title, passage.text, PASSAGE_EMBEDDING_MODEL, `[${passage.vector.join(",")}]`, kind]);
    }
  };
  /** Embeddings by the topic's name, so the test says where each topic points. */
  const vectors: Record<string, number[]> = {};
  const embedded: string[][] = [];
  const service = (settings = { cloudEmbeddings: true }) => createVaultPassageService({
    database: {
      listStalePassageSources: () => ({ sources: [], remaining: 0 }), searchPassages: () => [],
      readVaultIndexSettings: () => settings,
      nearDocumentPassages: (args: any) => nearDocumentPassages(client, args),
    } as any,
    env: { OPENAI_API_KEY: "test-key" } as any,
    embed: async ({ inputs }: { inputs: string[] }) => {
      embedded.push(inputs);
      return inputs.map((input) => Object.entries(vectors).find(([name]) => input.includes(name))?.[1] ?? direction(400));
    },
  });
  return { pg, add, vectors, embedded, service };
}

describe("topics from outside the vault that sit near a saved note", () => {
  test("names the nearest note of each topic that is close, and leaves the far ones out", async () => {
    const { pg, add, vectors, embedded, service } = await setUp();
    await add("sleep", "Sleep and memory", [{ text: "Deep sleep replays the day.", vector: direction(0) }, { text: "Fluid washes through the brain at night.", vector: direction(1) }]);
    await add("bdnf", "Exercise and BDNF", [{ text: "Exercise helps memories stick.", vector: direction(0, 3, 0.4) }]);
    await add("tax", "Tax forms", [{ text: "File by April.", vector: direction(9) }]);
    vectors["Glymphatic system"] = direction(1, 2, 0.2);
    vectors["Memory consolidation"] = direction(0, 3, 0.1);
    vectors["Baroque music"] = direction(200);
    const count = async () => (await pg.query<{ n: number }>("select count(*)::int as n from marginchat_vault_passages")).rows[0].n;
    const before = await count();
    const found = await service().nearTexts({ userId: "u1", texts: [
      { id: "topic:Q1", title: "Glymphatic system", content: "Waste clearance pathway of the brain" },
      { id: "topic:Q2", title: "Baroque music", content: "Style of Western music" },
      { id: "topic:Q3", title: "Memory consolidation", content: "" },
    ] });
    expect(found.indexed).toBe(true);
    expect(found.near.map((entry: any) => [entry.id, entry.note.id, entry.note.title])).toEqual([
      ["topic:Q1", "sleep", "Sleep and memory"], ["topic:Q3", "sleep", "Sleep and memory"]]);
    expect(found.near.every((entry: any) => entry.similarity >= 0.45 && entry.note.sourceKind === "conversation")).toBe(true);
    // One embedding request for the whole batch, of the topics' names and descriptions only.
    expect(embedded).toHaveLength(1);
    expect(embedded[0]).toHaveLength(3);
    expect(embedded[0][0]).toContain("Glymphatic system");
    // Read only: the index holds what it held.
    expect(await count()).toBe(before);
  });

  test("a note hidden from AI never matches, and the next nearest note does", async () => {
    const { pg, add, vectors, service } = await setUp();
    await add("secret", "Private journal", [{ text: "one", vector: direction(0) }]);
    await add("open", "Open note", [{ text: "two", vector: direction(0, 1, 0.15) }]);
    await pg.query(`insert into marginchat_conversations (id, session_id, title, service_id, model_id, created_at, updated_at, ai_hidden)
      values ($1, 's1', 'Private journal', 'backend-services', 'smart-routing', now(), now(), true)`, [toWorkspaceEntityId("s1", "secret")]);
    vectors["Diary"] = direction(0);
    const found = await service().nearTexts({ userId: "u1", texts: [{ id: "topic:Q1", title: "Diary", content: "A record of days" }] });
    expect(found.near.map((entry: any) => entry.note.id)).toEqual(["open"]);
    expect(JSON.stringify(found)).not.toContain("Private journal");
  });

  test("asked for notes only, a match inside a PDF is passed over for the nearest note", async () => {
    const { add, vectors, service } = await setUp();
    await add("paper.pdf", "A paper", [{ text: "pdf text", vector: direction(5) }], "vault-file");
    await add("note", "My note", [{ text: "note text", vector: direction(5, 6, 0.2) }]);
    vectors["Topic"] = direction(5);
    const texts = [{ id: "topic:Q1", title: "Topic", content: "Something" }];
    expect((await service().nearTexts({ userId: "u1", texts })).near[0].note.sourceKind).toBe("vault-file");
    expect((await service().nearTexts({ userId: "u1", texts, sourceKind: "conversation" })).near.map((entry: any) => entry.note.id)).toEqual(["note"]);
  });

  test("does nothing when search by meaning is off, and takes at most 40 topics a request", async () => {
    const { add, embedded, service } = await setUp();
    await add("note", "My note", [{ text: "note text", vector: direction(5) }]);
    const off = await service({ cloudEmbeddings: false }).nearTexts({ userId: "u1", texts: [{ id: "topic:Q1", title: "Topic", content: "" }] });
    expect(off).toMatchObject({ near: [], indexed: false, warningKind: "off" });
    expect(embedded).toHaveLength(0);
    await service().nearTexts({ userId: "u1", texts: Array.from({ length: 55 }, (_, index) => ({ id: `topic:Q${index}`, title: `Topic ${index}`, content: "" })) });
    expect(embedded[0]).toHaveLength(MAX_NEAR_TEXTS);
    expect(await service().nearTexts({ userId: "u1", texts: [{ id: "", title: "x" }, { id: "a", title: "" }] })).toEqual({ near: [], indexed: true });
  });
});
