/**
 * The 3D layout of the Map (Layout → 3D): the library's sections (themes › topics › blocks) as
 * balls in space, placed by meaning, with each block's notes around its hub note.
 *
 *   - Sibling sections sit nearer the ones they are most alike (mean embedding similarity of a few
 *     notes from each) and further from unlike ones, never overlapping.
 *   - Inside a block of notes, the note most like the others is the hub; the rest sit in shells
 *     around it, the most alike innermost, each hanging off the hub or a note of the inner shell.
 *   - Everything is deterministic: the same vault always gives the same space, so places stay put.
 *
 * Pure layout, no three.js: the component draws what this returns.
 */
import type { LibrarySection } from "./exploreLibrary";
import type { DocumentSimilarity } from "./similarityBlocks";

export interface SpaceSection {
  id: string;
  label: string;
  color: string;
  /** 1 for the top sections (themes, or topics outside a theme), 2 inside those, and so on. */
  depth: number;
  x: number; y: number; z: number;
  radius: number;
  count: number;
  /** Ids from the top section down to this one, as the library path names it. */
  path: string[];
  /** Notes directly in this section (only for sections with no sections inside). */
  noteIds: string[];
  allIds: string[];
}

export interface SpaceNote {
  id: string;
  x: number; y: number; z: number;
  /** The section holding it, and the top section it is in (for its colour). */
  sectionId: string;
  topId: string;
  /** The note it hangs off; null for a hub. */
  parentId: string | null;
}

export interface SpaceLayout {
  sections: SpaceSection[];
  notes: SpaceNote[];
  radius: number;
}

/** World distance between a note and the shell around it. */
export const NOTE_SPACING = 10;
const SECTION_PAD = 6;
const GAP = 10;
/** Extra distance between the least alike siblings, over GAP between the most alike. */
const FAR_GAP = 55;
const SAMPLE = 4;
const HUB_SAMPLE = 12;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

type Vec = { x: number; y: number; z: number };

/** Evenly spread directions on a sphere, the same every time. */
export function sphereDirections(count: number): Vec[] {
  if (count === 1) return [{ x: 1, y: 0, z: 0 }];
  return Array.from({ length: count }, (_, index) => {
    const y = 1 - (index / (count - 1)) * 2, r = Math.sqrt(Math.max(0, 1 - y * y)), angle = index * GOLDEN;
    return { x: Math.cos(angle) * r, y, z: Math.sin(angle) * r };
  });
}

const clamp01 = (value: number) => Math.max(0, Math.min(1, value || 0));

function meanSimilarity(a: string[], b: string[], similarity: DocumentSimilarity) {
  let total = 0, pairs = 0;
  for (const x of a.slice(0, SAMPLE)) for (const y of b.slice(0, SAMPLE)) if (x !== y) { total += clamp01(similarity(x, y)); pairs += 1; }
  return pairs ? total / pairs : 0;
}

/** Notes a shell can hold at `ring` (1, 2, …) without crowding: area grows with the radius squared. */
const shellCapacity = (ring: number) => Math.max(6, Math.round(4 * Math.PI * ring * ring * 0.9));

interface Local { offsets: Vec[]; radius: number }

/**
 * A note shelf: the hub in the middle, the rest in shells around it, most alike first.
 * Offsets are relative to the hub; parent indexes point into the same list.
 */
