# Margin Chat desktop (macOS, Windows, Linux)

An Electron shell around the existing web client. The app bundles the built
client (`../dist`) and serves it from `margin://app`; requests to `/api/*` are
forwarded from the main process to the hosted backend, so the client code runs
unchanged with its same-origin relative fetches.

- Auth: the backend's HttpOnly session cookie is stored in Electron's cookie
  jar under the backend's domain. The renderer never sees it.
- Vault: the vault is a folder on the computer, as in Obsidian, using the File
  System Access API as in Chrome. `permissions.mjs` answers both kinds of
  permission question for the app's own pages (`margin://app`, or the dev
  server): requests, when the page asks for a folder, the clipboard or the
  microphone, are granted without a prompt; checks, when Chromium asks whether
  a folder chosen in an earlier session is still allowed, say yes for
  `fileSystem`, so the vault folder opens at launch without a click. Every other
  check keeps Electron's default answer. Without the check handler (desktop
  builds before it), Chromium forgets folder access when the app closes and the
  page asks for one click, Allow access, at each launch.
- First run: until a vault folder is chosen, the page asks for one before
  showing the workspace (open a folder, create a new vault, a folder used
  before, or Not now until the next launch). See
  [docs/markdown-vault.md](../docs/markdown-vault.md#desktop-app).
- Default app on a computer: the app registers `marginchat://` links
  (`deepLinks.mjs`). On a Mac, Windows or Linux browser, the signed-in web
  workspace offers "Open the app" once a desktop release exists for that
  system; after the app opens once, the browser remembers it and opens the app
  by itself once per browser session, with "Stay in the browser" or "Use the
  browser" a click away. Phones, tablets, Chromebooks, the extension and links
  with a query string (Stripe returns, password resets) never see the offer.
  `marginchat://open?path=/some/page` opens that page in the app; links to
  www.marginchat.com app pages clicked inside the app stay in the app.
- Links to other sites open in the default browser.
- Only one instance runs at a time, so two windows never write the same vault.

## Run it

The everyday loop on a Mac is in [docs/desktop-dev.md](../docs/desktop-dev.md).

```sh
bun install              # root dependencies, for the client build
bun run desktop:install  # Electron and electron-builder (desktop/ is not a workspace)

bun run desktop:dev      # dev server + Electron, hot reload, restarts on main-process changes
bun run desktop:app      # build Margin Chat.app for this computer and open it
bun run desktop:app:install  # same, copied into /Applications
bun run desktop:dmg      # also make a .dmg for this Mac
bun run desktop:start    # build the client, open the app against www.marginchat.com
bun run desktop:dist     # build the client and package a universal macOS .dmg into desktop/release
bun run --cwd desktop dist:win    # Windows installer (.exe)
bun run --cwd desktop dist:linux  # Linux AppImage and .deb
```

`MARGIN_DESKTOP_API_URL` picks the backend for `start` and packaged builds, for
example `MARGIN_DESKTOP_API_URL=http://127.0.0.1:8787 bun run desktop:start`.
The default is `https://www.marginchat.com`, so the bundled client must stay
compatible with whatever production runs.

## Publishing a release

See [docs/desktop-release.md](../docs/desktop-release.md) for the whole flow.
In short: Actions > Desktop release > Run workflow with a bump (patch, minor
or major). It picks the next version number from the earlier releases, builds
the commit www.marginchat.com runs, packages a universal macOS .dmg and .zip
(ad-hoc signed, or Developer ID signed and notarized when the signing secrets
exist), a 64-bit Windows installer and a Linux AppImage and .deb on their own
runners, and saves them as a draft GitHub release `desktop-v<version>`
together with the client's `version.json` and `desktop-update.json` (each
installer's size and SHA-512, written by `scripts/desktop-update-manifest.mjs`).
Actions > Desktop publish then publishes the draft. Web changes need no
desktop release; see Updates below.

marginchat.com/download reads the latest release from
`GET /api/downloads/desktop` and offers the visitor's system. Each button goes
to `/api/downloads/desktop/<mac|windows|linux|linux-deb>`, which saves a row in
`marginchat_desktop_downloads` (IP address, user agent, system, language,
referrer, which button, the signed-in account if any, and Vercel's approximate
country, region, city and coordinates) and then redirects to a signed GitHub
download link. The repository is public, so no token is needed;
`DESKTOP_RELEASES_TOKEN` (read-only Contents access) is only for a private
repository. Without a release the page keeps offering the web app.

## Updates

The desktop app updates itself. Every 15 minutes, and when its window comes
back into focus, it compares its client's `version.json` with the website's.
When the website runs a newer build it downloads that build, using the file
list and SHA-256 checksums in `desktop-bundle.json` (written by
`client/build/desktop-bundle.mjs`), into `client-bundles/<commit>` in the
app's data folder. Files that did not change are copied from the client it
already has. Once every file checks out, the app serves the new client and
tells the page, which reloads at a quiet moment (minimized, or just opened)
after saving edits, or when the person clicks Restart now. A failed or
tampered download leaves the current client in place. The previous client is
kept so an open page can still load its chunks, and a newer installer always
wins over an older download.

So every Production release reaches desktop users without a new installer.

The app itself (Electron, `main.mjs`) updates from the latest Desktop release
(`desktop/shellUpdater.mjs`). Thirty seconds after launch and every four
hours it reads `desktop-update.json` from
`github.com/jmsundin/margin-chat/releases/latest/download/`
(`MARGIN_DESKTOP_UPDATE_FEED` overrides it). When the release's version is
higher, it downloads the file for its system into `app-updates/` in its data
folder and checks its size and SHA-512. The update installs when the person
quits, or when the page restarts into it at a quiet moment or on Restart now
(after saving edits), which reopens the app:

- Windows runs the new installer silently.
- macOS swaps the new .app bundle in place (no Squirrel, so it works
  unsigned) and puts the old one back if the move fails.
- Linux replaces the AppImage.

A .deb install, a Mac app opened straight from the disk image, or an app in a
folder it can't write to can't replace itself; it shows a "download the new
version" prompt once per version instead.

## Native vault folder (testing)

Start the app with `MARGIN_DESKTOP_NATIVE_VAULT=1` and it reads and writes the
vault folder itself instead of through the page's folder access (see
docs/desktop-vault-sync.md). On a Mac:

