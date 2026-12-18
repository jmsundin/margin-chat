/**
 * Editing a Markdown (GFM) table in place: where each cell sits in the table's
 * Markdown, and the smallest text changes that set a cell or add and remove
 * rows and columns. Changes are small on purpose, so highlights and margin
 * notes on other cells keep their place.
 */

export interface TableSpan { from: number; to: number }
/** One replacement in the table's Markdown, in offsets of the text before any change. */
export interface TableChange { from: number; to: number; insert: string }

interface TableLine {
  from: number;
  to: number;
  /** The text between pipes, one per cell, pipes left out. */
  segments: TableSpan[];
}
export interface MarkdownTable {
  /** Header first, then the body rows; the delimiter row is left out. */
  rows: TableLine[];
  delimiter: TableLine;
  columns: number;
}

function readLine(markdown: string, from: number, to: number): TableLine {
  let start = from;
  while (start < to && /[ \t]/.test(markdown[start])) start += 1;
  let end = to;
  while (end > start && /\s/.test(markdown[end - 1])) end -= 1;
  if (markdown[start] === "|") start += 1;
  const segments: TableSpan[] = [];
  let segmentFrom = start;
  for (let index = start; index < end; index += 1) {
    if (markdown[index] === "\\") { index += 1; continue; }
    if (markdown[index] !== "|") continue;
    segments.push({ from: segmentFrom, to: index });
    segmentFrom = index + 1;
  }
  // Text after the last pipe is a cell of its own only when the row doesn't end with a pipe.
  if (segmentFrom < end || !segments.length) segments.push({ from: segmentFrom, to: end });
  return { from, to, segments };
}

const DELIMITER = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

/** Reads a table's rows and cells, or null when the Markdown isn't one table. */
export function parseMarkdownTable(markdown: string): MarkdownTable | null {
  const lines: TableLine[] = [];
  let from = 0;
  while (from <= markdown.length) {
    const next = markdown.indexOf("\n", from);
    const to = next < 0 ? markdown.length : next;
    if (markdown.slice(from, to).trim()) lines.push(readLine(markdown, from, to));
    else if (lines.length && markdown.slice(to).trim()) return null;
    if (next < 0) break;
    from = next + 1;
  }
  if (lines.length < 2 || !DELIMITER.test(markdown.slice(lines[1].from, lines[1].to))) return null;
  return { rows: [lines[0], ...lines.slice(2)], delimiter: lines[1], columns: lines[0].segments.length };
}

/** The cell's own text in the table's Markdown, without the spaces around it. */
export function tableCellSpan(markdown: string, table: MarkdownTable, row: number, column: number): TableSpan | null {
  const segment = table.rows[row]?.segments[column];
  if (!segment) return null;
  let { from, to } = segment;
  while (from < to && /\s/.test(markdown[from])) from += 1;
  while (to > from && /\s/.test(markdown[to - 1])) to -= 1;
  // An empty cell keeps its place after the space that follows its pipe.
  if (from === to) from = to = Math.min(segment.from + 1, segment.to);
  return { from, to };
}

/** What a cell shows for editing: its Markdown, with `\|` read as the pipe it stands for. */
export function tableCellText(markdown: string, table: MarkdownTable, row: number, column: number) {
  const span = tableCellSpan(markdown, table, row, column);
  return span ? markdown.slice(span.from, span.to).replace(/\\\|/g, "|") : "";
}

/** Typed text as one cell's Markdown: one line, and a pipe never ends the cell. */
export function tableCellSource(text: string) {
  return text.replace(/\s*\n\s*/g, " ").replace(/\\\|/g, "|").replace(/\|/g, "\\|").trim();
}

/** An offset in a cell's editing text, as an offset in its Markdown (which spells a pipe `\|`). */
export function tableCellSourceOffset(source: string, offset: number) {
  let shown = 0;
  for (let index = 0; index < source.length; index += 1) {
    if (shown >= offset) return index;
    if (source[index] === "\\" && source[index + 1] === "|") index += 1;
    shown += 1;
  }
  return source.length;
}

/** One replacement that turns `before` into `after`, keeping what they share at both ends. */
function difference(before: string, after: string, at: number): TableChange | null {
  if (before === after) return null;
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
  return { from: at + start, to: at + before.length - end, insert: after.slice(start, after.length - end) };
}

