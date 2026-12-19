/**
 * A published document's text, as the people with its link edit it: a list of
 * paragraphs (blocks), each with a stable id. Two people may change it at once,
 * so a save made against an older version is merged paragraph by paragraph:
 * a paragraph only one side changed takes that change, and when both changed
 * the same paragraph, both versions are kept, one after the other. Nothing
 * anyone typed is ever dropped by a merge.
 */

export const PUBLISHED_BLOCK_ID = /^[A-Za-z0-9_:.-]{1,200}$/u;

/**
 * `theirs` with the edits `mine` made to `base` applied on top. `newId` names
 * the copy kept when both sides changed one paragraph.
 */
export function mergeBlockEdits(base, mine, theirs, { newId }) {
  const baseById = new Map(base.map((block) => [block.id, block]));
  const result = theirs.map((block) => ({ id: block.id, content: block.content }));
  const at = (id) => result.findIndex((block) => block.id === id);
  const taken = new Set(result.map((block) => block.id));
  const freshId = (wanted) => {
    let id = wanted && !taken.has(wanted) ? wanted : newId();
    while (taken.has(id)) id = newId();
    taken.add(id);
    return id;
  };
  // Paragraphs this side deleted go, unless the other side changed them meanwhile.
  const mineIds = new Set(mine.map((block) => block.id));
  for (const block of base) {
    if (mineIds.has(block.id)) continue;
    const index = at(block.id);
    if (index >= 0 && result[index].content === block.content) result.splice(index, 1);
  }
  // Walk this side's paragraphs in order, placing each new one after the last one already placed.
  let anchor = null;
  const insertAfter = (content, wanted) => {
    const index = anchor === null ? 0 : at(anchor) + 1;
    const id = freshId(wanted);
    result.splice(index, 0, { id, content });
    anchor = id;
  };
  for (const block of mine) {
    const before = baseById.get(block.id);
    const index = at(block.id);
    if (!before) {
      // New on this side.
      insertAfter(block.content, block.id);
      continue;
    }
    if (block.content === before.content) {
      if (index >= 0) anchor = block.id;
      continue;
    }
    if (index < 0) {
      // The other side deleted a paragraph this side was changing: keep this side's text.
      insertAfter(block.content, block.id);
      continue;
    }
    anchor = block.id;
    const current = result[index];
    if (current.content === before.content) current.content = block.content;
    else if (current.content !== block.content) insertAfter(block.content, null);
  }
  return result;
}

/** True when two block lists read the same, ids and text. */
export function sameBlocks(left, right) {
  return left.length === right.length && left.every((block, index) => block.id === right[index].id && block.content === right[index].content);
}
