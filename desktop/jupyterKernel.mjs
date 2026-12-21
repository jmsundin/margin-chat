/**
 * Jupyter on this computer, for notebooks in the desktop app: finds the person's own
 * `jupyter`, starts a Jupyter server bound to 127.0.0.1 with a random token, and runs
 * cells on its kernels (Jupyter's message protocol over its WebSocket), one kernel per
 * open notebook, so cells share variables, Stop interrupts without losing them, and the
 * person's own Python, packages, files and GPU are used.
 *
 * Nothing here is reachable from the network or from other apps: the server listens on
 * loopback only, and every request carries the token, which never leaves this process.
 */
import { spawn as nodeSpawn, execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";

const START_TIMEOUT_MS = 60_000;

/** Places Python installers put `jupyter`, for when the login shell can't say. */
export function commonJupyterPaths(home = os.homedir(), platform = process.platform) {
  if (platform === "win32") {
    const local = process.env.LOCALAPPDATA ?? path.join(home, "AppData", "Local");
    return [
      path.join(home, "anaconda3", "Scripts", "jupyter.exe"), path.join(home, "miniconda3", "Scripts", "jupyter.exe"),
      path.join(local, "Programs", "Python", "Python313", "Scripts", "jupyter.exe"), path.join(local, "Programs", "Python", "Python312", "Scripts", "jupyter.exe"),
    ];
  }
  return [
    path.join(home, ".local", "bin", "jupyter"), "/opt/homebrew/bin/jupyter", "/usr/local/bin/jupyter", "/usr/bin/jupyter",
    path.join(home, "miniconda3", "bin", "jupyter"), path.join(home, "anaconda3", "bin", "jupyter"), path.join(home, "miniforge3", "bin", "jupyter"),
    path.join(home, "mambaforge", "bin", "jupyter"), path.join(home, ".pyenv", "shims", "jupyter"), "/opt/anaconda3/bin/jupyter", "/opt/miniconda3/bin/jupyter",
  ];
}

/**
 * The `jupyter` command the person uses in Terminal. An app opened from the Dock doesn't get
 * the shell's PATH, so the login shell is asked; then the usual install places are tried.
 */
export async function findJupyter({ env = process.env, exists = existsSync, run = runShell, platform = process.platform } = {}) {
  if (env.MARGIN_JUPYTER && exists(env.MARGIN_JUPYTER)) return env.MARGIN_JUPYTER;
  if (platform !== "win32") {
    const shell = env.SHELL && exists(env.SHELL) ? env.SHELL : platform === "darwin" ? "/bin/zsh" : "/bin/bash";
    const found = await run(shell, ["-lic", "command -v jupyter"]).catch(() => "");
    const line = found.split("\n").map((value) => value.trim()).filter((value) => value.startsWith("/")).at(-1);
    if (line && exists(line)) return line;
  }
  return commonJupyterPaths(undefined, platform).find((candidate) => exists(candidate)) ?? null;
}

function runShell(file, args) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 8000, env: { ...process.env, TERM: "dumb" } }, (error, stdout) => error ? reject(error) : resolve(String(stdout)));
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const textOf = (value) => Array.isArray(value) ? value.join("") : typeof value === "string" ? value : "";

/** A display message's mime bundle with every value as text (images stay base64), leaving out what a cell can't show. */
function bundleOf(data) {
  const bundle = {};
  for (const [mime, value] of Object.entries(data ?? {})) {
    if (typeof value === "string" || Array.isArray(value)) bundle[mime] = textOf(value);
  }
  return bundle;
}

/**
 * @param {{
 *   cwd?: string,
 *   find?: () => Promise<string | null>,
 *   spawn?: typeof nodeSpawn,
 *   fetch?: typeof globalThis.fetch,
 *   WebSocket?: typeof globalThis.WebSocket,
 *   log?: (message: string) => void,
 * }} options
 */
