import { app, BrowserWindow, dialog, ipcMain, Menu, net, powerMonitor, protocol, safeStorage, session, shell } from "electron";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createClientBundles } from "./clientBundles.mjs";
import { DEEP_LINK_SCHEME, findDeepLink, pathForDeepLink, pathForWebsiteLink } from "./deepLinks.mjs";
import { createPermissionHandlers } from "./permissions.mjs";
import { createShellUpdater, DEFAULT_FEED } from "./shellUpdater.mjs";
import { createVaultWatchers, registerVaultBridge } from "./vaultBridge.mjs";
import { createJupyterManager, registerJupyterBridge } from "./jupyterKernel.mjs";
import { createVaultFolders } from "./vaultFolders.mjs";
import { createVaultSyncManager } from "./vaultSync.mjs";
import { isSharedPublicGraphPath, startLocalBackend } from "./localMode.mjs";
import { CAPABILITIES_PATH, MODE_PATHS, readAppMode, saveAppMode } from "./appMode.mjs";
import { CHECK_UPDATES_PATH, checkForUpdatesNow } from "./updateCheck.mjs";

// The packaged app serves the built web client from margin://app and forwards
// /api to the hosted backend, so the client keeps its same-origin relative fetches.
const SCHEME = "margin";
const APP_ORIGIN = `${SCHEME}://app`;
// Development serves the page's files from the Vite dev server (scripts/desktop-dev.mjs). The window stays
// on margin://app, so the app's own server, the mode switch and the vault bridge work as in a built app.
const DEV_URL = process.env.MARGIN_DESKTOP_DEV_URL?.trim() || null;
// Signed in during development, /api goes through Vite, which proxies it to the dev API.
const API_ORIGIN = new URL(
  process.env.MARGIN_DESKTOP_API_URL?.trim() || DEV_URL || "https://www.marginchat.com",
).origin;
// The dev app keeps its own data folder ("Margin Chat Dev"), so it runs beside an
// installed copy (the single-instance lock is per data folder) and never touches its data.
if (DEV_URL) app.setPath("userData", `${app.getPath("userData")} Dev`);
const BUNDLED_CLIENT_DIR = path.resolve(
  app.isPackaged
    ? path.join(process.resourcesPath, "client")
    : fileURLToPath(new URL("../dist/", import.meta.url)),
);
// Newer clients downloaded from the website live beside the app's own data.
const clientBundles = createClientBundles({
  root: path.join(app.getPath("userData"), "client-bundles"),
  bundledDir: BUNDLED_CLIENT_DIR,
  origin: API_ORIGIN,
  fetchImpl: (url, init) => net.fetch(String(url), init),
});
const CLIENT_UPDATE_INTERVAL = 15 * 60 * 1000;
// New versions of the app itself come from the latest Desktop release on GitHub.
const shellUpdater = createShellUpdater({
  currentVersion: app.getVersion(),
  feedUrl: process.env.MARGIN_DESKTOP_UPDATE_FEED?.trim() || DEFAULT_FEED,
  downloadsDir: path.join(app.getPath("userData"), "app-updates"),
  fetchImpl: (url, init) => net.fetch(String(url), init),
});
const SHELL_UPDATE_INTERVAL = 4 * 60 * 60 * 1000;
// The page opens this path once it has saved its edits for an app update.
const INSTALL_UPDATE_PATH = "/__margin/install-update";
// Where "Download update" sends people: the download page picks this system's installer.
const DOWNLOAD_URL = process.env.MARGIN_DESKTOP_DOWNLOAD_URL?.trim() || "https://www.marginchat.com/download";
const PROXIED_PREFIXES = ["/api/", "/_vercel/"];
// Request headers that describe the margin:// page rather than the backend request.
const DROPPED_REQUEST_HEADERS = ["host", "origin", "referer", "cookie"];
// The vault folder read and written by this process instead of the page (docs/desktop-vault-sync.md).
// Off until it has been tried on real computers: start the app with MARGIN_DESKTOP_NATIVE_VAULT=1.
// Local mode runs the whole app on this computer with no account (desktop/localMode.mjs,
// docs/desktop-local-mode.md). New installs start in it; signing in switches to the website's account
// (desktop/appMode.mjs). MARGIN_DESKTOP_LOCAL=1 or 0 picks one for development.
const LOCAL_MODE = readAppMode({
  userDataDir: app.getPath("userData"),
  override: process.env.MARGIN_DESKTOP_LOCAL?.trim() || null,
}) === "local";
// Local mode reads and writes the vault folder from this process; it has no web page to sync it.
const NATIVE_VAULT = LOCAL_MODE || process.env.MARGIN_DESKTOP_NATIVE_VAULT?.trim() === "1";
/** Set once the in-app server is listening (local mode only). */
let localBackend = null;

protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
      codeCache: true,
    },
  },
]);

function isProxiedPath(pathname) {
  return pathname === "/api" || PROXIED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

async function forwardToBackend(request, url) {
  const headers = new Headers(request.headers);
  for (const name of DROPPED_REQUEST_HEADERS) headers.delete(name);
  const hasBody = request.method !== "GET" && request.method !== "HEAD";

  // Local mode, except the shared public graph: the app's own server, which knows nobody without the token.
  const local = localBackend && !isSharedPublicGraphPath(url.pathname) ? localBackend : null;
  if (local) for (const [name, value] of Object.entries(localBackend.headers)) headers.set(name, value);
  // net.fetch uses the default session's cookie jar, so the HttpOnly auth cookie
  // lives under the backend's domain and never reaches the renderer.
  const response = await net.fetch(new URL(url.pathname + url.search, local?.origin ?? API_ORIGIN), {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    duplex: hasBody ? "half" : undefined,
    // The shared public graph from local mode goes to marginchat.com anonymously.
    credentials: localBackend ? "omit" : "include",
  });
  const responseHeaders = new Headers(response.headers);
  responseHeaders.delete("set-cookie");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: responseHeaders,
  });
}

async function isFile(filePath) {
  try {
    return (await stat(filePath)).isFile();
  } catch {
    return false;
  }
}

/** Development: the page's files (and Vite's module graph) come from the dev server. */
async function serveFromDevServer(request, url) {
  const target = new URL(url.pathname + url.search, DEV_URL);
  try {
    // Only what Vite looks at: the page's own request headers (origin margin://app) can make net.fetch refuse.
    const headers = {};
    for (const name of ["accept", "if-none-match"]) { const value = request.headers.get(name); if (value) headers[name] = value; }
    return await net.fetch(target.href, { method: request.method, headers });
  } catch (error) {
    console.warn(`The dev server didn't answer for ${url.pathname}`, error);
    return new Response(`The dev server at ${DEV_URL} didn't answer: ${error instanceof Error ? error.message : error}`, { status: 502 });
  }
}

async function serveClientFile(url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return new Response("Bad request", { status: 400 });
  }

  // The newest client first; older ones still serve chunks a page loaded before
  // an update asks for.
  // Local mode keeps the client that came with this app: its server is the same version, and a
  // newer client from the website could ask it for things it doesn't have yet.
  const dirs = LOCAL_MODE ? [BUNDLED_CLIENT_DIR] : clientBundles.dirs();
  for (const dir of dirs) {
    const filePath = path.join(dir, pathname);
    if (filePath.startsWith(dir + path.sep) && (await isFile(filePath))) {
      return net.fetch(pathToFileURL(filePath).toString());
    }
  }

  // Mirror the Vercel rewrite: unknown paths are client routes.
  return net.fetch(pathToFileURL(path.join(dirs[0], "index.html")).toString());
}

