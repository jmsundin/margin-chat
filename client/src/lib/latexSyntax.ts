import { Marked, type TokenizerAndRendererExtension } from "marked";

// Finding and lexing formulas needs no KaTeX, so modules on the startup path
// import this file; only rendering (./latex) loads KaTeX.

export type LatexToken = {
  raw: string;
  latex: string;
  displayMode: boolean;
  delimiter: "$" | "$$" | "\\(" | "\\[";
};

function escapedAt(source: string, index: number) {
  let slashes = 0;
  while (index > 0 && source[--index] === "\\") slashes += 1;
  return slashes % 2 === 1;
}

/** Parse a delimited formula at the current Markdown cursor, preserving its source. */
export function readLatexAtStart(source: string, displayMode?: boolean): LatexToken | null {
  const delimiter = source.startsWith("$$") ? "$$"
    : source.startsWith("\\[") ? "\\["
    : source.startsWith("\\(") ? "\\("
    : source.startsWith("$") ? "$" : null;
  if (!delimiter) return null;
  const display = delimiter === "$$" || delimiter === "\\[";
  if (displayMode !== undefined && displayMode !== display) return null;
  if (delimiter === "$" && /\s/.test(source[1] ?? "")) return null;
  const closer = delimiter === "\\[" ? "\\]" : delimiter === "\\(" ? "\\)" : delimiter;
  let end = delimiter.length;
  while ((end = source.indexOf(closer, end)) !== -1) {
    if (escapedAt(source, end)) { end += closer.length; continue; }
    const latex = source.slice(delimiter.length, end);
    if (!latex.trim() || !display && /[\r\n]/.test(latex)) return null;
    // "\[\[Title\]\]" is an escaped wiki link that older document saves wrote, not an equation.
    if (delimiter === "\\[" && /^\\?\[/.test(latex)) return null;
    // Do not turn prices such as "$5 and $10" into a formula, or jump over
    // another dollar sign looking for a later, unrelated equation's closer.
    if (delimiter === "$" && (/\s/.test(source[end - 1]) || /\d/.test(source[end + 1] ?? "") || source[end + 1] === "$")) return null;
    return { raw: source.slice(0, end + closer.length), latex, displayMode: display, delimiter };
  }
  return null;
}

/**
 * Inline math inside a line. "\[" only opens display math at the start of a
 * line (see readBlockLatex): mid-line it is an escaped bracket, as in "\[1\]".
 */
export function readInlineLatexAtStart(source: string, displayMode?: boolean): LatexToken | null {
  const math = readLatexAtStart(source, displayMode);
  return math?.delimiter === "\\[" ? null : math;
}

/** Marked handles code spans/fences first; this locates unescaped inline math in its text. */
export function findLatexStart(source: string, displayMode?: boolean): number {
  for (let index = source.search(/[$\\]/); index !== -1 && index < source.length; index += 1) {
    if ((source[index] === "$" || source[index] === "\\") && !escapedAt(source, index) && readInlineLatexAtStart(source.slice(index), displayMode)) return index;
  }
  return -1;
}

/** Display math that starts a line and ends its line, as Marked block extensions need. */
export function readBlockLatex(source: string): (LatexToken & { indent: string; trailing: string }) | null {
  const indent = /^ {0,3}/.exec(source)![0];
  const math = readLatexAtStart(source.slice(indent.length), true);
  if (!math) return null;
  const trailing = /^[ \t]*(?:\r?\n|$)/.exec(source.slice(indent.length + math.raw.length));
  return trailing ? { ...math, indent, trailing: trailing[0] } : null;
}

/** Only line starts can open block math, so a paragraph is never split mid-line. */
export function findBlockLatexStart(source: string): number | undefined {
  // Marked asks this for the rest of the document at every paragraph. Most notes hold no display math at all.
  if (!source.includes("$$") && !source.includes("\\[")) return undefined;
  for (const match of source.matchAll(/(?:^|\n) {0,3}(?:\$\$|\\\[)/g)) {
    const start = match.index! + (match[0].startsWith("\n") ? 1 : 0);
    if (readBlockLatex(source.slice(start))) return start;
  }
  return undefined;
}

/** Formula tokenizers; `render` turns a token into HTML when Markdown is rendered. */
export function createLatexMarkedExtensions(render: (latex: string, displayMode: boolean, source: string) => string): TokenizerAndRendererExtension[] {
  return [
    {
      name: "latexBlock", level: "block",
      start(source) { return findBlockLatexStart(source); },
      tokenizer(source) {
        const math = readBlockLatex(source);
        if (!math) return undefined;
        const { indent, trailing, ...token } = math;
        return { ...token, type: "latexBlock", raw: indent + math.raw + trailing };
      },
      renderer(token) { return `${render(token.latex, true, token.raw)}\n`; },
    },
    {
      name: "latexInline", level: "inline",
      start(source) { return findLatexStart(source); },
      tokenizer(source) {
        const math = readInlineLatexAtStart(source);
        return math ? { ...math, type: "latexInline" } : undefined;
      },
      renderer(token) { return render(token.latex, token.displayMode, token.raw); },
    },
  ];
}

/** Shared lexer prevents display formulas with blank lines from being split apart.
 * It only lexes; rendering goes through ./latex. */
export const latexMarkdownLexer = new Marked({ gfm: true, extensions: createLatexMarkedExtensions((_latex, _display, source) => source) });
