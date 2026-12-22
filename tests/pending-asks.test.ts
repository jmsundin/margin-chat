import { beforeEach, expect, test } from "bun:test";
import { Window } from "happy-dom";
import type { AppState, Conversation } from "../client/src/types";

const browser = new Window({ url: "http://fixture.test" });
Object.defineProperty(globalThis, "window", { configurable: true, value: browser });
const { isEmptyAskDocument, pendingAskOutcome, pendingAsksFromClosedPages, readPendingAsks, recordPendingAsk, settlePendingAsks, withoutStuckAsk,
  PENDING_ASK_MAX_AGE_MS } = await import("../client/src/lib/pendingAsks");
type PendingAsk = import("../client/src/lib/pendingAsks").PendingAsk;

beforeEach(() => browser.localStorage.clear());

const ask = (over: Partial<PendingAsk> = {}): PendingAsk => ({ id: "ask-1", tab: "tab-old", sentAt: Date.now(), documentId: "note", documentTitle: "Page 13",
  targetId: "note", messageId: "m-user", prompt: "Why does attention scale with the square of the length?",
  request: { blockId: "b1", from: 5, to: 5, destination: "inline" }, ...over });

function note(over: Partial<Conversation> = {}): Conversation {
  return { id: "note", title: "Page 13", parentId: "pdf", childIds: [], messages: [], notes: [], createdAt: "2026-12-22T00:00:00Z", updatedAt: "2026-12-22T00:00:00Z",
    modelId: "m", serviceId: "s", document: { schemaVersion: 1, blocks: [{ id: "b1", kind: "markdown", content: "Mine.", createdAt: "", updatedAt: "" }], prompts: [], generations: [] },
    ...over } as Conversation;
}
const stateWith = (...conversations: Conversation[]) => ({ conversations: Object.fromEntries(conversations.map((item) => [item.id, item])) }) as unknown as AppState;

/** The note as it is saved a moment after the question is sent: the prompt, an answer still marked as being written, and its empty line. */
function stuckNote(answer = "") {
  const base = note();
  return note({ messages: [{ id: "m-user", role: "user", content: ask().prompt, createdAt: "" }],
    document: { ...base.document!, blocks: [...base.document!.blocks, { id: "b-out", kind: "markdown", content: answer, authorship: "ai", generationId: "g1", sourceMessageId: "m-ai", createdAt: "", updatedAt: "" }],
      prompts: [{ id: "p1", content: ask().prompt, sourceMessageId: "m-user", createdAt: "", serviceId: "s", modelId: "m" }],
      generations: [{ id: "g1", promptId: "p1", messageId: "m-ai", createdAt: "", serviceId: "s", modelId: "m", status: "streaming", blockIds: ["b-out"], acceptedAt: "", insertion: { blockId: "b1", offset: 5 } }] } } as Partial<Conversation>);
}

test("a sent question is on the device at once, survives a reload, and is forgotten when its answer is saved", () => {
  expect(recordPendingAsk("user", ask())).toBe(true);
  expect(readPendingAsks("user").map((item) => item.prompt)).toEqual([ask().prompt]);
  expect(readPendingAsks("someone-else")).toEqual([]);
  settlePendingAsks("user", ["ask-1"]);
  expect(readPendingAsks("user")).toEqual([]);
  expect(browser.localStorage.length).toBe(0);
});

test("old and damaged entries are dropped, and only the latest twenty are kept", () => {
  recordPendingAsk("user", ask({ id: "old", sentAt: Date.now() - PENDING_ASK_MAX_AGE_MS - 1 }));
  expect(readPendingAsks("user")).toEqual([]);
  browser.localStorage.setItem("margin-chat:pending-asks:user", "{not json");
  expect(readPendingAsks("user")).toEqual([]);
  for (let index = 0; index < 25; index += 1) recordPendingAsk("user", ask({ id: `a${index}` }));
  expect(readPendingAsks("user")).toHaveLength(20);
  expect(readPendingAsks("user").at(-1)!.id).toBe("a24");
});

test("after a restart, questions from pages that are gone are found; this page's own are not", async () => {
  recordPendingAsk("user", ask());
  recordPendingAsk("user", ask({ id: "mine", tab: "tab-now" }));
  expect((await pendingAsksFromClosedPages("user", "tab-now")).map((item) => item.id)).toEqual(["ask-1"]);
});

test("a question the saved workspace never received is missing; one saved without its answer is stuck", () => {
  expect(pendingAskOutcome(stateWith(note()), ask())).toBe("missing");
  expect(pendingAskOutcome(stateWith(), ask())).toBe("missing");
  expect(pendingAskOutcome(stateWith(stuckNote()), ask())).toBe("stuck");
  const answered = stuckNote("Because every token attends to every other.");
  answered.document!.generations[0].status = "complete";
  expect(pendingAskOutcome(stateWith(answered), ask())).toBe("answered");
});

test("a chat question counts as answered only once a reply was saved after it", () => {
  const chat = (messages: Conversation["messages"]) => note({ id: "chat", document: undefined, messages });
  const sent = ask({ documentId: "chat", targetId: "chat", request: undefined });
  const question = { id: "m-user", role: "user" as const, content: sent.prompt, createdAt: "" };
  expect(pendingAskOutcome(stateWith(chat([question])), sent)).toBe("stuck");
  expect(pendingAskOutcome(stateWith(chat([question, { id: "r", role: "assistant", content: "", createdAt: "" }])), sent)).toBe("stuck");
  expect(pendingAskOutcome(stateWith(chat([question, { id: "r", role: "assistant", content: "Here is why.", createdAt: "" }])), sent)).toBe("answered");
  const cleaned = withoutStuckAsk(stateWith(chat([question, { id: "r", role: "assistant", content: "", createdAt: "" }])), sent);
  expect(cleaned.conversations.chat.messages).toEqual([]);
});

test("asking again first takes the unanswered question out of its note, and keeps the person's own text", () => {
  const cleaned = withoutStuckAsk(stateWith(stuckNote()), ask()).conversations.note;
  expect(cleaned.document!.blocks.map((block) => block.content)).toEqual(["Mine."]);
  expect(cleaned.document!.prompts).toEqual([]);
  expect(cleaned.document!.generations).toEqual([]);
  expect(cleaned.messages).toEqual([]);
});

test("words the AI had already written stay in the note", () => {
  const cleaned = withoutStuckAsk(stateWith(stuckNote("Because every token")), ask()).conversations.note;
  expect(cleaned.document!.blocks.map((block) => block.content)).toEqual(["Mine.", "Because every token"]);
  expect(cleaned.document!.prompts).toEqual([]);
});

test("an answered question is left exactly as it is", () => {
  const answered = stuckNote("Done.");
  answered.document!.generations[0].status = "complete";
  const state = stateWith(answered);
  expect(withoutStuckAsk(state, ask())).toBe(state);
});

test("a side document the question made and never filled is recognised as empty", () => {
  const side = stuckNote();
  side.id = "side";
  side.document!.blocks = side.document!.blocks.filter((block) => block.id === "b-out");
  const sent = ask({ targetId: "side" });
  expect(isEmptyAskDocument(stateWith(note(), side), sent)).toBe(true);
  side.document!.blocks[0].content = "Half an answer";
  expect(isEmptyAskDocument(stateWith(note(), side), sent)).toBe(false);
  expect(isEmptyAskDocument(stateWith(stuckNote()), ask())).toBe(false);
});
