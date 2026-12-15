import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createVaultService } from "../server/vault/index.mjs";
import { digest } from "../server/vault/storage.mjs";
import { readVaultFileAddedDates } from "../client/src/lib/vaultApi";
import {
  addVaultFileDocuments, loadAddedVaultFileDates, recordAddedVaultFileDates, recordCloudVaultFileDates, vaultFileDocumentId, withAddedVaultFileDates,
} from "../client/src/lib/vaultFileDocuments";
import { createEmptyState } from "../client/src/initialState";

function memoryStorage() {
  const objects = new Map<string, Buffer>();
  return {
    kind: "memory", objects,
    async read(key: string) { const bytes = objects.get(key); return bytes ? { bytes, etag: digest(bytes) } : null; },
    async putImmutable(key: string, bytes: Buffer) { objects.set(key, Buffer.from(bytes)); },
    async compareAndSwap(key: string, bytes: Buffer, expected: string | null) {
      if ((objects.has(key) ? digest(objects.get(key)!) : null) !== expected) return false;
      objects.set(key, Buffer.from(bytes)); return true;
    },
  };
}

const pdf = (text: string) => ({ content: Buffer.from(`%PDF-1.4 ${text}`).toString("base64"), encoding: "base64", contentType: "application/pdf" });

describe("when each vault file arrived in the cloud", () => {
  test("a new file is dated when it arrives, an edit keeps the date, and a re-added file is dated again", async () => {
    const server = createVaultService({ storage: memoryStorage() });
    const before = Date.now();
    const first = await server.commit("user", [{ path: "Papers/New.pdf", baseRevision: null, ...pdf("one") }]);
    const added = first.manifest.files["Papers/New.pdf"].addedAt;
    expect(Date.parse(added)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(added)).toBeLessThanOrEqual(Date.now());

    await Bun.sleep(5);
    const edited = await server.commit("user", [{ path: "Papers/New.pdf", baseRevision: first.manifest.files["Papers/New.pdf"].revision, ...pdf("two") }]);
    expect(edited.manifest.files["Papers/New.pdf"].addedAt).toBe(added);

    // Other devices learn the date from the full list and from the changes since their last sync.
    expect((await server.status("user")).manifest.files["Papers/New.pdf"].addedAt).toBe(added);
    expect((await server.changes("user", 0)).files["Papers/New.pdf"].addedAt).toBe(added);

    const removed = await server.commit("user", [{ path: "Papers/New.pdf", baseRevision: edited.manifest.files["Papers/New.pdf"].revision, content: null }]);
    expect(removed.manifest.files["Papers/New.pdf"].addedAt).toBeUndefined();
    await Bun.sleep(5);
    const again = await server.commit("user", [{ path: "Papers/New.pdf", baseRevision: removed.manifest.files["Papers/New.pdf"].revision, ...pdf("three") }]);
    expect(Date.parse(again.manifest.files["Papers/New.pdf"].addedAt)).toBeGreaterThan(Date.parse(added));
  });

  test("the app reads only valid dates of files that exist", () => {
    expect(readVaultFileAddedDates({
      "A.pdf": { revision: "x", deleted: false, addedAt: "2026-12-14T10:00:00.000Z" },
      "Gone.pdf": { revision: "y", deleted: true, addedAt: "2026-12-14T10:00:00.000Z" },
      "Old.pdf": { revision: "z", deleted: false },
      "Bad.pdf": { revision: "w", deleted: false, addedAt: "not a date" },
    })).toEqual({ "A.pdf": "2026-12-14T10:00:00.000Z" });
    expect(readVaultFileAddedDates(null)).toEqual({});
  });
});

describe("a PDF added on another device", () => {
  const values = new Map<string, string>();
  const original = globalThis.localStorage;
  beforeEach(() => {
    values.clear();
    (globalThis as any).localStorage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); },
    };
  });
  afterEach(() => { (globalThis as any).localStorage = original; });

  test("is dated by its cloud arrival instead of 1970, without replacing a date this device already knows", () => {
    recordAddedVaultFileDates("user", { "Uploaded here.pdf": "2026-12-01T00:00:00.000Z" });
    recordCloudVaultFileDates("user", {
      "From the Mac.pdf": "2026-12-15T01:30:00.000Z",
      "Uploaded here.pdf": "2026-12-02T00:00:00.000Z",
      "notes.md": "2026-12-15T01:30:00.000Z",
    });
    const dates = loadAddedVaultFileDates("user");
    expect(dates).toEqual({ "Uploaded here.pdf": "2026-12-01T00:00:00.000Z", "From the Mac.pdf": "2026-12-15T01:30:00.000Z" });

    const state = addVaultFileDocuments(createEmptyState(), withAddedVaultFileDates([{ path: "From the Mac.pdf" }, { path: "Undated.pdf" }], dates));
    expect(state.conversations[vaultFileDocumentId("From the Mac.pdf")].createdAt).toBe("2026-12-15T01:30:00.000Z");
    expect(state.conversations[vaultFileDocumentId("Undated.pdf")].createdAt).toBe("1970-01-01T00:00:00.000Z");
  });
});
