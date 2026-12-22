import type { VaultSyncItem } from "./vaultSync";

/** A file the sync indicator names, with the title people know it by. */
export interface SyncActivityRow {
  path: string;
  title: string;
  direction: VaultSyncItem["direction"];
  state: VaultSyncItem["state"];
  removed?: boolean;
}

/** What the sync indicator says about the files in a sync: a line naming them, and how many are done. */
export interface SyncActivitySummary {
  label: string;
  done: number;
  total: number;
  rows: SyncActivityRow[];
  finished: boolean;
}

/** The name a file is shown by when nothing better is known: its file name without the folder or `.md`. */
export function syncFileTitle(path: string) {
  const name = path.split("/").pop() ?? path;
  return name.replace(/\.md$/iu, "") || name;
}

const ORDER: Record<VaultSyncItem["state"], number> = { syncing: 0, waiting: 1, failed: 2, done: 3 };

/**
 * Names the documents a sync is moving: the one on its way now (or the only one), and how many others, so the
 * indicator says what is happening rather than only that something is. Rows come in the order they matter:
 * moving now, then waiting, then any that didn't upload, then done.
 */
export function summarizeSyncActivity(items: readonly VaultSyncItem[], running: boolean,
  titleOf: (path: string) => string | undefined = () => undefined): SyncActivitySummary | null {
  if (!items.length) return null;
  const rows = items.map((item, index) => ({ row: { ...item, title: titleOf(item.path) || syncFileTitle(item.path) }, index }))
    .sort((a, b) => ORDER[a.row.state] - ORDER[b.row.state] || a.index - b.index)
    .map(({ row }) => row);
  const done = rows.filter((row) => row.state === "done").length;
  const failed = rows.filter((row) => row.state === "failed").length;
  const total = rows.length;
  const documents = (count: number) => `${count.toLocaleString("en-US")} ${count === 1 ? "document" : "documents"}`;
  if (!running) {
    const synced = done ? `Synced ${documents(done)}` : "";
    const notSynced = failed ? `${documents(failed)} didn't upload` : "";
    const waiting = total - done - failed;
    const left = waiting ? `${documents(waiting)} waiting` : "";
    const label = [synced, notSynced, left].filter(Boolean).join(" · ") || "Synced";
    return { label, done, total, rows, finished: true };
  }
  const lead = rows[0];
  // Others still to go; the count beside the line says how many are already done.
  const others = rows.filter((row) => row !== lead && row.state !== "done" && row.state !== "failed").length;
  const verb = lead.state !== "syncing" ? "Syncing"
    : lead.removed ? "Removing" : lead.direction === "down" ? "Downloading" : "Uploading";
  const label = others > 0 ? `${verb} “${lead.title}” and ${others.toLocaleString("en-US")} more…` : `${verb} “${lead.title}”…`;
  return { label, done, total, rows, finished: false };
}
