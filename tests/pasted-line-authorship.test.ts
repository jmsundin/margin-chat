import { beforeEach, describe, expect, test } from "bun:test";
import { createMarkdownWorkspace } from "@margin-chat/workspace-contracts";
import { createEmptyState } from "../client/src/initialState";
import { createVaultService } from "../server/vault/index.mjs";
import { digest } from "../server/vault/storage.mjs";
import { sha256, summarizeBlocks, wrapperFor } from "../server/vault/provenance/lines.mjs";
import { readPastedLines } from "../server/vault/provenance/store.mjs";
import { createAuthorshipTools, matchesAuthorFilter } from "../server/mcp/authorshipTools.mjs";
import { agentActor } from "../server/mcp/writeTools.mjs";
import { notePaste, noteCopiedHere, pastedLinesForSave, isPastedLine, resetPastedLines } from "../client/src/lib/pastedLines";
import { describeRun, describeSummary, lineHash, matchAuthorship, PASTED, YOU, type AuthorshipView } from "../client/src/lib/documentAuthorship";

function memoryStorage() {
  const objects = new Map<string, Buffer>();
  return {
    kind: "memory", objects,
    async read(key: string) { const bytes = objects.get(key); return bytes ? { bytes: Buffer.from(bytes), etag: digest(bytes) } : null; },
    async putImmutable(key: string, bytes: Buffer) { objects.set(key, Buffer.from(bytes)); },
    async compareAndSwap(key: string, bytes: Buffer, expected: string | null) {
      if ((objects.has(key) ? digest(objects.get(key)!) : null) !== expected) return false;
      objects.set(key, Buffer.from(bytes)); return true;
    },
  };
}

const at = "2026-12-01T10:00:00.000Z";
type Block = { id: string; content: string; authorship?: "ai" | "user" | "mixed" };

function documentFile(id: string, blocks: Block[]) {
  const state = createEmptyState();
  const conversation = state.conversations[state.rootId];
  Object.assign(conversation, { id, title: id, createdAt: at, updatedAt: at, childIds: [] });
  conversation.document = { schemaVersion: 1, prompts: [], generations: [],
    blocks: blocks.map((block) => ({ kind: "markdown", createdAt: at, updatedAt: at, authorship: "user", ...block })) } as any;
  state.conversations = { [id]: conversation };
  state.rootId = id;
  const [[path, content]] = Object.entries(createMarkdownWorkspace(state, at).files as Record<string, string>);
  return { path, content };
}

const authors = (blocks: any[]) => blocks.map((block) => [block.blockId, block.lines.map((line: any) => line.author.type).join(",")]);
const pastedFor = (id: string, lines: string[]) => ({ [id]: lines.map(sha256) });

