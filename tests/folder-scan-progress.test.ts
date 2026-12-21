import { describe, expect, test } from "bun:test";
import { createMemoryVaultFs, type VaultFs } from "@margin-chat/vault-sync";
import { readDirectoryWorkspace } from "../client/src/lib/workspaceStorage";

// Opening a large vault folder shows how far its notes are read, while the workspace is already in use.

function folderOf(count: number) {
  const files: Record<string, string> = {};
  for (let index = 0; index < count; index += 1) files[`Folder ${index % 3}/Note ${index}.md`] = `# Note ${index}\n\nText ${index}.\n`;
  // Saved a minute ago, so what is read now is remembered by size and date.
  return createMemoryVaultFs(files, { now: () => Date.now() - 60_000 });
}

describe("reading a vault folder's notes", () => {
  test("reports every note read, of all the notes listed, and how many were new", async () => {
    const fs = folderOf(40);
    const seen: Array<{ done: number; total: number; changed: number }> = [];
    const read = await readDirectoryWorkspace(fs, "u1", undefined, undefined, undefined, (progress) => seen.push({ ...progress }));
    expect(seen[0]).toEqual({ done: 0, total: 40, changed: 0 });
    expect(seen.at(-1)).toEqual({ done: 40, total: 40, changed: 40 });
    expect(seen.map((progress) => progress.done)).toEqual(Array.from({ length: 41 }, (_, index) => index));
    expect(Object.keys(read.workspace.files).filter((path) => path.endsWith(".md"))).toHaveLength(40);

    // Opened again with nothing changed: every note is looked at, none read in full.
    const again: Array<{ done: number; total: number; changed: number }> = [];
    await readDirectoryWorkspace(fs, "u1", read.workspace.manifest, read.workspace.files, read.stats, (progress) => again.push({ ...progress }));
    expect(again.at(-1)).toEqual({ done: 40, total: 40, changed: 0 });
  });

  test("reads several notes at once, and gives the same result as reading them one at a time", async () => {
    const fs = folderOf(30);
    let reading = 0;
    let most = 0;
    const slow: VaultFs = Object.assign(Object.create(fs), {
      async read(path: string) {
        reading += 1; most = Math.max(most, reading);
        await new Promise((done) => setTimeout(done, 2));
        try { return await fs.read(path); } finally { reading -= 1; }
      },
    });
    const parallel = await readDirectoryWorkspace(slow, "u1");
    expect(most).toBeGreaterThan(1);
    expect(most).toBeLessThanOrEqual(8);
    const paths = Object.keys(parallel.workspace.files).filter((path) => path.endsWith(".md"));
    // The folder's listing order is kept, whichever read finished first.
    const listed: string[] = [];
    async function walk(prefix: string) {
      for await (const { name, kind } of fs.list(prefix)) {
        const path = prefix ? `${prefix}/${name}` : name;
        if (kind === "directory") await walk(path); else if (path.endsWith(".md")) listed.push(path);
      }
    }
    await walk("");
    expect(paths).toEqual(listed);
    for (const path of paths) expect(parallel.workspace.files[path]).toContain("Text ");
  });

  test("a note that disappears while the folder is read is still reported as missing", async () => {
    const fs = folderOf(10);
    const first = await readDirectoryWorkspace(fs, "u1");
    const gone = Object.keys(first.workspace.files).find((path) => path.endsWith(".md"))!;
    const vanishing: VaultFs = Object.assign(Object.create(fs), {
      async stat(path: string) { return path === gone ? null : fs.stat(path); },
    });
    await expect(readDirectoryWorkspace(vanishing, "u1", first.workspace.manifest, first.workspace.files, first.stats)).rejects.toThrow();
  });
});
