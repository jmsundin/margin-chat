import type { LibrarySection } from "./exploreLibrary";
import type { WeightedPair } from "./graphCommunities";
import type { MapExploration } from "./mapExploration";
import type { DocumentSimilarity } from "./similarityBlocks";

/**
 * A walk as a landscape (thread "Build the AI Wikipedia walk in the map"): the topics on the
 * explore map grouped by how they link to each other, in levels, so clusters sit inside bigger
 * clusters. The result is a library of sections like the one the vault's Map builds, so the same
 * Tiles, Clusters and 3D layouts draw it.
 *
 * Groups come from the links alone: a parent line counts double, a mention between two articles
 * once. Each group is named after its most linked topic. Nothing here reads or writes the vault.
 */

/** Finds communities in a weighted graph, such as `findCommunities` (Louvain over graphology). */
export type CommunityFinder = (ids: Iterable<string>, pairs: Iterable<WeightedPair>, options?: { resolution?: number; seed?: number }) => string[][];

export const WALK_LIBRARY_ROOT_ID = "walk-library";
/** Broad groups first, then finer ones inside them. */
const RESOLUTIONS = [0.6, 1.4, 2.4];
/** A group this small is a shelf of topics, not split further. */
const SHELF_MAX = 12;
/** Smaller groups than this are gathered on one shelf instead of each getting a section. */
const MIN_SECTION = 3;
const PARENT_WEIGHT = 2;
const LINK_WEIGHT = 1;
/** One colour per top group; groups inside keep their parent's colour, as on the Map. */
export const WALK_COLORS = ["#4fbf9f", "#6f88ff", "#e9945f", "#c87de8", "#d7aa3f", "#5fa9d8", "#e0708a", "#7fb85a"] as const;

const topicIds = (state: MapExploration) => Object.values(state.items).filter((item) => item.source.kind === "topic").map((item) => item.id);

/** Every line between two topics on the map: parent lines, then the mentions walks found. */
export function walkPairs(state: MapExploration, links: ReadonlyArray<readonly [string, string]>): WeightedPair[] {
  const pairs: WeightedPair[] = [];
  for (const item of Object.values(state.items)) {
    if (item.parent?.kind === "item" && state.items[item.parent.id]) pairs.push({ a: item.parent.id, b: item.id, weight: PARENT_WEIGHT });
  }
  for (const [a, b] of links) if (a !== b && state.items[a] && state.items[b]) pairs.push({ a, b, weight: LINK_WEIGHT });
  return pairs;
}

/** The same lines, as the layouts draw them between topics or the sections standing in for them. */
export function walkLines(state: MapExploration, links: ReadonlyArray<readonly [string, string]>): Array<{ sourceId: string; targetId: string }> {
  return walkPairs(state, links).map(({ a, b }) => ({ sourceId: a, targetId: b }));
}

/**
 * How near two topics are, for placing them in 3D: a topic and the one it branched from are
 * nearest, then two topics one mentions, then two branches of the same topic.
 */
export function walkSimilarity(state: MapExploration, links: ReadonlyArray<readonly [string, string]>): DocumentSimilarity {
  const parentOf = new Map<string, string>();
  for (const item of Object.values(state.items)) if (item.parent?.kind === "item") parentOf.set(item.id, item.parent.id);
  const linked = new Set<string>();
  for (const [a, b] of links) { linked.add(`${a}\u0000${b}`); linked.add(`${b}\u0000${a}`); }
  return (a, b) => {
    if (a === b) return 1;
    if (parentOf.get(a) === b || parentOf.get(b) === a) return 0.9;
    if (linked.has(`${a}\u0000${b}`)) return 0.7;
    const parent = parentOf.get(a);
    return parent !== undefined && parent === parentOf.get(b) ? 0.5 : 0.1;
  };
}

/**
 * The explore map as sections inside sections. With fewer topics than a shelf holds, or when the
 * links form no groups, it is one shelf.
 */
