// Which way the app runs: "local" (everything on this computer, no account; docs/desktop-local-mode.md)
// or "account" (signed in to marginchat.com). New installs start local. Signing in from Settings, or
// "Use without an account" on the sign-in page, switches it and restarts the app.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

export const APP_MODES = ["local", "account"];
/** Pages ask for a switch by opening one of these; only the app's own pages can reach them. */
export const MODE_PATHS = { "/__margin/use-account": "account", "/__margin/use-local": "local" };
/** Lets a page check that this app can switch modes (an older app answers with the page instead). */
export const CAPABILITIES_PATH = "/__margin/capabilities";

/**
 * The mode the person chose, else local. The app never asks anyone to sign in on its own, like Obsidian:
 * it opens on a vault folder, and signing in (for Cloud sync or hosted AI) is something the person picks
 * from Settings. So only a mode saved by that choice (`chosen: true`) is kept. Earlier versions saved
 * "account" by themselves for any install that had a cookie jar, without asking; those open local now,
 * and the account's data is still there for when the person signs in again.
 * `override` is MARGIN_DESKTOP_LOCAL ("1" local, "0" account) for development.
 */
export function readAppMode({ userDataDir, override = null }) {
  if (override === "1") return "local";
  if (override === "0") return "account";
  const file = path.join(userDataDir, "app-mode.json");
  let saved = null;
  try { saved = JSON.parse(readFileSync(file, "utf8")); } catch { saved = null; }
  if (saved?.chosen === true && APP_MODES.includes(saved.mode)) return saved.mode;
  return "local";
}

/** Saves the person's choice (signing in from Settings, or "Use without an account"). */
export function saveAppMode({ userDataDir, mode }) {
  if (!APP_MODES.includes(mode)) throw new Error(`Unknown app mode: ${mode}`);
  mkdirSync(userDataDir, { recursive: true });
  const file = path.join(userDataDir, "app-mode.json");
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify({ mode, chosen: true })}\n`);
  renameSync(temporary, file);
}
