import { describe, expect, test } from "bun:test";
import { createMarkdownWorkspace } from "@margin-chat/workspace-contracts";
import { mergeBlockEdits } from "@margin-chat/workspace-contracts/publishedDocument";
import { createEmptyState } from "../client/src/initialState";
import { createVaultService } from "../server/vault/index.mjs";
import { digest } from "../server/vault/storage.mjs";
import { createPublishedDocumentService, readEditable } from "../server/publishedDocuments/index.mjs";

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

function memoryDatabase() {
  const rows = new Map<string, { userId: string; documentId: string }>();
  const byOwner = (userId: string, documentId: string) => [...rows].find(([, row]) => row.userId === userId && row.documentId === documentId);
  return {
    async readPublishedDocumentByOwner({ userId, documentId }: any) { const found = byOwner(userId, documentId); return found ? { token: found[0], createdAt: "2026-12-19T00:00:00.000Z" } : null; },
    async readPublishedDocument({ token }: any) { return rows.get(token) ?? null; },
    async publishDocument({ userId, documentId, token }: any) { const found = byOwner(userId, documentId); if (found) return found[0]; rows.set(token, { userId, documentId }); return token; },
    async unpublishDocument({ userId, documentId }: any) { const found = byOwner(userId, documentId); if (found) rows.delete(found[0]); },
  };
}

const at = "2026-11-01T10:00:00.000Z";
const ORIGIN = "https://www.marginchat.com";

async function setup() {
  const vault = createVaultService({ storage: memoryStorage() });
  const state = createEmptyState();
  const page = { ...structuredClone(state.conversations[state.rootId]), id: "page", title: "Plan", createdAt: at, updatedAt: at, childIds: [], parentId: null } as any;
  page.document = { schemaVersion: 1, prompts: [], generations: [], blocks: [
    { id: "b1", kind: "markdown", content: "# Plan", createdAt: at, updatedAt: at, authorship: "user" },
    { id: "b2", kind: "markdown", content: "First idea.", createdAt: at, updatedAt: at, authorship: "user" },
    { id: "b3", kind: "markdown", content: "Second idea.", createdAt: at, updatedAt: at, authorship: "ai" },
  ] };
  state.conversations = { page } as any;
  state.rootId = "page";
  const files = { ...createMarkdownWorkspace(state, at).files, "Obsidian/Plain.md": "---\ntags: [x]\n---\n# Plain\n\nHello there.\n" } as Record<string, string>;
  await vault.commit("jon", Object.entries(files).map(([path, content]) => ({ path, content, baseRevision: null })));
  let count = 0;
  const service = createPublishedDocumentService({ database: memoryDatabase(), vault, createToken: () => `token-${String(++count).padStart(20, "0")}` });
  const ownerEdit = async (change: (blocks: any[]) => any[]) => {
    const entry = (await vault.index("jon")).entries.find((candidate: any) => candidate.id === "page")!;
    page.document.blocks = change(page.document.blocks);
    const next = createMarkdownWorkspace(state, at).files[entry.path];
    await vault.commit("jon", [{ path: entry.path, content: next, baseRevision: entry.revision }]);
  };
  const readOwner = async (id = "page") => {
    const entry = (await vault.index("jon")).entries.find((candidate: any) => candidate.id === id)!;
    const source = (await vault.readFile({ userId: "jon", path: entry.path })).bytes.toString("utf8");
    return { source, blocks: readEditable(entry.path, source)!.blocks };
  };
  return { vault, service, ownerEdit, readOwner };
}

const token = (url: string) => url.split("/p/")[1];

