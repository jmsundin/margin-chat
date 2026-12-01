// One command for working on the desktop app: the Vite dev server (with hot
// reload) plus Electron pointed at it. Electron restarts by itself when a
// main-process file in desktop/ changes. Quit the app or press Ctrl+C to stop.
//
//   bun run desktop:dev                 # bun run dev (local API + Vite), then Electron
//   bun run desktop:dev --client-only   # only Vite; /api goes to BACKEND_URL (see docs/local-frontend.md)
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
// Any other arguments go to Electron (for example --inspect=9229 to debug the main process).
const electronArgs = process.argv.slice(2).filter((arg) => arg !== "--client-only");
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
  devServer = spawn("bun", ["run", script], { cwd: root, stdio: "inherit", env: process.env });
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

function startElectron() {
  log(`Opening the app on ${devUrl}`);
  electron = spawn(electronBin, [".", ...electronArgs], {
    cwd: desktopDir,
    stdio: "inherit",
    env: { ...process.env, MARGIN_DESKTOP_DEV_URL: devUrl },
  });
  electron.on("exit", (code) => {
    electron = null;
    if (restarting) {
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
watch(desktopDir, { recursive: true }, (_event, file) => {
  if (!file) return;
  const name = String(file);
  if (name.startsWith("node_modules") || name.startsWith("release") || name.startsWith("local-server")) return;
  if (!/\.(mjs|cjs|js|json)$/.test(name)) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (!electron || restarting || exiting) return;
    log(`${name} changed, restarting Electron…`);
    restarting = true;
    electron.kill("SIGTERM");
  }, 300);
});
