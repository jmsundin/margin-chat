import { apiFetch } from "./apiTransport";
import { loadOpenedDocuments } from "./vaultWorkingSet";

/**
 * When the person last opened or worked in each document, the same on every device
 * (thread "Match history across all devices"). The sidebar's Recently viewed list, the
 * search box's recent documents and the path row's latest child all read this.
 *
 * It lives in localStorage so it reads at once and works offline, and is copied to the
 * account and back:
 * - Opening a document (or working in it) moves its time forward here and sends it a
 *   moment later. Times only move forward, here and on the account, so two devices that
 *   send at once both keep the later time.
 * - On sign-in, and again whenever the window comes back, the account's history is read
 *   and merged in, so what was opened on the phone leads the list on the computer.
 * - Without an account (the trial page) or without a server that keeps history, it is
 *   this device's own history. The desktop app without an account keeps it in its own
 *   local server, so it is that computer's history.
 *
 * This is separate from `vaultWorkingSet`'s record of what is kept on this device: that
 * one also counts documents that only arrived here, which says nothing about what the
 * person looked at.
 */

const historyKey = (userId: string) => `margin-chat:document-history:${userId}`;
/** The newest this many are kept, like the account (server/documentHistory). */
export const DOCUMENT_HISTORY_KEEP = 1000;
/** The account takes at most this many in one send. */
const SEND_LIMIT = 500;
const SEND_DELAY_MS = 1500;
/** Look at the account again when the window comes back, at most this often. */
const REFRESH_EVERY_MS = 15_000;
export const DOCUMENT_HISTORY_EVENT = "margin-chat:document-history";

type History = Map<string, number>;

function readStored(userId: string): History {
  try {
    const stored = JSON.parse(localStorage.getItem(historyKey(userId)) ?? "null");
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) return new Map();
    return new Map(Object.entries(stored).filter((entry): entry is [string, number] =>
      typeof entry[1] === "number" && Number.isFinite(entry[1])));
  } catch {
    return new Map();
  }
}

function hasStored(userId: string) {
  try { return localStorage.getItem(historyKey(userId)) !== null; } catch { return false; }
}

function trim(history: History): History {
  if (history.size <= DOCUMENT_HISTORY_KEEP) return history;
  return new Map([...history].sort((a, b) => b[1] - a[1]).slice(0, DOCUMENT_HISTORY_KEEP));
}

function writeStored(userId: string, history: History) {
  try { localStorage.setItem(historyKey(userId), JSON.stringify(Object.fromEntries(trim(history)))); }
  catch { /* Private windows: the history lasts for this page only. */ }
}

/** `fromAccount`: the change came from another device, not from opening something here. */
function announce(userId: string, fromAccount: boolean) {
  try { window.dispatchEvent(new CustomEvent(DOCUMENT_HISTORY_EVENT, { detail: { userId, fromAccount } })); }
  catch { /* No window (tests, workers). */ }
}

/**
 * This device's history from before it was kept on the account, so the order people
 * are used to stays. Read once per account on this device.
 */
function seedFromThisDevice(userId: string): History {
  const opened = loadOpenedDocuments(userId);
  return new Map([...opened].sort((a, b) => b[1] - a[1]).slice(0, SEND_LIMIT));
}

/** When each document was last opened or worked in, on any device of this account, by id. */
export function loadDocumentHistory(userId: string): History {
  if (!hasStored(userId)) {
    const seeded = seedFromThisDevice(userId);
    writeStored(userId, seeded);
    if (sync?.userId === userId) seeded.forEach((_, id) => sync!.pending.add(id));
    return seeded;
  }
  return readStored(userId);
}

interface SyncState {
  /** Whose history on this device (the storage namespace). */
  userId: string;
  /** The signed-in account, which the server checks before keeping anything. */
  accountId: string;
  pending: Set<string>;
  timer: ReturnType<typeof setTimeout> | null;
  lastRead: number;
  reading: boolean;
  stopped: boolean;
}
let sync: SyncState | null = null;

/** Records that these documents were opened or worked in just now, here and on the account. */
export function recordDocumentHistory(userId: string, ids: Iterable<string>, now = Date.now()) {
  const history = loadDocumentHistory(userId);
  let changed = false;
  for (const id of ids) {
    if (!id) continue;
    if ((history.get(id) ?? 0) >= now) continue;
    history.set(id, now);
    changed = true;
    if (sync?.userId === userId) sync.pending.add(id);
  }
  if (!changed) return;
  writeStored(userId, history);
  announce(userId, false);
  scheduleSend();
}

