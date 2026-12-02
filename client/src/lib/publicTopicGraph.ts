import type { PublicGraphEdgeNode, PublicGraphNode, PublicGraphSource, PublicGraphTopic } from "./publicGraphApi";

/**
 * What one visitor has opened of the shared public graph: a root topic and, under each topic,
 * the expansions they opened (like infoverse.ai, a topic opens into a sub-graph around it).
 * Every topic appears once; a child that is already on screen elsewhere gets a cross link.
 */
export interface PublicTopicScene {
  rootId: string | null;
  nodes: Record<string, PublicGraphNode>;
  /** The expansions open under each topic, in the order they were opened. */
  open: Record<string, { source: PublicGraphSource; childIds: string[] }[]>;
  /** The topic each one hangs from on screen. */
  parentOf: Record<string, string>;
  /** How each topic relates to the one it hangs from. */
  relationOf: Record<string, string>;
  viaOf: Record<string, PublicGraphSource>;
}

export const emptyScene = (): PublicTopicScene => ({ rootId: null, nodes: {}, open: {}, parentOf: {}, relationOf: {}, viaOf: {} });

export function startScene(topic: PublicGraphTopic): PublicTopicScene {
  return { ...emptyScene(), rootId: topic.node.id, nodes: { [topic.node.id]: topic.node } };
}

export const isOpen = (scene: PublicTopicScene, id: string, source: PublicGraphSource) => Boolean(scene.open[id]?.some((item) => item.source === source));

/** Opens one expansion of a topic that is on screen. */
export function openChildren(scene: PublicTopicScene, topic: PublicGraphTopic, source: PublicGraphSource): PublicTopicScene {
  const parentId = topic.node.id;
  if (!onScreen(scene, parentId)) return scene;
  const children: PublicGraphEdgeNode[] = topic.children.filter((child) => child.via === source && child.id !== parentId);
  const nodes = { ...scene.nodes, [parentId]: topic.node };
  const parentOf = { ...scene.parentOf }, relationOf = { ...scene.relationOf }, viaOf = { ...scene.viaOf };
  for (const child of children) {
    nodes[child.id] = child;
    if (child.id === scene.rootId || parentOf[child.id]) continue;
    parentOf[child.id] = parentId; relationOf[child.id] = child.relation; viaOf[child.id] = source;
  }
  const open = { ...scene.open, [parentId]: [...(scene.open[parentId] ?? []).filter((item) => item.source !== source), { source, childIds: children.map((child) => child.id) }] };
  return { ...scene, nodes, open, parentOf, relationOf, viaOf };
}

/** Closes one expansion, with everything that hung only from it. */
export function closeChildren(scene: PublicTopicScene, parentId: string, source: PublicGraphSource): PublicTopicScene {
  const remaining = (scene.open[parentId] ?? []).filter((item) => item.source !== source);
  const open = { ...scene.open };
  if (remaining.length) open[parentId] = remaining; else delete open[parentId];
  const next = { ...scene, open, parentOf: { ...scene.parentOf }, relationOf: { ...scene.relationOf }, viaOf: { ...scene.viaOf } };
  const removed = (scene.open[parentId] ?? []).find((item) => item.source === source)?.childIds ?? [];
  for (const id of removed) {
    if (next.parentOf[id] !== parentId || next.viaOf[id] !== source) continue;
    // Still listed by another expansion of the same topic: hang it from that one instead.
    const other = remaining.find((item) => item.childIds.includes(id));
    if (other) { next.viaOf[id] = other.source; continue; }
    removeSubtree(next, id);
  }
  return next;
}

/** Takes a topic off screen everywhere, with what hung from it; the root takes the whole graph with it. */
export function dropTopic(scene: PublicTopicScene, id: string): PublicTopicScene {
  if (id === scene.rootId) return emptyScene();
  const next = { ...scene, open: { ...scene.open }, parentOf: { ...scene.parentOf }, relationOf: { ...scene.relationOf }, viaOf: { ...scene.viaOf }, nodes: { ...scene.nodes } };
  removeSubtree(next, id);
  for (const [parent, expansions] of Object.entries(next.open)) next.open[parent] = expansions.map((item) => ({ ...item, childIds: item.childIds.filter((child) => child !== id) }));
  delete next.nodes[id];
  return next;
}