function handleAppRequest(request) {
  const url = new URL(request.url);
  if (url.pathname === INSTALL_UPDATE_PATH) return installShellUpdateNow();
  if (url.pathname === CHECK_UPDATES_PATH) return checkUpdatesForPage();
  if (url.pathname === CAPABILITIES_PATH) {
    return Response.json({ modes: true, mode: LOCAL_MODE ? "local" : "account" }, { headers: { "Cache-Control": "no-store" } });
  }
  if (MODE_PATHS[url.pathname]) return switchAppMode(MODE_PATHS[url.pathname]);
  if (isProxiedPath(url.pathname)) return forwardToBackend(request, url);
  return DEV_URL ? serveFromDevServer(request, url) : serveClientFile(url);
}

/** Where the person's answer to "Run notebook code on this computer?" is kept. */
const JUPYTER_PERMISSION_FILE = () => path.join(app.getPath("userData"), "jupyter-permission.json");
let notebookAsk = null;

/**
 * Asks once, in the app's own dialog, before any notebook code runs on this computer: a cell runs
 * with the person's files and permissions, so a web page alone must never be able to start it.
 */
async function allowNotebookCode(sender, jupyterPath) {
  try {
    if (JSON.parse(readFileSync(JUPYTER_PERMISSION_FILE(), "utf8")).allowed === true) return true;
  } catch { /* Not asked yet. */ }
  notebookAsk ??= (async () => {
    const window = BrowserWindow.fromWebContents(sender) ?? undefined;
    const { response } = await dialog.showMessageBox(window, {
      type: "question",
      buttons: ["Allow", "Don't allow"],
      defaultId: 0,
      cancelId: 1,
      message: "Run notebook code on this computer?",
      detail: `Margin Chat will start Jupyter (${jupyterPath}) and run the code in notebook cells when you press Run, with your Python, your files and your permissions, as Jupyter does. Only run notebooks you trust.`,
    });
    const allowed = response === 0;
    if (allowed) {
      try { writeFileSync(JUPYTER_PERMISSION_FILE(), JSON.stringify({ allowed: true, at: new Date().toISOString() })); } catch { /* Asked again next time. */ }
    }
    return allowed;
  })().finally(() => { notebookAsk = null; });
  return notebookAsk;
}

function isAppUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    // Node gives custom schemes an opaque "null" origin, so match margin://app by parts.
    if (url.protocol === `${SCHEME}:`) return url.host === "app";
    return DEV_URL !== null && url.origin === new URL(DEV_URL).origin;
  } catch {
    return false;
  }
}

function openExternally(rawUrl) {
  if (/^(https?|mailto):/i.test(rawUrl)) void shell.openExternal(rawUrl);
}

// scripts/desktop-dev.mjs restarts Electron when it exits with this code (a mode switch in development),
// and the page it should open on waits in this file meanwhile.
const DEV_RESTART_EXIT_CODE = 75;
const devStartPathFile = () => path.join(app.getPath("userData"), "dev-start-path");
function writeDevStartPath(appPath) {
  try { writeFileSync(devStartPathFile(), appPath); } catch { /* opens on the app's first page instead */ }
}
function takeDevStartPath() {
  if (!DEV_URL) return null;
  try {
    const appPath = readFileSync(devStartPathFile(), "utf8").trim();
    rmSync(devStartPathFile(), { force: true });
    return appPath.startsWith("/") ? appPath : null;
  } catch {
    return null;
  }
}

// The page a marginchat:// link asked for, shown once a window exists.
let pendingPath = pathForDeepLink(findDeepLink(process.argv) ?? "") ?? takeDevStartPath();
// Set once launch has opened the first window; links before then wait for it.
let launched = false;

function mainWindow() {
  return BrowserWindow.getAllWindows()[0] ?? null;
}

function showAppPath(window, appPath) {
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
  // Opening the app itself keeps whatever the window already shows. Other pages
  // change in place, like a link inside the app, so open edits are not reloaded away.
  if (appPath === "/") return;
  void window.webContents.executeJavaScript(
    `window.history.pushState({}, "", ${JSON.stringify(appPath)}); window.dispatchEvent(new PopStateEvent("popstate"));`,
  ).catch(() => {});
}

