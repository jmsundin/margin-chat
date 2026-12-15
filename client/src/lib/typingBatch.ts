import type { Text, Transaction } from "@codemirror/state";
import type { DocumentBlock, Message } from "@margin-chat/workspace-contracts";
import { isDraftBlockId, reconcileDocumentBlocks } from "./continuousDocument";
import { blockIndexAt, type LiveBlock } from "./liveDocument";

/**
 * Plain typing inside a line reaches the rest of the app after a short pause instead of on every key.
 * Each send re-renders the whole workspace, which took 30-150 ms a key on a phone and made typing
 * lag, stutter and (on iOS, where a late Backspace is replayed) delete more than was pressed.
 */
export const TYPING_SEND_PAUSE_MS = 350;
/** Even while typing without a pause, what was typed is sent at least this often. */
export const TYPING_SEND_MAX_MS = 2000;

const TYPING_EVENTS = ["input.type", "delete.backward", "delete.forward"];

/**
 * The saved lines that a typed update changed in place, or null when the update has to be sent at once:
 * anything other than typing or deleting characters, a new or joined line, a line break, an empty line
 * gaining its first letter or losing its last one (its "Write here" hint follows the saved text), a
 * line not saved yet, or one the app is still writing into.
 */
export function typedInPlace(update: {
  transactions: readonly Transaction[];
  startDoc: Text;
  doc: Text;
  startLayout: readonly LiveBlock[];
  layout: readonly LiveBlock[];
  busy: (id: string) => boolean;
}): Set<string> | null {
  const { transactions, startDoc, doc, startLayout, layout } = update;
  const edits = transactions.filter((tr) => tr.docChanged);
  if (!edits.length || !edits.every((tr) => TYPING_EVENTS.some((event) => tr.isUserEvent(event)))) return null;
  if (layout.length !== startLayout.length || layout.some((block, index) => block.id !== startLayout[index].id)) return null;
  const touched = new Set<string>();
  let ok = true;
  for (const tr of edits) {
    tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
      if (!ok) return;
      if (inserted.lines > 1 || /\n/.test(tr.startState.sliceDoc(fromA, toA))) { ok = false; return; }
      const block = layout[blockIndexAt(layout, fromB)];
      if (!block || fromB < block.from || toB > block.to) { ok = false; return; }
      touched.add(block.id);
    });
  }
  if (!ok) return null;
  for (const id of touched) {
    const before = startLayout.find((block) => block.id === id);
    const after = layout.find((block) => block.id === id);
    if (!before || !after || isDraftBlockId(id) || update.busy(id)) return null;
    if (before.to <= before.from || after.to <= after.from) return null;
    if (!startDoc.sliceString(before.from, before.to).trim() || !doc.sliceString(after.from, after.to).trim()) return null;
  }
  return touched.size ? touched : null;
}

/**
 * The saved blocks with the typed lines' new text. Only the lines typed in change, so anything that came
 * in meanwhile (another tab, AI text, an undo) keeps its place and text.
 */
export function withTypedBlocks(blocks: DocumentBlock[], typed: ReadonlyMap<string, string>, sourceMessages?: ReadonlyArray<Pick<Message, "id" | "role">>): DocumentBlock[] {
  return reconcileDocumentBlocks(blocks, blocks.map((block) => {
    const markdown = typed.get(block.id);
    return { id: block.id, splitFrom: null, markdown: markdown ?? block.content, changed: markdown !== undefined && markdown !== block.content };
  }), sourceMessages);
}