```sh
MARGIN_DESKTOP_NATIVE_VAULT=1 "/Applications/Margin Chat.app/Contents/MacOS/Margin Chat"
```

Without the variable the app behaves as before.

## Vault folder watching

With the native vault on, the app watches the folder (`vaultWatcher.mjs`,
docs/desktop-vault-sync.md) with `node:fs.watch`: recursive on macOS and
Windows, one watcher per folder on Linux, where Node's recursive mode is a
JavaScript layer that has crashed on unreadable folders. Events only say where
to look. A path is reported to the page once it has been quiet for 0.5 s, held
the same size and time across two checks 0.5 s apart, and opens for reading,
so a half-copied file or a download in progress is never taken in. Other apps'
scratch files (`.DS_Store`, `*.crdownload`, `*.swp`, `~$…`, `.git/`,
`.obsidian/` and so on) and the app's own writes are skipped. While the
watcher runs, the page's own folder check drops to once a minute as a backstop.
chokidar was not used because the app ships without `node_modules` and its
native recursive backend is a brand-new rewrite (v6, October 2026).

## Vault sync in the app

With the native vault on, the app itself keeps the vault folder and the cloud
vault in step (`vaultSync.mjs`, `sync/`, docs/desktop-vault-sync.md), also
with the window in the background and across page reloads. The sync code is
the page's own, bundled for Node by `bun run desktop:engine` into
`vaultSyncEngine.mjs`; `npm start` and `npm run dist` build it first. Its copy
of the vault lives in the app's data folder under `vault-sync/`. Under
`DEV_URL` the page syncs by itself as on the web.

## Finder and Explorer

With the native vault on, the File menu has **Open Vault Folder**
(Cmd/Ctrl+Shift+O) and **Show Document in Finder** (Explorer on Windows,
Cmd/Ctrl+Alt+R), and each document's menu has **Show in Finder**. The page
asks by vault path (`reveal` in `vaultBridge.mjs`); the main process resolves
it inside the vault folder, refusing links and paths outside it, and calls
`shell.showItemInFolder`, or opens the folder when the file isn't there yet.
Files dragged onto the window go through the page's Upload files, so they are
written into the vault folder and synced like any other new document; a file
dropped where the page doesn't take it never navigates the window away.

## Not done yet

- Signing and notarization: the installers are unsigned. macOS blocks the app
  on first open until the person chooses Open Anyway in System Settings >
  Privacy & Security, and Windows SmartScreen asks them to choose More info >
  Run anyway. Signing needs an Apple Developer ID certificate with
  notarization credentials, and a Windows code-signing certificate, passed to
  electron-builder in the Desktop release workflow.
- Copies built before this updater can't update themselves; install a
  release made after it once by hand.
