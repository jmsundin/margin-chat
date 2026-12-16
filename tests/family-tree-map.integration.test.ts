import { expect, test } from "bun:test";

test("Map's Tree layout hangs a document's family on curves you can fold and focus", async () => {
  const child = Bun.spawn([process.execPath, "tests/helpers/familyTreeMapHarness.tsx"], {
    cwd: new URL("..", import.meta.url).pathname, stdout: "pipe", stderr: "pipe",
  });
  const timeout = setTimeout(() => child.kill(), 50000);
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  clearTimeout(timeout);
  if (code !== 0) throw new Error(`Family tree map failed:\n${stdout}\n${stderr}`);
  expect(JSON.parse(stdout.trim().split("\n").at(-1)!).passed).toBe(true);
}, 60000);
