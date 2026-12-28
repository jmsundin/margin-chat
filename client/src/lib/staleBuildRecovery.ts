import { flushForAppUpdate, hasAppUpdateGuards } from "./appUpdateSafety";

/**
 * A page running an older build asks for a code or style file that the site no longer has: each deploy
 * replaces the last one's files, and an iPhone home screen app can keep running a week-old build
 * whose offline copy is missing a file. Then the app can't draw and shows
 * "Unable to preload CSS for /assets/…" or "Importing a module script failed".
 *
 * This loads the latest version instead: it saves edits, drops the old offline copy and reloads once.
 * If the same thing happens again straight after that reload, the error is shown as before, so
 * a real outage never turns into a reload loop.
 */
const STORAGE_KEY = "marginchat:stale-build-reload";
const SHELL_CACHE_PREFIX = "marginchat-app-shell-";
/** A second failure this soon after reloading is not a stale build. */
const RETRY_GAP_MS = 60_000;

const STALE_BUILD_MESSAGES = [
  /unable to preload css/i,
  /failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /importing a module script failed/i,
  /'text\/html' is not a valid javascript mime type/i,
];

export function isStaleBuildError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return STALE_BUILD_MESSAGES.some((pattern) => pattern.test(message));
}

let recovering = false;
export const isRecoveringFromStaleBuild = () => recovering;

function readLastReload(storage: Pick<Storage, "getItem"> | null): number {
  try { return Number(storage?.getItem(STORAGE_KEY)) || 0; } catch { return 0; }
}

function sessionStore(): Storage | null {
  try { return window.sessionStorage; } catch { return null; }
}

/** Whether a reload may fix this: online, and not already tried within the last minute. */
export function canRecoverFromStaleBuild(now = Date.now(), storage: Pick<Storage, "getItem"> | null = sessionStore(),
  online = typeof navigator === "undefined" || navigator.onLine !== false): boolean {
  if (!online) return false;
  const last = readLastReload(storage);
  return !last || now - last > RETRY_GAP_MS || now < last;
}

async function dropOfflineCopy() {
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations().catch(() => []);
    await Promise.all(registrations.map((registration) => registration.unregister().catch(() => false)));
  }
  if (typeof caches !== "undefined") {
    const names = await caches.keys().catch(() => [] as string[]);
    await Promise.all(names.filter((name) => name.startsWith(SHELL_CACHE_PREFIX)).map((name) => caches.delete(name).catch(() => false)));
  }
}

const within = <T,>(promise: Promise<T>, ms: number) => Promise.race([promise, new Promise<void>((resolve) => setTimeout(resolve, ms))]);

/**
 * Starts loading the latest version. Returns false when it won't (offline, or it just tried),
 * so the caller shows the error instead. force: someone pressed Reload, so try again regardless.
 */
export function recoverFromStaleBuild({ force = false } = {}): boolean {
  if (recovering) return true;
  if (!force && !canRecoverFromStaleBuild()) return false;
  recovering = true;
  try { sessionStore()?.setItem(STORAGE_KEY, String(Date.now())); } catch { /* Private mode: still reload once. */ }
  void (async () => {
    // Typing is saved as it happens; this catches the last few keystrokes. Nothing here may hang the reload.
    if (hasAppUpdateGuards()) await within(flushForAppUpdate().catch(() => undefined), 4000);
    // The old offline worker would serve the same old page again. The next page installs a fresh one.
    await within(dropOfflineCopy().catch(() => undefined), 4000);
    window.location.reload();
  })();
  return true;
}

/** Vite reports a code or style file that failed to load with this event, before the import fails. */
export function installStaleBuildRecovery() {
  window.addEventListener("vite:preloadError", (event) => {
    const error = (event as Event & { payload?: unknown }).payload;
    if (isStaleBuildError(error)) recoverFromStaleBuild();
  });
  window.addEventListener("unhandledrejection", (event) => {
    if (isStaleBuildError(event.reason)) recoverFromStaleBuild();
  });
}
