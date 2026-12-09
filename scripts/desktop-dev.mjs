// One command for working on the desktop app: the Vite dev server (with hot
// reload) plus Electron serving the page from it. The app runs as a built one does: with no account
// (its own server, the vault folder picker) unless you chose Sign in in it. Electron restarts by itself
// when a main-process file in desktop/ or a server file changes. Quit the app or press Ctrl+C to stop.
//
//   bun run desktop:dev                 # bun run dev (dev API + Vite), then Electron
//   bun run desktop:dev --client-only   # only Vite; signed in, /api goes to BACKEND_URL (see docs/local-frontend.md)
//   bun run desktop:dev --account       # signed in to the dev API, whatever was chosen in the app
//   bun run desktop:dev --local         # no account, whatever was chosen in the app
//   bun run desktop:dev --inspect=9229  # other arguments are passed to Electron
//
// If something already answers on the dev URL (you ran `bun run dev` yourself),
// that server is reused and only Electron is started.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, watch } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const desktopDir = join(root, "desktop");
const devUrl = process.env.MARGIN_DESKTOP_DEV_URL?.trim() || "http://localhost:5173";
const clientOnly = process.argv.includes("--client-only");
const modeOverride = process.argv.includes("--local") ? "1" : process.argv.includes("--account") ? "0" : null;
const OWN_FLAGS = ["--client-only", "--local", "--account"];
// Any other arguments go to Electron (for example --inspect=9229 to debug the main process).
const electronArgs = process.argv.slice(2).filter((arg) => !OWN_FLAGS.includes(arg));
// desktop/main.mjs exits with this code after a mode switch (Sign in, or Use without an account).
const RESTART_EXIT_CODE = 75;
const isWindows = process.platform === "win32";
const electronBin = join(desktopDir, "node_modules", ".bin", isWindows ? "electron.cmd" : "electron");

function log(message) {
  console.log(`[desktop:dev] ${message}`);
}

if (!existsSync(electronBin)) {
  log("Installing Electron (first run)…");
  const result = spawnSync("bun", ["install", "--cwd", "desktop"], { cwd: root, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
// Some bun versions skip Electron's postinstall, which downloads the binary.
if (!existsSync(join(desktopDir, "node_modules", "electron", "path.txt"))) {
  log("Downloading the Electron binary…");
  const result = spawnSync("node", ["node_modules/electron/install.js"], { cwd: desktopDir, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

async function answers(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
    return response.status < 500;
  } catch {
    return false;
  }
}

let devServer = null;
let electron = null;
let restarting = false;
let exiting = false;

function shutdown(code = 0) {
  if (exiting) return;
  exiting = true;
  electron?.kill("SIGTERM");
  devServer?.kill("SIGTERM");
  setTimeout(() => process.exit(code), 400);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

if (await answers(devUrl)) {
  log(`Using the dev server already running at ${devUrl}.`);
} else {
  const script = clientOnly ? "dev:client" : "dev";
  log(`Starting \`bun run ${script}\`…`);
  // The app loads the page through margin://app, so hot reload is pointed back at Vite (client/vite.config.ts).
  devServer = spawn("bun", ["run", script], { cwd: root, stdio: "inherit", env: { ...process.env, MARGIN_DESKTOP_DEV_HMR_URL: devUrl } });
  devServer.on("exit", (code) => {
    if (!exiting) {
      log("The dev server stopped.");
      shutdown(code ?? 1);
    }
  });
  const deadline = Date.now() + 120_000;
  while (!(await answers(devUrl))) {
    if (exiting) await new Promise(() => {});
    if (Date.now() > deadline) {
      log(`Nothing answered at ${devUrl} after 2 minutes.`);
      shutdown(1);
      await new Promise(() => {});
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

// The app's own server (no-account mode) and the vault sync engine run from bundles, as in a built app.
function buildEngine() {
  log("Building the app's own server and vault sync…");
  const result = spawnSync("bun", ["run", "desktop:engine"], { cwd: root, stdio: "inherit" });
  if (result.status !== 0) log("That build failed; the app can't run without an account until it builds.");
}
buildEngine();

function startElectron() {
  log(`Opening the app with its page from ${devUrl}`);
  electron = spawn(electronBin, [".", ...electronArgs], {
    cwd: desktopDir,
    stdio: "inherit",
    env: { ...process.env, MARGIN_DESKTOP_DEV_URL: devUrl, ...(modeOverride ? { MARGIN_DESKTOP_LOCAL: modeOverride } : {}) },
  });
  electron.on("exit", (code) => {
    electron = null;
    if (restarting || code === RESTART_EXIT_CODE) {
      restarting = false;
      startElectron();
    } else if (!exiting) {
      // The app was quit from its window or menu: stop everything.
      shutdown(code ?? 0);
    }
  });
}

startElectron();

// Page code reloads through Vite. Main-process files (main.mjs, preload.cjs,
// vault*.mjs, sync/…) only load at launch, so restart Electron when they change.
let timer = null;
function restartElectron(reason) {
  if (!electron || restarting || exiting) return;
  log(`${reason}, restarting Electron…`);
  restarting = true;
  electron.kill("SIGTERM");
}
watch(desktopDir, { recursive: true }, (_event, file) => {
  if (!file) return;
  const name = String(file);
  if (name.startsWith("node_modules") || name.startsWith("release") || name.startsWith("local-server") || name === "vaultSyncEngine.mjs") return;
  if (!/\.(mjs|cjs|js|json)$/.test(name)) return;
  clearTimeout(timer);
  timer = setTimeout(() => restartElectron(`${name} changed`), 300);
});

// The app's own server is a bundle of server/ (and the vault sync engine of client code): rebuild it when
// server/ changes, then restart Electron so the new one runs.
let serverTimer = null;
watch(join(root, "server"), { recursive: true }, (_event, file) => {
  if (!file || !/\.(mjs|js|json|sql)$/.test(String(file))) return;
  clearTimeout(serverTimer);
  serverTimer = setTimeout(() => {
    if (exiting) return;
    buildEngine();
    restartElectron(`server/${file} changed`);
  }, 500);
});
