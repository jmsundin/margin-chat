import { expect, test } from "bun:test";

test("AI text can be edited while it streams, without losing words or moving the caret", async () => {
  const child = Bun.spawn([process.execPath, "tests/helpers/liveDocumentStreamingHarness.tsx"], {
    cwd: new URL("..", import.meta.url).pathname,
    stdout: "pipe", stderr: "pipe",
  });
  const timeout = setTimeout(() => child.kill(), 20000);
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  clearTimeout(timeout);
  if (exitCode !== 0) throw new Error(`Streaming edits regression failed:\n${stdout}\n${stderr}`);
  expect(stdout).toContain("streaming edits ok");
}, 25000);
