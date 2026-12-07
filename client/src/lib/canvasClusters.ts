/**
 * Canvas below Topics: inside a topic box, documents gather into clusters instead of a grid.
 *
 *   - Each cluster has a parent in the middle and its children on a ring around it, their own
 *     children further out on the same side, so a family reads at a glance.
 *   - A family's parent is its main document. Documents alike in meaning (no family) form a
 *     cluster around the one most like the rest; a member much more like another member than the
 *     parent hangs off that member instead, so big clusters hold small ones.
 *   - Clusters are packed with clear ground between them, so they read as separate places.
 *
 * Everything is measured in grid cells (one card plus its gap), so the same layout works whether
 * a document is drawn as a dot with a title or as a preview card.
 */
import { similarityBlocks, type DocumentSimilarity } from "./similarityBlocks";
import type { Conversation } from "../types";

export interface CanvasCluster {
  kind: "family" | "alike" | "loose";
  /** The document in the middle; none for the loose cluster of documents alike to nothing else. */
  hubId?: string;
  /** Parent of each document in the cluster, for the curves from parent to child. */
  parentOf: Map<string, string>;
  /** Hub first, then outward. */
  ids: string[];
}

export interface ClusterBoxLayout {
  /** Where each document's cell starts, in cells from the box content's top left. */
  cells: Map<string, { column: number; row: number }>;
  columns: number;
  rows: number;
  /** Each cluster's frame in cells, hub first in `ids`. */
  clusters: Array<CanvasCluster & { column: number; row: number; columns: number; rows: number }>;
}

/** Cells between the ring of a parent and the ring of its children. */
const RING_STEP = 1.15;
/** Smallest distance, in cells, between two documents of one cluster before they push apart. */
const SPACING = 1.08;
/** Cells of empty ground between clusters. */
const CLUSTER_GAP = 0.9;
/** A member joins another member rather than the parent when it is this much more like it. */
const SUB_MARGIN = 0.05;
const MAX_SUB_CHILDREN = 3;

/** The member most like the others: the cluster's parent. Ties go to the first id, so it is stable. */
export function clusterHub(ids: string[], similarity: DocumentSimilarity) {
  let best = ids[0], bestScore = -Infinity;
  for (const id of ids) {
    let score = 0;
    for (const other of ids) if (other !== id) score += Math.max(0, Math.min(1, similarity(id, other) || 0));
    if (score > bestScore + 1e-9) { best = id; bestScore = score; }
  }
  return best;
}

/**
 * Parents inside a cluster of alike documents: each member hangs off the hub, unless it is clearly
 * more like a member that already hangs off the hub (which then holds at most a few).
 */
export function alikeParents(ids: string[], hubId: string, similarity: DocumentSimilarity) {
  const sim = (a: string, b: string) => Math.max(0, Math.min(1, similarity(a, b) || 0));
  const parentOf = new Map<string, string>();
  const firstRing: string[] = [];
  const kids = new Map<string, number>();
  const rest = ids.filter((id) => id !== hubId).sort((a, b) => sim(b, hubId) - sim(a, hubId) || a.localeCompare(b));
  for (const id of rest) {
    let best: string | undefined, bestScore = -1;
    for (const near of firstRing) {
      const score = sim(id, near);
      if (score > bestScore && (kids.get(near) ?? 0) < MAX_SUB_CHILDREN) { best = near; bestScore = score; }
    }
    if (best && bestScore > sim(id, hubId) + SUB_MARGIN) {
      parentOf.set(id, best);
      kids.set(best, (kids.get(best) ?? 0) + 1);
    } else {
      parentOf.set(id, hubId);
      firstRing.push(id);
    }
  }
  return parentOf;
}

