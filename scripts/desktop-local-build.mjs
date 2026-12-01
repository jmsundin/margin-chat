// Build the desktop app on this computer for a real-install check, without the
// Desktop release workflow. Only this computer's architecture is built (no
// universal binary), so it is much faster than the release build.
//
//   bun run desktop:app        # build Margin Chat.app and open it
//   bun run desktop:dmg        # also make a .dmg (to try the drag-to-Applications install)
//   bun run desktop:app:install  # build, copy into /Applications (replacing it), open it
//
// Flags: --dmg, --open, --install, --skip-client (reuse ../dist from the last build).
// macOS builds are ad-hoc signed (identity "-"), like the release workflow: no
// Apple Developer account is needed, and Apple silicon runs the app. A build made
// on this Mac carries no quarantine flag, so Gatekeeper does not block it.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const args = new Set(process.argv.slice(2));
const root = new URL("..", import.meta.url).pathname;
const desktopDir = join(root, "desktop");
const releaseDir = join(desktopDir, "release");
const isWindows = process.platform === "win32";
const builderBin = join(desktopDir, "node_modules", ".bin", isWindows ? "electron-builder.cmd" : "electron-builder");

function log(message) {
  console.log(`[desktop:app] ${message}`);
}

function run(command, commandArgs, options = {}) {
  log(`$ ${command} ${commandArgs.join(" ")}`);
  const result = spawnSync(command, commandArgs, { cwd: root, stdio: "inherit", ...options });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const platformFlag = { darwin: "--mac", linux: "--linux", win32: "--win" }[process.platform];
if (!platformFlag) {
  log(`Unsupported platform ${process.platform}.`);
  process.exit(1);
}
const isMac = process.platform === "darwin";
const arch = process.arch === "arm64" ? "arm64" : "x64";

if (!existsSync(builderBin)) run("bun", ["install", "--cwd", "desktop"]);
if (!args.has("--skip-client") || !existsSync(join(root, "dist", "index.html"))) run("bun", ["run", "build"]);
run("bun", ["run", "desktop:engine"]);

const targets = ["dir"];
if (args.has("--dmg") && isMac) targets.push("dmg");
const builderArgs = [platformFlag, ...targets, `--${arch}`, "--publish", "never"];
if (isMac) builderArgs.push("-c.mac.identity=-");
run(builderBin, builderArgs, { cwd: desktopDir });

const { version } = JSON.parse(readFileSync(join(desktopDir, "package.json"), "utf8"));
const unpackedName = isMac
  ? (arch === "arm64" ? "mac-arm64" : "mac")
  : `${process.platform === "win32" ? "win" : "linux"}${arch === "arm64" ? "-arm64" : ""}-unpacked`;
const unpackedDir = join(releaseDir, unpackedName);

if (!isMac) {
  log(`Done: ${unpackedDir}`);
  process.exit(0);
}

let appPath = join(unpackedDir, "Margin Chat.app");
log(`Built ${appPath}`);
const dmg = join(releaseDir, `Margin-Chat-${version}-mac-${arch}.dmg`);
if (existsSync(dmg) && args.has("--dmg")) log(`Disk image: ${dmg}`);

const willOpen = args.has("--open") || args.has("--install");
// The app allows one instance per data folder, and this build shares the installed
// app's, so quit a running copy first or `open` would only bring that one forward.
if (willOpen) spawnSync("osascript", ["-e", 'if application "Margin Chat" is running then tell application "Margin Chat" to quit'], { stdio: "ignore" });

if (args.has("--install")) {
  const installed = "/Applications/Margin Chat.app";
  run("rm", ["-rf", installed]);
  run("ditto", [appPath, installed]);
  appPath = installed;
  log(`Installed ${installed}`);
}

// Harmless for a local build; matters only for a copy that was downloaded.
spawnSync("xattr", ["-dr", "com.apple.quarantine", appPath], { stdio: "ignore" });

if (willOpen) run("open", [appPath]);
