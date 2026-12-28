import { describe, expect, test } from "bun:test";
import { createEmptyState, createStandaloneNoteConversation } from "../client/src/initialState";
import { addAIChildNodes } from "../client/src/lib/aiChildNodes";
import { addMapChildNote } from "../client/src/lib/graphWorkspaceEdits";
import { getEditableDocument, updateDocumentBlock } from "../client/src/lib/editableDocument";
import { applyRoadmapChange, applyRoadmapDraft, buildRoadmapGraph, getRoadmap, makeRoadmapDocument, roadmapDraftIds } from "../client/src/lib/roadmap";
import { buildMapPath } from "../client/src/lib/mapPaths";
import { stageDocumentId } from "../client/src/lib/roadmapPage";
import { stageDocumentMarkdown } from "../client/src/lib/roadmapStageDocument";
import { foldRoadmapLessons, makeStepDocument, planRoadmapFold, unfoldRoadmapLessons } from "../client/src/lib/roadmapDocuments";
import type { AppState } from "../client/src/types";

const at = "2026-11-01T12:00:00.000Z";
const later = "2026-12-28T12:00:00.000Z";

const LESSONS = [
  ["cells", "Cells", "- Membranes\n- Organelles"],
  ["dna", "DNA", "# DNA\n\nThe double helix.\n\n## Sources\n\n- [A page](https://example.com/dna)"],
  ["genes", "Genes", "- Expression"],
  ["aging", "Aging", "- Telomeres"],
  ["repair", "Repair", "- Mismatch repair"],
] as const;

/**
 * A roadmap as they were made before steps lived in the page: a document per lesson under the roadmap,
 * each written by AI, with prerequisites saved as depends-on between the lesson documents.
 */
function olderRoadmap(): AppState {
  let state = createEmptyState();
  for (const [id, title] of [["roadmap", "Biology"], ["mine", "My reading notes"]]) {
    const note = createStandaloneNoteConversation({ createdAt: at, id, noteId: `${id}-note` });
    note.title = title;
    note.notes![0].content = id === "mine" ? "Things I read." : "";
    state.conversations[id] = note;
  }
  state.conversations.roadmap = { ...makeRoadmapDocument(state.conversations.roadmap, at),
    roadmap: { version: 1, stages: [{ id: "basics", title: "Basics" }, { id: "deep", title: "Going deeper" }], nodes: [] } };
  for (const [id, title, content] of LESSONS) {
    state = addAIChildNodes(state, "roadmap", [{ id, title, content, blockId: "", from: 0, to: 0 }],
      { now: at, createId: (prefix) => prefix === "conversation" ? id : `${id}-${prefix}` }).state;
  }
  const edit = (change: Parameters<typeof applyRoadmapChange>[2]) => { state = applyRoadmapChange(state, "roadmap", change, at).state; };
  edit({ kind: "add-node", stageId: "basics", target: { docId: "cells" }, nodeId: "n-cells" });
  edit({ kind: "add-node", stageId: "basics", target: { docId: "dna" }, nodeId: "n-dna" });
  edit({ kind: "add-node", stageId: "basics", target: { docId: "genes" }, nodeId: "n-genes" });
  edit({ kind: "add-node", stageId: "deep", target: { docId: "aging" }, nodeId: "n-aging" });
  edit({ kind: "add-node", stageId: "deep", target: { docId: "repair" }, nodeId: "n-repair" });
  // One of the user's own documents is a step too.
  edit({ kind: "add-node", stageId: "deep", target: { docId: "mine" }, nodeId: "n-mine" });
  edit({ kind: "add-prerequisite", nodeId: "n-dna", prerequisiteId: "n-cells" });
  edit({ kind: "add-prerequisite", nodeId: "n-genes", prerequisiteId: "n-dna" });
  edit({ kind: "add-prerequisite", nodeId: "n-aging", prerequisiteId: "n-genes" });
  edit({ kind: "status", nodeId: "n-cells", status: "done" });
  edit({ kind: "status", nodeId: "n-dna", status: "learning" });
  edit({ kind: "optional", nodeId: "n-repair", optional: true });
  return state;
}