/** The clusters in one box: family trees first, then documents alike in meaning, then the rest. */
export function boxClusters(ids: string[], conversations: Record<string, Conversation>, similarity?: DocumentSimilarity,
  blocksOf?: (singles: string[]) => ReturnType<typeof similarityBlocks>): CanvasCluster[] {
  const inBox = new Set(ids);
  const childrenOf = (id: string) => (conversations[id]?.childIds ?? []).filter((childId) => inBox.has(childId));
  const roots = ids.filter((id) => { const parentId = conversations[id]?.parentId; return !parentId || !inBox.has(parentId); });
  const clusters: CanvasCluster[] = [];
  const singles: string[] = [];
  const placed = new Set<string>();
  for (const rootId of roots) {
    if (!childrenOf(rootId).length) { singles.push(rootId); continue; }
    const parentOf = new Map<string, string>();
    const order: string[] = [];
    const walk = (id: string) => {
      if (placed.has(id)) return;
      placed.add(id); order.push(id);
      for (const childId of childrenOf(id)) if (!placed.has(childId)) { parentOf.set(childId, id); walk(childId); }
    };
    walk(rootId);
    clusters.push({ kind: "family", hubId: rootId, parentOf, ids: order });
  }
  // Documents a cycle hid from every root still need a place.
  for (const id of ids) if (!placed.has(id) && !singles.includes(id) && !roots.includes(id)) singles.push(id);
  if (similarity && singles.length > 1) {
    const { blocks, loners } = blocksOf ? blocksOf(singles) : similarityBlocks(singles, similarity);
    for (const members of blocks) {
      const hubId = clusterHub(members, similarity);
      const parentOf = alikeParents(members, hubId, similarity);
      clusters.push({ kind: "alike", hubId, parentOf, ids: [hubId, ...members.filter((id) => id !== hubId)] });
    }
    if (loners.length) clusters.push({ kind: "loose", parentOf: new Map(), ids: loners });
  } else if (singles.length) {
    clusters.push({ kind: "loose", parentOf: new Map(), ids: singles });
  }
  return clusters;
}

/**
 * One cluster laid out around its hub, in cell units centred on the hub: children spread round the
 * hub by how much each holds, grandchildren further out inside their parent's slice, every ring
 * wide enough that neighbours don't touch. A loose cluster is a compact sunflower.
 */
export function radialCluster(cluster: CanvasCluster): Map<string, { x: number; y: number }> {
  const out = new Map<string, { x: number; y: number }>();
  if (!cluster.hubId) {
    cluster.ids.forEach((id, index) => {
      const radius = index ? Math.sqrt(index) * 0.75 : 0, angle = index * 2.399963;
      out.set(id, { x: Math.cos(angle) * radius * 1.2, y: Math.sin(angle) * radius });
    });
    return relax(out, new Set());
  }
  const kidsOf = new Map<string, string[]>();
  for (const id of cluster.ids) {
    const parentId = cluster.parentOf.get(id);
    if (parentId !== undefined) kidsOf.set(parentId, [...kidsOf.get(parentId) ?? [], id]);
  }
  const size = new Map<string, number>();
  const sizeOf = (id: string): number => {
    const known = size.get(id);
    if (known !== undefined) return known;
    const total = 1 + (kidsOf.get(id) ?? []).reduce((sum, kid) => sum + sizeOf(kid), 0);
    size.set(id, total);
    return total;
  };
  // Angles first: each node gets a slice of its parent's slice, in proportion to what it holds.
  const angle = new Map<string, number>(), depth = new Map<string, number>();
  const spread = (id: string, from: number, to: number, level: number) => {
    const kids = kidsOf.get(id) ?? [];
    const total = kids.reduce((sum, kid) => sum + sizeOf(kid), 0);
    let at = from;
    for (const kid of kids) {
      const span = (to - from) * sizeOf(kid) / total;
      angle.set(kid, at + span / 2); depth.set(kid, level);
      spread(kid, at, at + span, level + 1);
      at += span;
    }
  };
  depth.set(cluster.hubId, 0);
  // Starting a quarter turn round from the top: two children sit on a diagonal, not in a row with their parent.
  spread(cluster.hubId, -Math.PI * 0.75, Math.PI * 1.25, 1);
  // Then each ring's radius: far enough out that its closest neighbours sit SPACING apart.
  const levels = Math.max(0, ...depth.values());
  const radius = [0];
  for (let level = 1; level <= levels; level++) {
    const ring = [...depth].filter(([, d]) => d === level).map(([id]) => angle.get(id)!).sort((a, b) => a - b);
    let step = Math.PI * 2;
    for (let index = 0; index < ring.length; index++) {
      const next = index + 1 < ring.length ? ring[index + 1] : ring[0] + Math.PI * 2;
      if (ring.length > 1) step = Math.min(step, next - ring[index]);
    }
    const needed = ring.length > 1 ? SPACING / (2 * Math.sin(Math.min(Math.PI / 2, step / 2))) : 0;
    radius[level] = Math.max(radius[level - 1] + RING_STEP, needed);
  }
  out.set(cluster.hubId, { x: 0, y: 0 });
  for (const [id, level] of depth) if (level > 0) {
    const a = angle.get(id)!;
    out.set(id, { x: Math.cos(a) * radius[level], y: Math.sin(a) * radius[level] });
  }
  return relax(out, new Set([cluster.hubId]));
}

