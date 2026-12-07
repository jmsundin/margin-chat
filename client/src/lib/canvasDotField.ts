/**
 * The Canvas zoomed out to themes or topics: each note is a dot, and the dots of one theme or topic
 * gather into a place with empty ground around it. That ground is the border; no box is drawn.
 *
 *   - Inside a topic, each block of alike notes is its own small gathering, so themes read as
 *     clusters of clusters.
 *   - A faint light sits at each place's heart, brighter where its notes are closer in meaning.
 *   - Far out, nearby dots of one place merge into bigger dots, so a huge vault never turns to fog.
 *   - At the topics level, curves join topics whose notes link to each other.
 */
import type { CanvasGroupBox, CanvasThemeBox } from "./canvasGroupBoxes";
import type { DocumentSimilarity } from "./similarityBlocks";

export interface CanvasDot {
  id: string;
  /** World position. */
  x: number;
  y: number;
  boxId: string;
  themeId?: string;
}

/** A place the dots gather in: a theme, or a topic box. */
export interface CanvasDotPlace {
  id: string;
  color: string;
  /** World position of its dots' middle. */
  x: number;
  y: number;
  /** World distance holding most of its dots. */
  radius: number;
  count: number;
}

export interface CanvasDotLink {
  sourceId: string;
  targetId: string;
  count: number;
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/** World units kept clear inside a box's edge, and above its dots for its name tag. */
const EDGE = 20;
const NAME_ROOM = 44;

/** A stable number in [0, 1) from an id, so a note's dot doesn't shift between renders. */
function unit(id: string, salt = 0) {
  let hash = 2166136261 ^ salt;
  for (let index = 0; index < id.length; index += 1) hash = Math.imul(hash ^ id.charCodeAt(index), 16777619);
  return ((hash >>> 0) % 100000) / 100000;
}

/**
 * Lays ids out as a sunflower inside an ellipse: evenly spread, a little denser at the middle,
 * with a small stable wobble so the gathering looks natural rather than printed.
 */
function sunflower(ids: string[], cx: number, cy: number, rx: number, ry: number, out: CanvasDot[], boxId: string, themeId?: string) {
  const n = ids.length;
  ids.forEach((id, index) => {
    const r = Math.pow((index + 0.5) / n, 0.62);
    const angle = index * GOLDEN_ANGLE + unit(id) * 0.6;
    const wobble = 1 + (unit(id, 7) - 0.5) * 0.18;
    out.push({ id, boxId, themeId, x: cx + Math.cos(angle) * r * rx * wobble, y: cy + Math.sin(angle) * r * ry * wobble });
  });
}

/**
 * Where each note's dot sits: inside its topic box, in its block of alike notes when it has one.
 * Boxes keep their places, so dots stay where you last saw them as the vault grows.
 */
export function layoutCanvasDots(boxes: CanvasGroupBox[]): CanvasDot[] {
  const dots: CanvasDot[] = [];
  for (const box of boxes) {
    const placed = new Set<string>();
    for (const block of box.blocks ?? []) {
      const ids = block.conversationIds.filter((id) => !placed.has(id));
      if (!ids.length) continue;
      ids.forEach((id) => placed.add(id));
      // A block of one or two notes still gets a little room, so it doesn't vanish into a point.
      const rx = Math.max(14, block.width / 2 * 0.86), ry = Math.max(12, block.height / 2 * 0.8);
      sunflower(ids, block.x + block.width / 2, block.y + block.height / 2, rx, ry, dots, box.id, box.themeId);
    }
    const rest = box.conversationIds.filter((id) => !placed.has(id));
    if (rest.length) {
      const top = box.y + NAME_ROOM, height = Math.max(24, box.height - NAME_ROOM - EDGE), width = Math.max(24, box.width - EDGE * 2);
      sunflower(rest, box.x + box.width / 2, top + height / 2, width / 2 * 0.9, height / 2 * 0.9, dots, box.id, box.themeId);
    }
  }
  return dots;
}

/** The middle of some dots, and the distance that holds most of them. */
function gather(dots: CanvasDot[]) {
  let x = 0, y = 0;
  for (const dot of dots) { x += dot.x; y += dot.y; }
  x /= dots.length; y /= dots.length;
  let spread = 0;
  for (const dot of dots) spread += (dot.x - x) ** 2 + (dot.y - y) ** 2;
  return { x, y, radius: Math.max(24, Math.sqrt(spread / dots.length) * 1.25) };
}

/**
 * The places drawn at a zoom level: at themes, each theme (and each topic outside any theme);
 * at topics, each topic box.
 */
export function canvasDotPlaces(dots: CanvasDot[], boxes: CanvasGroupBox[], themes: CanvasThemeBox[], level: "themes" | "topics"): CanvasDotPlace[] {
  const byBox = new Map<string, CanvasDot[]>();
  for (const dot of dots) {
    const list = byBox.get(dot.boxId);
    if (list) list.push(dot); else byBox.set(dot.boxId, [dot]);
  }
  const places: CanvasDotPlace[] = [];
  const add = (id: string, color: string, members: CanvasDot[]) => {
    if (!members.length) return;
    places.push({ id, color, count: members.length, ...gather(members) });
  };
  if (level === "themes") {
    for (const theme of themes) add(theme.id, theme.color, theme.boxIds.flatMap((id) => byBox.get(id) ?? []));
    for (const box of boxes) if (!box.themeId || !themes.some((theme) => theme.id === box.themeId)) add(box.id, box.color, byBox.get(box.id) ?? []);
  } else {
    for (const box of boxes) add(box.id, box.color, byBox.get(box.id) ?? []);
  }
  return places;
}

/** Notes compared per place when judging how close in meaning its notes are. */
const TIGHTNESS_SAMPLE = 8;

/**
 * How close in meaning each group's notes are, from 0 (the loosest group here) to 1 (the tightest).
 * Groups too small to judge sit in the middle.
 */
export function placeTightness(groups: { id: string; memberIds: string[] }[], similarity: DocumentSimilarity | undefined): Map<string, number> {
  const raw = new Map<string, number>();
  if (!similarity) return raw;
  for (const group of groups) {
    const sample = group.memberIds.slice(0, TIGHTNESS_SAMPLE);
    if (sample.length < 2) continue;
    let total = 0, pairs = 0;
    for (let i = 0; i < sample.length; i += 1) for (let j = i + 1; j < sample.length; j += 1) {
      total += Math.max(0, Math.min(1, similarity(sample[i], sample[j]) || 0)); pairs += 1;
    }
    raw.set(group.id, total / pairs);
  }
  const values = [...raw.values()];
  const low = Math.min(...values), high = Math.max(...values);
  const out = new Map<string, number>();
  for (const group of groups) {
    const value = raw.get(group.id);
    out.set(group.id, value === undefined || high - low < 1e-6 ? 0.5 : (value - low) / (high - low));
  }
  return out;
}

/** The strongest links a topic shows at once, so a busy map keeps a few clear curves. */
const LINKS_PER_PLACE = 2;
const MAX_LINKS = 60;

/**
 * Topics (or clusters) whose notes link to each other, strongest first: each topic keeps its few strongest
 * links, and the map keeps at most a few dozen.
 */
export function canvasPlaceLinks(boxes: Array<Pick<CanvasGroupBox, "id" | "conversationIds">>, connections: { sourceId: string; targetId: string }[]): CanvasDotLink[] {
  const boxOf = new Map<string, string>();
  for (const box of boxes) for (const id of box.conversationIds) if (!boxOf.has(id)) boxOf.set(id, box.id);
  const counts = new Map<string, CanvasDotLink>();
  for (const { sourceId, targetId } of connections) {
    const a = boxOf.get(sourceId), b = boxOf.get(targetId);
    if (!a || !b || a === b) continue;
    const [first, second] = a < b ? [a, b] : [b, a];
    const key = `${first}\u0000${second}`;
    const link = counts.get(key);
    if (link) link.count += 1; else counts.set(key, { sourceId: first, targetId: second, count: 1 });
  }
  const sorted = [...counts.values()].sort((a, b) => b.count - a.count || a.sourceId.localeCompare(b.sourceId) || a.targetId.localeCompare(b.targetId));
  const used = new Map<string, number>();
  const kept: CanvasDotLink[] = [];
  for (const link of sorted) {
    if (kept.length >= MAX_LINKS) break;
    const a = used.get(link.sourceId) ?? 0, b = used.get(link.targetId) ?? 0;
    if (a >= LINKS_PER_PLACE && b >= LINKS_PER_PLACE) continue;
    used.set(link.sourceId, a + 1); used.set(link.targetId, b + 1);
    kept.push(link);
  }
  return kept;
}

export interface MergedDot { x: number; y: number; count: number; color: string }

/**
 * Nearby dots of one place merged into one dot per cell of the screen, so far out a big place
 * reads as a few weighty dots instead of a haze. Dots of different places never merge.
 * Points are in screen pixels.
 */
export function mergeScreenDots(points: { x: number; y: number; placeId: string; color: string }[], cell: number): MergedDot[] {
  const cells = new Map<string, { x: number; y: number; count: number; color: string }>();
  for (const point of points) {
    const key = `${point.placeId}\u0000${Math.floor(point.x / cell)}\u0000${Math.floor(point.y / cell)}`;
    const merged = cells.get(key);
    if (merged) { merged.x += point.x; merged.y += point.y; merged.count += 1; }
    else cells.set(key, { x: point.x, y: point.y, count: 1, color: point.color });
  }
  return [...cells.values()].map((merged) => ({ x: merged.x / merged.count, y: merged.y / merged.count, count: merged.count, color: merged.color }));
}

/** Screen radius of a merged dot holding this many notes. */
export function mergedDotRadius(count: number) {
  return Math.min(9, 1.6 + Math.sqrt(count) * 1.15);
}

/**
 * A quadratic curve between two places, from the edge of one's gathering to the other's,
 * bowed to one side. Screen pixels in and out.
 */
export function placeCurve(a: { x: number; y: number; radius: number }, b: { x: number; y: number; radius: number }) {
  const dx = b.x - a.x, dy = b.y - a.y, distance = Math.hypot(dx, dy) || 1;
  const ux = dx / distance, uy = dy / distance;
  const inset = Math.min(0.42, (a.radius + b.radius) / distance / 2.2);
  const x1 = a.x + ux * Math.min(a.radius * 0.75, distance * inset), y1 = a.y + uy * Math.min(a.radius * 0.75, distance * inset);
  const x2 = b.x - ux * Math.min(b.radius * 0.75, distance * inset), y2 = b.y - uy * Math.min(b.radius * 0.75, distance * inset);
  const bow = Math.hypot(x2 - x1, y2 - y1) * 0.2;
  return { x1, y1, cx: (x1 + x2) / 2 - uy * bow, cy: (y1 + y2) / 2 + ux * bow, x2, y2 };
}
