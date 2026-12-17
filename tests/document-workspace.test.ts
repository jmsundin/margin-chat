import { describe, expect, test } from "bun:test";
import { createEmptyState, createMainConversation, createSideConversation } from "../client/src/initialState";
import { addChildConversation, addRootConversation, deleteThread } from "../client/src/lib/workspaceCommands";
import { closeDocument, focusDocument, getDocumentWidth, getDocumentWorkspace, minimizeDocument, reorderDocument, setDocumentWidth } from "../client/src/lib/documentWorkspace";
import { buildConversationGraphScene } from "../client/src/lib/conversationGraph";

function fixture() {
  let state = createEmptyState();
  const rootId = state.rootId;
  for (const [id, parentId] of [["a", rootId], ["b", rootId], ["nested", "a"]]) {
    state = addChildConversation(state, createSideConversation({ id, sourceConversation: state.conversations[parentId] }), { activate: true });
  }
  state = addRootConversation(state, createMainConversation({ id: "unrelated" }));
  return { state: focusDocument(state, rootId), rootId };
}

describe("side-by-side document workspace", () => {
  test("new side documents attach to the focused document and appear next to it, with Map edges", () => {
    const { state, rootId } = fixture();
    const view = getDocumentWorkspace(state.conversations, "nested");
    expect(view.documents.map((document) => document.id)).toEqual([rootId, "b", "a", "nested"]);
    expect(state.conversations.nested.parentId).toBe("a");
    expect(state.conversations.a.childIds).toEqual(["nested"]);
    const scene = buildConversationGraphScene({ conversations: state.conversations, selectedConversationId: "nested", mode: "overview" });
    expect(scene.edges.map((edge) => [edge.parentConversationId, edge.childConversationId])).toEqual(
      expect.arrayContaining([[rootId, "a"], [rootId, "b"], ["a", "nested"]]),
    );
  });

  test("a document made from text in a margin note opens right after the note's host, ahead of other open documents", () => {
    const { state, rootId } = fixture();
    const host = state.conversations.a;
    const note = { ...createSideConversation({ id: "note", sourceConversation: host }),
      document: { schemaVersion: 1 as const, marginNote: { display: "compact" as const, source: { sourceMessageId: null, startOffset: null, endOffset: null, quote: null } }, blocks: [], prompts: [], generations: [] } };
    let next = addChildConversation(state, note, { activate: true });
    next = reorderDocument(next, "note", "nested");
    expect(getDocumentWorkspace(next.conversations, rootId).documents.map((document) => document.id)).toEqual([rootId, "b", "a", "nested", "note"]);
    next = addChildConversation(next, createSideConversation({ id: "fromNote", sourceConversation: next.conversations.note }), { activate: true });
    const visible = getDocumentWorkspace(next.conversations, rootId).documents.map((document) => document.id).filter((id) => id !== "note");
    expect(visible).toEqual([rootId, "b", "a", "fromNote", "nested"]);
  });

  test("moving a side tab before main changes panel order without changing Map edges or graph positions", () => {
    const { state, rootId } = fixture();
    const moved = reorderDocument(state, "a", rootId);
    expect(getDocumentWorkspace(moved.conversations, rootId).documents.map((document) => document.id)).toEqual(["a", rootId, "b", "nested"]);
    expect(moved.conversations.a).toBe(state.conversations.a);
    expect(moved.conversations[rootId].childIds).toEqual(state.conversations[rootId].childIds);
    expect(moved.graphLayouts).toBe(state.graphLayouts);
    expect(reorderDocument(moved, "a", "unrelated")).toBe(moved);
    expect(reorderDocument(moved, "a", "a")).toBe(moved);
  });

  test("minimizing preserves the document and descendants; opening independently restores its ancestors", () => {
    const { state, rootId } = fixture();
    let next = focusDocument(state, "nested");
    next = minimizeDocument(next, "a");
    expect(next.activeConversationId).toBe("nested");
    // Opening "nested" showed its path and tucked "a"'s sibling "b" into the root's bubbles.
    expect(getDocumentWorkspace(next.conversations, "nested").visibleDocuments.map((document) => document.id)).toEqual([rootId, "nested"]);
    next = minimizeDocument(next, "nested");
    expect(next.activeConversationId).toBe(rootId);
    expect(next.conversations.nested).toBe(state.conversations.nested);
    const reopened = focusDocument(next, "nested");
    expect(reopened.activeConversationId).toBe("nested");
    expect(reopened.rootId).toBe(rootId);
    expect(getDocumentWorkspace(reopened.conversations, "nested").minimizedIds).toEqual(["b"]);
    expect(getDocumentWorkspace(minimizeDocument(reopened, rootId).conversations, rootId).minimizedIds).toEqual(["b", rootId]);
  });

  test("switching unrelated main documents retains each family's display settings", () => {
    const { state, rootId } = fixture();
    const changed = minimizeDocument(reorderDocument(state, "b", rootId), "a");
    const away = focusDocument(changed, "unrelated");
    expect(getDocumentWorkspace(away.conversations, away.activeConversationId).documents.map((document) => document.id)).toEqual(["unrelated"]);
    const restored = focusDocument(away, rootId);
    expect(getDocumentWorkspace(restored.conversations, rootId).documents[0].id).toBe("b");
    expect(getDocumentWorkspace(restored.conversations, rootId).minimizedIds).toEqual(["a"]);
  });

  test("deleting a side document removes descendants and stale layout entries while preserving the parent", () => {
    const { state, rootId } = fixture();
    const next = deleteThread(focusDocument(state, "nested"), "a", createMainConversation({ id: "unused" }));
    expect(next.conversations.a).toBeUndefined();
    expect(next.conversations.nested).toBeUndefined();
    expect(next.conversations[rootId].childIds).toEqual(["b"]);
    expect(next.conversations[rootId].documentLayout?.order).toEqual([rootId, "b"]);
    expect(next.activeConversationId).toBe(rootId);
    expect(next.conversations.unrelated).toBe(state.conversations.unrelated);
  });

  test("deleting the active child restores a minimized parent before focusing it", () => {
    const { state } = fixture();
    const next = deleteThread(minimizeDocument(focusDocument(state, "nested"), "a"), "nested", createMainConversation({ id: "unused" }));
    expect(next.activeConversationId).toBe("a");
    expect(getDocumentWorkspace(next.conversations, "a").visibleDocuments.map((document) => document.id)).toContain("a");
  });

  test("widths follow each document through focus, reordering, minimizing and new side documents", () => {
    const { state, rootId } = fixture();
    let next = setDocumentWidth(setDocumentWidth(state, "a", 725), rootId, 420);
    expect(next.conversations[rootId].updatedAt).toBe(state.conversations[rootId].updatedAt);
    next = focusDocument(minimizeDocument(reorderDocument(next, "a", rootId), "a"), "unrelated");
    next = addChildConversation(next, createSideConversation({ id: "new-side", sourceConversation: next.conversations[rootId] }));
    next = focusDocument(next, "a");
    expect(getDocumentWidth(next.conversations, "a")).toBe(725);
    expect(getDocumentWidth(next.conversations, rootId)).toBe(420);
    expect(getDocumentWidth(next.conversations, "b")).toBeUndefined();
    expect(getDocumentWidth(next.conversations, "unrelated")).toBeUndefined();
    next = setDocumentWidth(next, "a", undefined);
    expect(getDocumentWidth(next.conversations, "a")).toBeUndefined();
    expect(getDocumentWidth(next.conversations, rootId)).toBe(420);
    expect(setDocumentWidth(next, "a", undefined)).toBe(next);
    expect(setDocumentWidth(next, rootId, NaN)).toBe(next);
    expect(setDocumentWidth(next, "missing", 700)).toBe(next);
    expect(getDocumentWidth(setDocumentWidth(next, "a", 50).conversations, "a")).toBe(320);
    expect(getDocumentWidth(setDocumentWidth(next, "a", 1800).conversations, "a")).toBe(1800);
    expect(getDocumentWidth(setDocumentWidth(next, "a", 99_999).conversations, "a")).toBe(3840);
  });

  test("deleting a branch prunes only its saved widths; resetting the final width restores legacy sizing", () => {
    const { state, rootId } = fixture();
    let next = setDocumentWidth(setDocumentWidth(setDocumentWidth(state, "a", 640), "nested", 550), rootId, 800);
    next = deleteThread(next, "a", createMainConversation({ id: "unused" }));
    expect(next.conversations[rootId].documentLayout?.widthsById).toEqual({ [rootId]: 800 });
    next = setDocumentWidth(next, rootId, undefined);
    expect(next.conversations[rootId].documentLayout?.widthsById).toBeUndefined();
    const standalone = createEmptyState();
    expect(standalone.conversations[standalone.rootId].documentLayout).toBeUndefined();
    expect(getDocumentWidth(setDocumentWidth(standalone, standalone.rootId, 580).conversations, standalone.rootId)).toBe(580);
  });
});

 test("closing hides the tab and pane, preserving content, descendants, order and reopenable ancestry", () => {
  const { state, rootId } = fixture();
  const originalOrder = getDocumentWorkspace(state.conversations, rootId).documents.map((document) => document.id);
  let next = closeDocument(focusDocument(state, "a"), "a");
  let workspace = getDocumentWorkspace(next.conversations, rootId);
  expect(workspace.closedIds).toEqual(["a"]);
  expect(workspace.openDocuments.map((document) => document.id)).not.toContain("a");
  expect(workspace.visibleDocuments.map((document) => document.id)).toContain("nested");
  expect(next.activeConversationId).toBe(rootId);
  expect(next.conversations.a).toBe(state.conversations.a);
  expect(workspace.documents.map((document) => document.id)).toEqual(originalOrder);
  next = closeDocument(minimizeDocument(next, "nested"), "nested");
  expect(getDocumentWorkspace(next.conversations, rootId).minimizedIds).not.toContain("nested");
  next = focusDocument(next, "nested");
  expect(getDocumentWorkspace(next.conversations, rootId).closedIds).toEqual([]);
  for (const id of originalOrder) next = closeDocument(next, id);
  expect(getDocumentWorkspace(next.conversations, rootId).openDocuments).toEqual([]);
  expect(Object.keys(next.conversations)).toEqual(Object.keys(state.conversations));
  next = focusDocument(next, rootId);
  expect(getDocumentWorkspace(next.conversations, rootId).openDocuments.map((document) => document.id)).toEqual([rootId]);
  next = deleteThread(next, "a", createMainConversation({ id: "unused" }));
  expect(next.conversations[rootId].documentLayout?.closedIds).not.toContain("a");
  expect(next.conversations[rootId].documentLayout?.closedIds).not.toContain("nested");
 });

