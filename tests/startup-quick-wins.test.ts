import { describe, expect, test } from "bun:test";
import { createEmptyState } from "../client/src/initialState";
import { getEditableDocument } from "../client/src/lib/editableDocument";
import { mayHoldFlashcards, parseFlashcards } from "../client/src/lib/flashcards";
import { findBlockLatexStart } from "../client/src/lib/latexSyntax";
import { buildWordIndex, buildWordIndexInSlices, relatedByWords } from "../client/src/lib/relatedDocuments";
import type { Conversation } from "../client/src/types";

const at = "2026-12-01T01:00:00.000Z";
function doc(id: string, title: string, text: string): Conversation {
  const root = createEmptyState().conversations[createEmptyState().rootId];
  return { ...root, id, title, parentId: null, childIds: [], messages: [], kind: "note", updatedAt: at,
    document: { schemaVersion: 1, prompts: [], generations: [], blocks: [{ id: `${id}-b`, kind: "markdown", content: text, createdAt: at, updatedAt: at }] } } as Conversation;
}
const TOPICS = ["sleep spindles and memory replay in the hippocampus", "rapamycin dose and mTOR signalling in mice", "glymphatic clearance of waste during slow wave sleep",
  "garden planting schedule for tomatoes and basil", "senolytic drugs clearing senescent cells in aged tissue"];
const vault = () => ({ conversations: Object.fromEntries(Array.from({ length: 40 }, (_, at) => doc(`d${at}`, `Note ${at}`,
  `${TOPICS[at % TOPICS.length]}. ${TOPICS[(at * 3 + 1) % TOPICS.length]} with extra detail number ${at}.`)).map((d) => [d.id, d])) });

describe("work moved out of startup", () => {
  test("the word index built in slices equals the one built in one go, and stops when asked", async () => {
    let pauses = 0;
    const sliced = await buildWordIndexInSlices(vault(), async () => { pauses++; }, () => false, -1);
    const whole = buildWordIndex(vault());
    expect(pauses).toBe(40);
    expect(sliced).not.toBeNull();
    for (const id of ["d0", "d7", "d23"]) expect(relatedByWords(sliced!, id, new Set())).toEqual(relatedByWords(whole, id, new Set()));
    expect(await buildWordIndexInSlices(vault(), async () => {}, () => true, -1)).toBeNull();
  });

  test("a note is only read for flashcards when it could hold one", () => {
    const cards = ["Capital of France :: Paris", "mTOR ::: mechanistic target of rapamycin", "What is sleep for?\n?\nMemory and repair", "Front\n??\nBack"];
    for (const text of cards) { expect(parseFlashcards("d", text).length).toBeGreaterThan(0); expect(mayHoldFlashcards(text)).toBe(true); }
    expect(mayHoldFlashcards("Plain notes about sleep? Nothing to study here.")).toBe(false);
    expect(parseFlashcards("d", "Plain notes about sleep? Nothing to study here.")).toEqual([]);
  });

  test("a note's editable form is worked out once per version of the note", () => {
    const note = doc("n", "Note", "Some text");
    expect(getEditableDocument(note)).toBe(getEditableDocument(note));
    expect(getEditableDocument({ ...note })).toEqual(getEditableDocument(note));
  });

  test("text with no math markers has no math block", () => {
    expect(findBlockLatexStart("plain text with $5 and $6 prices\n".repeat(50))).toBeUndefined();
  });
});
