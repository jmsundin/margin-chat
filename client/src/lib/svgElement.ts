/** The end of the `<svg>` element that opens at `start`, counting nested ones; -1 when it never closes. */
export function svgElementEnd(source: string, start: number) {
  const tags = /<(\/?)svg\b[^>]*?(\/?)>/giu;
  tags.lastIndex = start;
  let depth = 0;
  for (let match = tags.exec(source); match; match = tags.exec(source)) {
    if (match[1]) depth -= 1;
    else if (!match[2]) depth += 1;
    if (depth === 0) return match.index + match[0].length;
  }
  return -1;
}