describe("where opened children go", () => {
  const ids = (state: ReturnType<typeof fixture>["state"], rootId: string) =>
    getDocumentWorkspace(state.conversations, rootId).visibleDocuments.map((document) => document.id);

  test("the most recently opened child sits next to its parent and earlier ones slide right", () => {
    const { state, rootId } = fixture();
    let next = closeDocument(closeDocument(state, "a"), "b");
    expect(ids(next, rootId)).toEqual([rootId, "nested"]);
    next = focusDocument(next, "b");
    expect(ids(next, rootId)).toEqual([rootId, "b", "nested"]);
    // One side document per source: opening "a" tucks "b", and reopening "b" tucks "a" with its child.
    next = focusDocument(next, "a");
    expect(ids(next, rootId)).toEqual([rootId, "a", "nested"]);
    next = focusDocument(closeDocument(next, "b"), "b");
    expect(ids(next, rootId)).toEqual([rootId, "b"]);
    expect(getDocumentWorkspace(next.conversations, rootId).documents.map((document) => document.id)).toEqual([rootId, "b", "a", "nested"]);
  });

  test("reopening a closed branch places each level after its own parent", () => {
    const { state, rootId } = fixture();
    const next = focusDocument(closeDocument(closeDocument(state, "nested"), "a"), "nested");
    expect(ids(next, rootId)).toEqual([rootId, "a", "nested"]);
    expect(getDocumentWorkspace(next.conversations, rootId).documents.map((document) => document.id)).toEqual([rootId, "a", "nested", "b"]);
  });

  test("open and minimized panes keep the order the user chose", () => {
    const { state, rootId } = fixture();
    const moved = reorderDocument(state, "b", "nested");
    const all = (next: typeof state) => getDocumentWorkspace(next.conversations, rootId).documents.map((document) => document.id);
    const order = all(moved);
    expect(all(focusDocument(moved, "b"))).toEqual(order);
    expect(all(focusDocument(moved, "nested"))).toEqual(order);
    expect(all(focusDocument(minimizeDocument(moved, "b"), "b"))).toEqual(order);
  });

  test("a source shows one side document at a time; the others wait in its bubbles", () => {
    const { state, rootId } = fixture();
    let next = focusDocument(state, "nested");
    expect(ids(next, rootId)).toEqual([rootId, "a", "nested"]);
    expect(getDocumentWorkspace(next.conversations, rootId).minimizedIds).toContain("b");
    next = focusDocument(next, "b");
    expect(ids(next, rootId)).toEqual([rootId, "b"]);
    expect(getDocumentWorkspace(next.conversations, rootId).minimizedIds).toEqual(expect.arrayContaining(["a", "nested"]));
    expect(next.activeConversationId).toBe("b");
    // A pinned side document stays where it is.
    const pinned = { ...next, documentDock: { width: 0.4, tree: { type: "pane" as const, id: "pin", documentId: "b", scope: "workspace" as const } } };
    expect(ids(focusDocument(pinned as typeof next, "a"), rootId)).toEqual([rootId, "b", "a"]);
  });
});
