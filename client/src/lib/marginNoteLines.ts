/**
 * The lines that tie a note in the desktop margin to its passage. Every x is measured from the margin's
 * left edge (the page's text is at negative x) and every y from the top of the margin's track.
 *
 * - A note resting as its title has a faint line that stays in the gutter, the empty strip between the
 *   page's text and the margin: it starts at the gutter's page side, level with the passage, and ends at the note.
 * - The open note's line is solid and goes on to the passage itself. It leaves the gutter under the passage's
 *   first line, in the gap between two lines of text, so it never runs through words.
 */
export interface LinePoint { x: number; y: number }

/** Room kept between the end of the page's text and where a line starts in the gutter. */
export const GUTTER_TEXT_GAP = 5;
/** A line never starts closer to the margin than this, however little room the gutter has. */
export const GUTTER_MIN_REACH = 4;
/** How far under the passage's first line the open note's line runs. */
export const LINE_UNDER_TEXT = 2.5;

const round = (value: number) => Math.round(value * 10) / 10;

/** Where lines start on the page's side of the gutter: just past the text's right edge, as x from the margin's left edge. */
export function gutterStart(textRight: number, marginLeft: number): number {
  return Math.min(-GUTTER_MIN_REACH, Math.round(textRight - marginLeft) + GUTTER_TEXT_GAP);
}

/** One smooth curve between two points, level at both ends. */
function curve(from: LinePoint, to: LinePoint): string {
  const bend = (to.x - from.x) * 0.5;
  return `M${round(from.x)} ${round(from.y)} C${round(from.x + bend)} ${round(from.y)} ${round(to.x - bend)} ${round(to.y)} ${round(to.x)} ${round(to.y)}`;
}

/**
 * A resting note's line. `passageY` is the middle of the passage's first line, or null for a note about the
 * whole page, whose line runs straight from the note to the page's edge. It never goes left of `gutterX`.
 */
export function gutterLinePath(gutterX: number, passageY: number | null, note: LinePoint): string {
  const x = Math.min(gutterX, note.x);
  return curve({ x, y: passageY ?? note.y }, note);
}

/**
 * The open note's line: from the note across the gutter, then along under the passage's first line to where the
 * passage ends. `passage.end` is the x of the passage's last word on that line and `passage.bottom` the line's bottom.
 * Without a passage (a note about the whole page) it is a straight line to the page's edge.
 */
export function passageLinePath(gutterX: number, passage: { end: number; bottom: number } | null, note: LinePoint): string {
  const x = Math.min(gutterX, note.x);
  if (!passage) return curve({ x, y: note.y }, note);
  const under = passage.bottom + LINE_UNDER_TEXT;
  const end = Math.min(passage.end, x);
  return `${curve(note, { x, y: under })}${end < x ? ` L${round(end)} ${round(under)}` : ""}`;
}

/** Where the open note's line ends: the point its arrowhead is drawn at. */
export function passageLineEnd(gutterX: number, passage: { end: number; bottom: number } | null, note: LinePoint): LinePoint {
  const x = Math.min(gutterX, note.x);
  return passage ? { x: Math.min(passage.end, x), y: passage.bottom + LINE_UNDER_TEXT } : { x, y: note.y };
}

/** A small open arrowhead at the end of a line that arrives from the right. */
export function arrowHeadPath(tip: LinePoint, size = 4): string {
  return `M${round(tip.x + size)} ${round(tip.y - size * 0.75)} L${round(tip.x)} ${round(tip.y)} L${round(tip.x + size)} ${round(tip.y + size * 0.75)}`;
}