export function buildWalkLibrary(state: MapExploration, links: ReadonlyArray<readonly [string, string]>, findCommunities: CommunityFinder): LibrarySection {
  const ids = topicIds(state);
  const pairs = walkPairs(state, links);
  const labelOf = (id: string) => state.items[id]?.label ?? "Untitled";
  // How far each topic is from its starting topic, to break ties toward the middle of the walk.
  const depths = new Map<string, number>();
  const depthOf = (id: string): number => {
    const known = depths.get(id);
    if (known !== undefined) return known;
    depths.set(id, 0); // Guards against a loop of parents.
    const parent = state.items[id]?.parent;
    const depth = parent?.kind === "item" && state.items[parent.id] ? depthOf(parent.id) + 1 : 0;
    depths.set(id, depth);
    return depth;
  };
  /** Each member's weight of lines to other members, most linked first. */
  const ranked = (members: string[]) => {
    const inside = new Set(members);
    const weight = new Map(members.map((id) => [id, 0]));
    for (const { a, b, weight: w } of pairs) {
      if (!inside.has(a) || !inside.has(b)) continue;
      weight.set(a, weight.get(a)! + w); weight.set(b, weight.get(b)! + w);
    }
    return [...members].sort((x, y) => weight.get(y)! - weight.get(x)! || depthOf(x) - depthOf(y) || labelOf(x).localeCompare(labelOf(y)) || (x < y ? -1 : 1));
  };
  const listed = (labels: string[]) => labels.length < 2 ? labels.join("") : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;

  /** Splits members into groups at the first level of detail that gives at least two. */
  const split = (members: string[], level: number): { groups: string[][]; rest: string[]; level: number } | null => {
    const inside = new Set(members);
    const within = pairs.filter(({ a, b }) => inside.has(a) && inside.has(b));
    for (let at = level; at < RESOLUTIONS.length; at += 1) {
      const found = findCommunities(members, within, { resolution: RESOLUTIONS[at] });
      const groups = found.filter((group) => group.length >= MIN_SECTION);
      const rest = found.filter((group) => group.length < MIN_SECTION).flat();
      if (groups.length >= 2 || (groups.length === 1 && rest.length >= MIN_SECTION)) return { groups, rest, level: at };
    }
    return null;
  };

  const make = (id: string, label: string, color: string, sections: LibrarySection[], noteIds: string[], summary?: string): LibrarySection => ({
    id, label, color, sections, noteIds: sections.length ? [] : noteIds, allIds: sections.length ? sections.flatMap((child) => child.allIds) : noteIds,
    ...(summary ? { summary } : {}),
  });
  const bySize = (sections: LibrarySection[]) => [...sections].sort((x, y) => y.allIds.length - x.allIds.length || x.label.localeCompare(y.label));

  const inner = (members: string[], level: number, color: string, hub: string, idBase: string): LibrarySection[] => {
    if (members.length <= SHELF_MAX) return [];
    const parts = split(members, level);
    if (!parts) return [];
    const sections = bySize(parts.groups.map((group) => groupSection(group, parts.level + 1, color, hub)));
    if (parts.rest.length) sections.push(make(`${idBase}:more`, "More topics", color, [], ranked(parts.rest)));
    return sections;
  };
  /** One group: named after its most linked topic, holding finer groups when it is big enough. */
  function groupSection(members: string[], level: number, color: string, parentHub: string | null): LibrarySection {
    const order = ranked(members);
    const hub = order[0];
    const id = `walk:${level}:${hub}`;
    const label = hub === parentHub ? `Around ${labelOf(hub)}` : labelOf(hub);
    const others = order.slice(1, 4).map(labelOf);
    return make(id, label, color, inner(members, level, color, hub, id), order, others.length ? `With ${listed(others)}` : undefined);
  }

  const top = ids.length > SHELF_MAX ? split(ids, 0) : null;
  if (!top) return make(WALK_LIBRARY_ROOT_ID, "All topics", "var(--muted)", [], ranked(ids));
  // Colours go to the biggest groups first, so they stay the same as a walk grows a little.
  const groups = [...top.groups].sort((x, y) => y.length - x.length || (x[0] < y[0] ? -1 : 1));
  const sections = bySize(groups.map((group, index) => groupSection(group, top.level + 1, WALK_COLORS[index % WALK_COLORS.length], null)));
  if (top.rest.length) sections.push(make(`${WALK_LIBRARY_ROOT_ID}:more`, "More topics", "var(--muted)", [], ranked(top.rest)));
  return make(WALK_LIBRARY_ROOT_ID, "All topics", "var(--muted)", sections, []);
}
