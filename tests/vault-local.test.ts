import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { LocalVaultUnavailableError, canRecoverWithFreshVaultCopy, createBrowserVaultStore, createVaultStoreWithMemoryFallback, inMemoryVaultNotice,
  markStrandedVaultCopyMerged, readStrandedVaultCopies, recoverWithFreshVaultCopy, startFreshVaultCopy, takeVaultRecoveryNotice } from "../client/src/lib/vaultLocal";
import { emptyVault, type VaultSnapshot } from "../client/src/lib/vaultTypes";
import { workspaceFromVault } from "../client/src/lib/vaultWorkspace";

/** Models OPFS's empty create:true entry and atomic writable close/abort. */
function simulatedOpfs() {
  const files = new Map<string, Uint8Array>();
  const directories = new Set([""]);
  const closes: string[] = [];
  const reads: string[] = [];
  let failure: { stage: "write" | "close"; matches: (path: string) => boolean } | null = null;
  let failRemovals = false;
  let stale: { remaining: number; matches: (path: string) => boolean } | null = null;
  let brokenDirectory: string | null = null;
  let brokenRoot = false;
  let slowReads = false;
  const concurrentReads = { current: 0, most: 0 };
  const missing = () => new DOMException("Missing file", "NotFoundError");
  const toBytes = (contents: string | ArrayBuffer) => typeof contents === "string" ? new TextEncoder().encode(contents) : new Uint8Array(contents).slice();
  function maybeFail(stage: "write" | "close", path: string) {
    if (failure?.stage === stage && failure.matches(path)) {
      failure = null;
      throw new DOMException("Simulated interrupted OPFS write", "QuotaExceededError");
    }
  }
  function directory(prefix = ""): FileSystemDirectoryHandle {
    return {
      kind: "directory", name: prefix.split("/").at(-2) || "root",
      async getDirectoryHandle(name: string, options?: { create?: boolean }) {
        const path = `${prefix}${name}/`;
        if (path === brokenDirectory) throw new DOMException("An operation that depends on state cached in an interface object was made but the state had changed since it was read from disk.", "InvalidStateError");
        if (!directories.has(path) && !options?.create) throw missing();
        directories.add(path);
        return directory(path);
      },
      async *entries() {
        const names = new Map<string, unknown>();
        for (const path of directories) {
          const rest = path.slice(prefix.length);
          if (path.startsWith(prefix) && /^[^/]+\/$/u.test(rest)) names.set(rest.slice(0, -1), await this.getDirectoryHandle(rest.slice(0, -1)));
        }
        for (const path of files.keys()) {
          const rest = path.slice(prefix.length);
          if (path.startsWith(prefix) && rest && !rest.includes("/")) names.set(rest, await this.getFileHandle(rest));
        }
        yield* names.entries();
      },
      async removeEntry(name: string) {
        if (failRemovals) throw new DOMException("Simulated unavailable cleanup", "NoModificationAllowedError");
        if (!files.delete(prefix + name)) throw missing();
      },
      async getFileHandle(name: string, options?: { create?: boolean }) {
        const path = prefix + name;
        if (!files.has(path)) {
          if (!options?.create) throw missing();
          files.set(path, new Uint8Array());
        }
        return {
          kind: "file", name, path,
          async getFile() {
            reads.push(path);
            if (slowReads) {
              concurrentReads.current += 1;
              concurrentReads.most = Math.max(concurrentReads.most, concurrentReads.current);
              await new Promise((resolve) => setTimeout(resolve, 1));
              concurrentReads.current -= 1;
            }
            const bytes = files.get(path);
            if (!bytes) throw missing();
            if (stale && stale.remaining > 0 && stale.matches(path)) {
              stale.remaining -= 1;
              // Chromium's File snapshot after the file changed on disk.
              const changed = () => Promise.reject(new DOMException("An operation that depends on state cached in an interface object was made but the state had changed since it was read from disk.", "InvalidStateError"));
              return { name, text: changed, arrayBuffer: changed } as unknown as File;
            }
            return new File([bytes.slice().buffer], name);
          },
          async createWritable() {
            let pending = new Uint8Array();
            return {
              async write(contents: string | ArrayBuffer) { maybeFail("write", path); pending = toBytes(contents); },
              async close() { maybeFail("close", path); files.set(path, pending.slice()); closes.push(path); },
              async abort() { pending = new Uint8Array(); },
            };
          },
        } as unknown as FileSystemFileHandle;
      },
    } as FileSystemDirectoryHandle;
  }
  const lockTails = new Map<string, Promise<unknown>>();
  return {
    files, closes, reads,
    failOnce(stage: "write" | "close", matches: (path: string) => boolean) { failure = { stage, matches }; },
    preventCleanup(value: boolean) { failRemovals = value; },
    staleReads(remaining: number, matches: (path: string) => boolean) { stale = { remaining, matches }; },
    breakDirectory(path: string | null) { brokenDirectory = path; },
    /** Chrome refusing the whole storage, as after site data is deleted while a tab still holds a handle. */
    breakRoot(value: boolean) { brokenRoot = value; },
    /** Each read takes a moment, and the most reads in flight at once is recorded. */
    slowDown() { slowReads = true; return concurrentReads; },
    navigator: {
      storage: { async getDirectory() {
        if (brokenRoot) throw new DOMException("An operation that depends on state cached in an interface object was made but the state had changed since it was read from disk.", "InvalidStateError");
        return directory();
      } },
      locks: { request(name: string, operation: () => Promise<unknown>) {
        const next = (lockTails.get(name) ?? Promise.resolve()).then(operation);
        lockTails.set(name, next.catch(() => undefined));
        return next;
      } },
    },
  };
}

