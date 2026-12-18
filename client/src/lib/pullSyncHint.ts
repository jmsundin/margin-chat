import { useEffect, useState } from "react";

/**
 * The phone sidebar's "Pull down to sync" hint shows until the person has pulled to sync a few times,
 * so it teaches the gesture and then gets out of the way.
 */
const STORAGE_KEY = "margin-chat:pull-sync-count";
const CHANGE_EVENT = "margin-chat:pull-sync-count";
export const PULL_SYNC_HINT_USES = 3;

export function pullSyncCount(storage: Pick<Storage, "getItem"> | null = safeStorage()): number {
  const value = Number(storage?.getItem(STORAGE_KEY) ?? 0);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

export function shouldShowPullSyncHint(count: number): boolean {
  return count < PULL_SYNC_HINT_USES;
}

/** A pull to sync that was released past the line and started a sync. */
export function recordPullSync(): void {
  const storage = safeStorage();
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, String(pullSyncCount(storage) + 1));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function usePullSyncHint(): boolean {
  const [show, setShow] = useState(() => shouldShowPullSyncHint(pullSyncCount()));
  useEffect(() => {
    const update = () => setShow(shouldShowPullSyncHint(pullSyncCount()));
    window.addEventListener(CHANGE_EVENT, update);
    return () => window.removeEventListener(CHANGE_EVENT, update);
  }, []);
  return show;
}

function safeStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}
