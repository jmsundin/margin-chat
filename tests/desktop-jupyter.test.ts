import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { findJupyter, JUPYTER_CHANNEL, registerJupyterBridge } from "../desktop/jupyterKernel.mjs";

type Handler = (event: unknown, operation: string, args: unknown[]) => Promise<{ ok: boolean; value?: unknown; error?: { name: string } }>;

function setup({ allowed = true, available = true } = {}) {
  let handler: Handler | null = null;
  const ran: unknown[][] = [];
  const asked: string[] = [];
  const manager = {
    status: async () => available ? { available: true, path: "/usr/local/bin/jupyter", running: false } : { available: false, running: false, reason: "Jupyter isn't installed." },
    kernelspecs: async () => [{ name: "python3", displayName: "Python 3", language: "python" }],
    execute: async (session: string, kernel: string, code: string, onEvent: (event: unknown) => void) => {
      ran.push([session, kernel, code]);
      onEvent({ type: "out", stream: "stdout", text: "hi" });
      return { ok: true, count: 1 };
    },
    interrupt: async () => undefined, restart: async () => undefined, shutdown: async () => undefined, close: () => undefined, sessions: () => [],
  };
  registerJupyterBridge({
    ipcMain: { handle: (channel: string, fn: Handler) => { expect(channel).toBe(JUPYTER_CHANNEL); handler = fn; } } as never,
    isAppUrl: (url: string) => url.startsWith("margin://app/"),
    manager: manager as never,
    allowed: async (_sender: unknown, path: string) => { asked.push(path); return allowed; },
  });
  const sent: unknown[] = [];
  const sender = { id: 3, send: (_channel: string, payload: unknown) => sent.push(payload), isDestroyed: () => false, once: () => undefined };
  const call = (operation: string, args: unknown[], url = "margin://app/") => handler!({ senderFrame: { url }, sender }, operation, args);
  return { call, ran, asked, sent };
}

describe("Jupyter on this computer (desktop app)", () => {
  test("only the app's own pages are answered", async () => {
    const { call, ran } = setup();
    expect(await call("execute", ["doc", "python3", "print(1)", "run-1"], "https://evil.example/")).toMatchObject({ ok: false, error: { name: "NotAllowedError" } });
    expect(ran).toEqual([]);
  });

  test("code runs only once the person allowed it, and outputs go back to that run", async () => {
    const refused = setup({ allowed: false });
    expect(await refused.call("execute", ["doc", "python3", "print(1)", "run-1"])).toMatchObject({ ok: false, error: { name: "NotAllowedError" } });
    expect(refused.ran).toEqual([]);
    expect(refused.asked).toEqual(["/usr/local/bin/jupyter"]);

    const { call, ran, sent } = setup();
    expect(await call("execute", ["doc", "python3", "print(1)", "run-1"])).toEqual({ ok: true, value: { ok: true, count: 1 } });
    // Each window's notebooks get kernels of their own.
    expect(ran).toEqual([["3\u0000doc", "python3", "print(1)"]]);
    expect(sent).toEqual([{ runId: "run-1", event: { type: "out", stream: "stdout", text: "hi" } }]);
  });

  test("without Jupyter installed it says how to get it", async () => {
    const { call } = setup({ available: false });
    expect(await call("status", [])).toMatchObject({ ok: true, value: { available: false } });
    expect(await call("kernels", [])).toMatchObject({ ok: false, error: { name: "NotFoundError" } });
  });

  test("finds jupyter through the login shell, then the usual install places", async () => {
    const exists = (file: string) => ["/bin/zsh", "/opt/homebrew/bin/jupyter", "/Users/jon/miniconda3/bin/jupyter"].includes(file);
    expect(await findJupyter({ env: { SHELL: "/bin/zsh" }, exists, platform: "darwin", run: async () => "Welcome!\n/Users/jon/miniconda3/bin/jupyter\n" })).toBe("/Users/jon/miniconda3/bin/jupyter");
    expect(await findJupyter({ env: { SHELL: "/bin/zsh" }, exists, platform: "darwin", run: async () => { throw new Error("no shell"); } })).toBe("/opt/homebrew/bin/jupyter");
    expect(await findJupyter({ env: {}, exists: () => false, platform: "darwin", run: async () => "" })).toBeNull();
  });

  test("the preload exposes the notebook bridge and nothing of Node", async () => {
    const preload = await readFile(new URL("../desktop/preload.cjs", import.meta.url), "utf8");
    for (const operation of ["status", "kernels", "interrupt", "restart", "shutdown"]) expect(preload).toContain(`jupyter("${operation}")`);
    expect(preload).toContain('"margin-jupyter"');
    expect(preload).not.toMatch(/require\("(?:fs|node:|child_process)/);
    const packaged = JSON.parse(await readFile(new URL("../desktop/package.json", import.meta.url), "utf8"));
    expect(packaged.build.files).toContain("jupyterKernel.mjs");
  });
});