async function withOpfs(operation: (opfs: ReturnType<typeof simulatedOpfs>) => Promise<void>) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const opfs = simulatedOpfs();
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: opfs.navigator });
  try { await operation(opfs); }
  finally {
    if (original) Object.defineProperty(globalThis, "navigator", original);
    else delete (globalThis as any).navigator;
  }
}

function snapshot(content: string): VaultSnapshot {
  return { ...emptyVault(), files: { "Note.md": { content, contentType: "text/markdown" } } };
}
const objectPath = (content: string) => `margin-chat-vaults/alice/history/${createHash("sha256").update(content).digest("hex")}.md`;
const HEAD = "margin-chat-vaults/alice/vault-journal.json";
/** The stored references after replaying the checkpoint and every journal entry. */
function storedIndex(opfs: ReturnType<typeof simulatedOpfs>) {
  const read = (path: string) => JSON.parse(new TextDecoder().decode(opfs.files.get(path)));
  const head = read(HEAD);
  const index = read(`margin-chat-vaults/alice/${head.checkpoint}`);
  for (let generation = head.from + 1; generation <= head.generation; generation++) {
    const change = read(`margin-chat-vaults/alice/journal/${generation}.json`);
    for (const key of ["files", "base"] as const) {
      for (const [path, value] of Object.entries(change[key] ?? {})) {
        if (value) index[key][path] = value; else delete index[key][path];
      }
    }
    if (change.conflicts) index.conflicts = change.conflicts;
    if (change.directoryBaselines !== undefined) index.directoryBaselines = change.directoryBaselines ?? undefined;
  }
  return index;
}

