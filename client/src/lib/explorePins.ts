import type { PreviewBox } from "./mapExploration";

/**
 * Holding the Explore map still while topics are added to it (thread "Show Wikipedia walk results
 * as they're found"). A tidy arrangement is worked out from scratch each time, so one new topic
 * moves all the others. While a walk streams topics in, every topic already on screen is pinned to
 * the spot it has, and each new topic takes the first free spot beside the topic that led to it.
 * Nothing that was placed ever moves; the person tidies the map themself afterwards.
 *
 * Pure: it knows nothing of topics, only ids, their order and their parents.
 */

export type Pins = Record<string, { x: number; y: number }>;

/** The same gaps the tree arrangement leaves between a topic and its branches (lib/mapExploration). */
const COLUMN_GAP = 48, ROW_GAP = 10;
/** Between everything held and a new starting topic placed below it. */
const ROOT_GAP = 80;

export interface PinnedInput {
  /** Every topic, each after its parent, branches of one topic together. */
  order: readonly string[];
  /** The topic a topic hangs under, or null for a starting topic. */
  parentOf(id: string): string | null;
  pins: Pins;
  /** Where the tidy arrangement would put each topic: used for a new topic that has no parent on the map. */
  fallback: ReadonlyMap<string, PreviewBox>;
  card: { width: number; height: number };
  /** For the Grid arrangement: the size of a cell. New topics fill the grid's free cells in rows. */
  grid?: { width: number; height: number };
}

/** The spots pinned so far, as a pin per box. */
export function pinsOf(boxes: Iterable<[string, PreviewBox]>): Pins {
  const pins: Pins = {};
  for (const [id, box] of boxes) pins[id] = { x: box.x, y: box.y };
  return pins;
}

/**
 * A box for every topic: pinned ones exactly where they are pinned, the rest in the first free
 * spot beside their parent, on the side facing away from the parent's own parent, going down.
 */
export function placePinned({ order, parentOf, pins, fallback, card, grid }: PinnedInput): Map<string, PreviewBox> {
  const boxes = new Map<string, PreviewBox>();
  const fresh: string[] = [];
  for (const id of order) {
    const pin = pins[id];
    if (pin) boxes.set(id, { x: pin.x, y: pin.y, ...card });
    else fresh.push(id);
  }
  if (!fresh.length) return boxes;

  if (grid) {
    const cell = (box: { x: number; y: number }) => ({ column: Math.max(0, Math.round(box.x / grid.width)), row: Math.max(0, Math.round(box.y / grid.height)) });
    // About as wide as it is tall on screen, like the tidy grid, and never narrower than it already is.
    let columns = Math.max(1, Math.ceil(Math.sqrt(order.length * 2.2)));
    for (const box of boxes.values()) columns = Math.max(columns, cell(box).column + 1);
    const taken = new Set<number>();
    for (const box of boxes.values()) { const { column, row } = cell(box); taken.add(row * columns + column); }
    let at = 0;
    for (const id of fresh) {
      while (taken.has(at)) at += 1;
      taken.add(at);
      boxes.set(id, { x: (at % columns) * grid.width, y: Math.floor(at / columns) * grid.height, ...card });
    }
    return boxes;
  }

  const middle = (box: PreviewBox) => box.x + box.width / 2;
  for (const id of fresh) {
    const parentId = parentOf(id);
    const parent = parentId ? boxes.get(parentId) : undefined;
    let x: number, y: number;
    if (parent) {
      const grandId = parentOf(parentId!);
      const grand = grandId ? boxes.get(grandId) : undefined;
      const leftward = grand ? middle(parent) < middle(grand) : false;
      x = leftward ? parent.x - COLUMN_GAP - card.width : parent.x + parent.width + COLUMN_GAP;
      y = parent.y;
    } else {
      // A new starting topic goes below everything that is held, never in among it.
      const spot = fallback.get(id);
      let lowest = -Infinity;
      for (const box of boxes.values()) lowest = Math.max(lowest, box.y + box.height);
      x = spot?.x ?? 0;
      y = Math.max(spot?.y ?? 0, Number.isFinite(lowest) ? lowest + ROOT_GAP : 0);
    }
    boxes.set(id, { x, y: firstFree(boxes.values(), x, y, card), ...card });
  }
  return boxes;
}

/** The first `y` at or below the one asked for where a card at `x` touches no other box. */
function firstFree(boxes: Iterable<PreviewBox>, x: number, y: number, card: { width: number; height: number }): number {
  const column: PreviewBox[] = [];
  for (const box of boxes) if (x < box.x + box.width + ROW_GAP && box.x < x + card.width + ROW_GAP) column.push(box);
  column.sort((a, b) => a.y - b.y);
  for (const box of column) {
    if (y < box.y + box.height + ROW_GAP && box.y < y + card.height + ROW_GAP) y = box.y + box.height + ROW_GAP;
  }
  return y;
}