function removeSubtree(scene: PublicTopicScene, id: string) {
  for (const expansion of scene.open[id] ?? []) {
    for (const child of expansion.childIds) if (scene.parentOf[child] === id) removeSubtree(scene, child);
  }
  delete scene.open[id]; delete scene.parentOf[id]; delete scene.relationOf[id]; delete scene.viaOf[id];
}

export function onScreen(scene: PublicTopicScene, id: string) {
  return id === scene.rootId || Boolean(scene.parentOf[id]);
}

/** The topics on screen under one topic, in the order they were opened. */
export function treeChildren(scene: PublicTopicScene, id: string): string[] {
  const out: string[] = [];
  for (const expansion of scene.open[id] ?? []) for (const child of expansion.childIds) if (scene.parentOf[child] === id && !out.includes(child)) out.push(child);
  return out;
}

export function pathTo(scene: PublicTopicScene, id: string): string[] {
  const path: string[] = [];
  let current: string | undefined = id;
  for (let guard = 0; current && guard < 200; guard++) {
    path.unshift(current);
    if (current === scene.rootId) break;
    current = scene.parentOf[current];
  }
  return path[0] === scene.rootId ? path : [];
}

export interface SceneEdge { from: string; to: string; source: PublicGraphSource; cross: boolean }

export function sceneEdges(scene: PublicTopicScene): SceneEdge[] {
  const edges: SceneEdge[] = [];
  const seen = new Set<string>();
  for (const [from, expansions] of Object.entries(scene.open)) {
    if (!onScreen(scene, from)) continue;
    for (const expansion of expansions) for (const to of expansion.childIds) {
      if (!onScreen(scene, to)) continue;
      const key = [from, to].sort().join(" ");
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ from, to, source: expansion.source, cross: scene.parentOf[to] !== from });
    }
  }
  return edges;
}

export type Point = { x: number; y: number };
const ROOT_RING = 200;
const RING = 165;
const MIN_GAP = 96;

/**
 * Places the root in the middle, its topics around it, and every opened topic's children in a fan
 * that points away from where it came from, so a sub-graph grows outward from the topic you expanded.
 */
export function layoutScene(scene: PublicTopicScene): Record<string, Point> {
  const positions: Record<string, Point> = {};
  if (!scene.rootId) return positions;
  positions[scene.rootId] = { x: 0, y: 0 };
  const angleOf: Record<string, number> = { [scene.rootId]: -Math.PI / 2 };
  const queue = [scene.rootId];
  while (queue.length) {
    const id = queue.shift()!;
    const children = treeChildren(scene, id);
    if (!children.length) continue;
    const origin = positions[id];
    const isRoot = id === scene.rootId;
    const count = children.length;
    const spread = isRoot ? Math.PI * 2 : Math.min(Math.PI * 1.15, Math.max(Math.PI / 3, count * 0.5));
    const start = isRoot ? -Math.PI / 2 : angleOf[id] - spread / 2;
    const step = isRoot ? spread / count : count > 1 ? spread / (count - 1) : 0;
    const radius = isRoot ? Math.max(ROOT_RING, count * 30) : RING + Math.max(0, count - 3) * 20;
    children.forEach((child, index) => {
      const angle = isRoot || count > 1 ? start + step * index : angleOf[id];
      angleOf[child] = angle;
      positions[child] = { x: origin.x + Math.cos(angle) * radius, y: origin.y + Math.sin(angle) * radius };
      queue.push(child);
    });
  }
  return relax(positions, scene.rootId);
}

/** Pushes topics that landed on top of each other apart; the root stays put. */
function relax(positions: Record<string, Point>, fixed: string): Record<string, Point> {
  const ids = Object.keys(positions);
  if (ids.length > 600) return positions;
  for (let pass = 0; pass < 24; pass++) {
    let moved = false;
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = positions[ids[i]], b = positions[ids[j]];
      const dx = b.x - a.x, dy = (b.y - a.y) * 1.6, distance = Math.hypot(dx, dy);
      if (distance >= MIN_GAP) continue;
      moved = true;
      const push = (MIN_GAP - distance) / 2 + 0.5;
      const ux = distance ? dx / distance : 1, uy = distance ? dy / distance : 0;
      if (ids[i] !== fixed) { a.x -= ux * push; a.y -= (uy * push) / 1.6; }
      if (ids[j] !== fixed) { b.x += ux * push; b.y += (uy * push) / 1.6; }
    }
    if (!moved) break;
  }
  return positions;
}