/** Takes the account's times where they are later; true when anything here changed. */
function mergeFromAccount(userId: string, viewed: Record<string, unknown>) {
  const history = loadDocumentHistory(userId);
  const account = new Map(Object.entries(viewed).filter((entry): entry is [string, number] =>
    typeof entry[1] === "number" && Number.isFinite(entry[1])));
  let changed = false;
  for (const [id, at] of account) if (at > (history.get(id) ?? 0)) { history.set(id, at); changed = true; }
  if (changed) { writeStored(userId, history); announce(userId, true); }
  const state = sync?.userId === userId ? sync : null;
  if (!state) return changed;
  // A full list from the account ends at its oldest; anything older would fall off it again.
  const oldest = account.size >= DOCUMENT_HISTORY_KEEP ? Math.min(...account.values()) : -Infinity;
  state.pending.clear();
  for (const [id, at] of trim(history)) if (at > (account.get(id) ?? 0) && at > oldest) state.pending.add(id);
  return changed;
}

function scheduleSend() {
  if (!sync || sync.stopped || sync.timer || !sync.pending.size) return;
  const state = sync;
  state.timer = setTimeout(() => { state.timer = null; void send(state); }, SEND_DELAY_MS);
}

async function send(state: SyncState) {
  if (state.stopped || !state.pending.size) return;
  const history = loadDocumentHistory(state.userId);
  const ids = [...state.pending].filter((id) => history.has(id))
    .sort((a, b) => history.get(b)! - history.get(a)!).slice(0, SEND_LIMIT);
  state.pending.clear();
  const viewed = Object.fromEntries(ids.map((id) => [id, history.get(id)!]));
  try {
    const response = await apiFetch("/api/document-history", {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { "Content-Type": "application/json", "X-Margin-Vault-User": state.accountId },
      body: JSON.stringify({ viewed }),
    });
    if (!response.ok) throw new Error(String(response.status));
    const result = await response.json() as { viewed?: Record<string, unknown> };
    if (!state.stopped && sync === state && result.viewed) {
      state.lastRead = Date.now();
      mergeFromAccount(state.userId, result.viewed);
      // Opened while this was on its way.
      scheduleSend();
    }
  } catch {
    // Offline or refused: try again with the next record or the next read.
    if (!state.stopped) ids.forEach((id) => state.pending.add(id));
  }
}

async function read(state: SyncState) {
  if (state.reading) return;
  state.reading = true;
  state.lastRead = Date.now();
  try {
    const response = await apiFetch("/api/document-history", {
      credentials: "same-origin", cache: "no-store", headers: { "X-Margin-Vault-User": state.accountId },
    });
    if (!response.ok) throw new Error(String(response.status));
    const viewed = ((await response.json()) as { viewed?: Record<string, unknown> }).viewed ?? {};
    if (state.stopped || sync !== state) return;
    mergeFromAccount(state.userId, viewed);
    scheduleSend();
  } catch {
    // Offline, or a server without history: this device's history stands.
  } finally {
    state.reading = false;
  }
}

/**
 * Starts copying document history to and from this account. `userId` names this
 * device's copy (the storage namespace); `accountId` is the signed-in account.
 * Returns a stop function.
 */
export function startDocumentHistorySync(userId: string, accountId = userId): () => void {
  stopDocumentHistorySync();
  const state: SyncState = { userId, accountId, pending: new Set(), timer: null, lastRead: 0, reading: false, stopped: false };
  sync = state;
  // A device's first history (from before it was synced) is sent with the first read.
  loadDocumentHistory(userId);
  void read(state);
  const refresh = () => {
    if (document.visibilityState === "visible" && Date.now() - state.lastRead > REFRESH_EVERY_MS) void read(state);
  };
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", refresh);
  return () => {
    window.removeEventListener("focus", refresh);
    document.removeEventListener("visibilitychange", refresh);
    if (sync === state) {
      // Send what's waiting before letting go, so the last document opened isn't lost.
      if (state.timer) { clearTimeout(state.timer); state.timer = null; void send(state); }
      state.stopped = true;
      sync = null;
    }
  };
}

function stopDocumentHistorySync() {
  if (!sync) return;
  if (sync.timer) clearTimeout(sync.timer);
  sync.stopped = true;
  sync = null;
}

/**
 * Calls `listener` when this account's history arrives from another device (or another
 * tab). With `alsoHere`, also when something is opened on this page.
 */
export function onDocumentHistoryChange(userId: string, listener: () => void, { alsoHere = false } = {}): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") return () => {};
  const handle = (event: Event) => {
    const detail = (event as CustomEvent).detail;
    if (detail?.userId === userId && (alsoHere || detail.fromAccount)) listener();
  };
  const storage = (event: StorageEvent) => { if (event.key === null || event.key === historyKey(userId)) listener(); };
  window.addEventListener(DOCUMENT_HISTORY_EVENT, handle);
  window.addEventListener("storage", storage);
  return () => {
    window.removeEventListener(DOCUMENT_HISTORY_EVENT, handle);
    window.removeEventListener("storage", storage);
  };
}
