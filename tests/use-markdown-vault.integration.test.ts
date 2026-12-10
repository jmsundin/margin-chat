import { expect, test } from "bun:test";

test("pending feature projections stay visible without retrying successful cloud uploads", async () => {
  const child = Bun.spawn([process.execPath, "tests/helpers/vaultHookHarness.ts", "--projection-pending"], {
    cwd: new URL("..", import.meta.url).pathname, stdout: "pipe", stderr: "pipe",
  });
  const timeout = setTimeout(() => child.kill(), 10000);
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  clearTimeout(timeout);
  if (exitCode !== 0) throw new Error(`Projection status integration failed:\n${stdout}\n${stderr}`);
  expect(JSON.parse(stdout.trim().split("\n").at(-1)!).checks).toHaveLength(4);
}, 15000);

test("a new device opens recent documents first and downloads the rest when opened", async () => {
  const child = Bun.spawn([process.execPath, "tests/helpers/vaultHookHarness.ts", "--partial-load"], {
    cwd: new URL("..", import.meta.url).pathname, stdout: "pipe", stderr: "pipe",
  });
  const timeout = setTimeout(() => child.kill(), 10000);
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  clearTimeout(timeout);
  if (exitCode !== 0) throw new Error(`Partial vault load integration failed:\n${stdout}\n${stderr}`);
  expect(JSON.parse(stdout.trim().split("\n").at(-1)!).checks).toHaveLength(8);
}, 15000);

test("documents idle for months return to the cloud and come back when opened", async () => {
  const child = Bun.spawn([process.execPath, "tests/helpers/vaultHookHarness.ts", "--working-set"], {
    cwd: new URL("..", import.meta.url).pathname, stdout: "pipe", stderr: "pipe",
  });
  const timeout = setTimeout(() => child.kill(), 10000);
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  clearTimeout(timeout);
  if (exitCode !== 0) throw new Error(`Working set integration failed:\n${stdout}\n${stderr}`);
  expect(JSON.parse(stdout.trim().split("\n").at(-1)!).checks).toHaveLength(8);
}, 15000);

test("last focused document survives reopening without editing or syncing", async () => {
  const child = Bun.spawn([process.execPath, "tests/helpers/vaultHookHarness.ts", "--document-focus"], {
    cwd: new URL("..", import.meta.url).pathname, stdout: "pipe", stderr: "pipe",
  });
  const timeout = setTimeout(() => child.kill(), 10000);
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  clearTimeout(timeout);
  if (exitCode !== 0) throw new Error(`Document focus integration failed:\n${stdout}\n${stderr}`);
  expect(JSON.parse(stdout.trim().split("\n").at(-1)!).checks).toHaveLength(8);
}, 15000);

test("React vault hook hydrates offline and preserves typing across network and local-write awaits", async () => {
  // Run browser globals in a child so React DOM cannot alter other test suites.
  const child = Bun.spawn([process.execPath, "tests/helpers/vaultHookHarness.ts"], {
    cwd: new URL("..", import.meta.url).pathname,
    stdout: "pipe", stderr: "pipe",
  });
  const timeout = setTimeout(() => child.kill(), 10000);
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  clearTimeout(timeout);
  if (exitCode !== 0) throw new Error(`Vault hook integration failed:\n${stdout}\n${stderr}`);
  const result = JSON.parse(stdout.trim().split("\n").at(-1)!);
  expect(result.checks).toHaveLength(19);
}, 15000);

test("starter document text is saved, and empty workspace settings survive automatic sync and offline reopen without resurrecting deleted documents", async () => {
  const child = Bun.spawn([process.execPath, "tests/helpers/vaultHookHarness.ts", "--empty-settings"], {
    cwd: new URL("..", import.meta.url).pathname,
    stdout: "pipe", stderr: "pipe",
  });
  const timeout = setTimeout(() => child.kill(), 10000);
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  clearTimeout(timeout);
  if (exitCode !== 0) throw new Error(`Empty vault settings integration failed:\n${stdout}\n${stderr}`);
  expect(JSON.parse(stdout.trim().split("\n").at(-1)!).checks).toHaveLength(6);
}, 15000);


