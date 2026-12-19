export type MarkdownEdit = {
  from: number;
  insert: string;
  selection: number;
  to: number;
};

type LineContext = {
  end: number;
  start: number;
  value: string;
};

const LIST_PATTERN = /^(\s*)([-+*]|\d+[.)])(\s+)(\[[ xX]\](?:\s+|$))?(.*)$/;
const QUOTE_PATTERN = /^(\s{0,3}(?:>\s*)+)(.*)$/;
const FENCE_PATTERN = /^(\s{0,3})(`{3,}|~{3,})([^`]*)$/;

function getLineContext(value: string, cursor: number): LineContext {
  const safeCursor = Math.max(0, Math.min(cursor, value.length));
  const start = value.lastIndexOf("\n", Math.max(0, safeCursor - 1)) + 1;
  const nextNewline = value.indexOf("\n", safeCursor);
  const end = nextNewline === -1 ? value.length : nextNewline;

  return { end, start, value: value.slice(start, end) };
}

function isFenceClose(line: string, marker: string) {
  const trimmed = line.trim();
  return (
    trimmed.length >= marker.length &&
    [...trimmed].every((character) => character === marker[0])
  );
}

function isInsideFenceBefore(value: string, lineStart: number) {
  const precedingLines = value.slice(0, lineStart).split("\n");
  let openMarker: string | null = null;

  for (const line of precedingLines) {
    if (openMarker) {
      if (isFenceClose(line, openMarker)) openMarker = null;
      continue;
    }

    openMarker = line.match(FENCE_PATTERN)?.[2] ?? null;
  }

  return Boolean(openMarker);
}

function hasClosingFence(value: string, lineEnd: number, marker: string) {
  return value
    .slice(lineEnd)
    .split("\n")
    .slice(1)
    .some((line) => isFenceClose(line, marker));
}

function getNextListMarker(marker: string) {
  const ordered = marker.match(/^(\d+)([.)])$/);
  return ordered ? `${Number(ordered[1]) + 1}${ordered[2]}` : marker;
}

function isTableDelimiter(line: string) {
  const cells = line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|");
  return cells.length > 0 && cells.every((cell) => /^\s*:?-{3,}:?\s*$/.test(cell));
}

function isTableLine(value: string, line: LineContext) {
  if (!line.value.includes("|")) return false;
  const previousStart = value.lastIndexOf("\n", Math.max(0, line.start - 2)) + 1;
  const previous = value.slice(previousStart, Math.max(previousStart, line.start - 1));
  const nextEnd = value.indexOf("\n", line.end + 1);
  const next = value.slice(line.end + 1, nextEnd === -1 ? value.length : nextEnd);
  return isTableDelimiter(previous) || isTableDelimiter(next) || isTableDelimiter(line.value);
}

/** A nested item's marker one level out: at its parent's depth, numbered on from its parent, a task if the parent is one. */
function outdentedPrefix(value: string, lineStart: number, list: RegExpMatchArray) {
  const depth = columns(list[1]);
  const above = value.slice(0, Math.max(0, lineStart - 1)).split("\n").reverse();
  for (const text of lineStart ? above : []) {
    const parent = parseList(text);
    if (!parent) { if (text.trim()) break; continue; }
    if (columns(parent.indent) < depth) return `${parent.indent}${getNextListMarker(parent.marker)} ${parent.task ? "[ ] " : ""}`;
  }
  return `${list[2]}${list[3]}${list[4] ?? ""}`;
}