describe("durable OPFS Markdown storage", () => {
  test("automatic recovery ancestors/results use verified objects and dismissed versions stay dismissed", async () => withOpfs(async (opfs) => {
    const desired = snapshot("Selected merged writing");
    desired.conflicts.push({ id: "merge", path: "Note.md", createdAt: "2026-09-25T12:00:00.000Z", automatic: true,
      base: { content: "Original writing" }, local: { content: "Device writing" }, remote: { content: "Synced writing" },
      result: { content: "Selected merged writing" } });
    desired.dismissedRecoveryIds = ["older-merge"];
    const storage = createBrowserVaultStore("alice");
    await storage.write(desired);
    expect(await createBrowserVaultStore("alice").read()).toEqual(desired);
    const index = storedIndex(opfs);
    expect(index.conflicts[0].base.content).toBeUndefined();
    expect(index.conflicts[0].result.content).toBeUndefined();
    expect(index.conflicts[0].base.object).toMatch(/\.md$/);
    expect(index.conflicts[0].result.object).toMatch(/\.md$/);
    const changed = structuredClone(desired);
    changed.conflicts[0].base = { content: "Another ancestor" };
    opfs.failOnce("close", (path) => path === objectPath("Another ancestor"));
    await expect(storage.write(changed)).rejects.toMatchObject({ name: "QuotaExceededError" });
    expect(await createBrowserVaultStore("alice").read()).toEqual(desired);
    opfs.files.set(objectPath("Original writing"), new Uint8Array());
    await expect(createBrowserVaultStore("alice").read()).rejects.toThrow("incomplete or damaged");
  }));

  test("reopening takes a fresh file snapshot when a file changed after it was opened", async () => withOpfs(async (opfs) => {
    const saved = snapshot("Written before the reload");
    await createBrowserVaultStore("alice").write(saved);
    opfs.staleReads(2, (path) => path === HEAD || path === objectPath("Written before the reload"));
    expect(await createBrowserVaultStore("alice").read()).toEqual(saved);
    opfs.staleReads(Infinity, (path) => path === HEAD);
    await expect(createBrowserVaultStore("alice").read()).rejects.toThrow("could not read “vault-journal.json” from the vault saved on this device (InvalidStateError");
  }));

  test("a browser error opening the saved copy names the step, and a fresh copy starts beside it", async () => withOpfs(async (opfs) => {
    const saved = snapshot("Saved on this device");
    await createBrowserVaultStore("alice").write(saved);
    opfs.breakDirectory("margin-chat-vaults/alice/");
    // The same store switches to the fresh copy on its next read, so the page need not reload.
    const fresh = createBrowserVaultStore("alice");
    const error = await fresh.read().catch((caught) => caught);
    expect(error.message).toContain("while opening margin-chat-vaults/alice (InvalidStateError");
    const storage = new Map<string, string>();
    const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
      getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => { storage.set(key, value); },
    } });
    try {
      expect(startFreshVaultCopy("alice")).toBe(true);
      expect(await fresh.read()).toBeNull();
      await fresh.write(snapshot("Downloaded again"));
      expect([...opfs.files.keys()].some((path) => /^margin-chat-vaults-[a-z0-9]+\/alice\/vault-journal\.json$/.test(path))).toBe(true);
      // The copy that could not be opened is left exactly as it was.
      expect(opfs.files.get(HEAD)).toBeDefined();
    } finally {
      if (original) Object.defineProperty(globalThis, "localStorage", original);
      else delete (globalThis as any).localStorage;
    }
  }));

  test("recovers with a fresh copy once per tab and reports it once", () => {
    const stores = ["localStorage", "sessionStorage"].map((name) => {
      const values = new Map<string, string>();
      const original = Object.getOwnPropertyDescriptor(globalThis, name);
      Object.defineProperty(globalThis, name, { configurable: true, value: {
        getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); },
      } });
      return { name, values, original };
    });
    try {
      expect(takeVaultRecoveryNotice("alice")).toBeNull();
      expect(canRecoverWithFreshVaultCopy("alice")).toBe(true);
      expect(recoverWithFreshVaultCopy("alice", "opening margin-chat-vaults/alice")).toBe(true);
      expect(canRecoverWithFreshVaultCopy("alice")).toBe(false);
      expect(stores[0].values.get("margin-chat-vault-fresh-copy:alice")).toMatch(/^[a-z0-9]+$/);
      // The fresh copy failing too must not reload again in this tab.
      expect(recoverWithFreshVaultCopy("alice", "opening margin-chat-vaults-x/alice")).toBe(false);
      expect(takeVaultRecoveryNotice("alice")).toContain("(while opening margin-chat-vaults/alice)");
      expect(takeVaultRecoveryNotice("alice")).toBeNull();
    } finally {
      for (const { name, original } of stores) {
        if (original) Object.defineProperty(globalThis, name, original);
        else delete (globalThis as any)[name];
      }
    }
  });

  test("when the browser refuses its storage altogether, the vault opens in memory for the session", async () => withOpfs(async (opfs) => {
    await createBrowserVaultStore("alice").write(snapshot("Saved on this device"));
    opfs.breakDirectory("margin-chat-vaults/alice/");
    const refused: LocalVaultUnavailableError[] = [];
    let allowed = false;
    const store = createVaultStoreWithMemoryFallback(createBrowserVaultStore("alice"), (error) => { refused.push(error); return allowed; });
    // Not yet allowed (a fresh copy can still be tried): the error stands.
    await expect(store.read()).rejects.toBeInstanceOf(LocalVaultUnavailableError);
    expect(store.inMemory()).toBe(false);
    allowed = true;
    expect(await store.read()).toBeNull();
    expect(store.inMemory()).toBe(true);
    expect(refused.map((error) => error.step)).toEqual(["opening margin-chat-vaults/alice", "opening margin-chat-vaults/alice"]);
    expect(store.refused()?.step).toBe("opening margin-chat-vaults/alice");
    expect(inMemoryVaultNotice(store.refused())).toEndWith("(Chrome said InvalidStateError while opening margin-chat-vaults/alice.)");
    const downloaded = snapshot("Downloaded from the cloud");
    await store.lock(() => store.write(downloaded));
    expect(await store.lock(() => store.read())).toEqual(downloaded);
    // Nothing is written to, or removed from, the copy Chrome would not open.
    expect([...opfs.files.keys()].some((path) => path.includes("Downloaded"))).toBe(false);
    expect(opfs.files.get(HEAD)).toBeDefined();
  }));

  test("other storage errors never switch to memory", async () => {
    const store = createVaultStoreWithMemoryFallback({
      read: async () => { throw new Error("A local vault history file is incomplete or damaged."); },
      write: async () => undefined,
      lock: (operation) => operation(),
    }, () => true);
    await expect(store.read()).rejects.toThrow("incomplete or damaged");
    expect(store.inMemory()).toBe(false);
  });

  test("a file whose snapshots never become readable is read directly in a worker", async () => withOpfs(async (opfs) => {
    const saved = snapshot("Unreadable through snapshots");
    await createBrowserVaultStore("alice").write(saved);
    const original = globalThis.Worker;
    // Stands in for the sync access handle worker, which reads bytes without a File snapshot.
    globalThis.Worker = class {
      onmessage: ((event: { data: unknown }) => void) | null = null;
      postMessage(handle: { path: string }) { queueMicrotask(() => this.onmessage?.({ data: { bytes: opfs.files.get(handle.path)!.slice() } })); }
      terminate() {}
    } as unknown as typeof Worker;
    try {
      opfs.staleReads(Infinity, (path) => path === HEAD || path === objectPath("Unreadable through snapshots"));
      expect(await createBrowserVaultStore("alice").read()).toEqual(saved);
    } finally { globalThis.Worker = original; }
  }));

  test("directory observations reopen with exact companion bytes and advance atomically with the vault", async () => withOpfs(async (opfs) => {
    const original = snapshot("Previously observed folder note");
    original.directoryBaselines = { "directory-identity": {
      manifest: workspaceFromVault(original.files).manifest,
      files: { ...original.files, "Attachments/original.md": { content: "AP8BAg==", encoding: "base64", contentType: "application/octet-stream" } },
    } };
    const store = createBrowserVaultStore("alice");
    await store.write(original);
    expect(await createBrowserVaultStore("alice").read()).toEqual(original);
    const updated = structuredClone(original);
    updated.files["Note.md"].content = "New folder note";
    updated.directoryBaselines!["directory-identity"].files["Note.md"].content = "New folder note";
    opfs.failOnce("close", (path) => path === HEAD);
    await expect(store.write(updated)).rejects.toMatchObject({ name: "QuotaExceededError" });
    expect(await createBrowserVaultStore("alice").read()).toEqual(original);
    const index = storedIndex(opfs);
    expect(index.directoryBaselines["directory-identity"].files["Note.md"].content).toBeUndefined();
    expect(index.directoryBaselines["directory-identity"].files["Note.md"].object).toMatch(/\.md$/);
  }));

  test("folder file sizes and dates reopen with their baseline, change with it, and are dropped when malformed", async () => withOpfs(async (opfs) => {
    const original = snapshot("Folder note");
    original.directoryBaselines = { "directory-identity": {
      manifest: workspaceFromVault(original.files).manifest,
      files: { ...original.files, "Papers/Paper.pdf": { content: "JVBERi0=", encoding: "base64", contentType: "application/pdf" } },
      stats: { "Note.md": [11, 1_760_000_000_000], "Papers/Paper.pdf": [5, 1_760_000_001_000] },
    } };
    const store = createBrowserVaultStore("alice");
    await store.write(original);
    expect(await createBrowserVaultStore("alice").read()).toEqual(original);

    // A save that changes only a file's stats is journaled like any other change.
    await store.lock(async () => {
      const current = (await store.read())!;
      const baseline = current.directoryBaselines!["directory-identity"];
      current.directoryBaselines = { "directory-identity": { ...baseline, stats: { ...baseline.stats, "Note.md": [12, 1_760_000_002_000] } } };
      await store.write(current);
    });
    expect(storedIndex(opfs).directoryBaselines["directory-identity"].stats["Note.md"]).toEqual([12, 1_760_000_002_000]);
    const reopened = (await createBrowserVaultStore("alice").read())!;
    expect(reopened.directoryBaselines!["directory-identity"].stats).toEqual({ "Note.md": [12, 1_760_000_002_000], "Papers/Paper.pdf": [5, 1_760_000_001_000] });

    // Stats that don't make sense are never trusted: that file is simply read again.
    await store.lock(async () => {
      const current = (await store.read())!;
      const baseline = current.directoryBaselines!["directory-identity"];
      current.directoryBaselines = { "directory-identity": { ...baseline, stats: {
        "Note.md": [12, 0], "../Outside.md": [1, 1_760_000_000_000], "Papers/Paper.pdf": [-5, 1_760_000_001_000],
        "Other.md": "12" as unknown as [number, number], "Kept.md": [3, 1_760_000_003_000],
      } } };
      await store.write(current);
    });
    expect((await createBrowserVaultStore("alice").read())!.directoryBaselines!["directory-identity"].stats).toEqual({ "Kept.md": [3, 1_760_000_003_000] });
  }));

  test("decoded text with a consumed BOM cannot alias a different immutable object's bytes", async () => withOpfs(async (opfs) => {
    const store = createBrowserVaultStore("alice");
    const original = emptyVault();
    original.files = { "plain.md": { content: "same text" }, "bom.md": { content: "\uFEFFsame text" } };
    await store.write(original);
    await store.lock(async () => {
      const decoded = (await store.read())!;
      expect(decoded.files["plain.md"].content).toBe(decoded.files["bom.md"].content);
      await store.write(decoded);
    });
    const index = storedIndex(opfs);
    const expected = `${createHash("sha256").update("same text").digest("hex")}.md`;
    expect(index.files["plain.md"].object).toBe(expected);
    expect(index.files["bom.md"].object).toBe(expected);
  }));

  test("saves after opening never reread unchanged documents, and reopening verifies them again", async () => withOpfs(async (opfs) => {
    const store = createBrowserVaultStore("alice");
    const original = snapshot("Unchanged large note");
    await store.write(original);
    opfs.reads.length = 0;
    opfs.closes.length = 0;
    await store.lock(async () => {
      const current = (await store.read())!;
      current.files["Other.md"] = { content: "Changed document" };
      await store.write(current);
    });
    expect(opfs.reads.filter((path) => path === objectPath("Unchanged large note"))).toHaveLength(0);
    // One new document, one journal entry and the head; the full index is not rewritten.
    expect(opfs.closes).toEqual([objectPath("Changed document"), "margin-chat-vaults/alice/journal/2.json", HEAD]);
    opfs.files.set(objectPath("Unchanged large note"), new Uint8Array());
    await expect(createBrowserVaultStore("alice").read()).rejects.toThrow("incomplete or damaged");
  }));

  test("an interrupted history write is repaired on retry before its reference is committed", async () => withOpfs(async (opfs) => {
    const first = createBrowserVaultStore("alice");
    const original = snapshot("Previously committed Markdown");
    const edited = snapshot("New Markdown that must survive a retry");
    await first.write(original);
    opfs.preventCleanup(true);
    opfs.failOnce("write", (path) => path.includes("/history/"));
    await expect(first.write(edited)).rejects.toMatchObject({ name: "QuotaExceededError" });
    expect(opfs.files.get(objectPath(edited.files["Note.md"].content))).toHaveLength(0);
    const reopened = createBrowserVaultStore("alice");
    expect((await reopened.read())?.files["Note.md"].content).toBe(original.files["Note.md"].content);
    opfs.preventCleanup(false);
    await reopened.write(edited);
    expect((await createBrowserVaultStore("alice").read())?.files["Note.md"].content).toBe(edited.files["Note.md"].content);
  }));

  test("an existing same-size invalid history object is rewritten instead of trusted", async () => withOpfs(async (opfs) => {
    const expected = snapshot("exact bytes");
    opfs.files.set(objectPath("exact bytes"), new TextEncoder().encode("wrong bytes"));
    await createBrowserVaultStore("alice").write(expected);
    expect(new TextDecoder().decode(opfs.files.get(objectPath("exact bytes")))).toBe("exact bytes");
    expect((await createBrowserVaultStore("alice").read())?.files["Note.md"].content).toBe("exact bytes");
  }));

  test("a failed first index write leaves the vault retryable and reuses already verified history", async () => withOpfs(async (opfs) => {
    const expected = snapshot("First saved note");
    const first = createBrowserVaultStore("alice");
    opfs.failOnce("close", (path) => path === HEAD);
    await expect(first.write(expected)).rejects.toMatchObject({ name: "QuotaExceededError" });
    const reopened = createBrowserVaultStore("alice");
    expect(await reopened.read()).toBeNull();
    const historyWrites = opfs.closes.filter((path) => path.includes("/history/")).length;
    await reopened.write(expected);
    expect(opfs.closes.filter((path) => path.includes("/history/"))).toHaveLength(historyWrites);
    expect((await createBrowserVaultStore("alice").read())?.files["Note.md"].content).toBe("First saved note");
  }));

  test("a failed index replacement preserves the complete previous snapshot", async () => withOpfs(async (opfs) => {
    const first = createBrowserVaultStore("alice");
    const original = snapshot("Old committed note");
    await first.write(original);
    opfs.failOnce("close", (path) => path === HEAD);
    await expect(first.write(snapshot("New draft"))).rejects.toMatchObject({ name: "QuotaExceededError" });
    expect(await createBrowserVaultStore("alice").read()).toEqual(original);
    await first.write(snapshot("New draft"));
    expect((await createBrowserVaultStore("alice").read())?.files["Note.md"].content).toBe("New draft");
  }));

  test("deduplicated bytes retain each working, base, and conflict reference's MIME metadata", async () => withOpfs(async () => {
    const desired = emptyVault();
    desired.files = {
      "Attachments/a.bin": { content: "AP8B", encoding: "base64", contentType: "application/pdf" },
      "Attachments/b.bin": { content: "AP8B", encoding: "base64", contentType: "application/octet-stream" },
    };
    desired.base["Attachments/a.bin"] = { revision: "base-revision", file: { content: "AP8B", encoding: "base64", contentType: "image/png" } };
    desired.conflicts.push({ id: "conflict", path: "Attachments/a.bin", createdAt: "2026-09-13T00:00:00.000Z", remote: null,
      local: { content: "AP8B", encoding: "base64", contentType: "text/plain" } });
    await createBrowserVaultStore("alice").write(desired);
    const restored = await createBrowserVaultStore("alice").read();
    expect(restored).toEqual(desired);
    expect(restored?.files["Attachments/a.bin"]).not.toBe(restored?.files["Attachments/b.bin"]);
  }));

  test("a vault saved by an older version opens, and its first save moves it to the journal", async () => withOpfs(async (opfs) => {
    const hash = (content: string) => createHash("sha256").update(content).digest("hex");
    opfs.files.set(objectPath("Saved before the journal"), new TextEncoder().encode("Saved before the journal"));
    opfs.files.set("margin-chat-vaults/alice/vault-state.json", new TextEncoder().encode(JSON.stringify({
      schemaVersion: 1, remoteRevision: 4, pulledRevision: 4, conflicts: [],
      files: { "Note.md": { object: `${hash("Saved before the journal")}.md`, contentType: "text/markdown" } },
      base: { "Note.md": { revision: "r1", file: { object: `${hash("Saved before the journal")}.md`, contentType: "text/markdown" } } },
    })));
    const store = createBrowserVaultStore("alice");
    const legacy = (await store.read())!;
    expect(legacy.files["Note.md"].content).toBe("Saved before the journal");
    expect(legacy.pulledRevision).toBe(4);
    legacy.files["Other.md"] = { content: "Added after the update" };
    await store.write(legacy);
    expect(JSON.parse(new TextDecoder().decode(opfs.files.get("margin-chat-vaults/alice/vault-state.json")))).toMatchObject({ schemaVersion: 2 });
    expect(await createBrowserVaultStore("alice").read()).toEqual(legacy);
  }));

  test("one tab reads another tab's saves without rereading the rest of the vault", async () => withOpfs(async (opfs) => {
    const first = createBrowserVaultStore("alice");
    const second = createBrowserVaultStore("alice");
    const original = snapshot("Shared note");
    original.files["Other.md"] = { content: "Untouched note" };
    await first.write(original);
    expect(await second.read()).toEqual(original);
    const edited = structuredClone(original);
    edited.files["Note.md"] = { content: "Edited in the first tab", contentType: "text/markdown" };
    delete edited.files["Other.md"];
    await first.write(edited);
    opfs.reads.length = 0;
    expect(await second.read()).toEqual(edited);
    expect(opfs.reads.filter((path) => path.includes("/history/"))).toEqual([objectPath("Edited in the first tab")]);
    // A save from the second tab builds on the first tab's edit.
    const third = (await second.read())!;
    third.remoteRevision = 9;
    await second.write(third);
    expect(await createBrowserVaultStore("alice").read()).toEqual(third);
  }));

  test("opening reads saved documents and journal entries side by side, and applies them in order", async () => withOpfs(async (opfs) => {
    const storage = createBrowserVaultStore("alice");
    const desired = snapshot("First");
    for (let index = 0; index < 40; index++) desired.files[`Notes/${index}.md`] = { content: `Note ${index}` };
    await storage.write(desired);
    for (let index = 0; index < 5; index++) {
      desired.files["Note.md"] = { content: `Edit ${index}`, contentType: "text/markdown" };
      desired.files[`Notes/${index}.md`] = { content: `Edited note ${index}` };
      await storage.write(desired);
    }
    const concurrent = opfs.slowDown();
    expect(await createBrowserVaultStore("alice").read()).toEqual(desired);
    expect(concurrent.most).toBeGreaterThan(1);
    expect(concurrent.most).toBeLessThanOrEqual(16);
    // A damaged document still stops the vault from opening instead of showing other text.
    opfs.files.set(objectPath("Note 30"), new Uint8Array());
    await expect(createBrowserVaultStore("alice").read()).rejects.toThrow("incomplete or damaged");
  }));

  test("the journal folds into a new checkpoint and removes the entries it replaced", async () => withOpfs(async (opfs) => {
    const store = createBrowserVaultStore("alice");
    let current = snapshot("Draft 0");
    await store.write(current);
    for (let draft = 1; draft <= 300; draft++) {
      current = { ...current, files: { ...current.files, "Note.md": { content: `Draft ${draft}`, contentType: "text/markdown" } } };
      await store.write(current);
    }
    const head = JSON.parse(new TextDecoder().decode(opfs.files.get(HEAD)));
    expect(head.from).toBeGreaterThan(1);
    expect(head.generation - head.from).toBeLessThan(300);
    const journalEntries = [...opfs.files.keys()].filter((path) => path.includes("/journal/"));
    expect(journalEntries).toHaveLength(head.generation - head.from);
    expect([...opfs.files.keys()].filter((path) => /vault-checkpoint-/.test(path))).toEqual([`margin-chat-vaults/alice/${head.checkpoint}`]);
    expect((await createBrowserVaultStore("alice").read())?.files["Note.md"].content).toBe("Draft 300");
  }));

  test("reopening detects damaged referenced bytes instead of rendering incorrect Markdown", async () => withOpfs(async (opfs) => {
    const original = snapshot("Verified source");
    await createBrowserVaultStore("alice").write(original);
    opfs.files.set(objectPath("Verified source"), new Uint8Array());
    await expect(createBrowserVaultStore("alice").read()).rejects.toThrow("incomplete or damaged");
    await createBrowserVaultStore("alice").write(original);
    expect(await createBrowserVaultStore("alice").read()).toEqual(original);
  }));
});

