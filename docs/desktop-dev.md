# Working on the desktop app on a Mac

Two loops: a fast one for everyday changes, and a local build for checking the
real installed app. Neither needs an Apple Developer account.

## One-time setup

```sh
bun install
bun run desktop:install   # Electron and electron-builder (desktop/ has its own lockfile)
```

## Fast loop: the app on the dev server

```sh
bun run desktop:dev
```

This starts `bun run dev` (API on :8787, Vite on :5173), builds the app's own
server and vault sync (`bun run desktop:engine`), and opens the Electron app. If
`bun run dev` is already running, it is reused.

The app runs as a built one does: it opens with no account, on the vault folder
picker, with its own server and the native vault folder. Only the page's files
come from Vite (the window stays on `margin://app`), so hot reload still works.
Settings → Sign in switches to the dev API's accounts, as in the real app; the
script restarts Electron for the switch.

- Page code (`client/`) hot-reloads in the app, as in the browser.
- Main-process files (`desktop/*.mjs`, `preload.cjs`, `desktop/sync/`) load
  only at launch, so the script restarts Electron when one of them changes.
  A change in `server/` rebuilds the app's own server first.
- `--local` or `--account` picks the mode for this run, whatever was chosen in
  the app.
- `bun run desktop:dev --client-only` starts only Vite, for working against the
  production backend with `BACKEND_URL` when signed in (see
  [local-frontend.md](local-frontend.md)).
- Other arguments go to Electron, for example `--inspect=9229` to attach a
  debugger to the main process. View → Toggle Developer Tools (Cmd+Opt+I) opens
  the page's DevTools.
- Quit the app or press Ctrl+C to stop everything.

The dev app keeps its own data folder (`~/Library/Application Support/Margin
Chat Dev`), so it runs beside an installed Margin Chat and never touches its
vault choice, sign-in or local database.

What dev mode does not cover: client self-updates and the app updater only run
in a built app. Use the local build below for those.

## Real-install check: a local build

```sh
bun run desktop:app           # build Margin Chat.app for this Mac and open it (~2-4 min)
bun run desktop:app:install   # same, but copy it into /Applications first (replaces the installed app)
bun run desktop:dmg           # also make a .dmg, to try the drag-to-Applications install
```

These build the client, the vault sync engine and the local server, then
package only this Mac's architecture (not the universal binary the release
makes), into `desktop/release/mac-arm64/Margin Chat.app` (`mac/` on Intel) and
`desktop/release/Margin-Chat-<version>-mac-arm64.dmg`. Add `--skip-client` to
the script (`bun scripts/desktop-local-build.mjs --open --skip-client`) to reuse
the last client build when only `desktop/` changed.

The built app is the real thing: it uses the same data folder as an installed
Margin Chat (so the script quits a running copy before opening it), starts in
local mode on a new install, and checks for updates like a release.

### Signing and Gatekeeper

Builds are ad-hoc signed (`-c.mac.identity=-`), the same as the Desktop release
workflow. That is enough for Apple silicon to run the app, and a build made on
your own Mac has no quarantine flag, so it opens without a warning.

An app downloaded from a GitHub release (or AirDropped) does carry the flag,
and macOS refuses to open it until you either choose System Settings → Privacy
& Security → Open Anyway, or clear the flag:

```sh
xattr -dr com.apple.quarantine "/Applications/Margin Chat.app"
```

Removing the warning for everyone needs a Developer ID certificate and
notarization (see [desktop-release.md](desktop-release.md)).

## Testing an update

The installed app replaces itself from the latest published Desktop release, so
a local build with the same version number is never "updated" over. To try a
local build in `/Applications`, use `desktop:app:install`; to go back to the
release, download it from marginchat.com/download again.