describe("publish to web", () => {
  test("a visitor with the link reads and edits the page, and the edit lands in the owner's vault", async () => {
    const { service, readOwner } = await setup();
    expect(await service.status({ userId: "jon", documentId: "page", origin: ORIGIN })).toEqual({ available: true, published: false });
    const published = await service.publish({ userId: "jon", documentId: "page", origin: ORIGIN });
    expect(published.url).toBe(`${ORIGIN}/p/token-00000000000000000001`);
    // Publishing again keeps the same link.
    expect((await service.publish({ userId: "jon", documentId: "page", origin: ORIGIN })).url).toBe(published.url);
    const page = await service.read({ token: token(published.url) });
    expect(page.title).toBe("Plan");
    expect(page.blocks.map((block: any) => block.content)).toEqual(["# Plan", "First idea.", "Second idea."]);
    const saved = await service.write({ token: token(published.url), body: { baseRevision: page.revision, blocks: [
      page.blocks[0], { id: "b2", content: "First idea, sharpened." }, { id: "new-1", content: "A visitor's idea." }, page.blocks[2],
    ] } });
    expect(saved.merged).toBe(false);
    expect(saved.revision).not.toBe(page.revision);
    const owner = await readOwner();
    expect(owner.blocks).toEqual([{ id: "b1", content: "# Plan" }, { id: "b2", content: "First idea, sharpened." },
      { id: "new-1", content: "A visitor's idea." }, { id: "b3", content: "Second idea." }]);
    expect((await service.read({ token: token(published.url) })).revision).toBe(saved.revision);
  });

  test("edits made from an older version merge with the owner's, and nothing typed is lost", async () => {
    const { service, ownerEdit, readOwner } = await setup();
    const link = token((await service.publish({ userId: "jon", documentId: "page", origin: ORIGIN })).url);
    const page = await service.read({ token: link });
    // Meanwhile the owner changes the heading and the second idea.
    await ownerEdit((blocks) => blocks.map((block) => block.id === "b1" ? { ...block, content: "# Plan v2" }
      : block.id === "b3" ? { ...block, content: "Second idea (owner)." } : block));
    const saved = await service.write({ token: link, body: { baseRevision: page.revision, blocks: [
      page.blocks[0], { id: "b2", content: "First idea (visitor)." }, { id: "b3", content: "Second idea (visitor)." },
    ] } });
    expect(saved.merged).toBe(true);
    const contents = (await readOwner()).blocks.map((block: any) => block.content);
    expect(contents).toEqual(["# Plan v2", "First idea (visitor).", "Second idea (owner).", "Second idea (visitor)."]);
    expect(saved.blocks.map((block: any) => block.content)).toEqual(contents);
  });

  test("a plain Markdown file stays plain", async () => {
    const { vault, service } = await setup();
    const entry = (await vault.index("jon")).entries.find((candidate: any) => candidate.path === "Obsidian/Plain.md")!;
    const link = token((await service.publish({ userId: "jon", documentId: entry.id, origin: ORIGIN })).url);
    const page = await service.read({ token: link });
    await service.write({ token: link, body: { baseRevision: page.revision, blocks: [{ id: page.blocks[0].id, content: "# Plain\n\nHello there, friend." }] } });
    expect((await vault.readFile({ userId: "jon", path: "Obsidian/Plain.md" })).bytes.toString("utf8"))
      .toBe("---\ntags: [x]\n---\n# Plain\n\nHello there, friend.\n");
  });

  test("unpublishing stops the link at once; a made-up link opens nothing", async () => {
    const { service } = await setup();
    const link = token((await service.publish({ userId: "jon", documentId: "page", origin: ORIGIN })).url);
    await service.unpublish({ userId: "jon", documentId: "page" });
    await expect(service.read({ token: link })).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.write({ token: link, body: { baseRevision: "x", blocks: [] } })).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.read({ token: "nope" })).rejects.toMatchObject({ statusCode: 404 });
    // A new publish makes a new link.
    expect(token((await service.publish({ userId: "jon", documentId: "page", origin: ORIGIN })).url)).not.toBe(link);
  });

  test("refuses documents that aren't in the cloud vault yet", async () => {
    const { service } = await setup();
    await expect(service.publish({ userId: "jon", documentId: "missing", origin: ORIGIN })).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("merging paragraph edits", () => {
  let n = 0;
  const newId = () => `c${++n}`;
  const b = (id: string, content: string) => ({ id, content });
  test("keeps both sides' changes and both versions of a paragraph both changed", () => {
    const base = [b("a", "A"), b("b", "B"), b("c", "C")];
    const mine = [b("a", "A mine"), b("b", "B"), b("x", "X new"), b("c", "C mine")];
    const theirs = [b("a", "A"), b("c", "C theirs"), b("t", "T new")];
    expect(mergeBlockEdits(base, mine, theirs, { newId })).toEqual([
      b("a", "A mine"), b("x", "X new"), b("c", "C theirs"), b("c1", "C mine"), b("t", "T new"),
    ]);
  });
  test("a deletion only removes text the other side left alone", () => {
    const base = [b("a", "A"), b("b", "B")];
    expect(mergeBlockEdits(base, [b("b", "B")], [b("a", "A changed"), b("b", "B")], { newId })).toEqual([b("a", "A changed"), b("b", "B")]);
    expect(mergeBlockEdits(base, [b("b", "B")], [b("a", "A"), b("b", "B")], { newId })).toEqual([b("b", "B")]);
    // The other side deleted what this side changed: this side's text stays.
    expect(mergeBlockEdits(base, [b("a", "A edited"), b("b", "B")], [b("b", "B")], { newId })).toEqual([b("a", "A edited"), b("b", "B")]);
  });
});