/** Pushes apart any two cells that overlap; fixed ones stay where they are. */
function relax(points: Map<string, { x: number; y: number }>, fixed: Set<string>) {
  const ids = [...points.keys()];
  for (let round = 0; round < 80; round++) {
    let moved = false;
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = points.get(ids[i])!, b = points.get(ids[j])!;
      const dx = b.x - a.x, dy = b.y - a.y;
      const ox = SPACING - Math.abs(dx), oy = SPACING - Math.abs(dy);
      if (ox <= 0 || oy <= 0) continue;
      moved = true;
      const alongX = ox < oy;
      const push = (alongX ? ox : oy) / 2 + 1e-3;
      const sign = (alongX ? dx : dy) >= 0 ? 1 : -1;
      const aFixed = fixed.has(ids[i]), bFixed = fixed.has(ids[j]);
      const shareA = aFixed ? 0 : bFixed ? 2 : 1, shareB = bFixed ? 0 : aFixed ? 2 : 1;
      if (alongX) { a.x -= sign * push * shareA; b.x += sign * push * shareB; } else { a.y -= sign * push * shareA; b.y += sign * push * shareB; }
    }
    if (!moved) break;
  }
  return points;
}

/**
 * A box's documents as clusters with clear ground between them, packed in rows about `aspect`
 * times as wide as tall (in screen terms, given the cell's height over width). Biggest clusters first.
 */
export function layoutClusterBox(ids: string[], conversations: Record<string, Conversation>, cellAspect = 1, { similarity, aspect = 1.4, blocksOf }: {
  similarity?: DocumentSimilarity;
  aspect?: number;
  blocksOf?: (singles: string[]) => ReturnType<typeof similarityBlocks>;
} = {}): ClusterBoxLayout {
  const clusters = boxClusters(ids, conversations, similarity, blocksOf)
    .map((cluster, order) => ({ cluster, order }))
    // Clusters with a parent first, biggest first; the loose rest last.
    .sort((a, b) => Number(a.cluster.kind === "loose") - Number(b.cluster.kind === "loose") || b.cluster.ids.length - a.cluster.ids.length || a.order - b.order)
    .map(({ cluster }) => {
      const points = radialCluster(cluster);
      const xs = [...points.values()].map((p) => p.x), ys = [...points.values()].map((p) => p.y);
      const minX = Math.min(...xs), minY = Math.min(...ys);
      return { cluster, points, minX, minY, columns: Math.max(...xs) - minX + 1, rows: Math.max(...ys) - minY + 1 };
    });
  // Start from rows, so the result keeps about the shape asked for; then, with meaning to go on,
  // let alike clusters drift together.
  const area = clusters.reduce((sum, c) => sum + (c.columns + CLUSTER_GAP) * (c.rows + CLUSTER_GAP), 0);
  const rowWidth = Math.max(2, ...clusters.map((c) => c.columns), Math.sqrt(area * aspect * cellAspect));
  const frames: ClusterFrame[] = [];
  let column = 0, row = 0, shelf = 0;
  for (const c of clusters) {
    if (column > 0 && column + c.columns > rowWidth + 1e-9) { column = 0; row += shelf + CLUSTER_GAP; shelf = 0; }
    frames.push({ x: column, y: row, w: c.columns, h: c.rows });
    column += c.columns + CLUSTER_GAP;
    shelf = Math.max(shelf, c.rows);
  }
  if (similarity && clusters.length > 2) arrangeByMeaning(frames, clusters.map((c) => c.cluster.ids), similarity, { aspect: cellAspect, gap: CLUSTER_GAP, farGap: FAR_GAP });
  const minX = Math.min(...frames.map((f) => f.x)), minY = Math.min(...frames.map((f) => f.y));
  const cells = new Map<string, { column: number; row: number }>();
  const placed: ClusterBoxLayout["clusters"] = [];
  let width = 0, height = 0;
  clusters.forEach((c, at) => {
    const f = frames[at], left = f.x - minX, top = f.y - minY;
    for (const [id, point] of c.points) cells.set(id, { column: left + point.x - c.minX, row: top + point.y - c.minY });
    placed.push({ ...c.cluster, column: left, row: top, columns: c.columns, rows: c.rows });
    width = Math.max(width, left + c.columns); height = Math.max(height, top + c.rows);
  });
  return { cells, columns: Math.max(2, width), rows: Math.max(1, height), clusters: placed };
}

