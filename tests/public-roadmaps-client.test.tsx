import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createEmptyState, createStandaloneNoteConversation } from "../client/src/initialState";
import { buildMapPath, createMapPath } from "../client/src/lib/mapPaths";
import { publicRoadmapPath, type PublicRoadmapView } from "../client/src/lib/publicRoadmapsApi";
import { LessonText } from "../client/src/components/PublicLearn";

const at = "2026-12-04T12:00:00.000Z";
const node = (id: string, label: string) => ({ id, label, wikidataId: null, description: "", source: "wikipedia" as const, createdAt: at });
const view: PublicRoadmapView = {
  roadmap: { id: "r1", title: "Rapamycin", madeBy: "ai", stepCount: 4, createdAt: at, stages: [
    { title: "Basics", steps: [{ nodeId: "a", optional: false }, { nodeId: "b", optional: true }, { nodeId: "c", optional: false }] },
    { title: "Drug", steps: [{ nodeId: "d", optional: false }, { nodeId: "gone", optional: false }] },
  ] },
  nodes: [node("a", "Ageing"), node("b", "Biomarker"), node("c", "Cell"), node("d", "Drug")],
};

describe("public roadmaps in Learn", () => {
  test("draw as the same course as My notes: stages in order, side lessons dashed, next up after what's done", () => {
    const path = publicRoadmapPath(view, { a: "done" });
    expect(path.steps.map((step) => [step.title, step.stageTitle, step.optional, step.number])).toEqual([
      ["Ageing", "Basics", false, 1], ["Biomarker", "Basics", true, 2], ["Cell", "Basics", false, 3], ["Drug", "Drug", false, 4],
    ]);
    expect(path.steps[2].needs).toEqual(["a"]);
    expect(path.finished).toBe(1);
    expect(path.nextUpDocId).toBe("c");
  });

  test("added to the vault, a roadmap keeps its stages, side lessons and progress", () => {
    const state = createEmptyState();
    for (const id of ["a", "b", "c", "d"]) {
      const note = createStandaloneNoteConversation({ createdAt: at, id, noteId: `${id}-note` });
      note.title = id.toUpperCase();
      state.conversations[id] = note;
    }
    const next = createMapPath(state, { id: "road", noteId: "road-note", title: "Rapamycin", docIds: [], createdAt: at, statuses: { a: "done" },
      stages: [{ title: "Basics", stageId: "s1", docIds: ["a", "b", "c"], nodeIds: ["n1", "n2", "n3"], optional: ["b"] }, { title: "Drug", stageId: "s2", docIds: ["d"], nodeIds: ["n4"] }] });
    const path = buildMapPath(next.conversations.road, next.conversations);
    expect(path.steps.map((step) => [step.docId, step.stageTitle, step.optional, step.status])).toEqual([
      ["a", "Basics", false, "done"], ["b", "Basics", true, "not-started"], ["c", "Basics", false, "not-started"], ["d", "Drug", false, "not-started"],
    ]);
    expect(path.nextUpDocId).toBe("c");
  });

  test("an AI lesson is drawn as headings, lists and bold text, never as HTML", () => {
    const html = renderToStaticMarkup(<LessonText text={"It is **key**.\n\n## Key ideas\n- One\n- Two <b>x</b>\n\n1. Why?"} />);
    expect(html).toContain("<strong>key</strong>");
    expect(html).toContain("<h4>Key ideas</h4>");
    expect(html).toContain("<ul><li>One</li><li>Two &lt;b&gt;x&lt;/b&gt;</li></ul>");
    expect(html).toContain("<ol><li>Why?</li></ol>");
  });
});
