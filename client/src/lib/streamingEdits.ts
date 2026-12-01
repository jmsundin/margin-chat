/**
 * Editing AI text while it is still being written.
 *
 * The answer streams onto the end of its block. When the person edits that block, the editor sends the block as it
 * showed it plus their change, but more words may have arrived in the meantime. The editor's copy remembers what it
 * started from, so those words are added back after the person's edit instead of either side being lost.
 */
const bases = new WeakMap<object, string>();

/** `edited` is the editor's new copy of a streaming block that showed `base` before the person changed it. */
export function markStreamingEdit(edited: { content: string }, base: string) {
  bases.set(edited, base);
}

/** The block's text after an edit from the editor, given what the stream has written into `stored` by now. */
export function mergeStreamingEdit(edited: { content: string }, stored: { content: string }): string {
  if (edited.content === stored.content) return stored.content;
  const base = bases.get(edited);
  // Not an edit the editor made (an older copy of the block): the stream's text stands.
  if (base === undefined) return stored.content;
  return stored.content.startsWith(base) ? edited.content + stored.content.slice(base.length) : edited.content;
}