function layoutShelf(ids: string[], similarity?: DocumentSimilarity): { order: string[]; offsets: Vec[]; parents: number[]; radius: number } {
  if (!ids.length) return { order: [], offsets: [], parents: [], radius: SECTION_PAD };
  let hub = ids[0];
  const sample = ids.slice(0, HUB_SAMPLE);
  if (similarity && ids.length > 2) {
    let best = -1;
    for (const id of sample) {
      const score = sample.reduce((sum, other) => other === id ? sum : sum + clamp01(similarity(id, other)), 0);
      if (score > best + 1e-9) { best = score; hub = id; }
    }
  }
  const rest = ids.filter((id) => id !== hub);
  if (similarity) {
    const toHub = new Map(rest.map((id) => [id, clamp01(similarity(id, hub))]));
    rest.sort((a, b) => toHub.get(b)! - toHub.get(a)! || a.localeCompare(b));
  }
  const order = [hub], offsets: Vec[] = [{ x: 0, y: 0, z: 0 }], parents = [-1];
  let ring = 1, at = 0, inner: number[] = [0];
  while (at < rest.length) {
    const take = Math.min(shellCapacity(ring), rest.length - at);
    const directions = sphereDirections(take);
    const shell: number[] = [];
    directions.forEach((direction, index) => {
      const offset = { x: direction.x * ring * NOTE_SPACING, y: direction.y * ring * NOTE_SPACING, z: direction.z * ring * NOTE_SPACING };
      // Hang it off the closest note of the shell inside.
      let parent = inner[0], near = Infinity;
      for (const candidate of inner) {
        const o = offsets[candidate], d = (o.x - offset.x) ** 2 + (o.y - offset.y) ** 2 + (o.z - offset.z) ** 2;
        if (d < near) { near = d; parent = candidate; }
      }
      order.push(rest[at + index]); offsets.push(offset); parents.push(parent); shell.push(order.length - 1);
    });
    at += take; inner = shell; ring += 1;
  }
  return { order, offsets, parents, radius: (ring - 1) * NOTE_SPACING + SECTION_PAD };
}

/**
 * Places siblings around their parent's middle: springs pull each pair toward a distance set by
 * how alike they are, overlaps are pushed apart, and a weak pull keeps the group together.
 */
export function arrangeSiblings(radii: number[], members: string[][], similarity?: DocumentSimilarity): Local {
  const n = radii.length;
  if (n === 1) return { offsets: [{ x: 0, y: 0, z: 0 }], radius: radii[0] };
  const sims: number[][] = radii.map(() => new Array(n).fill(0));
  let low = Infinity, high = -Infinity;
  if (similarity) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const value = meanSimilarity(members[i], members[j], similarity);
    sims[i][j] = sims[j][i] = value; low = Math.min(low, value); high = Math.max(high, value);
  }
  const range = high - low;
  const closeness = (i: number, j: number) => !similarity || !(range > 1e-6) ? 0.5 : (sims[i][j] - low) / range;
  const volume = radii.reduce((sum, r) => sum + (r + GAP) ** 3, 0);
  const start = Math.cbrt(volume) * 1.4;
  const p = sphereDirections(n).map((d) => ({ x: d.x * start, y: d.y * start, z: d.z * start }));
  const rounds = n > 120 ? 120 : 220;
  for (let round = 0; round < rounds; round++) {
    const cool = 1 - round / rounds;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const near = closeness(i, j);
      const dx = p[j].x - p[i].x, dy = p[j].y - p[i].y, dz = p[j].z - p[i].z, d = Math.hypot(dx, dy, dz) || 1e-3;
      const touch = radii[i] + radii[j] + GAP;
      const want = touch + FAR_GAP * (1 - near);
      // Springs only pull the most alike together hard; far pairs are mostly left to drift apart.
      let move = (d - want) * (0.01 + 0.05 * near * near) * cool;
      if (d < touch) move = (d - touch) * 0.5;
      const wi = radii[j] / (radii[i] + radii[j]), wj = 1 - wi;
      p[i].x += dx / d * move * wi; p[i].y += dy / d * move * wi; p[i].z += dz / d * move * wi;
      p[j].x -= dx / d * move * wj; p[j].y -= dy / d * move * wj; p[j].z -= dz / d * move * wj;
    }
    for (const point of p) { point.x *= 0.995; point.y *= 0.995; point.z *= 0.995; }
  }
  // Last, settle any overlap left.
  for (let pass = 0; pass < 30; pass++) {
    let moved = false;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const dx = p[j].x - p[i].x, dy = p[j].y - p[i].y, dz = p[j].z - p[i].z, d = Math.hypot(dx, dy, dz) || 1e-3;
      const touch = radii[i] + radii[j] + GAP;
      if (d >= touch) continue;
      const move = (touch - d) / 2 + 1e-3; moved = true;
      p[i].x -= dx / d * move; p[i].y -= dy / d * move; p[i].z -= dz / d * move;
      p[j].x += dx / d * move; p[j].y += dy / d * move; p[j].z += dz / d * move;
    }
    if (!moved) break;
  }
  const centre = { x: 0, y: 0, z: 0 };
  for (const point of p) { centre.x += point.x / n; centre.y += point.y / n; centre.z += point.z / n; }
  const offsets = p.map((point) => ({ x: point.x - centre.x, y: point.y - centre.y, z: point.z - centre.z }));
  const radius = Math.max(...offsets.map((o, at) => Math.hypot(o.x, o.y, o.z) + radii[at])) + SECTION_PAD;
  return { offsets, radius };
}

