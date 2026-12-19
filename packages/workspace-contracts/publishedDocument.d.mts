export interface PublishedBlock { id: string; content: string }
export const PUBLISHED_BLOCK_ID: RegExp;
/** `theirs` with the edits `mine` made to `base` applied on top; a paragraph both changed is kept twice. */
export function mergeBlockEdits(base: ReadonlyArray<PublishedBlock>, mine: ReadonlyArray<PublishedBlock>, theirs: ReadonlyArray<PublishedBlock>,
  options: { newId: () => string }): PublishedBlock[];
export function sameBlocks(left: ReadonlyArray<PublishedBlock>, right: ReadonlyArray<PublishedBlock>): boolean;