/** Chrome with storage buckets: the site's default storage plus one simulated storage per named bucket. */
async function withBuckets(operation: (env: {
  storage: ReturnType<typeof simulatedOpfs>; buckets: Map<string, ReturnType<typeof simulatedOpfs>>; local: Map<string, string>; opened: string[];
}) => Promise<void>) {
  const storage = simulatedOpfs();
  const buckets = new Map<string, ReturnType<typeof simulatedOpfs>>();
  const opened: string[] = [];
  const local = new Map<string, string>();
  const globals = ["navigator", "localStorage", "sessionStorage"].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const keyValue = (values: Map<string, string>) => ({
    getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); },
  });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { ...storage.navigator, storageBuckets: {
    async open(name: string) {
      opened.push(name);
      if (!buckets.has(name)) buckets.set(name, simulatedOpfs());
      return { getDirectory: () => buckets.get(name)!.navigator.storage.getDirectory() };
    },
    async keys() { return [...buckets.keys()]; },
  } } });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: keyValue(local) });
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: keyValue(new Map()) });
  try { await operation({ storage, buckets, local, opened }); }
  finally {
    for (const [name, original] of globals) {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete (globalThis as any)[name];
    }
  }
}

/** A copy of the vault saved in the site's default storage by a version from before buckets. */
async function saveInDefaultStorage(storage: ReturnType<typeof simulatedOpfs>, content: string, folder = "margin-chat-vaults") {
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator")!;
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: storage.navigator });
  try {
    if (folder !== "margin-chat-vaults") localStorage.setItem("margin-chat-vault-fresh-copy:alice", folder.replace("margin-chat-vaults-", ""));
    const store = createBrowserVaultStore("alice");
    const saved = { ...snapshot(content), remoteRevision: 3, base: { "Note.md": { revision: "r1", file: { content: "Synced", contentType: "text/markdown" } } } };
    await store.lock(() => store.write(saved));
    return saved;
  } finally { Object.defineProperty(globalThis, "navigator", navigatorDescriptor); }
}

