import { describe, expect, test } from "bun:test";
import { answersItself, boardBoxAt, boardDocumentLink, boardLesson, boardLines, boardLinkedDocument, boardNoteAt, boardNotes, boardTurns, buildBoardMessage, finishedLines, partialMermaid, nearbyNotes, notesSharingWords, notesToAnswer, placeBeside, selectedNote, type BoardElementLike } from "../client/src/lib/boardAI";
import { addBoardSpend, boardCompareModels, boardExtrasField, boardModelChoices, DEFAULT_BOARD_AI, readBoardExtras } from "../client/src/lib/boardAISettings";
import { buildNoteChatMessage } from "../client/src/lib/noteChat";
import { drawingMarkdown, EMPTY_DRAWING } from "../client/src/lib/documentDrawing";
import { createEmptyState } from "../client/src/initialState";
import { getEditableDocument } from "../client/src/lib/editableDocument";

const text = (id: string, words: string, x = 0, y = 0, extra: Partial<BoardElementLike> = {}): BoardElementLike =>
  ({ id, type: "text", x, y, width: 120, height: 24, text: words, ...extra });
const ai = { marginChat: { author: "ai", turn: "t1", answers: "n1" } };

describe("board notes the AI answers", () => {
  test("only new, finished, unanswered notes written by the person", () => {
    const elements = [
      text("old", "On the board when it opened"),
      text("n1", "Already answered"), { id: "a1", type: "rectangle", x: 300, y: 0, width: 80, height: 40, customData: ai },
      text("typing", "Still being typed"),
      text("asked", "Waiting for the AI"),
      text("ai-label", "AI's own words", 300, 0, { customData: ai }),
      text("short", "ok"),
      text("gone", "Deleted note", 0, 0, { isDeleted: true }),
      text("new", "Why does sleep matter?"),
    ];
    const due = notesToAnswer(elements, { known: new Set(["old"]), editingId: "typing", asked: new Set(["asked"]) });
    expect(due.map((note) => note.id)).toEqual(["new"]);
  });

  test("a label inside a shape is a note placed by its shape", () => {
    const shape: BoardElementLike = { id: "box", type: "rectangle", x: 50, y: 60, width: 200, height: 100 };
    const [note] = boardNotes([shape, text("label", "Glucose spikes", 90, 100, { containerId: "box" })]);
    expect(note).toMatchObject({ id: "label", x: 50, y: 60, width: 200, height: 100 });
    expect(boardNotes([{ ...shape, customData: ai }, text("label", "Glucose spikes", 90, 100, { containerId: "box" })])).toEqual([]);
  });

  test("other notes are context, nearest first", () => {
    const elements = [text("me", "Centre"), text("far", "Far away", 2000, 2000), text("near", "Close by", 150, 0)];
    expect(nearbyNotes(elements, boardNotes(elements)[0])).toEqual(["Close by", "Far away"]);
  });

  test("the diagram goes right of the note and covers nothing", () => {
    const note = { x: 0, y: 0, width: 100, height: 40 };
    const blocker: BoardElementLike = { id: "b", type: "rectangle", x: 180, y: 0, width: 200, height: 200 };
    const spot = placeBeside(note, { width: 150, height: 100 }, [blocker]);
    expect(spot.x).toBeGreaterThanOrEqual(180);
    const clear = !(spot.x < 380 + 20 && 180 < spot.x + 150 + 20 && spot.y < 200 + 20 && 0 < spot.y + 100 + 20);
    expect(clear).toBe(true);
    expect(placeBeside(note, { width: 150, height: 100 }, [])).toEqual({ x: 180, y: 0 });
    // The diagram's own bounds carry an x and y of their own; only its size counts.
    const noteElement: BoardElementLike = { id: "n", type: "text", text: "A note", ...note };
    const bounds = { x: 8, y: 8, width: 150, height: 100 };
    expect(placeBeside(note, bounds, [noteElement])).toEqual({ x: 180, y: 0 });
  });

  test("the request carries the note and the document's text, never the scene's JSON", () => {
    const state = createEmptyState();
    const conversation = state.conversations[state.rootId];
    const now = new Date().toISOString();
    conversation.document = { ...getEditableDocument(conversation), blocks: [
      { id: "d", kind: "markdown", content: drawingMarkdown(EMPTY_DRAWING), createdAt: now, updatedAt: now, authorship: "user" },
      { id: "t", kind: "markdown", content: "Goal: sleep 8 hours", createdAt: now, updatedAt: now, authorship: "user" }] };
    const prompt = { id: "m", role: "user" as const, content: "Why sleep?", createdAt: now };
    const request = { task: "map" as const, note: "Why sleep?", nearby: ["Cortisol"], reads: "nearby" as const };
    const content = buildBoardMessage(conversation, prompt, request).content;
    expect(content).toContain("flowchart TD");
    expect(content).toContain("at most 12 nodes");
    for (const sent of ["Why sleep?", "Cortisol", "Goal: sleep 8 hours"]) expect(content).toContain(sent);
    expect(content).not.toContain("excalidraw");
    // "Just the note" sends nothing else from the board or the document.
    const alone = buildBoardMessage(conversation, prompt, { ...request, reads: "note", size: "s", kind: "timeline" }).content;
    expect(alone).toContain("at most 6 nodes");
    expect(alone).toContain("timeline");
    for (const kept of ["Cortisol", "Goal: sleep 8 hours", conversation.title]) expect(alone).not.toContain(kept);
    const simpler = buildBoardMessage(conversation, prompt, { ...request, redraw: { change: "simpler", source: "flowchart TD\n A-->B" } }).content;
    expect(simpler).toContain("half as many");
    expect(simpler).toContain("A-->B");
  });
});

