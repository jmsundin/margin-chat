import { describe, expect, test } from "bun:test";
import { normalizeRoadmap } from "@margin-chat/workspace-contracts";
import { createEmptyState, createStandaloneNoteConversation } from "../client/src/initialState";
import { createMarkdownWorkspace, parseMarkdownWorkspace } from "../client/src/lib/workspaceMarkdown";
import { getEditableDocument, updateDocumentBlock } from "../client/src/lib/editableDocument";
import { applyRoadmapChange, applyRoadmapDraft, buildRoadmapGraph, getRoadmap, roadmapDraftIds, roadmapNodeTitle, roadmapOutline } from "../client/src/lib/roadmap";
import { buildMapPath, createMapCourse, listMapPaths } from "../client/src/lib/mapPaths";
import { demoteHeadings, headingOf, isPageStepId, isStandInDocument, pageStepId, pageStepNotes, readPageStepId, resolveMapTarget, stageDocumentId, withPageStepDocuments } from "../client/src/lib/roadmapPage";
import { makeStepDocument } from "../client/src/lib/roadmapDocuments";
import type { AgentRoadmapProposal, AppState } from "../client/src/types";

const at = "2026-12-28T12:00:00.000Z";
const later = "2026-12-28T13:00:00.000Z";

function vault(): AppState {
  const state = createEmptyState();
  for (const [id, title] of [["roadmap", "Learn Rust"], ["ownership", "Ownership notes"]]) {
    const note = createStandaloneNoteConversation({ createdAt: at, id, noteId: `${id}-note` });
    note.title = title;
    state.conversations[id] = note;
  }
  return state;
}

const proposal: AgentRoadmapProposal = { id: "proposal-1", kind: "roadmap", roadmapId: "roadmap", roadmapTitle: "Learn Rust", goal: "Learn Rust", summary: "",
  stages: [
    { title: "Basics", steps: [
      { key: "syntax", title: "Syntax", notes: "- Variables\n- Functions", needs: [] },
      { key: "own", documentId: "ownership", needs: ["syntax"] },
      { key: "borrow", title: "Borrowing", notes: "## Rules\n\nOne writer or many readers.", needs: ["own"] }] },
    { title: "Going further", steps: [{ key: "traits", title: "Traits", notes: "", needs: ["borrow"] }] }] };

function drafted() {
  let made = 0;
  const ids = roadmapDraftIds(proposal, (prefix) => `${prefix}-${made += 1}`);
  const result = applyRoadmapDraft(vault(), proposal, ids, { updatedAt: at })!;
  return { state: result.state, ids, result };
}

/** The vault's documents, leaving out the empty chat every new vault starts with. */
const documents = (conversations: AppState["conversations"]) => Object.keys(conversations).filter((id) => id !== "conversation-root").sort();
const pageText = (state: AppState) => getEditableDocument(state.conversations.roadmap).blocks.map((block) => block.content).filter(Boolean);
const change = (state: AppState, edit: Parameters<typeof applyRoadmapChange>[2]) => {
  const result = applyRoadmapChange(state, "roadmap", edit, later);
  expect(result.error).toBeUndefined();
  return result.state;
};

