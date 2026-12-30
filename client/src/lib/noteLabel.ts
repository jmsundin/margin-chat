/**
 * A note's first line as plain words, for one-line labels (continue rows, folded notes, breadcrumbs):
 * Markdown marks such as "## ", "- ", "**" and [[links]] are dropped, so a label reads like the note does.
 */
export function plainNoteLine(text: string, max = 120) {
  const line = text.split(/\r?\n/).map((each) => each.trim()).find(Boolean) ?? "";
  const plain = line
    .replace(/^(?:#{1,6}\s+|>\s*|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)+/, "")
    .replace(/!?\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2").replace(/!?\[\[([^\]]+)\]\]/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2").replace(/(^|[^\w*])[*_](\S(?:.*?\S)?)[*_](?=$|[^\w*])/g, "$1$2")
    .replace(/~~(.+?)~~/g, "$1").replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ").trim();
  return plain.length > max ? plain.slice(0, max) : plain;
}