describe("the board's AI menu", () => {
  test("settings and spending are saved with the drawing, and a board left alone isn't changed", () => {
    expect(boardExtrasField({ ai: DEFAULT_BOARD_AI, spend: null })).toBeUndefined();
    const ai = { ...DEFAULT_BOARD_AI, when: "ask" as const, kind: "mind" as const, model: { serviceId: "anthropic-api" as const, modelId: boardModelChoices()[0].modelId }, roles: ["map" as const, "question" as const] };
    const spend = addBoardSpend({ month: "2026-12", micros: 900 }, 50, new Date(2027, 0, 5));
    expect(spend).toEqual({ month: "2027-01", micros: 50 });
    expect(addBoardSpend(spend, 25, new Date(2027, 0, 9)).micros).toBe(75);
    expect(readBoardExtras(drawingMarkdown(EMPTY_DRAWING, boardExtrasField({ ai, spend })))).toEqual({ ai, spend });
  });

  test("values this app doesn't know fall back to the defaults", () => {
    const saved = drawingMarkdown(EMPTY_DRAWING, { marginChat: { ai: { when: "always", roles: ["nonsense"], model: { serviceId: "anthropic-api", modelId: "gone" }, size: 9, compareModels: "x" }, spend: { month: 3 } } });
    expect(readBoardExtras(saved)).toEqual({ ai: DEFAULT_BOARD_AI, spend: null });
    expect(readBoardExtras("not a drawing").ai).toEqual(DEFAULT_BOARD_AI);
  });

  test("a comparison always has three different models, the board's own among them", () => {
    const own = { serviceId: "backend-services" as const, modelId: "smart-routing" };
    const models = boardCompareModels(DEFAULT_BOARD_AI, own);
    expect(models).toHaveLength(3);
    expect(models[0]).toEqual(own);
    expect(new Set(models.map((model) => model.modelId)).size).toBe(3);
    expect(boardModelChoices()).toHaveLength(5);
  });

  test("which notes are answered without asking", () => {
    const why = { text: "Why do I sleep badly?" }, plain = { text: "Sleep" };
    expect([answersItself(why, { when: "new" }), answersItself(plain, { when: "new" })]).toEqual([true, true]);
    expect([answersItself(why, { when: "questions" }), answersItself(plain, { when: "questions" })]).toEqual([true, false]);
    expect(answersItself(why, { when: "ask" })).toBe(false);
  });
});