export function createJupyterManager({ cwd = os.homedir(), find = () => findJupyter(), spawn = nodeSpawn, fetch = globalThis.fetch, WebSocket = globalThis.WebSocket, log = () => undefined } = {}) {
  /** @type {Promise<{ base: string, token: string, child: import("node:child_process").ChildProcess }> | null} */
  let server = null;
  let jupyterPath;
  /** Kernels by notebook session. */
  const kernels = new Map();

  async function locate() {
    if (jupyterPath === undefined) jupyterPath = await find();
    return jupyterPath;
  }

  async function status() {
    const found = await locate();
    return found
      ? { available: true, path: found, running: server !== null }
      : { available: false, running: false, reason: "Jupyter isn't installed on this computer. Install it from Terminal with: pip install jupyterlab" };
  }

  function startServer() {
    if (server) return server;
    server = (async () => {
      const command = await locate();
      if (!command) throw Object.assign(new Error("Jupyter isn't installed on this computer. Install it from Terminal with: pip install jupyterlab"), { name: "NotFoundError" });
      const port = await freePort();
      const token = randomBytes(24).toString("hex");
      const args = ["server", "--no-browser", "--ServerApp.ip=127.0.0.1", `--ServerApp.port=${port}`, "--ServerApp.port_retries=0",
        `--ServerApp.token=${token}`, "--ServerApp.password=", `--ServerApp.root_dir=${cwd}`];
      const child = spawn(command, args, { cwd, env: { ...process.env, JUPYTER_TOKEN: token }, stdio: ["ignore", "pipe", "pipe"] });
      let output = "";
      const keep = (chunk) => { output = (output + String(chunk)).slice(-4000); };
      child.stdout?.on("data", keep);
      child.stderr?.on("data", keep);
      const exited = new Promise((resolve) => child.once("exit", (code) => resolve(code)));
      child.once("exit", (code) => {
        log(`Jupyter server stopped (${code}).`);
        server = null;
        for (const kernel of kernels.values()) kernel.closed("Jupyter stopped.");
        kernels.clear();
      });
      const base = `http://127.0.0.1:${port}`;
      const started = Date.now();
      for (;;) {
        const done = await Promise.race([exited.then(() => "exited"), new Promise((resolve) => setTimeout(resolve, 300, "wait"))]);
        if (done === "exited") {
          const reason = /No such command|Unknown command|not a Jupyter command/iu.test(output)
            ? "This Jupyter has no server. Install it from Terminal with: pip install jupyterlab"
            : `Jupyter didn't start: ${output.trim().split("\n").slice(-3).join(" ") || "it stopped right away."}`;
          throw new Error(reason);
        }
        const ok = await fetch(`${base}/api/status`, { headers: { Authorization: `token ${token}` } }).then((response) => response.ok, () => false);
        if (ok) break;
        if (Date.now() - started > START_TIMEOUT_MS) { child.kill(); throw new Error("Jupyter took too long to start."); }
      }
      log(`Jupyter server ready on ${base}.`);
      return { base, token, child };
    })();
    server.catch(() => { server = null; });
    return server;
  }

  async function api(method, route, body) {
    const { base, token } = await startServer();
    const response = await fetch(`${base}${route}`, {
      method, headers: { Authorization: `token ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) throw new Error(`Jupyter answered ${response.status} to ${route.split("?")[0]}.`);
    return response.status === 204 ? null : response.json();
  }

  /** The kernels this Jupyter has (Python environments, R, Julia…), default first. */
  async function kernelspecs() {
    const answer = await api("GET", "/api/kernelspecs");
    const specs = Object.values(answer?.kernelspecs ?? {}).map((entry) => ({
      name: String(entry.name), displayName: String(entry.spec?.display_name ?? entry.name), language: String(entry.spec?.language ?? "").toLowerCase(),
    }));
    return specs.sort((a, b) => (b.name === answer?.default) - (a.name === answer?.default) || a.displayName.localeCompare(b.displayName));
  }

  /** Kernels being started, by session, so cells run together (Run all) share one. */
  const opening = new Map();
  function openKernel(session, name) {
    const key = `${session}\u0000${name}`;
    const pending = opening.get(key);
    if (pending) return pending;
    const started = startKernel(session, name).finally(() => opening.delete(key));
    opening.set(key, started);
    return started;
  }

  async function startKernel(session, name) {
    const existing = kernels.get(session);
    if (existing && existing.name === name && !existing.dead) return existing;
    if (existing) await shutdown(session);
    const { base, token } = await startServer();
    const model = await api("POST", "/api/kernels", { name });
    const clientSession = randomUUID();
    const socket = new WebSocket(`${base.replace(/^http/u, "ws")}/api/kernels/${model.id}/channels?session_id=${clientSession}&token=${token}`);
    const kernel = {
      id: model.id, name, session: clientSession, socket, dead: false,
      /** Handlers for replies, by the request they answer. */
      waiting: new Map(),
      queue: Promise.resolve(),
      closed(reason) {
        if (kernel.dead) return;
        kernel.dead = true;
        for (const handler of kernel.waiting.values()) handler({ closed: reason });
        kernel.waiting.clear();
      },
    };
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", () => reject(new Error("Couldn't connect to the Jupyter kernel.")), { once: true });
    });
    socket.addEventListener("message", (event) => {
      let message;
      try { message = JSON.parse(typeof event.data === "string" ? event.data : Buffer.from(event.data).toString("utf8")); } catch { return; }
      const parent = message?.parent_header?.msg_id;
      if (parent) kernel.waiting.get(parent)?.(message);
    });
    socket.addEventListener("close", () => kernel.closed("The kernel stopped."));
    kernels.set(session, kernel);
    return kernel;
  }

  function send(kernel, channel, type, content) {
    const id = randomUUID();
    kernel.socket.send(JSON.stringify({
      header: { msg_id: id, msg_type: type, username: "margin-chat", session: kernel.session, date: new Date().toISOString(), version: "5.3" },
      parent_header: {}, metadata: {}, content, channel, buffers: [],
    }));
    return id;
  }

  /**
   * Runs one cell on the notebook's kernel. `onEvent` gets what it prints and shows, as the browser's
   * runner gives it: {type: "out", stream, text} and {type: "display", data, result}.
   * @returns {Promise<{ ok: boolean, error?: string, count?: number | null }>}
   */
  async function execute(session, name, code, onEvent) {
    const kernel = await openKernel(session, name);
    const run = kernel.queue.then(() => new Promise((resolve) => {
      if (kernel.dead) { resolve({ ok: false, error: "The kernel stopped. Run the cell again to start a new one." }); return; }
      let error = null, count = null, idle = false, replied = false;
      const finish = () => { if (!idle || !replied) return; kernel.waiting.delete(id); resolve(error ? { ok: false, error, count } : { ok: true, count }); };
      const id = send(kernel, "shell", "execute_request", { code, silent: false, store_history: true, user_expressions: {}, allow_stdin: false, stop_on_error: true });
      kernel.waiting.set(id, (message) => {
        if (message.closed) { resolve({ ok: false, error: `${message.closed} Variables from earlier cells are gone.`, count }); return; }
        const type = message.msg_type ?? message.header?.msg_type;
        const content = message.content ?? {};
        if (type === "stream") onEvent({ type: "out", stream: content.name === "stderr" ? "stderr" : "stdout", text: textOf(content.text).replace(/\n$/u, "") });
        else if (type === "display_data" || type === "execute_result" || type === "update_display_data") onEvent({ type: "display", data: bundleOf(content.data), result: type === "execute_result" });
        else if (type === "error") error = Array.isArray(content.traceback) && content.traceback.length ? content.traceback.join("\n") : `${content.ename}: ${content.evalue}`;
        else if (type === "execute_reply") {
          replied = true;
          if (typeof content.execution_count === "number") count = content.execution_count;
          if (content.status === "error" && !error) error = `${content.ename ?? "Error"}: ${content.evalue ?? ""}`;
          if (content.status === "aborted" && !error) error = "Stopped.";
          finish();
        } else if (type === "status" && content.execution_state === "idle") { idle = true; finish(); }
      });
    }));
    kernel.queue = run.catch(() => undefined);
    return run;
  }

  /** Stops the running cell, keeping the kernel and its variables, as Jupyter's ■ does. */
  async function interrupt(session) {
    const kernel = kernels.get(session);
    if (kernel && !kernel.dead) await api("POST", `/api/kernels/${kernel.id}/interrupt`);
  }

  /** Forgets every variable: the kernel starts again. */
  async function restart(session) {
    const kernel = kernels.get(session);
    if (kernel && !kernel.dead) await api("POST", `/api/kernels/${kernel.id}/restart`);
  }

  async function shutdown(session) {
    const kernel = kernels.get(session);
    if (!kernel) return;
    kernels.delete(session);
    kernel.closed("The kernel was shut down.");
    try { kernel.socket.close(); } catch { /* Already closed. */ }
    await api("DELETE", `/api/kernels/${kernel.id}`).catch(() => undefined);
  }

  /** Stops every kernel and the server, as the app quits. */
  function close() {
    for (const kernel of kernels.values()) { kernel.closed("Jupyter stopped."); try { kernel.socket.close(); } catch { /* Already closed. */ } }
    kernels.clear();
    const running = server;
    server = null;
    void running?.then(({ child }) => child.kill(), () => undefined);
  }

  return { status, kernelspecs, execute, interrupt, restart, shutdown, close, sessions: () => [...kernels.keys()] };
}

export const JUPYTER_CHANNEL = "margin-jupyter";
export const JUPYTER_EVENT_CHANNEL = "margin-jupyter-event";

const serializeError = (error) => ({ name: error?.name ?? "Error", message: error?.message ?? String(error) });

/**
 * Answers the page's notebook requests. Only the app's own pages are answered, and code runs only
 * after the person allowed it in a dialog the app itself shows (a web page can't draw or answer it),
 * since a cell runs with the person's own permissions on this computer.
 * @param {{
 *   ipcMain: Pick<import("electron").IpcMain, "handle">,
 *   isAppUrl: (url: string) => boolean,
 *   manager: ReturnType<typeof createJupyterManager>,
 *   allowed: (sender: import("electron").WebContents, jupyterPath: string) => Promise<boolean>,
 * }} options
 */
export function registerJupyterBridge({ ipcMain, isAppUrl, manager, allowed }) {
  /** Kernels each window opened, so closing the window shuts them down. */
  const opened = new Map();
  ipcMain.handle(JUPYTER_CHANNEL, async (event, operation, args) => {
    const url = event.senderFrame?.url ?? "";
    if (!isAppUrl(url)) return { ok: false, error: { name: "NotAllowedError", message: "Only Margin Chat's own pages can run Jupyter." } };
    const [first, second, third, fourth] = Array.isArray(args) ? args : [];
    try {
      if (operation === "status") return { ok: true, value: await manager.status() };
      const status = await manager.status();
      if (!status.available) return { ok: false, error: { name: "NotFoundError", message: status.reason } };
      if (operation === "kernels") return { ok: true, value: await manager.kernelspecs() };
      if (typeof first !== "string" || !first) throw new TypeError("No notebook given.");
      // Kernels are kept apart per window, so two windows never share a notebook's variables by accident.
      const session = `${event.sender.id}\u0000${first}`;
      if (operation === "execute") {
        if (typeof second !== "string" || typeof third !== "string" || typeof fourth !== "string") throw new TypeError("No cell given.");
        if (!await allowed(event.sender, status.path)) return { ok: false, error: { name: "NotAllowedError", message: "Running notebook code on this computer wasn't allowed." } };
        if (!opened.has(event.sender.id)) {
          opened.set(event.sender.id, new Set());
          event.sender.once?.("destroyed", () => {
            for (const key of opened.get(event.sender.id) ?? []) void manager.shutdown(key);
            opened.delete(event.sender.id);
          });
        }
        opened.get(event.sender.id).add(session);
        const runId = fourth;
        const result = await manager.execute(session, second, third, (payload) => {
          if (!event.sender.isDestroyed?.()) event.sender.send(JUPYTER_EVENT_CHANNEL, { runId, event: payload });
        });
        return { ok: true, value: result };
      }
      if (operation === "interrupt") { await manager.interrupt(session); return { ok: true, value: undefined }; }
      if (operation === "restart") { await manager.restart(session); return { ok: true, value: undefined }; }
      if (operation === "shutdown") { await manager.shutdown(session); return { ok: true, value: undefined }; }
      throw new TypeError(`Unknown request ${String(operation)}.`);
    } catch (error) {
      return { ok: false, error: serializeError(error) };
    }
  });
}