/** Sets a cell's text (already as Markdown, see tableCellSource). */
export function setTableCell(markdown: string, table: MarkdownTable, row: number, column: number, source: string): TableChange[] {
  const line = table.rows[row];
  if (!line || column < 0 || column >= table.columns) return [];
  const segment = line.segments[column];
  if (!segment) {
    // A row shorter than the header gets its missing cells first.
    const last = line.segments[line.segments.length - 1];
    return [{ from: last.to, to: last.to, insert: `${"|  ".repeat(column - line.segments.length)}| ${source} ` }];
  }
  const change = difference(markdown.slice(segment.from, segment.to), source ? ` ${source} ` : "  ", segment.from);
  return change ? [change] : [];
}

const emptyRow = (columns: number) => `|${"  |".repeat(columns)}`;

/** A new empty row under `row` (0 is the header). */
export function addTableRow(markdown: string, table: MarkdownTable, row: number): TableChange[] {
  const line = row <= 0 ? table.delimiter : table.rows[Math.min(row, table.rows.length - 1)];
  return [{ from: line.to, to: line.to, insert: `\n${emptyRow(table.columns)}` }];
}

/** Removes a body row; the header stays. */
export function deleteTableRow(markdown: string, table: MarkdownTable, row: number): TableChange[] {
  const line = table.rows[row];
  if (row <= 0 || !line) return [];
  const previous = row === 1 ? table.delimiter : table.rows[row - 1];
  return [{ from: previous.to, to: line.to, insert: "" }];
}

/** A new empty column after `column`. */
export function addTableColumn(markdown: string, table: MarkdownTable, column: number): TableChange[] {
  const changes: TableChange[] = [];
  for (const line of [table.rows[0], table.delimiter, ...table.rows.slice(1)]) {
    const cell = line === table.delimiter ? "| --- " : "|  ";
    const segment = line.segments[column];
    // A row too short to reach the column shows empty cells there already.
    // A row that ends without a pipe needs one, or its new last cell would read as nothing.
    if (segment) changes.push({ from: segment.to, to: segment.to, insert: markdown[segment.to] === "|" ? cell : `${cell.startsWith("| -") ? " " : ""}${cell}|` });
  }
  return changes;
}

/** Removes a column, unless it is the only one. */
export function deleteTableColumn(markdown: string, table: MarkdownTable, column: number): TableChange[] {
  if (table.columns <= 1 || column < 0 || column >= table.columns) return [];
  const changes: TableChange[] = [];
  for (const line of [table.rows[0], table.delimiter, ...table.rows.slice(1)]) {
    const segment = line.segments[column];
    if (!segment) continue;
    // The cell goes with the pipe before it, or the one after it when the row starts without a pipe.
    if (markdown[segment.from - 1] === "|" && segment.from - 1 >= line.from) changes.push({ from: segment.from - 1, to: segment.to, insert: "" });
    else changes.push({ from: segment.from, to: Math.min(segment.to + 1, line.to), insert: "" });
  }
  return changes;
}

export function applyTableChanges(markdown: string, changes: TableChange[]) {
  let result = markdown;
  for (const change of [...changes].sort((left, right) => right.from - left.from)) result = result.slice(0, change.from) + change.insert + result.slice(change.to);
  return result;
}

/**
 * Where each character of a rendered table comes from in its Markdown, or -1
 * for spacing between cells. Each rendered character is matched to the next
 * same character of the source, so cell pipes, emphasis marks and the
 * delimiter row are never part of a passage.
 */
export function renderedTablePositions(markdown: string, rendered: string) {
  const delimiterFrom = markdown.indexOf("\n") + 1;
  const delimiterTo = delimiterFrom > 0 ? markdown.indexOf("\n", delimiterFrom) : -1;
  const positions: number[] = [];
  let cursor = 0;
  for (let index = 0; index < rendered.length; index += 1) {
    const character = rendered[index];
    let found = /\s/.test(character) ? -1 : markdown.indexOf(character, cursor);
    if (found >= delimiterFrom && found < delimiterTo) found = markdown.indexOf(character, delimiterTo);
    positions.push(found);
    if (found >= 0) cursor = found + 1;
  }
  return positions;
}

/** The rendered characters a passage of the table's Markdown covers, as [from, to), or null when none show. */
export function renderedTableRange(positions: number[], span: TableSpan): TableSpan | null {
  let first = -1, last = -1;
  for (let index = 0; index < positions.length; index += 1) {
    if (positions[index] < span.from || positions[index] >= span.to) continue;
    if (first < 0) first = index;
    last = index;
  }
  return first < 0 ? null : { from: first, to: last + 1 };
}