describe("vault in its own storage bucket", () => {
  test("a browser with buckets saves into the margin-chat-vault bucket and leaves the default storage alone", async () => withBuckets(async ({ storage, buckets }) => {
    const store = createBrowserVaultStore("alice");
    await store.lock(() => store.write(snapshot("In the bucket")));
    expect([...buckets.keys()]).toEqual(["margin-chat-vault"]);
    expect(buckets.get("margin-chat-vault")!.files.has("vaults/alice/vault-journal.json")).toBe(true);
    expect([...storage.files.keys()]).toEqual([]);
    expect(await createBrowserVaultStore("alice").read()).toEqual(snapshot("In the bucket"));
  }));

  test("the first open copies the older copy from the default storage into the bucket, unsent edits and all", async () => withBuckets(async ({ storage, buckets, local }) => {
    const saved = await saveInDefaultStorage(storage, "Edited offline, never sent");
    const store = createBrowserVaultStore("alice");
    expect(await store.lock(() => store.read())).toEqual(saved);
    expect(buckets.get("margin-chat-vault")!.files.has("vaults/alice/vault-journal.json")).toBe(true);
    // The old copy stays, and is marked with what it held so it is read again only if an older tab saves to it.
    expect(storage.files.has(HEAD)).toBe(true);
    expect(local.get("margin-chat-vault-merged-copy:alice:margin-chat-vaults")).toStartWith("head:");
    expect(await readStrandedVaultCopies("alice")).toEqual([]);
    // Saves after the move go to the bucket only.
    await store.lock(() => store.write(snapshot("After the move")));
    expect(await createBrowserVaultStore("alice").read()).toEqual(snapshot("After the move"));
  }));

  test("a fresh copy started earlier in the default storage is the one copied", async () => withBuckets(async ({ storage }) => {
    await saveInDefaultStorage(storage, "Old copy");
    const saved = await saveInDefaultStorage(storage, "Fresh copy", "margin-chat-vaults-abc123");
    const store = createBrowserVaultStore("alice");
    expect(await store.lock(() => store.read())).toEqual(saved);
    // The older one is still offered for its unsent edits.
    expect((await readStrandedVaultCopies("alice")).map(({ folder }) => folder)).toEqual(["margin-chat-vaults"]);
  }));

  test("when Chrome refuses the default storage, the bucket still opens and the old copy's edits come back later", async () => withBuckets(async ({ storage, local }) => {
    const saved = await saveInDefaultStorage(storage, "Stranded edit");
    storage.breakRoot(true);
    const store = createBrowserVaultStore("alice");
    expect(await store.lock(() => store.read())).toBeNull();
    await store.lock(() => store.write(snapshot("Downloaded from the cloud")));
    expect(await readStrandedVaultCopies("alice")).toEqual([]);
    expect(local.has("margin-chat-vault-merged-copy:alice:margin-chat-vaults")).toBe(false);
    // Chrome opens it again after a restart: its edits are offered, and only once.
    storage.breakRoot(false);
    const stranded = await readStrandedVaultCopies("alice");
    expect(stranded.map(({ folder, snapshot }) => [folder, snapshot.files["Note.md"].content])).toEqual([["margin-chat-vaults", saved.files["Note.md"].content]]);
    markStrandedVaultCopyMerged("alice", stranded[0].folder, stranded[0].fingerprint);
    expect(await readStrandedVaultCopies("alice")).toEqual([]);
    // A tab of an older version saves to it again: it is read again.
    await saveInDefaultStorage(storage, "Saved by an older tab");
    expect((await readStrandedVaultCopies("alice")).map(({ snapshot }) => snapshot.files["Note.md"].content)).toEqual(["Saved by an older tab"]);
  }));

  test("copies marked before markers named their state are not read again", async () => withBuckets(async ({ storage, local }) => {
    await saveInDefaultStorage(storage, "Merged in November");
    local.set("margin-chat-vault-merged-copy:alice:margin-chat-vaults", "2026-11-09T00:00:00.000Z");
    expect(await readStrandedVaultCopies("alice")).toEqual([]);
  }));

  test("every read and save opens the bucket again instead of keeping a handle", async () => withBuckets(async ({ opened }) => {
    const store = createBrowserVaultStore("alice");
    await store.lock(() => store.write(snapshot("One")));
    const before = opened.length;
    await store.lock(() => store.read());
    await store.lock(() => store.write(snapshot("Two")));
    expect(opened.length).toBeGreaterThanOrEqual(before + 2);
  }));

  test("a fresh copy in a browser with buckets is a new bucket, and the old bucket's unsent edits are offered", async () => withBuckets(async ({ buckets }) => {
    const store = createBrowserVaultStore("alice");
    await store.lock(() => store.write({ ...snapshot("Unsent in the old bucket"), base: {} }));
    buckets.get("margin-chat-vault")!.breakDirectory("vaults/alice/");
    const error = await store.lock(() => store.read()).catch((caught) => caught);
    expect(error).toBeInstanceOf(LocalVaultUnavailableError);
    expect(error.step).toBe("opening margin-chat-vault › vaults/alice");
    expect(recoverWithFreshVaultCopy("alice", error.step)).toBe(true);
    expect(await store.lock(() => store.read())).toBeNull();
    await store.lock(() => store.write(snapshot("Downloaded again")));
    const fresh = [...buckets.keys()].find((name) => name !== "margin-chat-vault")!;
    expect(fresh).toMatch(/^margin-chat-vault-[a-z0-9]+$/);
    buckets.get("margin-chat-vault")!.breakDirectory(null);
    expect((await readStrandedVaultCopies("alice")).map(({ folder }) => folder)).toEqual(["bucket:margin-chat-vault"]);
  }));

  test("the notice no longer tells people to clear site data", () => {
    expect(inMemoryVaultNotice(null)).not.toContain("Clear site data");
    expect(inMemoryVaultNotice(null)).toContain("don't clear this site's data");
  });
});

