import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createServer } from "node:http";
import { SAVED_TABS_API_PATH, normalizeSavedTabs, parseSavedTabs, savedTabLine, savedTabUrl, tickSavedTab } from "@margin-chat/capture-contracts";
import { createMarkdownWorkspace, discoverMarkdownWorkspace, parseMarkdownWorkspace } from "@margin-chat/workspace-contracts";
import { createCaptureTestDatabase } from "./helpers/captureDatabase.mjs";
import { createCaptureService } from "../server/captures/index.mjs";
import { createApiHandler } from "../server/routes/api.mjs";
import { createAuthService } from "../server/auth/index.mjs";
import { createRuntimeConfig } from "../server/config/runtime.mjs";
import { createSavedTabsService, savedTabsDocumentId } from "../server/savedTabs/index.mjs";
import { createVaultService } from "../server/vault/index.mjs";
import { digest } from "../server/vault/storage.mjs";
import { getEditableDocument, updateDocumentBlock } from "../client/src/lib/editableDocument";

const tab = { url: "https://www.acquisition.com/training/scaling", title: "$100M Scaling Roadmap: Free [Course]", lastOpened: "2026-12-19", group: "Sales" };
const body = (extra: Record<string, unknown> = {}) => ({ schemaVersion: 1, heading: "Monday, December 21, 2026 at 8:27 PM", tabs: [tab], ...extra });

function memoryStorage() {
  const objects = new Map<string, Buffer>();
  return {
    kind: "memory",
    async read(key: string) { const bytes = objects.get(key); return bytes ? { bytes: Buffer.from(bytes), etag: digest(bytes) } : null; },
    async putImmutable(key: string, bytes: Buffer) { objects.set(key, Buffer.from(bytes)); },
    async compareAndSwap(key: string, bytes: Buffer, expected: string | null) {
      if ((objects.has(key) ? digest(objects.get(key)!) : null) !== expected) return false;
      objects.set(key, Buffer.from(bytes)); return true;
    },
  };
}

describe("saved tab lines", () => {
  test("a line reads back as the page it was written from, whatever its title holds", () => {
    expect(savedTabLine(tab)).toBe("- [ ] [\\$100M Scaling Roadmap: Free \\[Course\\]](https://www.acquisition.com/training/scaling) · acquisition.com · last opened Dec 19, 2026 · in Sales");
    for (const title of [tab.title, "a_b *c* `d` ~e~ | <f> \\", "[ ] not a box", "🎧 música"]) {
      expect(parseSavedTabs(savedTabLine({ ...tab, title }))).toEqual([{ url: tab.url, title, done: false, lastOpened: "2026-12-19" }]);
    }
    const wiki = savedTabUrl("https://en.wikipedia.org/wiki/Mercury_(planet)")!;
    expect(parseSavedTabs(savedTabLine({ url: wiki, title: "Mercury" }))[0].url).toBe(wiki);
  });
  test("only web pages without passwords are saved, once each, and hash routes stay separate pages", () => {
    for (const url of ["chrome://settings/", "file:///etc/passwd", "javascript:alert(1)", "https://me:secret@example.com/", 4]) expect(savedTabUrl(url)).toBeNull();
    expect(() => normalizeSavedTabs(body({ tabs: [] }))).toThrow();
    expect(() => normalizeSavedTabs(body({ tabs: [{ url: "chrome://history" }] }))).toThrow();
    expect(() => normalizeSavedTabs(body({ schemaVersion: 2 }))).toThrow();
    const urls = ["https://a.test/x#one", "https://a.test/x#two", "https://a.test/#/inbox", "https://a.test/#/sent"];
    expect(normalizeSavedTabs(body({ tabs: urls.map((url) => ({ url, title: "" })) })).tabs.map((item) => item.url)).toEqual([urls[0], urls[2], urls[3]]);
    expect(normalizeSavedTabs(body({ tabs: [{ ...tab, title: " two\nlines ", lastOpened: "2026-02-31" }] })).tabs[0]).toEqual({ url: tab.url, title: "two lines", group: "Sales" });
  });
  test("ticking a page off changes only its own box", () => {
    const other = savedTabLine({ url: "https://b.test/", title: "B" });
    const ticked = tickSavedTab(`${savedTabLine(tab)}\n${other}\nmy own note [ ]`, tab.url);
    expect(parseSavedTabs(ticked).map((item) => item.done)).toEqual([true, false]);
    expect(ticked.endsWith(`${other}\nmy own note [ ]`)).toBe(true);
  });
});