/** Returns the Markdown-aware edit for Enter, or null to use CodeMirror's default. */
export function getMarkdownEnterEdit(value: string, cursor: number): MarkdownEdit | null {
  const line = getLineContext(value, cursor);
  const beforeCursor = line.value.slice(0, cursor - line.start);
  const afterCursor = line.value.slice(cursor - line.start);
  const fence = line.value.match(FENCE_PATTERN);

  if (
    fence &&
    cursor === line.end &&
    !isInsideFenceBefore(value, line.start) &&
    !hasClosingFence(value, line.end, fence[2])
  ) {
    const insert = `\n\n${fence[1]}${fence[2]}`;
    return { from: cursor, insert, selection: cursor + 1, to: cursor };
  }

  // Inside a fence, Enter is ordinary editor behavior, except that an indented line's new line keeps its indentation.
  if (isInsideFenceBefore(value, line.start)) {
    const code = codeLineBreak(value, cursor);
    return code.insert === "\n" ? null : code;
  }

  const list = line.value.match(LIST_PATTERN);
  if (list && cursor >= line.start + line.value.length - list[5].length) {
    const prefixLength = list[1].length + list[2].length + list[3].length + (list[4]?.length ?? 0);
    if (!list[5].trim() && !afterCursor.trim()) {
      // An empty item inside another steps out a level, like a notes app; at the top it ends the list.
      const outdented = list[1] ? outdentedPrefix(value, line.start, list) : "";
      return {
        from: line.start,
        insert: outdented,
        selection: line.start + outdented.length,
        to: line.start + prefixLength,
      };
    }

    const nextPrefix = `${list[1]}${getNextListMarker(list[2])}${list[3]}${list[4] ? "[ ] " : ""}`;
    const insert = `\n${nextPrefix}`;
    return { from: cursor, insert, selection: cursor + insert.length, to: cursor };
  }

  const quote = line.value.match(QUOTE_PATTERN);
  if (quote && cursor >= line.start + quote[1].length) {
    if (!quote[2].trim() && !afterCursor.trim()) {
      const segments = [...quote[1].matchAll(/>\s*/g)];
      const lastSegment = segments.at(-1);
      if (!lastSegment || lastSegment.index === undefined) return null;
      return {
        from: line.start + lastSegment.index,
        insert: "",
        selection: line.start + lastSegment.index,
        to: line.start + quote[1].length,
      };
    }

    const insert = `\n${quote[1]}`;
    return { from: cursor, insert, selection: cursor + insert.length, to: cursor };
  }

  if (cursor === line.end && isTableLine(value, line)) {
    const cells = line.value.trim().replace(/^\|/, "").replace(/\|$/, "").split("|");
    if (cells.every((cell) => !cell.trim())) {
      return {
        from: line.start,
        insert: "",
        selection: line.start,
        to: line.end,
      };
    }
    const columnCount = Math.max(
      cells.length,
      1,
    );
    const emptyRow = `| ${Array.from({ length: columnCount }, () => "").join(" | ")} |`;
    const insert = `\n${emptyRow}`;
    return { from: cursor, insert, selection: cursor + 3, to: cursor };
  }

  // Keep the exact text before the cursor observable for future block rules.
  void beforeCursor;
  return null;
}

/** A new line in code that starts with the same spaces and tabs as the current line, up to the caret. */
export function codeLineBreak(value: string, cursor: number): MarkdownEdit {
  const line = getLineContext(value, cursor);
  const indent = /^[ \t]*/.exec(line.value.slice(0, cursor - line.start))?.[0] ?? "";
  const insert = `\n${indent}`;
  return { from: cursor, insert, selection: cursor + insert.length, to: cursor };
}

/** Removes an empty Markdown continuation marker before normal Backspace behavior. */
export function getMarkdownBackspaceEdit(value: string, cursor: number): MarkdownEdit | null {
  const line = getLineContext(value, cursor);
  const list = line.value.match(LIST_PATTERN);

  if (list) {
    const prefixLength = list[1].length + list[2].length + list[3].length + (list[4]?.length ?? 0);
    if (cursor === line.start + prefixLength) {
      // At the start of an item's text: a nested item steps out a level, a top-level one loses its marker.
      const outdented = list[1] ? outdentedPrefix(value, line.start, list) : "";
      return {
        from: line.start,
        insert: outdented,
        selection: line.start + outdented.length,
        to: line.start + prefixLength,
      };
    }
  }

  const quote = line.value.match(QUOTE_PATTERN);
  if (quote && !quote[2].trim() && cursor === line.start + quote[1].length) {
    const segments = [...quote[1].matchAll(/>\s*/g)];
    const lastSegment = segments.at(-1);
    if (!lastSegment || lastSegment.index === undefined) return null;
    return {
      from: line.start + lastSegment.index,
      insert: "",
      selection: line.start + lastSegment.index,
      to: line.start + quote[1].length,
    };
  }

  return null;
}

/** The kinds of line the writing bar's line keys turn a line into, or back out of. */
export type LineKind = "bullet" | "number" | "task" | "quote" | "heading";
/** One replacement in the text, positions in the text before any change. */
export type TextChange = { from: number; to: number; insert: string };

type ParsedLine = { start: number; text: string };
type ListLine = { indent: string; marker: string; space: string; task: string; content: string };

function linesOf(value: string): ParsedLine[] {
  const lines: ParsedLine[] = [];
  let start = 0;
  for (const text of value.split("\n")) { lines.push({ start, text }); start += text.length + 1; }
  return lines;
}

