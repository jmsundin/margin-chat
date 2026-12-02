import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createEmptyState, createStandaloneNoteConversation } from "../client/src/initialState";
import { buildMapPath, createMapPath } from "../client/src/lib/mapPaths";
import { getDocumentNeighbors } from "../client/src/lib/documentNeighbors";
import { DocumentKeepReading } from "../client/src/components/DocumentNavigator";
import type { Conversation } from "../client/src/types";

const at = "2026-12-01T01:00:00.000Z";

/** Three notes filed A to Z, made into a roadmap in another order: Zebra, then Apple, then Mango. */
function vault() {
  let state = createEmptyState();
  for (const title of ["Apple", "Mango", "Zebra"]) {
    const id = title.toLowerCase();
    const note = createStandaloneNoteConversation({ createdAt: at, id, noteId: `${id}-note` });
    note.title = title;
    state.conversations[id] = note;
  }
  state = createMapPath(state, { id: "road", noteId: "road-note", title: "Learn fruit", createdAt: at, stageId: "s1", stageTitle: "Start",
    docIds: ["zebra", "apple", "mango"], nodeIds: ["n1", "n2", "n3"] });
  return state;
}

function render(focusedId: string, withLesson: boolean) {
  const state = vault();
  const neighbors = getDocumentNeighbors(state.conversations, focusedId, [])!;
  const steps = buildMapPath(state.conversations.road, state.conversations).steps.map((step) => state.conversations[step.docId]) as Conversation[];
  return renderToStaticMarkup(<DocumentKeepReading neighbors={neighbors} onOpen={() => undefined}
    lesson={withLesson ? { roadmap: state.conversations.road, steps } : null} />);
}

describe("Keep reading on a roadmap lesson", () => {
  test("goes on to the roadmap's next lesson, not the next note in the family", () => {
    const html = render("zebra", true);
    expect(html).toContain("Next lesson · 2 of 3");
    expect(html).toMatch(/Next lesson · 2 of 3<\/span><strong[^>]*>Apple</);
  });

  test("the last lesson leads back to the roadmap", () => {
    const html = render("mango", true);
    expect(html).toMatch(/Previous lesson<\/span><strong[^>]*>Apple</);
    expect(html).toMatch(/Back to the roadmap<\/span><strong[^>]*>Learn fruit</);
    expect(html).not.toContain("Next lesson");
  });

  test("a note outside a roadmap keeps its family's order", () => {
    expect(render("zebra", false)).not.toContain("lesson");
  });
});