describe("Saved tabs document", () => {
  let vault: ReturnType<typeof createVaultService>;
  let service: ReturnType<typeof createSavedTabsService>;
  const user = { id: "jon" };
  const id = savedTabsDocumentId("jon");
  const read = async () => {
    const entry = (await vault.index("jon")).entries.find((item: any) => item.id === id);
    const file = await vault.readFile({ userId: "jon", path: entry.path, revision: entry.revision });
    return { path: entry.path as string, revision: file.revision as string, source: file.bytes.toString("utf8") as string };
  };
  beforeEach(() => {
    vault = createVaultService({ storage: memoryStorage() } as any);
    service = createSavedTabsService({ vault, now: () => new Date("2026-12-22T01:27:00Z") });
  });

  test("the first save makes the document and later ones add to it", async () => {
    expect(await service.save(user, body())).toEqual({ ok: true, documentId: id, added: 1, alreadySaved: 0 });
    expect(await service.save(user, body({ heading: "Later", tabs: [{ url: "https://b.test/", title: "B" }] }))).toMatchObject({ added: 1 });
    const { path, source } = await read();
    expect(path).toBe("Saved tabs.md");
    expect(source.indexOf("## Monday, December 21")).toBeLessThan(source.indexOf("## Later"));
    expect(parseSavedTabs(source).map((item) => item.url)).toEqual([tab.url, "https://b.test/"]);
  });
  test("an automatic save leaves out pages already listed, ticked or not", async () => {
    await service.save(user, body());
    const before = await read();
    expect(await service.save(user, body({ onlyNew: true }))).toMatchObject({ added: 0, alreadySaved: 1 });
    expect((await read()).revision).toBe(before.revision);
    expect(await service.save(user, body({ onlyNew: true, tabs: [tab, { url: "https://new.test/", title: "New" }] }))).toMatchObject({ added: 1, alreadySaved: 1 });
  });
  test("saving again under the last heading carries on its list", async () => {
    const heading = "Pages to come back to · December 2026";
    await service.save(user, body({ heading }));
    await service.save(user, body({ heading, tabs: [{ url: "https://b.test/", title: "B" }] }));
    const { source } = await read();
    expect(source.split(`## ${heading}`)).toHaveLength(2);
    expect(parseSavedTabs(source)).toHaveLength(2);
  });
  test("a document of the same name is left alone", async () => {
    await vault.commit("jon", [{ path: "Saved tabs.md", content: "My own list", baseRevision: null }]);
    await service.save(user, body());
    expect((await read()).path).toBe("Saved tabs 2.md");
  });
  test("it still adds after the app has edited and saved the document in its own format", async () => {
    await service.save(user, body());
    const { path, revision, source } = await read();
    const found = discoverMarkdownWorkspace({ [path]: source });
    const state = parseMarkdownWorkspace(found.manifest, found.files) as any;
    const conversation = state.conversations[id];
    const block = getEditableDocument(conversation).blocks.find((item) => item.content.includes("acquisition.com"))!;
    state.conversations[id] = updateDocumentBlock(conversation, block.id, tickSavedTab(block.content, tab.url));
    const files = createMarkdownWorkspace(state).files as Record<string, string>;
    const saved = Object.entries(files).find(([, text]) => text.includes(id))!;
    await vault.commit("jon", [{ path, content: saved[1], baseRevision: revision }]);
    await service.save(user, body({ onlyNew: true, tabs: [tab, { url: "https://new.test/", title: "New" }] }));
    expect(parseSavedTabs((await read()).source)).toMatchObject([{ url: tab.url, done: true }, { url: "https://new.test/", done: false }]);
  });
  test("a save from another device in between is kept", async () => {
    await service.save(user, body());
    let raced = false;
    const racing = createSavedTabsService({ vault: { ...vault, async commit(...args: any[]) {
      if (!raced) { raced = true; await service.save(user, body({ heading: "Other device", tabs: [{ url: "https://other.test/", title: "Other" }] })); }
      return (vault.commit as any)(...args);
    } } as any });
    await racing.save(user, body({ heading: "Mine", tabs: [{ url: "https://mine.test/", title: "Mine" }] }));
    expect(parseSavedTabs((await read()).source).map((item) => item.url)).toEqual([tab.url, "https://other.test/", "https://mine.test/"]);
  });
});

describe("saved tabs API", () => {
  let fixture: Awaited<ReturnType<typeof createCaptureTestDatabase>>;
  let captures: ReturnType<typeof createCaptureService>;
  let server: ReturnType<typeof createServer>;
  let origin: string;
  beforeAll(async () => {
    fixture = await createCaptureTestDatabase();
    captures = createCaptureService({ database: fixture.database });
    const runtimeConfig = createRuntimeConfig({});
    server = createServer(createApiHandler({
      captureService: captures, database: fixture.database, runtimeConfig, vaultService: createVaultService({ storage: memoryStorage() } as any),
      authService: createAuthService({ database: fixture.database, runtimeConfig }),
    } as any));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    await fixture.database.createUser({ id: "owner", role: "admin", email: "owner@example.test", displayName: "owner", passwordHash: "unused" });
  }, 30_000);
  afterAll(async () => {
    server?.closeAllConnections();
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    await fixture?.pg.close();
  });
  const post = (token: string | null, value: unknown) => fetch(`${origin}${SAVED_TABS_API_PATH}`, {
    method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(value),
  });
  test("needs workspace access and a valid list", async () => {
    const user = { id: "owner", role: "admin", displayName: "owner", email: "owner@example.test" };
    const workspace = await captures.issueWorkspaceSession(user, 60_000);
    const captureOnly = await captures.issueSession(user, 60_000);
    expect((await post(null, body())).status).toBe(401);
    expect((await post(captureOnly.token, body())).status).toBe(401);
    expect((await post(workspace.token, body({ tabs: [{ url: "chrome://history" }] }))).status).toBe(400);
    const saved = await post(workspace.token, body());
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({ ok: true, documentId: savedTabsDocumentId("owner"), added: 1, alreadySaved: 0 });
  });
});