let made = 0;
const createId = (prefix: string) => `${prefix}-${made += 1}`;
const documents = (state: AppState) => Object.keys(state.conversations).filter((id) => id !== "conversation-root").sort();
const pageText = (state: AppState) => getEditableDocument(state.conversations.roadmap).blocks.map((block) => block.content).filter(Boolean);
const edges = (state: AppState) => buildRoadmapGraph(getRoadmap(state.conversations.roadmap), state.conversations, "roadmap").edges.map((edge) => `${edge.from}>${edge.to}`).sort();
const steps = (state: AppState) => buildMapPath(state.conversations.roadmap, state.conversations).steps.map((step) => [step.title, step.status, step.optional]);
const writeIn = (state: AppState, id: string, text: string): AppState => {
  const conversation = state.conversations[id];
  const block = getEditableDocument(conversation).blocks[0];
  return { ...state, conversations: { ...state.conversations, [id]: updateDocumentBlock(conversation, block.id, `${block.content}\n${text}`, later) } };
};

describe("which lessons were never written in", () => {
  test("lessons AI wrote and nobody touched fold; the user's own documents never do", () => {
    const plan = planRoadmapFold(olderRoadmap(), "roadmap");
    expect(plan.lessons.map((lesson) => lesson.documentId)).toEqual(["cells", "dna", "genes", "aging", "repair"]);
    expect(plan.documents).toBe(6);
    expect(plan.kept).toEqual({ mine: "own" });
  });

  test("a lesson with a line of the user's stays a document", () => {
    const plan = planRoadmapFold(writeIn(olderRoadmap(), "genes", "- My own point"), "roadmap");
    expect(plan.lessons.map((lesson) => lesson.documentId)).toEqual(["cells", "dna", "aging", "repair"]);
    expect(plan.kept.genes).toBe("written");
  });

  test("so does one with a note, a chat, a document or a setting of its own", () => {
    const base = olderRoadmap();
    const withChild = addMapChildNote(base, { parentId: "cells", id: "cells-note", noteId: "cells-note-1", createdAt: later, content: "A margin note.", activate: false });
    expect(planRoadmapFold(withChild, "roadmap").kept.cells).toBe("written");
    const withChat = { ...base, conversations: { ...base.conversations, dna: { ...base.conversations.dna, messages: [{ id: "m1", role: "user" as const, content: "Why two strands?", createdAt: later }] } } };
    expect(planRoadmapFold(withChat, "roadmap").kept.dna).toBe("written");
    const tagged = { ...base, conversations: { ...base.conversations, aging: { ...base.conversations.aging, tags: ["favourite"] } } };
    expect(planRoadmapFold(tagged, "roadmap").kept.aging).toBe("written");
    const asked = { ...base, conversations: { ...base.conversations, repair: { ...base.conversations.repair, document: { ...getEditableDocument(base.conversations.repair),
      prompts: [{ id: "p1", content: "Explain this", createdAt: later, serviceId: base.defaultServiceId, modelId: base.defaultModelId }] } } } };
    expect(planRoadmapFold(asked, "roadmap").kept.repair).toBe("written");
  });

  test("a lesson that another document links to, pins or holds in a space stays a document", () => {
    const base = olderRoadmap();
    const mine = base.conversations.mine;
    const linked = { ...base, conversations: { ...base.conversations, mine: { ...mine, notes: [{ ...mine.notes![0], content: "See [[Aging]] for more." }] } } };
    expect(planRoadmapFold(linked, "roadmap").kept.aging).toBe("linked");
    expect(planRoadmapFold({ ...base, pinnedThreadIds: ["cells"] }, "roadmap").kept.cells).toBe("linked");
    const connected = { ...base, conversations: { ...base.conversations, mine: { ...mine, linkedConversationIds: ["dna"] } } };
    expect(planRoadmapFold(connected, "roadmap").kept.dna).toBe("linked");
    // A step in another roadmap too.
    const other = createStandaloneNoteConversation({ createdAt: at, id: "other", noteId: "other-note" });
    const shared = { ...base, conversations: { ...base.conversations, other: { ...makeRoadmapDocument(other, at),
      roadmap: { version: 1 as const, stages: [{ id: "s", title: "S" }], nodes: [{ id: "x", target: { docId: "repair" }, stage: "s", order: 0 }] } } } };
    expect(planRoadmapFold(shared, "roadmap").kept.repair).toBe("linked");
  });

  test("a lesson that a kept lesson links to in its text stays too", () => {
    // Genes is the user's now, and it links to Repair: Repair must stay so the link still leads somewhere.
    const base = writeIn(olderRoadmap(), "genes", "See [[Repair]].");
    const plan = planRoadmapFold(base, "roadmap");
    expect(plan.kept).toMatchObject({ genes: "written", repair: "linked" });
    expect(plan.lessons.map((lesson) => lesson.documentId)).toEqual(["cells", "dna", "aging"]);
  });

  test("a roadmap with nothing to fold says so", () => {
    const state = olderRoadmap();
    expect(planRoadmapFold(state, "mine")).toMatchObject({ lessons: [], documents: 0 });
    expect(foldRoadmapLessons(state, planRoadmapFold(state, "mine"), later, createId)).toBeNull();
  });
});