test("ChatGPT history imports preserve writing, sync, undo safely, and reopen offline", async () => {
  const child = Bun.spawn([process.execPath, "tests/helpers/vaultHookHarness.ts", "--chat-history"], {
    cwd: new URL("..", import.meta.url).pathname, stdout: "pipe", stderr: "pipe",
  });
  const timeout = setTimeout(() => child.kill(), 10000);
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  clearTimeout(timeout);
  if (exitCode !== 0) throw new Error(`History integration failed:\n${stdout}\n${stderr}`);
  expect(JSON.parse(stdout.trim().split("\n").at(-1)!).checks).toHaveLength(6);
}, 15000);

test("a folder scan that would delete many documents waits for the user, then restores or deletes", async () => {
  const child = Bun.spawn([process.execPath, "tests/helpers/vaultHookHarness.ts", "--folder-mass-delete"], {
    cwd: new URL("..", import.meta.url).pathname, stdout: "pipe", stderr: "pipe",
  });
  const timeout = setTimeout(() => child.kill(), 10000);
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  clearTimeout(timeout);
  if (exitCode !== 0) throw new Error(`Folder deletion integration failed:\n${stdout}\n${stderr}`);
  expect(JSON.parse(stdout.trim().split("\n").at(-1)!).checks).toHaveLength(8);
}, 15000);

test("a vault kept only in this browser is warned about until it is downloaded or a folder is chosen", async () => {
  const child = Bun.spawn([process.execPath, "tests/helpers/vaultHookHarness.ts", "--only-copy"], {
    cwd: new URL("..", import.meta.url).pathname, stdout: "pipe", stderr: "pipe",
  });
  const timeout = setTimeout(() => child.kill(), 10000);
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  clearTimeout(timeout);
  if (exitCode !== 0) throw new Error(`Only-copy integration failed:\n${stdout}\n${stderr}`);
  expect(JSON.parse(stdout.trim().split("\n").at(-1)!).checks).toHaveLength(6);
}, 15000);

test("the desktop app asks for a vault folder, opens a remembered one at launch and reads it in the background, writes typing to it while offline, keeps syncing with its window hidden, and never writes to a folder it can't open", async () => {
  const child = Bun.spawn([process.execPath, "tests/helpers/vaultHookHarness.ts", "--desktop-gate"], {
    cwd: new URL("..", import.meta.url).pathname, stdout: "pipe", stderr: "pipe",
  });
  const timeout = setTimeout(() => child.kill(), 10000);
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  clearTimeout(timeout);
  if (exitCode !== 0) throw new Error(`Desktop vault folder integration failed:\n${stdout}\n${stderr}`);
  expect(JSON.parse(stdout.trim().split("\n").at(-1)!).checks).toHaveLength(11);
}, 15000);

test("keys typed together share one save on this device, hiding or closing the app saves at once, a cut-off save comes back, and edits left in an older copy come back", async () => {
  const child = Bun.spawn([process.execPath, "tests/helpers/vaultHookHarness.ts", "--typing-batch"], {
    cwd: new URL("..", import.meta.url).pathname, stdout: "pipe", stderr: "pipe",
  });
  const timeout = setTimeout(() => child.kill(), 10000);
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  clearTimeout(timeout);
  if (exitCode !== 0) throw new Error(`Typing save integration failed:\n${stdout}\n${stderr}`);
  expect(JSON.parse(stdout.trim().split("\n").at(-1)!).checks).toHaveLength(5);
}, 15000);

for (const account of ["admin", "free"] as const) {
  test(`every kind of file in a connected folder opens on this device; ${account === "admin" ? "an admin's upload to the cloud" : "a free account's stay on this device"}`, async () => {
    const child = Bun.spawn([process.execPath, "tests/helpers/vaultHookHarness.ts", "--any-file", ...(account === "free" ? ["--free"] : [])], {
      cwd: new URL("..", import.meta.url).pathname, stdout: "pipe", stderr: "pipe",
    });
    const timeout = setTimeout(() => child.kill(), 15000);
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
    ]);
    clearTimeout(timeout);
    if (exitCode !== 0) throw new Error(`Any-file integration failed:\n${stdout}\n${stderr}`);
    expect(JSON.parse(stdout.trim().split("\n").at(-1)!).checks).toHaveLength(5);
  }, 20000);
}