describe("pasted lines on save", () => {
  test("a line pasted whole is Pasted; typed lines, half-pasted lines and edited pasted lines are Jon's", async () => {
    const vault = createVaultService({ storage: memoryStorage() });
    const first = documentFile("doc", [{ id: "b", content: "I typed this.\nQuoted from a paper.\nMy intro: quoted bit" }]);
    // The editor reports the whole pasted text's lines; "quoted bit" was pasted onto the end of a line Jon typed.
    const saved = await vault.commit("jon", [{ path: first.path, content: first.content, baseRevision: null }],
      { pasted: pastedFor("doc", ["Quoted from a paper.", "quoted bit"]) });
    let sidecar = await vault.provenance.current("jon", "doc");
    expect(authors(sidecar.blocks)).toEqual([["b", "human,paste,human"]]);
    expect(sidecar.blocks[0].lines[1].author).toEqual({ type: "paste", id: "paste:clipboard", label: "Pasted" });
    expect(sidecar.actor.type).toBe("human");
    expect(summarizeBlocks(sidecar.blocks)).toMatchObject({ humanLines: 2, pasteLines: 1, totalLines: 3 });

    // Jon edits the pasted line: it is his now. The paste is still reported (the app keeps it a few days); it no longer matches.
    const edited = documentFile("doc", [{ id: "b", content: "I typed this.\nQuoted from a paper, with my note.\nMy intro: quoted bit" }]);
    await vault.commit("jon", [{ path: edited.path, content: edited.content, baseRevision: saved.manifest.files[first.path].revision }],
      { pasted: pastedFor("doc", ["Quoted from a paper.", "quoted bit"]) });
    sidecar = await vault.provenance.current("jon", "doc");
    expect(authors(sidecar.blocks)).toEqual([["b", "human,human,human"]]);
  });

  test("a pasted line keeps Pasted through later saves, and pastes reported for another document don't count here", async () => {
    const vault = createVaultService({ storage: memoryStorage() });
    const first = documentFile("doc", [{ id: "b", content: "Pasted paragraph." }]);
    const saved = await vault.commit("jon", [{ path: first.path, content: first.content, baseRevision: null }],
      { pasted: pastedFor("doc", ["Pasted paragraph."]) });
    const second = documentFile("doc", [{ id: "b", content: "Pasted paragraph.\n\nSame words typed elsewhere." }]);
    await vault.commit("jon", [{ path: second.path, content: second.content, baseRevision: saved.manifest.files[first.path].revision }],
      { pasted: pastedFor("other", ["Same words typed elsewhere."]) });
    const sidecar = await vault.provenance.current("jon", "doc");
    expect(authors(sidecar.blocks)).toEqual([["b", "paste,human,human"]]);
  });

  test("without a report every new line is Jon's, as before", async () => {
    const vault = createVaultService({ storage: memoryStorage() });
    const first = documentFile("doc", [{ id: "b", content: "One.\nTwo." }]);
    await vault.commit("jon", [{ path: first.path, content: first.content, baseRevision: null }]);
    expect(authors((await vault.provenance.current("jon", "doc")).blocks)).toEqual([["b", "human,human"]]);
  });

  test("the report is checked: anything malformed is dropped, which leaves lines protected", () => {
    const good = sha256("x");
    const read = readPastedLines({ doc: [good, "nope", 5, good.toUpperCase()], bad: "x", "": [good] });
    expect([...read.keys()]).toEqual(["doc"]);
    expect([...read.get("doc")!]).toEqual([good]);
    expect(readPastedLines(null).size).toBe(0);
    expect(readPastedLines([good]).size).toBe(0);
  });

  test("a block's wrapper counts pasted lines on Jon's side, so a block read without a sidecar protects them", () => {
    const line = (type: string) => ({ author: { type } });
    expect(wrapperFor([line("paste"), line("paste")])).toBe("user");
    expect(wrapperFor([line("paste"), line("ai")])).toBe("mixed");
  });
});

describe("connected apps and pasted lines", () => {
  test("update_document may change a Pasted line but still not Jon's own", async () => {
    const vault = createVaultService({ storage: memoryStorage() });
    const file = documentFile("doc", [{ id: "b", content: "Mine.\nPasted from a site." }]);
    await vault.commit("jon", [{ path: file.path, content: file.content, baseRevision: null }], { pasted: pastedFor("doc", ["Pasted from a site."]) });
    const tools = createAuthorshipTools({ userId: "jon", vault, database: null, actor: agentActor({ agentId: "t1", agentName: "Muse" }) });
    const blame = await tools.blame({ document_id: "doc" });
    expect(blame.blocks[0].lines.map((line: any) => line.author)).toEqual([{ type: "human", label: "You" }, { type: "paste", label: "Pasted" }]);
    const refused = await tools.update({ document_id: "doc", base_revision_id: blame.revision_id,
      operations: [{ op: "replace_lines", block_id: "b", start_line: 0, end_line: 0, expected_sha256: [sha256("Mine.")], new_text: "Not mine." }] });
    expect(refused).toMatchObject({ ok: false, code: "PROTECTED_AUTHORSHIP" });
    const updated = await tools.update({ document_id: "doc", base_revision_id: blame.revision_id,
      operations: [{ op: "replace_lines", block_id: "b", start_line: 1, end_line: 1, expected_sha256: [sha256("Pasted from a site.")], new_text: "Summary of the site." }] });
    expect(updated).toMatchObject({ ok: true });
    const after = await tools.blame({ document_id: "doc" });
    expect(after.blocks[0].lines.map((line: any) => line.author.type)).toEqual(["human", "agent"]);
  });

  test("search_vault's author filter can ask for documents with pasted lines", () => {
    expect(matchesAuthorFilter("paste", { humanLines: 1, pasteLines: 2 })).toBe(true);
    expect(matchesAuthorFilter("paste", { humanLines: 1 })).toBe(false);
  });
});

describe("the editor's paste record", () => {
  beforeEach(() => resetPastedLines());

  test("notes each pasted line's hash by document, skipping blank lines", async () => {
    await notePaste("doc", "First pasted.\r\n\nSecond pasted.");
    const saved = await pastedLinesForSave();
    expect(saved).toEqual({ doc: [sha256("First pasted."), sha256("Second pasted.")] });
    expect(isPastedLine("doc", sha256("First pasted.").slice(0, 16))).toBe(true);
    expect(isPastedLine("other", sha256("First pasted.").slice(0, 16))).toBe(false);
  });

  test("text copied inside a Margin Chat document and pasted back is Jon moving his own text", async () => {
    noteCopiedHere("My own paragraph.\n");
    await notePaste("doc", "My own paragraph.");
    expect(await pastedLinesForSave()).toBeNull();
    await notePaste("doc", "From another app.");
    expect(await pastedLinesForSave()).toEqual({ doc: [sha256("From another app.")] });
  });

  test("a save waits for a paste still being hashed", async () => {
    void notePaste("doc", "Just pasted.");
    expect(await pastedLinesForSave()).toEqual({ doc: [sha256("Just pasted.")] });
  });
});