function openDeepLink(rawUrl) {
  const appPath = pathForDeepLink(rawUrl);
  if (appPath === null) return;
  if (!launched) {
    pendingPath = appPath;
    return;
  }
  const window = mainWindow();
  if (window) {
    showAppPath(window, appPath);
    return;
  }
  // On macOS the app keeps running with every window closed.
  pendingPath = appPath;
  createWindow();
}

// Links to Margin Chat open in the app; links to other sites (billing, sources, docs) open in the default browser.
function followLink(window, rawUrl) {
  const appPath = pathForWebsiteLink(rawUrl);
  if (appPath !== null) showAppPath(window, appPath);
  else openExternally(rawUrl);
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 720,
    minHeight: 480,
    title: "Margin Chat",
    backgroundColor: "#ffffff",
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      ...(NATIVE_VAULT ? { preload: fileURLToPath(new URL("./preload.cjs", import.meta.url)) } : {}),
    },
  });

  window.once("ready-to-show", () => window.show());

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (!isAppUrl(url)) followLink(window, url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    followLink(window, url);
  });

  const startPath = pendingPath ?? "/";
  pendingPath = null;
  void window.loadURL(new URL(startPath, `${APP_ORIGIN}/`).toString());
  return window;
}

// Mirrors client/src/lib/workspaceViewShortcuts.ts; the page handles the switch.
const WORKSPACE_VIEWS = [
  { mode: "chat", label: "Document View", accelerator: "CmdOrCtrl+Shift+D" },
  { mode: "tiles", label: "Tile View", accelerator: "CmdOrCtrl+Shift+L" },
  { mode: "graph", label: "Show or Hide the Map", accelerator: "CmdOrCtrl+G" },
];

function showWorkspaceView(window, mode) {
  void window?.webContents.executeJavaScript(
    `window.dispatchEvent(new CustomEvent("margin:set-view", { detail: ${JSON.stringify(mode)} }))`,
  );
}

/** Finder on a Mac, Explorer on Windows; the page uses the same names (client/src/lib/vaultFsDesktop.ts). */
function fileManagerName(platform = process.platform) {
  return platform === "darwin" ? "Finder" : platform === "win32" ? "File Explorer" : "Files";
}

/** Asks the page to open its vault folder, or show the open document in it; the page knows which folder is its own. */
function vaultMenuAction(window, action) {
  void window?.webContents.executeJavaScript(
    `window.dispatchEvent(new CustomEvent("margin:vault-folder", { detail: ${JSON.stringify(action)} }))`,
  );
}

/** Cmd+O: the page's title-only switcher, which makes the document when no title matches. */
function openQuickSwitcher(window) {
  void window?.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent("margin:quick-switcher"))`);
}

function findInDocument(window) {
  void window?.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent("margin:find-in-document"))`);
}