describe("a roadmap as one page", () => {
  test("a draft is one document: stages and steps are headings in its page, with notes under them", () => {
    const { state, ids, result } = drafted();
    expect(result).toMatchObject({ added: 4, written: 3, created: 0, skipped: 0 });
    expect(documents(state.conversations)).toEqual(["ownership", "roadmap"]);
    // A heading in a step's notes is pushed below the step's own level, so it can't end the step's section.
    expect(pageText(state)).toEqual(["## Basics", "### Syntax", "- Variables\n- Functions", "### Borrowing", "#### Rules", "One writer or many readers.",
      "## Going further", "### Traits"]);
    const roadmap = getRoadmap(state.conversations.roadmap);
    expect(roadmap.nodes.find((node) => node.id === ids.nodes.syntax)).toMatchObject({ target: { docId: "roadmap", blockId: ids.blocks.syntax }, title: "Syntax" });
    expect(roadmap.nodes.find((node) => node.id === ids.nodes.own)!.target).toEqual({ docId: "ownership" });
    expect(pageStepNotes(state.conversations.roadmap, roadmap, ids.nodes.borrow)).toBe("#### Rules\n\nOne writer or many readers.");
  });

  test("every step counts on the path, though page steps share one document", () => {
    const { state, ids } = drafted();
    const path = buildMapPath(state.conversations.roadmap, state.conversations);
    expect(path.steps.map((step) => [step.title, step.inPage === true])).toEqual([["Syntax", true], ["Ownership notes", false], ["Borrowing", true], ["Traits", true]]);
    expect(path.steps[0].docId).toBe(pageStepId("roadmap", ids.nodes.syntax));
    expect(path.steps[1].docId).toBe("ownership");
    expect(path.total).toBe(4);
    // Prerequisites join page steps and documents alike.
    expect(path.steps[2].needs).toEqual(["ownership"]);
    expect(path.steps[1].needs).toEqual([pageStepId("roadmap", ids.nodes.syntax)]);
    expect(listMapPaths(state.conversations)[0]).toMatchObject({ total: 4, finished: 0 });
    // AI reads a page step as a step with no document.
    const outline = roadmapOutline(state.conversations.roadmap, state.conversations)!;
    expect(outline.stages[0].steps.map((step) => step.document_id)).toEqual(["", "ownership", ""]);
  });

  test("progress stays on the roadmap, and renaming a heading in the page renames the step", () => {
    const { state, ids } = drafted();
    let next = change(state, { kind: "status", nodeId: ids.nodes.syntax, status: "done" });
    const roadmap = next.conversations.roadmap;
    next = { ...next, conversations: { ...next.conversations, roadmap: updateDocumentBlock(roadmap, ids.blocks.syntax, "### Syntax and types", later) } };
    const path = buildMapPath(next.conversations.roadmap, next.conversations);
    expect(path.steps[0]).toMatchObject({ title: "Syntax and types", status: "done" });
    expect(path.finished).toBe(1);
    // Renaming the step on the roadmap rewrites its heading.
    next = change(next, { kind: "rename-node", nodeId: ids.nodes.syntax, title: "Syntax" });
    expect(pageText(next)[1]).toBe("### Syntax");
    expect(roadmapNodeTitle(getRoadmap(next.conversations.roadmap).nodes[0], next.conversations)).toBe("Syntax");
  });

  test("a heading lost from the page leaves the step on the roadmap under its saved name", () => {
    const { state, ids } = drafted();
    const roadmap = state.conversations.roadmap;
    const document = getEditableDocument(roadmap);
    const without = { ...state, conversations: { ...state.conversations, roadmap: { ...roadmap, document: { ...document, blocks: document.blocks.filter((block) => block.id !== ids.blocks.traits) } } } };
    const graph = buildRoadmapGraph(getRoadmap(without.conversations.roadmap), without.conversations, "roadmap");
    expect(graph.missing.size).toBe(0);
    expect(buildMapPath(without.conversations.roadmap, without.conversations).steps.at(-1)).toMatchObject({ title: "Traits", inPage: true });
  });

  test("a step added by hand goes at the end of its stage, written as the user's own line", () => {
    const { state, ids } = drafted();
    const next = change(state, { kind: "add-step", stageId: ids.stages[0], title: "Lifetimes", nodeId: "node-life", blockId: "block-life" });
    expect(pageText(next)).toEqual(["## Basics", "### Syntax", "- Variables\n- Functions", "### Borrowing", "#### Rules", "One writer or many readers.", "### Lifetimes",
      "## Going further", "### Traits"]);
    expect(getEditableDocument(next.conversations.roadmap).blocks.find((block) => block.id === "block-life")!.authorship).toBe("user");
    expect(documents(next.conversations)).toEqual(["ownership", "roadmap"]);
  });

  test("removing a step takes its section out of the page, unless the user wrote in it", () => {
    const { state, ids } = drafted();
    const removed = change(state, { kind: "remove-node", nodeId: ids.nodes.syntax });
    expect(pageText(removed)).toEqual(["## Basics", "### Borrowing", "#### Rules", "One writer or many readers.", "## Going further", "### Traits"]);
    // A line of the user's keeps the whole section, as ordinary text.
    const notesBlock = getEditableDocument(state.conversations.roadmap).blocks.find((block) => block.content.startsWith("- Variables"))!;
    const written = { ...state, conversations: { ...state.conversations, roadmap: updateDocumentBlock(state.conversations.roadmap, notesBlock.id, "- Variables\n- Functions\n- My own example", later) } };
    const kept = change(written, { kind: "remove-node", nodeId: ids.nodes.syntax });
    expect(pageText(kept).slice(0, 3)).toEqual(["## Basics", "### Syntax", "- Variables\n- Functions\n- My own example"]);
    expect(getRoadmap(kept.conversations.roadmap).nodes.some((node) => node.id === ids.nodes.syntax)).toBe(false);
  });

  test("moving a step to another stage moves its heading and notes there, and nothing else", () => {
    const { state, ids } = drafted();
    const roadmap = state.conversations.roadmap;
    const intro = updateDocumentBlock(roadmap, getEditableDocument(roadmap).blocks[0].id, "Why I'm learning Rust.", later);
    const next = change({ ...state, conversations: { ...state.conversations, roadmap: intro } }, { kind: "move-node", nodeId: ids.nodes.syntax, stageId: ids.stages[1] });
    expect(pageText(next)).toEqual(["Why I'm learning Rust.", "## Basics", "### Borrowing", "#### Rules", "One writer or many readers.",
      "## Going further", "### Traits", "### Syntax", "- Variables\n- Functions"]);
    // The same blocks, in a new order.
    const before = getEditableDocument(intro).blocks.map((block) => block.id).sort();
    expect(getEditableDocument(next.conversations.roadmap).blocks.map((block) => block.id).sort()).toEqual(before);
  });

  test("the page survives a save and a load with every step still tied to its heading", () => {
    const { state, ids } = drafted();
    const saved = createMarkdownWorkspace({ ...state, rootId: "roadmap", activeConversationId: "roadmap" }, at);
    const file = Object.entries(saved.files).find(([, text]) => text.includes("### Borrowing"))!;
    // The file reads as an ordinary outline.
    expect(file[1]).toContain("## Basics");
    const loaded = parseMarkdownWorkspace(saved.manifest, saved.files);
    const roadmap = getRoadmap(loaded.conversations.roadmap);
    expect(roadmap.stages.map((stage) => stage.blockId)).toEqual(ids.stageBlocks);
    const path = buildMapPath(loaded.conversations.roadmap, loaded.conversations);
    expect(path.steps.map((step) => step.title)).toEqual(["Syntax", "Ownership notes", "Borrowing", "Traits"]);
    expect(pageStepNotes(loaded.conversations.roadmap, roadmap, ids.nodes.syntax)).toBe("- Variables\n- Functions");
    expect(documents(loaded.conversations)).toEqual(["ownership", "roadmap"]);
  });

  test("an older build's reader keeps the roadmap: stages lose only their heading ids", () => {
    const { state } = drafted();
    const stored = state.conversations.roadmap.roadmap!;
    const older = normalizeRoadmap({ ...stored, stages: stored.stages.map(({ blockId: _blockId, ...stage }) => stage) })!;
    expect(older.nodes).toEqual(getRoadmap(state.conversations.roadmap).nodes);
    // The stage heading is found again by its words.
    const without = { ...state, conversations: { ...state.conversations, roadmap: { ...state.conversations.roadmap, roadmap: older } } };
    expect(resolveMapTarget(stageDocumentId("roadmap", older.stages[1].id), without.conversations).blockId).toBeUndefined();
    const named = normalizeRoadmap({ ...stored, stages: stored.stages.map((stage) => ({ ...stage, blockId: "gone" })) })!;
    const lost = { ...state, conversations: { ...state.conversations, roadmap: { ...state.conversations.roadmap, roadmap: named } } };
    expect(resolveMapTarget(stageDocumentId("roadmap", named.stages[1].id), lost.conversations).blockId).toBe(stored.stages[1].blockId);
  });
});

