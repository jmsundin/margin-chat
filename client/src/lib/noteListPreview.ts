/**
 * What a note shows when its row is opened in the phone's list of notes: its first paragraph, read in place
 * without leaving the page. "Show the rest" then shows the whole note.
 */
export const NOTE_PREVIEW_CHARS = 320;

/** A note's words as plain text: without the markdown that starts a line (#, -, >, 1.) or marks emphasis. */
export function plainNoteText(text: string): string {
  return text.replace(/\r\n?/g, "\n").split("\n")
    .map((line) => line.replace(/^\s*(?:#{1,6}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|>\s*|\d+[.)]\s+)/, "").replace(/[*_`~]+/g, "").trimEnd())
    .join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** The first paragraph, cut at a word when it runs long. `more` says whether the note has words beyond it. */
export function noteListPreview(text: string, limit = NOTE_PREVIEW_CHARS): { shown: string; more: boolean } {
  const plain = plainNoteText(text);
  const first = plain.split(/\n\s*\n/)[0] ?? "";
  if (first.length <= limit) return { shown: first, more: plain.length > first.length };
  const cut = first.slice(0, limit);
  const space = cut.lastIndexOf(" ");
  return { shown: `${(space > limit * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`, more: true };
}

/** The order of the list: notes about the whole page first, then notes by where their passage is on the page. */
export function orderNoteRows<Row extends { top: number | null }>(rows: Row[]): Row[] {
  return rows.map((row, index) => ({ row, index }))
    .sort((a, b) => (a.row.top === null ? -1 : 0) - (b.row.top === null ? -1 : 0) || (a.row.top ?? 0) - (b.row.top ?? 0) || a.index - b.index)
    .map(({ row }) => row);
}