function buildAppMenu() {
  const isMac = process.platform === "darwin";
  const vaultItems = NATIVE_VAULT ? [
    { label: "Open Vault Folder", accelerator: "CmdOrCtrl+Shift+O", click: (_item, window) => vaultMenuAction(window, "open-folder") },
    { label: `Show Document in ${fileManagerName()}`, accelerator: "CmdOrCtrl+Alt+R", click: (_item, window) => vaultMenuAction(window, "reveal-document") },
    { type: "separator" },
  ] : [];
  const template = [
    ...(isMac ? [{ role: "appMenu" }] : []),
    { label: "File", submenu: [
      { label: "Open or Create Document…", accelerator: "CmdOrCtrl+O", click: (_item, window) => openQuickSwitcher(window) },
      { type: "separator" },
      ...vaultItems, isMac ? { role: "close" } : { role: "quit" },
    ] },
    // Electron's own Edit menu has no Find, so ⌘F reached nothing; this one opens find in the open document.
    { label: "Edit", submenu: [
      { role: "undo" }, { role: "redo" }, { type: "separator" },
      { role: "cut" }, { role: "copy" }, { role: "paste" },
      ...(isMac ? [{ role: "pasteAndMatchStyle" }, { role: "delete" }, { role: "selectAll" }] : [{ role: "delete" }, { type: "separator" }, { role: "selectAll" }]),
      { type: "separator" },
      { label: "Find in Document…", accelerator: "CmdOrCtrl+F", click: (_item, window) => findInDocument(window) },
    ] },
    {
      label: "View",
      submenu: [
        ...WORKSPACE_VIEWS.map(({ mode, label, accelerator }) => ({
          label,
          accelerator,
          click: (_item, window) => showWorkspaceView(window, mode),
        })),
        { type: "separator" },
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// The page restarts into the update by itself at a quiet moment, after saving
// edits (client/src/components/AppUpdateNotice.tsx).
function announceUpdate(detail) {
  for (const window of BrowserWindow.getAllWindows()) {
    void window.webContents.executeJavaScript(
      `window.dispatchEvent(new CustomEvent("margin:desktop-update-ready", { detail: ${JSON.stringify(detail)} }))`,
    ).catch(() => {});
  }
}
const announceClientUpdate = (version) => announceUpdate({ kind: "client", commit: version.commit });

// One client check at a time, shared by the timer and "Check for updates" in Settings.
let runningClientCheck = null;
function checkClientNow() {
  return (runningClientCheck ??= clientBundles.update()
    .then((version) => { if (version) announceClientUpdate(version); return version; })
    .finally(() => { runningClientCheck = null; }));
}

function startClientUpdates() {
  const check = () => checkClientNow().catch((error) => console.warn("Client update failed; trying again later.", error));
  void check();
  setInterval(check, CLIENT_UPDATE_INTERVAL);
  // A window coming back into view is a good moment to look again.
  app.on("browser-window-focus", () => { void check(); });
}

/** Signing in, or going back to no account, restarts the app in the other mode. */
function switchAppMode(mode) {
  if ((mode === "local") === LOCAL_MODE) return Response.redirect(`${APP_ORIGIN}/`, 302);
  try {
    saveAppMode({ userDataDir: app.getPath("userData"), mode });
  } catch (error) {
    return new Response(`Margin Chat couldn't switch: ${error instanceof Error ? error.message : error}`, { status: 500 });
  }
  // Signing in opens on the sign-in form rather than the sign-up page.
  const args = process.argv.slice(1).filter((arg) => !arg.startsWith(`${DEEP_LINK_SCHEME}:`));
  if (mode === "account") args.push(`${DEEP_LINK_SCHEME}://open?path=${encodeURIComponent("/login")}`);
  // Development: scripts/desktop-dev.mjs starts Electron again when it exits with this code, beside its dev server.
  if (DEV_URL) {
    if (mode === "account") writeDevStartPath("/login");
    setImmediate(() => app.exit(DEV_RESTART_EXIT_CODE));
  } else setImmediate(() => { app.relaunch({ args }); app.quit(); });
  return new Response(mode === "local" ? "Opening Margin Chat without an account…" : "Opening sign-in…", {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

let quittingForUpdate = false;
function installShellUpdateNow() {
  if (!shellUpdater.install({ relaunch: true })) return new Response("No update is ready.", { status: 409 });
  quittingForUpdate = true;
  setImmediate(() => app.quit());
  return new Response("Installing the update…", { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

// New versions of the app itself download in the background and install when
// the page restarts at a quiet moment, or when the person quits.
let runningShellCheck = null;
function checkShellNow() {
  return (runningShellCheck ??= shellUpdater.check()
    .then((update) => {
      if (update && !update.manual) announceUpdate({ kind: "app", version: update.version });
      return update;
    })
    .finally(() => { runningShellCheck = null; }));
}

/** Answers "Check for updates" in Settings: checks now, and the page shows what is ready. */
async function checkUpdatesForPage() {
  const body = await checkForUpdatesNow({
    appVersion: app.getVersion(),
    checkClient: LOCAL_MODE ? null : checkClientNow,
    currentClient: () => clientBundles.current(),
    checkShell: checkShellNow,
    downloadUrl: DOWNLOAD_URL,
  });
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}

function startShellUpdates() {
  let offeredManual = null;
  const check = () => checkShellNow()
    .then(async (update) => {
      if (!update || !update.manual) return;
      // A .deb install or an app run from the disk image can't replace itself.
      if (offeredManual === update.version) return;
      offeredManual = update.version;
      const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
      const options = {
        type: "info",
        buttons: ["Download", "Later"],
        defaultId: 0,
        cancelId: 1,
        message: "A new desktop app is available",
        detail: process.platform === "darwin"
          ? `Margin Chat ${update.version} is out. Move Margin Chat to your Applications folder and it will install updates by itself from then on.`
          : `Margin Chat ${update.version} is out. This copy was installed in a way it can't update by itself, so download the new version once.`,
      };
      const { response } = window ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options);
      if (response === 0) openExternally(DOWNLOAD_URL);
    })
    .catch((error) => console.warn("App update check failed; trying again later.", error));
  setTimeout(check, 30 * 1000);
  setInterval(check, SHELL_UPDATE_INTERVAL);
  // Quitting installs a downloaded update, so the next launch is the new version.
  app.on("before-quit", () => {
    if (!quittingForUpdate) shellUpdater.install({ relaunch: false });
  });
}

// The website's "Open the app" button and links from other apps start the app with marginchat://.
// Development runs Electron with this folder as an argument, which Windows has to repeat.
function registerDeepLinks() {
  const registered = process.defaultApp && process.argv.length >= 2
    ? app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME, process.execPath, [path.resolve(process.argv[1])])
    : app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME);
  if (!registered) console.warn(`Could not make Margin Chat the app for ${DEEP_LINK_SCHEME}:// links.`);
}

// macOS hands links to the running app, and can do so before it is ready.
app.on("open-url", (event, url) => {
  event.preventDefault();
  openDeepLink(url);
});

// Two windows writing the same vault folder race each other, so keep one instance.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    const window = mainWindow();
    if (!window) return;
    const link = findDeepLink(argv);
    showAppPath(window, link ? pathForDeepLink(link) ?? "/" : "/");
  });

  app.whenReady().then(async () => {
    // Serve the newest client already on disk; a broken download falls back to the installed one.
    if (!DEV_URL && !LOCAL_MODE) await clientBundles.load().catch((error) => console.warn("Using the installed client.", error));
    if (LOCAL_MODE) {
      try {
        localBackend = await startLocalBackend({
          dataDir: path.join(app.getPath("userData"), "local"),
          safeStorage,
          loadServer: () => import("./local-server/server.mjs"),
        });
        app.on("will-quit", () => { void localBackend?.close(); });
      } catch (error) {
        console.error("Margin Chat couldn't start on this computer", error);
        dialog.showErrorBox("Margin Chat couldn't start", `Its local server didn't start: ${error instanceof Error ? error.message : String(error)}`);
        app.quit();
        return;
      }
    }
    protocol.handle(SCHEME, handleAppRequest);

    // Notebooks run on the person's own Jupyter, once they allow it here (desktop/jupyterKernel.mjs).
    const jupyter = createJupyterManager({ cwd: app.getPath("home"), log: (message) => console.log(message) });
    registerJupyterBridge({ ipcMain, isAppUrl, manager: jupyter, allowed: allowNotebookCode });
    app.on("will-quit", () => jupyter.close());

    // The check handler keeps a vault folder chosen before readable at launch (desktop/permissions.mjs).
    const permissions = createPermissionHandlers(isAppUrl);
    session.defaultSession.setPermissionRequestHandler(permissions.request);
    session.defaultSession.setPermissionCheckHandler(permissions.check);

    if (NATIVE_VAULT) {
      const folders = createVaultFolders({
        statePath: path.join(app.getPath("userData"), "vault-folders.json"),
        async chooseFolder({ title, defaultPath }) {
          const window = BrowserWindow.getFocusedWindow() ?? mainWindow();
          const options = { title, defaultPath, buttonLabel: "Choose", properties: ["openDirectory", "createDirectory"] };
          const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
          return result.canceled ? null : result.filePaths[0] ?? null;
        },
        // A new vault is offered a place in Documents; the person can choose anywhere.
        defaultLocation: () => app.getPath("documents"),
      });
      const watchers = createVaultWatchers({ folders });
      // The app keeps the folder and the cloud vault in step itself (desktop/vaultSync.mjs).
      const sync = createVaultSyncManager({
        folders,
        loadEngine: () => import("./vaultSyncEngine.mjs").catch((error) => {
          console.error("Margin Chat couldn't load its vault sync", error);
          return null;
        }),
        stateRoot: path.join(app.getPath("userData"), "vault-sync"),
        // Through the default session, as page requests are: the sign-in cookie stays in Electron's jar.
        fetch: (input, init) => {
          if (localBackend) {
            // The app's own server: add its token, no cookie.
            const request = new Request(input instanceof Request ? input : new URL(String(input), localBackend.origin).href, init);
            const target = new URL(request.url);
            const local = new URL(target.pathname + target.search, localBackend.origin);
            const headers = new Headers(request.headers);
            for (const [name, value] of Object.entries(localBackend.headers)) headers.set(name, value);
            const hasBody = request.method !== "GET" && request.method !== "HEAD";
            return net.fetch(local.href, { method: request.method, headers, body: hasBody ? request.body : undefined, duplex: hasBody ? "half" : undefined, signal: request.signal, credentials: "omit" });
          }
          return input instanceof Request
            ? net.fetch(input, { credentials: "include" })
            : net.fetch(new URL(String(input), API_ORIGIN).href, { ...init, credentials: "include" });
        },
        serverUrl: localBackend?.origin ?? API_ORIGIN,
        broadcast(channel, payload) {
          for (const window of BrowserWindow.getAllWindows()) {
            if (!window.webContents.isDestroyed() && isAppUrl(window.webContents.getURL())) window.webContents.send(channel, payload);
          }
        },
        folderWritten: (folderId, paths) => watchers.broadcast(folderId, paths),
        openPath: (folderPath) => shell.openPath(folderPath),
      });
      registerVaultBridge({ ipcMain, folders, isAppUrl, watchers, sync, shell });
      if (sync) {
        const focusChanged = () => setImmediate(() => sync.setFocused(BrowserWindow.getFocusedWindow() !== null));
        app.on("browser-window-focus", focusChanged);
        app.on("browser-window-blur", focusChanged);
        powerMonitor.on("resume", () => sync.wake());
        // Sync waits while no window is open (macOS keeps the app running), and picks up when one opens.
        app.on("window-all-closed", () => sync.suspend());
        app.on("browser-window-created", () => sync.resume());
        // The network coming back is looked for now and then; there is no event for it.
        let online = net.isOnline();
        setInterval(() => {
          const now = net.isOnline();
          if (now && !online) sync.wake();
          online = now;
        }, 15_000).unref();
      }
      app.on("will-quit", () => { watchers.closeAll(); sync?.closeAll(); });
    }

    registerDeepLinks();
    buildAppMenu();
    launched = true;
    createWindow();
    // The dev server is always current, so only bundled builds check.
    if (!DEV_URL) {
      if (!LOCAL_MODE) startClientUpdates();
      startShellUpdates();
    }

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