describe("folding lessons back in", () => {
  test("each untouched lesson becomes a heading with its text, its document goes, and progress and prerequisites stay", () => {
    const before = writeIn(olderRoadmap(), "genes", "- My own point");
    const folded = foldRoadmapLessons(before, planRoadmapFold(before, "roadmap"), later, createId)!;
    const { state } = folded;
    expect(documents(state)).toEqual(["genes", "mine", "roadmap"]);
    expect(state.conversations.roadmap.childIds).toEqual(["genes"]);
    // A first line that only repeats the lesson's name is dropped, and headings in a lesson sit below the step's.
    expect(pageText(state)).toEqual([
      "## Basics", "### Cells", "- Membranes\n- Organelles", "### DNA", "The double helix.", "#### Sources", "- [A page](https://example.com/dna)",
      "## Going deeper", "### Aging", "- Telomeres", "### Repair", "- Mismatch repair"]);
    // The same steps, in the same order, with the same progress.
    expect(steps(state)).toEqual(steps(before));
    expect(steps(state)).toContainEqual(["Cells", "done", false]);
    expect(steps(state)).toContainEqual(["Repair", "not-started", true]);
    // Every prerequisite is still there: the ones between lesson documents moved onto the roadmap.
    expect(edges(state)).toEqual(edges(before));
    expect(state.conversations.genes.relations).toBeUndefined();
    expect(getRoadmap(state.conversations.roadmap).nodes.find((node) => node.id === "n-genes")).toMatchObject({ target: { docId: "genes" }, dependsOn: ["n-dna"] });
    expect(folded.record.documents.map((item) => item.conversation.id).sort()).toEqual(["aging", "cells", "dna", "repair"]);
    // The user's own lines were not touched.
    expect(state.conversations.genes).toMatchObject({ document: before.conversations.genes.document });
    expect(state.conversations.mine).toBe(before.conversations.mine);
  });

  test("one Undo brings every document back as it was", () => {
    const before = writeIn(olderRoadmap(), "genes", "- My own point");
    const folded = foldRoadmapLessons(before, planRoadmapFold(before, "roadmap"), later, createId)!;
    const undone = unfoldRoadmapLessons(folded.state, folded.record, later);
    expect(documents(undone)).toEqual(documents(before));
    for (const id of ["cells", "dna", "aging", "repair"]) expect(undone.conversations[id]).toBe(before.conversations[id]);
    expect(undone.conversations.roadmap.childIds).toEqual(before.conversations.roadmap.childIds);
    expect(getRoadmap(undone.conversations.roadmap)).toEqual(getRoadmap(before.conversations.roadmap));
    expect(pageText(undone)).toEqual(pageText(before));
    expect(undone.conversations.genes.relations).toEqual(before.conversations.genes.relations);
    expect(edges(undone)).toEqual(edges(before));
    expect(steps(undone)).toEqual(steps(before));
    expect(undone.graphLayouts.cells).toEqual(before.graphLayouts.cells);
  });

  test("a folded line changed since stays in the page when the fold is undone", () => {
    const before = olderRoadmap();
    const folded = foldRoadmapLessons(before, planRoadmapFold(before, "roadmap"), later, createId)!;
    const line = getEditableDocument(folded.state.conversations.roadmap).blocks.find((block) => block.content === "- Telomeres")!;
    const edited = { ...folded.state, conversations: { ...folded.state.conversations,
      roadmap: updateDocumentBlock(folded.state.conversations.roadmap, line.id, "- Telomeres\n- What I noticed", later) } };
    const undone = unfoldRoadmapLessons(edited, folded.record, later);
    expect(undone.conversations.aging).toBe(before.conversations.aging);
    expect(pageText(undone)).toEqual(["### Aging", "- Telomeres\n- What I noticed"]);
    expect(getRoadmap(undone.conversations.roadmap).nodes.find((node) => node.id === "n-aging")!.target).toEqual({ docId: "aging" });
  });

  test("an untouched stage index goes too, and one the user wrote in stays", () => {
    let state = olderRoadmap();
    const path = buildMapPath(state.conversations.roadmap, state.conversations);
    for (const stage of ["basics", "deep"]) {
      state = addMapChildNote(state, { parentId: "roadmap", id: stageDocumentId("roadmap", stage), noteId: `${stage}-index`, createdAt: at,
        title: stage, content: stageDocumentMarkdown(path, stage, state.conversations), activate: false });
    }
    const deep = stageDocumentId("roadmap", "deep");
    const index = state.conversations[deep];
    state = { ...state, conversations: { ...state.conversations, [deep]: { ...index, notes: [{ ...index.notes![0], content: `${index.notes![0].content}\nRemember to revisit this.` }] } } };
    const plan = planRoadmapFold(state, "roadmap");
    expect(plan.stageDocuments).toEqual([stageDocumentId("roadmap", "basics")]);
    // The kept index links to its lessons, so they stay documents; the other stage's lessons fold.
    expect(plan.kept).toMatchObject({ [deep]: "written", aging: "linked", repair: "linked" });
    expect(plan.lessons.map((lesson) => lesson.documentId)).toEqual(["cells", "dna", "genes"]);
    const folded = foldRoadmapLessons(state, plan, later, createId)!;
    expect(documents(folded.state)).toEqual(["aging", "mine", "repair", "roadmap", deep].sort());
    expect(documents(unfoldRoadmapLessons(folded.state, folded.record, later))).toEqual(documents(state));
  });

  test("a step made a document and never written in folds back under the heading it left", () => {
    const state = createEmptyState();
    const note = createStandaloneNoteConversation({ createdAt: at, id: "roadmap", noteId: "roadmap-note" });
    note.title = "Rust";
    state.conversations.roadmap = note;
    const proposal = { id: "p", kind: "roadmap" as const, roadmapId: "roadmap", roadmapTitle: "Rust", goal: "Rust", summary: "",
      stages: [{ title: "Basics", steps: [{ key: "a", title: "Syntax", notes: "- Variables", needs: [] }, { key: "b", title: "Traits", notes: "- Generics", needs: ["a"] }] }] };
    const ids = roadmapDraftIds(proposal, createId);
    const drafted = applyRoadmapDraft(state, proposal, ids, { updatedAt: at })!.state;
    const promoted = makeStepDocument(drafted, "roadmap", ids.nodes.a, { conversation: "lesson", block: "lesson-block" }, later)!.state;
    expect(pageText(promoted)).toEqual(["## Basics", "### Syntax", "[[Syntax]]", "### Traits", "- Generics"]);
    const plan = planRoadmapFold(promoted, "roadmap");
    expect(plan.lessons).toEqual([{ nodeId: ids.nodes.a, documentId: "lesson", title: "Syntax" }]);
    const folded = foldRoadmapLessons(promoted, plan, later, createId)!;
    expect(documents(folded.state)).toEqual(["roadmap"]);
    expect(pageText(folded.state)).toEqual(pageText(drafted));
    expect(steps(folded.state)).toEqual(steps(drafted));
    // And back again.
    const undone = unfoldRoadmapLessons(folded.state, folded.record, later);
    expect(pageText(undone)).toEqual(pageText(promoted));
    expect(documents(undone)).toEqual(["lesson", "roadmap"]);
  });
});
