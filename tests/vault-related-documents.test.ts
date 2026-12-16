import { afterEach, describe, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { loadMigrations, migrateDatabase } from "../server/db/migrations.mjs";
import { nearDocumentPassages } from "../server/db/passageRepository.mjs";
import { toWorkspaceEntityId } from "../server/db/repository.mjs";
import { createVaultPassageService } from "../server/vault/passageIndex.mjs";
import { PASSAGE_EMBEDDING_MODEL } from "../server/vault/passageIndex.mjs";
import { rankRelatedDocuments } from "../server/vault/relatedDocuments.mjs";

const databases: PGlite[] = [];
afterEach(async () => { await Promise.all(databases.splice(0).map((pg) => pg.close())); });

/** A unit vector of 512 dimensions pointing mostly along `axis`, leaning toward `lean` by `amount`. */
function direction(axis: number, lean = axis, amount = 0) {
  const values = new Array(512).fill(0);
  values[axis] = 1 - amount;
  values[lean] += amount;
  const length = Math.hypot(...values);
  return `[${values.map((value) => value / length).join(",")}]`;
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
  const add = async (id: string, title: string, passages: Array<{ text: string; vector: string }>) => {
    const sourceId = toWorkspaceEntityId("s1", id);
    await pg.query(`insert into marginchat_vault_passage_sources (session_id, source_kind, source_id, item_kind, title, fingerprint, passage_count)
      values ('s1', 'conversation', $1, 'document', $2, 'f', $3)`, [sourceId, title, passages.length]);
    for (const [index, passage] of passages.entries()) {
      hash += 1;
      await pg.query(`insert into marginchat_vault_passages (session_id, source_kind, source_id, content_hash, passage_index, title, content, embedding_model, embedding)
        values ('s1', 'conversation', $1, $2, $3, $4, $5, $6, $7::halfvec)`,
        [sourceId, hash.toString(16).padStart(32, "0"), index, title, passage.text, PASSAGE_EMBEDDING_MODEL, passage.vector]);
    }
  };
  return { pg, client, add };
}

describe("documents related in meaning", () => {
  test("finds other documents by their closest passages and says which passages matched", async () => {
    const { client, add } = await setUp();
    await add("sleep", "Sleep and memory", [
      { text: "Deep sleep replays the day.", vector: direction(0) },
      { text: "Fluid washes through the brain at night.", vector: direction(1) },
    ]);
    await add("glymph", "Glymphatic system", [{ text: "The brain clears waste mostly during sleep.", vector: direction(1, 2, 0.2) }]);
    await add("bdnf", "Exercise and BDNF", [
      { text: "Exercise helps memories stick.", vector: direction(0, 3, 0.3) },
      { text: "Also clears the head.", vector: direction(1, 3, 0.4) },
    ]);
    await add("tax", "Tax forms", [{ text: "File by April.", vector: direction(9) }]);

    const pairs = await nearDocumentPassages(client, { userId: "u1", documentId: "sleep", model: PASSAGE_EMBEDDING_MODEL });
    expect(pairs.every((pair) => pair.id !== "sleep")).toBe(true);
    const ranked = rankRelatedDocuments(pairs);
    expect(ranked.map((entry) => entry.id)).toEqual(["glymph", "bdnf"]);
    expect(ranked[0].mine.snippet).toBe("Fluid washes through the brain at night.");
    expect(ranked[0].theirs.snippet).toBe("The brain clears waste mostly during sleep.");
    expect(ranked[1].matches).toBe(2);
    // Already linked documents are left out.
    expect(rankRelatedDocuments(pairs, { exclude: new Set(["glymph"]) }).map((entry) => entry.id)).toEqual(["bdnf"]);
  });

  test("the service leaves out documents hidden from AI and says when the document isn't indexed yet", async () => {
    const { pg, client, add } = await setUp();
    await add("a", "A", [{ text: "one", vector: direction(0) }]);
    await add("b", "B", [{ text: "two", vector: direction(0, 1, 0.1) }]);
    await add("c", "C", [{ text: "three", vector: direction(0, 2, 0.1) }]);
    await pg.query(`insert into marginchat_conversations (id, session_id, title, service_id, model_id, created_at, updated_at, ai_hidden)
      values ($1, 's1', 'C', 'backend-services', 'smart-routing', now(), now(), true)`, [toWorkspaceEntityId("s1", "c")]);
    const database: any = {
      listStalePassageSources: () => ({ sources: [], remaining: 0 }), searchPassages: () => [],
      readVaultIndexSettings: () => ({ cloudEmbeddings: true }),
      nearDocumentPassages: (args: any) => nearDocumentPassages(client, args),
    };
    const service = createVaultPassageService({ database });
    const found = await service.related({ userId: "u1", documentId: "a" });
    expect(found.indexed).toBe(true);
    expect(found.results.map((entry: { id: string }) => entry.id)).toEqual(["b"]);
    const none = await service.related({ userId: "u1", documentId: "missing" });
    expect(none).toEqual({ results: [], indexed: false });
  });

  test("compares a note as it reads now, even before it is indexed, and embeds each paragraph once", async () => {
    const { client, add } = await setUp();
    await add("glymph", "Glymphatic system", [{ text: "The brain clears waste mostly during sleep.", vector: direction(1, 2, 0.2) }]);
    await add("tax", "Tax forms", [{ text: "File by April.", vector: direction(9) }]);
    const asked: string[][] = [];
    const embed = async ({ inputs }: { inputs: string[] }) => {
      asked.push(inputs);
      return inputs.map(() => JSON.parse(direction(1)) as number[]);
    };
    const database: any = {
      listStalePassageSources: () => ({ sources: [], remaining: 0 }), searchPassages: () => [],
      readVaultIndexSettings: () => ({ cloudEmbeddings: true }),
      nearDocumentPassages: (args: any) => nearDocumentPassages(client, args),
    };
    const service = createVaultPassageService({ database, embed: embed as any, env: { OPENAI_API_KEY: "test" } as any });
    const text = "Fluid washes through the brain at night while we sleep deeply.";
    // Not indexed: without its text there is nothing to compare.
    expect((await service.related({ userId: "u1", documentId: "new" })).indexed).toBe(false);
    const found = await service.related({ userId: "u1", documentId: "new", title: "Night", texts: [text, "too short"] });
    expect(found.indexed).toBe(true);
    expect(found.results.map((entry: { id: string }) => entry.id)).toEqual(["glymph"]);
    expect(found.results[0].mine.snippet).toBe(text);
    expect(asked).toEqual([["Night\n\n" + text]]);
    await service.related({ userId: "u1", documentId: "new", title: "Night", texts: [text] });
    expect(asked).toHaveLength(1);
  });
});