function lineIndexAt(lines: ParsedLine[], position: number) {
  let low = 0, high = lines.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (lines[middle].start <= position) low = middle; else high = middle - 1;
  }
  return low;
}

function parseList(text: string): ListLine | null {
  const match = LIST_PATTERN.exec(text);
  return match ? { indent: match[1], marker: match[2], space: match[3], task: match[4] ?? "", content: match[5] } : null;
}

const columns = (indent: string) => [...indent].reduce((total, char) => total + (char === "\t" ? 4 : 1), 0);
const isOrdered = (marker: string) => /^\d/.test(marker);

/** The lines a selection touches: a selection ending at the very start of a line leaves that line out. */
function touchedLines(lines: ParsedLine[], from: number, to: number) {
  const first = lineIndexAt(lines, from);
  let last = lineIndexAt(lines, to);
  if (last > first && lines[last].start === to) last -= 1;
  return { first, last };
}

/** Each changed line becomes one change: only the part between its unchanged start and end. */
function lineChanges(lines: ParsedLine[], next: string[]): TextChange[] {
  const changes: TextChange[] = [];
  lines.forEach((line, index) => {
    const after = next[index];
    if (after === line.text) return;
    let head = 0;
    while (head < line.text.length && head < after.length && line.text[head] === after[head]) head += 1;
    let tail = 0;
    while (tail < line.text.length - head && tail < after.length - head && line.text[line.text.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1;
    changes.push({ from: line.start + head, to: line.start + line.text.length - tail, insert: after.slice(head, after.length - tail) });
  });
  return changes;
}

/** Where a position lands after the changes (sorted, not overlapping). A position at a change's start stays before its insert, unless `after`. */
export function mapThroughChanges(position: number, changes: TextChange[], after = false) {
  let shift = 0;
  for (const change of changes) {
    if (change.from > position || (change.from === position && change.to === position && !after)) break;
    if (change.to > position) return change.from + shift + (after ? change.insert.length : 0);
    shift += change.insert.length - (change.to - change.from);
  }
  return position + shift;
}

/**
 * Numbers ordered items 1, 2, 3… again in each run (same depth, no blank line or shallower line between) that holds one
 * of the given lines or starts right after it.
 */
function renumber(next: string[], touched: Set<number>) {
  const done = new Set<number>();
  for (const index of [...touched].sort((a, b) => a - b)) {
    for (const seed of [index, index + 1]) {
      const item = seed < next.length ? parseList(next[seed]) : null;
      if (!item || !isOrdered(item.marker) || done.has(seed)) continue;
      const depth = columns(item.indent);
      // Back up to the run's first item.
      let first = seed;
      for (let at = seed - 1; at >= 0; at -= 1) {
        const above = parseList(next[at]);
        if (!above || !next[at].trim()) break;
        const aboveDepth = columns(above.indent);
        if (aboveDepth > depth) continue;
        if (aboveDepth < depth || !isOrdered(above.marker)) break;
        first = at;
      }
      // A nested list counts from 1, and so does what's left below a line taken out of a list; otherwise a list keeps
      // the number it starts at.
      let count = depth || (first === seed && !touched.has(seed)) ? 1 : Number(/^\d+/.exec(parseList(next[first])!.marker)![0]);
      for (let at = first; at < next.length; at += 1) {
        const line = parseList(next[at]);
        if (!line || !next[at].trim()) break;
        const lineDepth = columns(line.indent);
        if (lineDepth > depth) continue;
        if (lineDepth < depth || !isOrdered(line.marker)) break;
        const marker = `${count}${line.marker.slice(-1)}`;
        if (marker !== line.marker) next[at] = `${line.indent}${marker}${line.space}${line.task}${line.content}`;
        done.add(at);
        count += 1;
      }
    }
  }
}

function kindOfLine(text: string): LineKind | null {
  const list = parseList(text);
  if (list) return list.task ? "task" : isOrdered(list.marker) ? "number" : "bullet";
  if (/^\s{0,3}>/.test(text)) return "quote";
  if (/^\s{0,3}#{1,6}(\s|$)/.test(text)) return "heading";
  return null;
}

/** The line with its list marker, quote mark or heading mark taken off, keeping a list's indentation. */
function bareLine(text: string) {
  const list = parseList(text);
  if (list) return { indent: list.indent, content: list.content };
  const quote = QUOTE_PATTERN.exec(text);
  if (quote) return { indent: "", content: quote[2] };
  const heading = /^\s{0,3}#{1,6}(?:\s+|$)(.*)$/.exec(text);
  if (heading) return { indent: "", content: heading[1] };
  const plain = /^([ \t]*)(.*)$/.exec(text)!;
  return { indent: plain[1], content: plain[2] };
}

/**
 * The writing bar's line keys, like a notes app: they act on the whole line (every line of a selection) wherever the
 * caret is. A bullet, numbered or task key turns the lines into that kind of list, or back into plain lines when they
 * already are one; numbers follow on from the item above. The quote key toggles `> `. The heading key steps
 * a line through #, ##, ### and back to plain text.
 */
export function lineKindChanges(value: string, from: number, to: number, kind: LineKind): TextChange[] {
  const lines = linesOf(value);
  const { first, last } = touchedLines(lines, from, to);
  const next = lines.map((line) => line.text);
  const indexes: number[] = [];
  for (let index = first; index <= last; index += 1) if (first === last || lines[index].text.trim()) indexes.push(index);
  if (!indexes.length) return [];

  if (kind === "heading") {
    for (const index of indexes) {
      const level = /^\s{0,3}(#{1,6})(?:\s|$)/.exec(next[index])?.[1].length ?? 0;
      const { content } = bareLine(next[index]);
      next[index] = level >= 3 ? content : `${"#".repeat(level + 1)} ${content}`;
    }
    return lineChanges(lines, next);
  }

  const off = indexes.every((index) => kindOfLine(next[index]) === kind);
  const touched = new Set<number>();
  // Numbers follow on from an ordered item just above at the same depth.
  let count = 1;
  if (kind === "number" && !off) {
    const above = first > 0 ? parseList(next[first - 1]) : null;
    const depth = columns(bareLine(next[first]).indent);
    if (above && isOrdered(above.marker) && columns(above.indent) === depth) count = Number(/^\d+/.exec(above.marker)![0]) + 1;
  }
  for (const index of indexes) {
    const text = next[index];
    const list = parseList(text);
    const { indent, content } = bareLine(text);
    touched.add(index);
    if (off) { next[index] = kind === "quote" ? content : `${indent}${content}`; continue; }
    if (kind === "quote") { next[index] = `> ${text}`; continue; }
    // A task keeps its tick when it only changes list kind; a list keeps its depth.
    const prefix = kind === "bullet" ? "- " : kind === "task" ? `- ${list?.task.trim() || "[ ]"} ` : `${count++}. `;
    next[index] = `${indent}${prefix}${content}`;
  }
  renumber(next, touched);
  return lineChanges(lines, next);
}

/**
 * Tab and Shift+Tab on list items: an item goes under the item above (as deep as that item's text starts, so `1. `
 * items nest too), or back out to its parent's depth. Null when no touched line is a list item.
 */
export function listIndentChanges(value: string, from: number, to: number, direction: "in" | "out"): TextChange[] | null {
  const lines = linesOf(value);
  const { first, last } = touchedLines(lines, from, to);
  const next = lines.map((line) => line.text);
  const touched = new Set<number>();
  let anyList = false;
  for (let index = first; index <= last; index += 1) {
    const item = parseList(next[index]);
    if (!item) continue;
    anyList = true;
    const depth = columns(item.indent);
    let indent: string | null = null;
    if (direction === "in") {
      // Under the nearest item above at the same depth: its text column.
      for (let at = index - 1; at >= 0; at -= 1) {
        const above = parseList(next[at]);
        if (!above) { if (next[at].trim()) break; continue; }
        const aboveDepth = columns(above.indent);
        if (aboveDepth < depth) break;
        if (aboveDepth === depth) { indent = " ".repeat(depth + above.marker.length + above.space.length); break; }
      }
      // The first item of a list can't go under anything: one step in, like a plain Tab.
      indent ??= `${item.indent}  `;
    } else {
      if (!depth) continue;
      // Out to the depth of the item it sits under.
      indent = "";
      for (let at = index - 1; at >= 0; at -= 1) {
        const above = parseList(next[at]);
        if (!above) { if (next[at].trim()) break; continue; }
        if (columns(above.indent) < depth) { indent = above.indent; break; }
      }
    }
    next[index] = `${indent}${item.marker}${item.space}${item.task}${item.content}`;
    touched.add(index);
    if (index > 0) touched.add(index - 1);
  }
  if (!anyList) return null;
  renumber(next, touched);
  // Items that moved out of an ordered run leave a gap behind them: renumber the run below them too.
  for (const index of [...touched]) if (index + 1 < next.length) touched.add(index + 1);
  renumber(next, touched);
  return lineChanges(lines, next);
}
