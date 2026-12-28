import type { MapExploration } from "./mapExploration";
import { childrenIndex, explorerStorageKey } from "./topicExplorer";

/**
 * The sidebar's Explore tab: the topics of the Explore map as a list, one tree per starting topic.
 * Explore's map lives beside the vault (on this device, and on the account for walks), so this
 * only reads it and never touches a document.
 */

export interface ExploreSidebarRow {
  id: string;
  label: string;
  /** Wikipedia's one line about the topic, when there is one. */
  detail: string;
  /** Steps from the starting topic: 0 for the starting topic itself. */
  depth: number;
  rootId: string;
}

export interface ExploreSidebarTree {
  rootId: string;
  label: string;
  /** The starting topic first, then everything under it, each branch before the next. */
  rows: ExploreSidebarRow[];
}

/** Every topic on an Explore map, grouped under its starting topic. The newest starting topic comes first. */
export function exploreSidebarTrees(state: MapExploration): ExploreSidebarTree[] {
  const { roots, childrenOf } = childrenIndex(state);
  const seen = new Set<string>();
  const trees: ExploreSidebarTree[] = [];
  for (const rootId of roots) {
    const rows: ExploreSidebarRow[] = [];
    // A stack, not recursion, so a long chain of topics can't run out of room.
    const waiting: Array<{ id: string; depth: number }> = [{ id: rootId, depth: 0 }];
    while (waiting.length) {
      const { id, depth } = waiting.pop()!;
      const item = state.items[id];
      if (!item || seen.has(id)) continue;
      seen.add(id);
      rows.push({ id, label: item.label || "Untitled", detail: item.detail ?? "", depth, rootId });
      const children = childrenOf(id);
      for (let at = children.length - 1; at >= 0; at -= 1) waiting.push({ id: children[at], depth: depth + 1 });
    }
    if (rows.length) trees.push({ rootId, label: rows[0].label, rows });
  }
  return trees.reverse();
}

export const exploreSidebarCount = (trees: readonly ExploreSidebarTree[]) => trees.reduce((count, tree) => count + tree.rows.length, 0);

/** Topics whose name holds every word typed, in list order. Nothing typed finds nothing. */
export function searchExploreSidebar(trees: readonly ExploreSidebarTree[], query: string): ExploreSidebarRow[] {
  const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
  if (!words.length) return [];
  return trees.flatMap((tree) => tree.rows.filter((row) => { const label = row.label.toLowerCase(); return words.every((word) => label.includes(word)); }));
}

/** "1 topic", "12 topics". */
export const topicCount = (count: number) => `${count} ${count === 1 ? "topic" : "topics"}`;

/** Starting topics on this device's Explore map that belong to a saved walk on the account, to that walk's id. */
export type SavedWalkRoots = Record<string, { id: string }>;

/**
 * Which starting topics Explore last saved as walks, as Explore itself remembers it on this
 * device (TopicExplorer keeps it under the same key). Read when Explore is closed.
 */
export function readSavedWalkRoots(storage: Pick<Storage, "getItem"> | undefined, workspaceKey: string): SavedWalkRoots {
  try {
    const value: unknown = JSON.parse(storage?.getItem(`${explorerStorageKey(workspaceKey)}:walks`) ?? "null");
    if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
    const roots: SavedWalkRoots = {};
    for (const [rootId, saved] of Object.entries(value)) {
      if (saved && typeof saved === "object" && typeof (saved as { id: unknown }).id === "string") roots[rootId] = { id: (saved as { id: string }).id };
    }
    return roots;
  } catch { return {}; }
}

/**
 * Which trees start unfolded: all of them while the list is short, otherwise only the one holding
 * the chosen topic (or the newest), so a big map opens as a list of starting topics.
 */
export function openTreeIds(trees: readonly ExploreSidebarTree[], selectedId: string | null | undefined, limit = 40): Set<string> {
  if (exploreSidebarCount(trees) <= limit) return new Set(trees.map((tree) => tree.rootId));
  const chosen = selectedId ? trees.find((tree) => tree.rows.some((row) => row.id === selectedId)) : undefined;
  const open = chosen ?? trees[0];
  return new Set(open ? [open.rootId] : []);
}

/** A row as the list draws it: whether topics sit under it, so it can fold. */
export interface ExploreSidebarShownRow extends ExploreSidebarRow { branches: boolean }

/** Rows that have topics under them, in list order. */
export function branchRowIds(rows: readonly ExploreSidebarRow[]): string[] {
  return rows.filter((row, at) => (rows[at + 1]?.depth ?? -1) > row.depth).map((row) => row.id);
}

/**
 * The rows that show when the topics under each folded row are hidden. Rows come as
 * `exploreSidebarTrees` lists them: each one is followed by everything under it.
 */
export function shownSidebarRows(rows: readonly ExploreSidebarRow[], folded: Readonly<Record<string, boolean>>): ExploreSidebarShownRow[] {
  const shown: ExploreSidebarShownRow[] = [];
  let hiddenBelow = Infinity;
  rows.forEach((row, at) => {
    if (row.depth > hiddenBelow) return;
    hiddenBelow = Infinity;
    const branches = (rows[at + 1]?.depth ?? -1) > row.depth;
    shown.push({ ...row, branches });
    if (branches && folded[row.id]) hiddenBelow = row.depth;
  });
  return shown;
}

/** The rows above `id` in its tree, nearest first, so a chosen topic can be unfolded into view. */
export function sidebarAncestorIds(rows: readonly ExploreSidebarRow[], id: string): string[] {
  const at = rows.findIndex((row) => row.id === id);
  if (at < 0) return [];
  const above: string[] = [];
  let depth = rows[at].depth;
  for (let index = at - 1; index >= 0 && depth > 0; index -= 1) {
    if (rows[index].depth < depth) { above.push(rows[index].id); depth = rows[index].depth; }
  }
  return above;
}