export interface ClusterFrame { x: number; y: number; w: number; h: number }
/** Documents compared per cluster when judging how alike two clusters are. */
const CLUSTER_SAMPLE = 5;
/** Extra cells between the least alike clusters in a box, over CLUSTER_GAP between the most alike. */
const FAR_GAP = 3.2;

/** How alike two clusters are: the mean similarity of a few documents from each (their hubs come first). */
export function clusterSimilarity(a: string[], b: string[], similarity: DocumentSimilarity) {
  let total = 0, pairs = 0;
  for (const x of a.slice(0, CLUSTER_SAMPLE)) for (const y of b.slice(0, CLUSTER_SAMPLE)) { total += Math.max(0, Math.min(1, similarity(x, y) || 0)); pairs += 1; }
  return pairs ? total / pairs : 0;
}

/**
 * Moves clusters so the distance between two of them follows how alike they are: the most alike
 * a short gap apart, the least alike several cells apart, never touching. Springs pull each pair
 * toward its distance (alike pairs pull harder, so neighbours read as cousins), then any overlap is
 * pushed apart. Works in screen proportions: rows are `cellAspect` as tall as columns are wide.
 */
export function arrangeByMeaning(frames: ClusterFrame[], members: string[][], similarity: DocumentSimilarity,
  { aspect: cellAspect = 1, gap = CLUSTER_GAP, farGap = FAR_GAP }: { aspect?: number; gap?: number; farGap?: number } = {}) {
  const n = frames.length;
  const sims: number[] = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) sims.push(clusterSimilarity(members[i], members[j], similarity));
  const low = Math.min(...sims), high = Math.max(...sims), range = high - low;
  const closeness = (i: number, j: number) => {
    const [a, b] = i < j ? [i, j] : [j, i];
    const value = sims[a * n - (a * (a + 1)) / 2 + (b - a - 1)];
    return range < 1e-6 ? 0.5 : (value - low) / range;
  };
  // Centres in screen units (one column wide).
  const centre = frames.map((f) => ({ x: f.x + f.w / 2, y: (f.y + f.h / 2) * cellAspect }));
  const half = frames.map((f) => ({ w: f.w / 2, h: f.h / 2 * cellAspect }));
  const radius = half.map((r) => Math.hypot(r.w, r.h) * 0.85);
  // A small fixed nudge off the packed rows, so clusters in one line can swing past each other.
  centre.forEach((c, at) => { c.y += Math.sin(at * 2.399) * 0.35 * (1 + half[at].h); c.x += Math.cos(at * 2.399) * 0.35 * (1 + half[at].w); });
  const rounds = 260;
  for (let round = 0; round < rounds; round++) {
    const cool = 1 - round / rounds;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const near = closeness(i, j);
      const want = radius[i] + radius[j] + gap + farGap * (1 - near);
      const dx = centre[j].x - centre[i].x, dy = centre[j].y - centre[i].y, d = Math.hypot(dx, dy) || 1e-3;
      const pull = (d - want) * (0.02 + 0.06 * near) * cool;
      centre[i].x += dx / d * pull; centre[i].y += dy / d * pull;
      centre[j].x -= dx / d * pull; centre[j].y -= dy / d * pull;
    }
    // Never touching: boxes keep `gap` of ground between them. For the first third they may pass
    // through each other, so a cluster isn't stuck on the wrong side of one it doesn't belong by.
    if (round < rounds / 3) continue;
    for (let pass = 0; pass < 3; pass++) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const dx = centre[j].x - centre[i].x, dy = centre[j].y - centre[i].y;
      const ox = half[i].w + half[j].w + gap - Math.abs(dx), oy = half[i].h + half[j].h + gap * cellAspect - Math.abs(dy);
      if (ox <= 0 || oy <= 0) continue;
      if (ox / (half[i].w + half[j].w) < oy / (half[i].h + half[j].h)) { const s = dx >= 0 ? 1 : -1; centre[i].x -= s * ox / 2; centre[j].x += s * ox / 2; }
      else { const s = dy >= 0 ? 1 : -1; centre[i].y -= s * oy / 2; centre[j].y += s * oy / 2; }
    }
  }
  frames.forEach((f, at) => { f.x = centre[at].x - f.w / 2; f.y = centre[at].y / cellAspect - f.h / 2; });
}
