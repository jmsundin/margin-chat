import { describe, expect, test } from "bun:test";
import { askAIQuickActions, relatedNotesQuery } from "../client/src/lib/askAIQuickActions";

const ids = (actions: ReturnType<typeof askAIQuickActions>) => actions.map((action) => action.id);

describe("Ask AI quick asks", () => {
  test("an empty document offers Explain, Outline, Brainstorm and Find related, naming the title", () => {
    const actions = askAIQuickActions({ title: "Consumption vs investment tradeoffs", contents: ["Consumption vs investment tradeoffs", ""] });
    expect(ids(actions)).toEqual(["explain", "outline", "brainstorm", "related"]);
    expect(actions[0].label).toBe("Explain this topic");
    expect(actions[0].prompt).toContain("\"Consumption vs investment tradeoffs\"");
  });

  test("an untitled empty document says this topic", () => {
    expect(askAIQuickActions({ title: "Untitled document", contents: [] })[0].prompt).toContain("Explain this topic");
  });

  test("a document with text offers Summarize, Continue writing and Quiz me", () => {
    const text = "Spending now versus investing for later is a question about time preference and expected returns over decades.";
    expect(ids(askAIQuickActions({ title: "Money", contents: [text] }))).toEqual(["explain", "summarize", "continue", "quiz"]);
  });

  test("a selection offers Explain, Summarize, Rewrite and Find related", () => {
    expect(ids(askAIQuickActions({ title: "Money", contents: ["a b c"], quote: "time preference" }))).toEqual(["explain", "summarize", "rewrite", "related"]);
  });

  test("Find related searches the selection, else the title, and never asks the AI", () => {
    expect(askAIQuickActions({ contents: [], quote: "x" }).find((action) => action.id === "related")?.prompt).toBeUndefined();
    expect(relatedNotesQuery({ title: "Money", quote: "  time\n preference " })).toBe("time preference");
    expect(relatedNotesQuery({ title: "Money" })).toBe("Money");
  });
});