describe("the AI's answers on the board", () => {
  test("list replies lose their numbers, bullets, fences and lead-in", () => {
    expect(boardLines("Here are three:\n\n1. **Walk** outside\n- Call Ana\n```\nCall Ana\n```\n• Rest", 3)).toEqual(["Walk outside", "Call Ana", "Rest"]);
    expect(boardLines("2 pm is the cut-off", 3)).toEqual(["2 pm is the cut-off"]);
  });

  test("a diagram still being written is drawn from its finished lines", () => {
    expect(partialMermaid("Here it is:\n```mermaid\nflowchart TD\n  A[Sl")).toBe("");
    expect(partialMermaid("```mermaid\nflowchart TD\n  A[Sleep] --> B[Rest]\n  B --> C[Ha")).toBe("flowchart TD\n  A[Sleep] --> B[Rest]");
    expect(partialMermaid("```mermaid\nflowchart TD\n  subgraph Night\n  A --> B\n")).toBe("flowchart TD\n  subgraph Night\n  A --> B\nend");
    expect(partialMermaid("```mermaid\nflowchart TD\n  A --> B\n```\nDone")).toBe("flowchart TD\n  A --> B");
    expect(partialMermaid("I can't draw that.\nSorry.\n")).toBe("");
    expect(finishedLines("One\nTwo\nThr")).toBe("One\nTwo\n");
  });

  test("a lesson is its steps and the question at the end", () => {
    expect(boardLesson("1. Light sets the clock.\n2. Caffeine hides sleepiness.\nCheck: Why no late coffee?\nAnswer: It blocks\nthe signal."))
      .toEqual({ steps: ["Light sets the clock.", "Caffeine hides sleepiness."], check: { question: "Why no late coffee?", answer: "It blocks the signal." } });
    expect(boardLesson("Only a step").check).toBeNull();
  });

  test("on the left side an answer is placed as far from the note as on the right, clear of other shapes", () => {
    const near = { x: 500, y: 0, width: 200, height: 40 }, size = { width: 100, height: 40 };
    expect(placeBeside(near, size, [], "left")).toEqual({ x: 320, y: 0 });
    expect(placeBeside(near, size, [text("n", "In the way", 330, 0)], "left").y).toBeGreaterThan(0);
  });

  const box: BoardElementLike = { id: "b", type: "rectangle", x: 300, y: 0, width: 100, height: 50, customData: { marginChat: { ...ai.marginChat, info: { task: "map", about: "Sleep" } } } };
  const label = text("bl", "Light\nsleep", 310, 10, { containerId: "b", originalText: "Light sleep", customData: ai });
  const arrow: BoardElementLike = { id: "ar", type: "arrow", x: 350, y: 50, width: 0, height: 400, customData: ai };

  test("an answer is found with its words and its boxes' bounds, and a click finds its box", () => {
    const turn = boardTurns([box, label, arrow, text("n1", "Sleep")]).get("t1")!;
    expect(turn).toMatchObject({ answers: "n1", boxes: 1, words: ["Light sleep"], bounds: { x: 300, y: 0, width: 130, height: 50 } });
    expect(turn.info?.about).toBe("Sleep");
    expect(boardBoxAt([box, label, arrow], 320, 20)?.id).toBe("b");
    expect(boardBoxAt([box, label, arrow], 350, 200)).toBeNull();
    expect(boardNoteAt([box, label, text("n1", "Sleep")], 320, 20)).toBeNull();
    expect(boardNoteAt([box, label, text("n1", "Sleep", 0, 0)], 5, 5)?.id).toBe("n1");
  });

  test("Ask AI is offered on one note of the person's own, never on the AI's", () => {
    const shape: BoardElementLike = { id: "mine", type: "rectangle", x: 0, y: 0, width: 90, height: 40 };
    const elements = [shape, text("ml", "My note", 5, 5, { containerId: "mine" }), text("other", "Other note"), box, label];
    expect(selectedNote(elements, { mine: true })?.id).toBe("ml");
    expect(selectedNote(elements, { mine: true, other: true })).toBeNull();
    expect(selectedNote(elements, { b: true })).toBeNull();
  });

  test("without cloud search, notes are found by the telling words they share", () => {
    const documents = [{ id: "1", title: "Sleep and cortisol", text: "Late caffeine" }, { id: "2", title: "Shopping", text: "I slept badly, buy coffee" }, { id: "3", title: "Log", text: "caffeine raised cortisol" }];
    expect(notesSharingWords("Why does caffeine raise cortisol?", documents, 3).map((item) => item.id)).toEqual(["3", "1"]);
    expect(notesSharingWords("Why do I really?", documents, 3)).toEqual([]);
  });

  test("a box's link opens a document, and web links stay web links", () => {
    expect(boardLinkedDocument(boardDocumentLink("doc/1 é"))).toBe("doc/1 é");
    expect(boardLinkedDocument("https://en.wikipedia.org/wiki/Sleep")).toBeNull();
  });

  test("Ask reads a board as the words on it, not its scene", () => {
    const state = createEmptyState();
    const conversation = state.conversations[state.rootId];
    const now = new Date().toISOString();
    const scene = JSON.stringify({ type: "excalidraw", version: 2, elements: [text("n", "Why sleep?")], appState: {}, files: {} });
    conversation.document = { ...getEditableDocument(conversation), blocks: [{ id: "d", kind: "markdown", content: drawingMarkdown(scene), createdAt: now, updatedAt: now, authorship: "user" }] };
    const { content } = buildNoteChatMessage(conversation, { id: "q", role: "user", content: "What is here?", createdAt: now });
    expect(content).toContain("Why sleep?");
    expect(content).not.toContain("viewBackgroundColor");
    expect(content).not.toContain("containerId");
  });
});