interface Measured {
  section: LibrarySection;
  radius: number;
  children: Measured[];
  childOffsets: Vec[];
  shelf?: ReturnType<typeof layoutShelf>;
}

function measure(section: LibrarySection, similarity?: DocumentSimilarity): Measured {
  if (!section.sections.length) {
    const shelf = layoutShelf(section.noteIds, similarity);
    return { section, radius: shelf.radius, children: [], childOffsets: [], shelf };
  }
  const children = section.sections.map((child) => measure(child, similarity));
  const local = arrangeSiblings(children.map((child) => child.radius), children.map((child) => child.section.allIds), similarity);
  return { section, radius: local.radius, children, childOffsets: local.offsets };
}

/** The whole space for a library root. */
export function layoutSpace(root: LibrarySection, similarity?: DocumentSimilarity): SpaceLayout {
  const sections: SpaceSection[] = [], notes: SpaceNote[] = [];
  if (!root.allIds.length) return { sections, notes, radius: 100 };
  const top = measure(root, similarity);
  const place = (node: Measured, at: Vec, depth: number, path: string[], topId: string) => {
    const { section } = node;
    if (depth > 0) sections.push({ id: section.id, label: section.label, color: section.color, depth, ...at, radius: node.radius, count: section.allIds.length,
      path, noteIds: section.noteIds, allIds: section.allIds });
    if (node.shelf) {
      const { order, offsets, parents } = node.shelf;
      order.forEach((id, index) => notes.push({ id, x: at.x + offsets[index].x, y: at.y + offsets[index].y, z: at.z + offsets[index].z,
        sectionId: section.id, topId: topId || section.id, parentId: parents[index] < 0 ? null : order[parents[index]] }));
      return;
    }
    node.children.forEach((child, index) => {
      const o = node.childOffsets[index];
      place(child, { x: at.x + o.x, y: at.y + o.y, z: at.z + o.z }, depth + 1, [...path, child.section.id], depth === 0 ? child.section.id : topId);
    });
  };
  place(top, { x: 0, y: 0, z: 0 }, 0, [], "");
  return { sections, notes, radius: top.radius };
}

/** A bend for a curve between two points: its middle pushed away from `away` (a section's middle). */
export function bendPoint(a: Vec, b: Vec, away: Vec, amount = 0.22): Vec {
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
  let dx = mid.x - away.x, dy = mid.y - away.y, dz = mid.z - away.z;
  let d = Math.hypot(dx, dy, dz);
  if (d < 1e-6) {
    // Straight through the middle: bend sideways instead.
    const ex = b.x - a.x, ey = b.y - a.y, ez = b.z - a.z;
    dx = -ey; dy = ex; dz = ez * 0; d = Math.hypot(dx, dy, dz) || 1;
  }
  const length = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) * amount;
  return { x: mid.x + dx / d * length, y: mid.y + dy / d * length, z: mid.z + dz / d * length };
}