describe("how pasted lines show", () => {
  test("unsaved pasted lines show as Pasted and aren't counted as yours", async () => {
    const view: AuthorshipView = { documentId: "doc", tracked: true, lastEditedBy: null, authors: [YOU], origins: [], blocks: [] };
    const block = { id: "b", kind: "markdown", content: "Typed.\nPasted.", createdAt: at, updatedAt: at } as any;
    const hashes = new Map([["Typed.", await lineHash("Typed.")], ["Pasted.", await lineHash("Pasted.")]]);
    const result = matchAuthorship([block], view, hashes, (_block, text) => text === "Pasted." ? PASTED : YOU);
    expect(result.runs.b.map((run) => [run.author.type, run.mine])).toEqual([["human", true], ["paste", false]]);
    expect(describeSummary(result.summary)).toBe("50% written by you · 2 lines · 1 pasted");
    expect(describeRun(result.runs.b[1])).toContain("Pasted from the clipboard");
  });
});

describe("the projection migration", () => {
  test("keeps every existing authorship row and accepts pasted lines and their total", async () => {
    const { PGlite } = await import("@electric-sql/pglite");
    const { vector } = await import("@electric-sql/pglite-pgvector");
    const { loadMigrations, migrateDatabase } = await import("../server/db/migrations.mjs");
    const { recordDocumentProvenance, readDocumentAuthorship } = await import("../server/db/provenanceRepository.mjs");
    const pg = new PGlite({ extensions: { vector } });
    try {
      const client = {
        async query(sql: string, values?: unknown[]) {
          if (values === undefined && sql.includes(";")) return (await pg.exec(sql)).at(-1) ?? { rows: [] };
          return pg.query(sql, values);
        },
      };
      const migrations = await loadMigrations();
      const index = migrations.findIndex((migration: any) => migration.id === "0041_pasted_line_authorship");
      expect(index).toBeGreaterThan(0);
      await migrateDatabase(client, { migrations: migrations.slice(0, index) });
      await pg.query("insert into marginchat_users (id, email, password_hash, display_name) values ('jon', 'jon@example.com', 'x', 'Jon')");
      await pg.query(`insert into marginchat_line_authorship values ('jon', 'doc', 'b', 0, 'h', 'human', 'jon', 'You', 'r1')`);
      await pg.query(`insert into marginchat_document_authorship (user_id, document_id, revision_key, revision_id, human_lines, total_lines) values ('jon', 'doc', 'k', 'r1', 1, 1)`);
      await migrateDatabase(client, { migrations });
      expect((await pg.query("select author_type from marginchat_line_authorship")).rows).toEqual([{ author_type: "human" }]);
      expect((await readDocumentAuthorship(client, { userId: "jon", documentIds: ["doc"] })).doc).toMatchObject({ humanLines: 1, pasteLines: 0, totalLines: 1 });

      const revision = { revisionKey: "1-r2", revisionId: "r2", parentRevisionId: "r1", vaultRevision: 2, actor: { type: "human", id: "jon", label: "You" }, source: "editor", createdAt: at };
      await recordDocumentProvenance(client, { userId: "jon", documentId: "doc", revision,
        lines: [{ blockId: "b", i: 0, sha256: "h", author: { type: "human", id: "jon", label: "You" }, originRevisionId: "r1" },
          { blockId: "b", i: 1, sha256: "p", author: { type: "paste", id: "paste:clipboard", label: "Pasted" }, originRevisionId: "1-r2" }],
        summary: { humanLines: 1, aiLines: 0, agentLines: 0, importLines: 0, pasteLines: 1, systemLines: 0, unknownLines: 0, totalLines: 2 } });
      expect((await pg.query("select author_type from marginchat_line_authorship order by line_index")).rows.map((row: any) => row.author_type)).toEqual(["human", "paste"]);
      expect((await readDocumentAuthorship(client, { userId: "jon", documentIds: ["doc"] })).doc).toMatchObject({ humanLines: 1, pasteLines: 1, totalLines: 2 });
    } finally {
      await pg.close();
    }
  }, 60_000);
});