describe("page steps on the map", () => {
  test("each step and its stage stand in as a document under the roadmap, and are never saved", () => {
    const { state, ids } = drafted();
    const derived = withPageStepDocuments(state.conversations);
    expect(withPageStepDocuments(state.conversations)).toBe(derived);
    const stepId = pageStepId("roadmap", ids.nodes.syntax);
    const stageId = stageDocumentId("roadmap", ids.stages[0]);
    expect(derived[stepId]).toMatchObject({ title: "Syntax", parentId: stageId });
    expect(derived[stageId]).toMatchObject({ title: "Basics", parentId: "roadmap" });
    expect(derived[stageId].childIds).toEqual([stepId, pageStepId("roadmap", ids.nodes.borrow)]);
    expect(derived.roadmap.childIds).toContain(stageId);
    expect(isStandInDocument(derived[stepId])).toBe(true);
    expect(isStandInDocument(derived.ownership)).toBe(false);
    // The vault itself is untouched.
    expect(documents(state.conversations)).toEqual(["ownership", "roadmap"]);
    expect(state.conversations.roadmap.childIds).toEqual([]);
    // A vault with no page steps is handed back as it is.
    const plain = vault();
    expect(withPageStepDocuments(plain.conversations)).toBe(plain.conversations);
  });

  test("opening a stand-in opens the roadmap's page at its heading", () => {
    const { state, ids } = drafted();
    const stepId = pageStepId("roadmap", ids.nodes.borrow);
    expect(isPageStepId(stepId)).toBe(true);
    expect(readPageStepId(stepId)).toEqual({ roadmapId: "roadmap", nodeId: ids.nodes.borrow });
    expect(resolveMapTarget(stepId, state.conversations)).toEqual({ id: "roadmap", blockId: ids.blocks.borrow });
    expect(resolveMapTarget(stageDocumentId("roadmap", ids.stages[1]), state.conversations)).toEqual({ id: "roadmap", blockId: ids.stageBlocks[1] });
    expect(resolveMapTarget("ownership", state.conversations)).toEqual({ id: "ownership" });
    expect(isPageStepId("ownership")).toBe(false);
  });
});

