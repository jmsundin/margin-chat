import { describe, expect, test } from "bun:test";
import { VaultSync, type VaultSyncItem } from "../client/src/lib/vaultSync";
import { emptyVault, type VaultFile, type VaultManifest, type VaultSnapshot, type VaultStore, type VaultTransport } from "../client/src/lib/vaultTypes";
import { createVaultService } from "../server/vault/index.mjs";
import { digest } from "../server/vault/storage.mjs";
import { summarizeSyncActivity, syncFileTitle } from "../client/src/lib/syncActivity";

function store(initial: VaultSnapshot | null = null): VaultStore {
  let snapshot = structuredClone(initial);
  let tail = Promise.resolve();
  return {
    async read() { return structuredClone(snapshot); },
    async write(value) { snapshot = structuredClone(value); },
    lock<T>(operation: () => Promise<T>): Promise<T> {
      const current = tail.then(operation);
      tail = current.then(() => undefined, () => undefined);
      return current;
    },
  };
}

function cloud() {
  const objects = new Map<string, Buffer>();
  const server = createVaultService({ storage: {
    kind: "memory",
    async read(key: string) { const bytes = objects.get(key); return bytes ? { bytes, etag: digest(bytes) } : null; },
    async putImmutable(key: string, bytes: Buffer) { objects.set(key, Buffer.from(bytes)); },
    async compareAndSwap(key: string, bytes: Buffer, expected: string | null) {
      if ((objects.has(key) ? digest(objects.get(key)) : null) !== expected) return false;
      objects.set(key, Buffer.from(bytes)); return true;
    },
  } });
  const normalize = (manifest: any): VaultManifest => ({ ...manifest, files: Object.fromEntries(Object.entries(manifest.files).map(([path, entry]: [string, any]) => [path, { ...entry, encoding: entry.encoding === "base64" ? "base64" : undefined }])) });
  const transport: VaultTransport = {
    async manifest() { return normalize((await server.status("user")).manifest); },
    async read(path, entry) {
      const { bytes } = await server.readFile({ userId: "user", path, revision: entry.revision });
      return { content: bytes.toString("utf8") };
    },
    async commit(changes) {
      const { manifest, previousRevision } = await server.commit("user", changes);
      return { ...normalize(manifest), previousRevision };
    },
  };
  return { device: () => new VaultSync(store(emptyVault()), transport) };
}

const file = (content: string): VaultFile => ({ content });

function record(device: VaultSync) {
  const reports: Array<{ items: VaultSyncItem[]; running: boolean }> = [];
  device.onActivity = (items, running) => reports.push({ items: structuredClone(items), running });
  return reports;
}

describe("sync names the documents it moves", () => {
  test("uploads are listed by path, then marked done; background files stay unnamed", async () => {
    const remote = cloud(); const device = remote.device();
    const reports = record(device);
    await device.edit({ "Ideas.md": file("one"), "Notes/Plan.md": file("two") }, {});
    await device.sync();
    const last = reports.at(-1)!;
    expect(last.running).toBe(false);
    const paths = last.items.map((item) => item.path).sort();
    expect(paths).toEqual(["Ideas.md", "Notes/Plan.md"]);
    expect(last.items.every((item) => item.direction === "up" && item.state === "done")).toBe(true);
    expect(reports.some((report) => report.running && report.items.some((item) => item.state === "syncing"))).toBe(true);
    expect(reports.flatMap((report) => report.items).some((item) => item.path.startsWith(".margin-chat/") || item.path === "workspace.json")).toBe(false);
  });

  test("another device lists the same documents coming down, and a deletion as removed", async () => {
    const remote = cloud(); const first = remote.device();
    await first.edit({ "Ideas.md": file("one"), "Old.md": file("old") }, {});
    await first.sync();
    const second = remote.device();
    await second.sync();
    const before = (await first.read()).files;
    const after = { ...before }; delete after["Old.md"];
    await first.edit(after, before);
    await first.sync();
    const reports = record(second);
    await second.sync();
    const last = reports.at(-1)!;
    expect(last.running).toBe(false);
    expect(last.items).toEqual([{ path: "Old.md", direction: "down", state: "done", removed: true }]);
  });

  test("a sync with nothing to move reports an empty finished list", async () => {
    const remote = cloud(); const device = remote.device();
    const reports = record(device);
    await device.sync();
    expect(reports).toEqual([{ items: [], running: false }]);
  });
});

describe("summarizeSyncActivity", () => {
  const item = (path: string, state: VaultSyncItem["state"], direction: VaultSyncItem["direction"] = "up"): VaultSyncItem => ({ path, direction, state });

  test("names the document on its way and how many others are still to go", () => {
    const summary = summarizeSyncActivity([item("A.md", "done"), item("B.md", "syncing", "down"), item("C.md", "waiting"), item("D.md", "waiting")], true)!;
    expect(summary.label).toBe("Downloading “B” and 2 more…");
    expect(summary.done).toBe(1);
    expect(summary.total).toBe(4);
    expect(summary.rows.map((row) => row.title)).toEqual(["B", "C", "D", "A"]);
  });

  test("one document is named alone, by its known title when there is one", () => {
    const summary = summarizeSyncActivity([item("Notes/plan.md", "syncing")], true, () => "Plan for 2027")!;
    expect(summary.label).toBe("Uploading “Plan for 2027”…");
  });

  test("a finished sync says what it synced and what didn't upload", () => {
    expect(summarizeSyncActivity([item("A.md", "done"), item("B.md", "done")], false)!.label).toBe("Synced 2 documents");
    expect(summarizeSyncActivity([item("A.md", "done"), item("Big.pdf", "failed")], false)!.label).toBe("Synced 1 document · 1 document didn't upload");
    expect(summarizeSyncActivity([], false)).toBeNull();
  });

  test("file titles drop the folder and .md", () => {
    expect(syncFileTitle("Projects/Longevity/Rapamycin.md")).toBe("Rapamycin");
    expect(syncFileTitle("Papers/study.pdf")).toBe("study.pdf");
  });
});