describe("a step becomes its own document only when asked", () => {
  test("its notes move to a new document under the roadmap, its heading keeps a link, and its progress stays", () => {
    const { state, ids } = drafted();
    const marked = change(state, { kind: "status", nodeId: ids.nodes.borrow, status: "learning" });
    const made = makeStepDocument(marked, "roadmap", ids.nodes.borrow, { conversation: "lesson-borrow", block: "lesson-block" }, later)!;
    expect(made.documentId).toBe("lesson-borrow");
    const lesson = made.state.conversations["lesson-borrow"];
    expect(lesson).toMatchObject({ title: "Borrowing", parentId: "roadmap" });
    expect(getEditableDocument(lesson).blocks.map((block) => block.content)).toEqual(["#### Rules", "One writer or many readers."]);
    expect(pageText(made.state)).toEqual(["## Basics", "### Syntax", "- Variables\n- Functions", "### Borrowing", "[[Borrowing]]", "## Going further", "### Traits"]);
    const node = getRoadmap(made.state.conversations.roadmap).nodes.find((item) => item.id === ids.nodes.borrow)!;
    expect(node).toMatchObject({ target: { docId: "lesson-borrow" }, status: "learning" });
    expect(node.title).toBeUndefined();
    const path = buildMapPath(made.state.conversations.roadmap, made.state.conversations);
    expect(path.steps.map((step) => [step.title, step.docId])).toContainEqual(["Borrowing", "lesson-borrow"]);
    expect(path.total).toBe(4);
    // The document it became is the user's choice, so asking again does nothing.
    expect(makeStepDocument(made.state, "roadmap", ids.nodes.borrow, { conversation: "again", block: "again-block" }, later)).toBeNull();
    // A step that is already a document can't be made one.
    expect(makeStepDocument(state, "roadmap", ids.nodes.own, { conversation: "x", block: "y" }, later)).toBeNull();
  });

  test("a step with no notes becomes an empty document", () => {
    const { state, ids } = drafted();
    const made = makeStepDocument(state, "roadmap", ids.nodes.traits, { conversation: "lesson-traits", block: "lesson-block" }, later)!;
    expect(getEditableDocument(made.state.conversations["lesson-traits"]).blocks.map((block) => block.content)).toEqual([""]);
    expect(pageText(made.state).slice(-2)).toEqual(["### Traits", "[[Traits]]"]);
  });
});

describe("a course added in one go", () => {
  test("is one document: lessons the vault has point at their notes, the rest are headings", () => {
    const state = vault();
    delete state.conversations.roadmap;
    const next = createMapCourse(state, { id: "course", noteId: "course-note", title: "Rust course", createdAt: at, stages: [
      { title: "Start", stageId: "s1", blockId: "b-s1", lessons: [
        { docId: "ownership", title: "Ownership", nodeId: "n1", blockId: "b1", status: "done" },
        { title: "Cargo", notes: "The build tool.", nodeId: "n2", blockId: "b2", optional: true },
        { title: "Modules", notes: "", nodeId: "n3", blockId: "b3" }] },
      { title: "Empty", stageId: "s2", blockId: "b-s2", lessons: [] }] });
    expect(documents(next.conversations)).toEqual(["course", "ownership"]);
    expect(next.activeConversationId).toBe(state.activeConversationId);
    expect(getEditableDocument(next.conversations.course).blocks.map((block) => block.content).filter(Boolean)).toEqual(["## Start", "### Cargo", "The build tool.", "### Modules"]);
    const path = buildMapPath(next.conversations.course, next.conversations);
    expect(path.steps.map((step) => [step.title, step.status, step.optional])).toEqual([["Ownership notes", "done", false], ["Cargo", "not-started", true], ["Modules", "not-started", false]]);
    // The side lesson hangs off the main line; the next main lesson needs the one before the side lesson.
    expect(path.steps[2].needs).toEqual(["ownership"]);
  });
});

describe("headings", () => {
  test("a heading block is one line", () => {
    expect(headingOf("### Borrowing")).toEqual({ depth: 3, text: "Borrowing" });
    expect(headingOf("## [[Linked]] stage ##\n")).toEqual({ depth: 2, text: "Linked stage" });
    expect(headingOf("### A\nmore")).toBeNull();
    expect(headingOf("plain")).toBeNull();
  });

  test("headings in notes move below the step's level together, and code is left alone", () => {
    expect(demoteHeadings("# A\n\n## B\n\n```\n# not a heading\n```")).toBe("#### A\n\n##### B\n\n```\n# not a heading\n```");
    expect(demoteHeadings("#### Deep enough")).toBe("#### Deep enough");
    expect(demoteHeadings("no headings")).toBe("no headings");
  });
});
