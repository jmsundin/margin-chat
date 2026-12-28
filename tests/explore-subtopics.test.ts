import { describe, expect, test } from "bun:test";
import { canAskSubtopics, createExploreSubtopicService, validateSubtopicRequest, validateSubtopics } from "../server/explore/subtopics.mjs";
import { aiTopicId, aiTreeItems, explorePath, hasWikipediaArticle, subtopicNames, type SubtopicBranch } from "../client/src/lib/topicExplorer";
import { readSubtopicBranches } from "../client/src/lib/exploreSubtopicsApi";
import { addExplored, emptyExploration, topicItem } from "../client/src/lib/mapExploration";
import { keepExploredItems } from "../client/src/lib/keepExplored";
import type { PublicTopic } from "../client/src/lib/publicKnowledge";

const member = { id: "member", role: "member", billing: { hasAccess: true } };
const reader = { id: "reader", role: "member", billing: { hasAccess: false } };
const outline = { branches: [
  { label: "Cellular senescence", description: "Cells that stop dividing.", children: [{ label: "SASP", description: "What senescent cells secrete." }, { label: "Telomere shortening", description: "Ends wear down." }] },
  { label: "Hallmarks of aging", description: "The common causes.", children: [{ label: "SASP", description: "Repeat." }, { label: "Aging", description: "The topic itself." }] },
  { label: "Visit https://evil.example", description: "x", children: [] },
] };

describe("AI sub-topics: the service", () => {
  test("only members with AI can ask", async () => {
    expect(canAskSubtopics(member)).toBe(true);
    expect(canAskSubtopics(reader)).toBe(false);
    const service = createExploreSubtopicService({ executeChatReply: async () => ({ reply: JSON.stringify(outline) }) });
    await expect(service.outline({ payload: { topic: { label: "Aging" } }, user: null })).rejects.toMatchObject({ statusCode: 401 });
    await expect(service.outline({ payload: { topic: { label: "Aging" } }, user: reader })).rejects.toMatchObject({ statusCode: 402 });
  });

  test("sends the topic, path and existing branches, and keeps names unique and safe", async () => {
    const calls: any[] = [];
    const service = createExploreSubtopicService({ executeChatReply: async (args: any) => { calls.push(args); return { reply: "```json\n" + JSON.stringify(outline) + "\n```" }; } });
    const result = await service.outline({ payload: { topic: { label: "Aging", description: "Getting older" }, path: ["Biology"], already: ["Longevity"], focus: " cells ", note: "PRIVATE" }, user: member });
    expect(result.branches).toEqual([
      { label: "Cellular senescence", description: "Cells that stop dividing.", children: [{ label: "SASP", description: "What senescent cells secrete." }, { label: "Telomere shortening", description: "Ends wear down." }] },
      { label: "Hallmarks of aging", description: "The common causes.", children: [] },
    ]);
    expect(calls[0].operation).toBe("explore-subtopics");
    const sent = JSON.parse(calls[0].payload.messages[1].content);
    expect(sent).toEqual({ topic: "Aging", about: "Getting older", path: ["Biology"], already: ["Longevity"], focus: "cells" });
    expect(calls[0].payload.messages[0].content).toContain("Leave out its history");
  });

  test("bad requests and unreadable answers are refused", () => {
    expect(() => validateSubtopicRequest({})).toThrow();
    expect(() => validateSubtopicRequest({ topic: { label: "" } })).toThrow();
    expect(() => validateSubtopicRequest({ topic: { label: "A" }, path: Array(7).fill("x") })).toThrow();
    const input = validateSubtopicRequest({ topic: { label: "Aging" } });
    expect(() => validateSubtopics("not json", input)).toThrow();
    expect(() => validateSubtopics(JSON.stringify({ branches: [] }), input)).toThrow();
  });
});

describe("AI sub-topics: on the explore map", () => {
  const at = "2026-12-28T12:00:00.000Z";
  const batch = { id: "b", title: "Aging", createdAt: at };
  const aging: PublicTopic = { id: "Q1", aliases: [], label: "Aging", description: "", wikidataUrl: "https://www.wikidata.org/wiki/Q1", retrievedAt: at };
  const start = addExplored(emptyExploration(), batch, [topicItem(aging, { parent: null, batchId: "b", exploredAt: at })]);
  const branches: SubtopicBranch[] = readSubtopicBranches(outline).slice(0, 2);
  const senescence: PublicTopic = { id: "Q5", aliases: [], label: "Cellular senescence", description: "Wikipedia's line", wikidataUrl: "https://www.wikidata.org/wiki/Q5", wikipediaUrl: "https://en.wikipedia.org/wiki/Cellular_senescence", retrievedAt: at };

  test("names with an article carry it, names without stay AI topics, children hang under their branch", () => {
    expect(subtopicNames(branches)).toContain("Telomere shortening");
    const items = aiTreeItems(start, "topic:Q1", branches, new Map([["Cellular senescence", senescence]]), batch, at);
    const byLabel = Object.fromEntries(items.map((item) => [item.label, item]));
    expect(byLabel["Cellular senescence"].id).toBe("topic:Q5");
    expect(byLabel["Cellular senescence"].detail).toBe("Cells that stop dividing.");
    expect(byLabel["Cellular senescence"].via).toBe("AI · branch of · Wikipedia");
    expect(byLabel["SASP"].id).toBe(`topic:${aiTopicId("SASP")}`);
    expect(byLabel["SASP"].parent).toEqual({ kind: "item", id: "topic:Q5" });
    expect(byLabel["Hallmarks of aging"].parent).toEqual({ kind: "item", id: "topic:Q1" });
    expect(byLabel["SASP"].source.kind === "topic" && hasWikipediaArticle(byLabel["SASP"].source.topic)).toBe(false);
    // The same SASP twice is one topic.
    expect(items.filter((item) => item.label === "SASP")).toHaveLength(1);
    const next = addExplored(start, batch, items);
    expect(explorePath(next, byLabel["SASP"].id)).toEqual(["Aging", "Cellular senescence", "SASP"]);
    // Asking again adds nothing already there.
    expect(aiTreeItems(next, "topic:Q1", branches, new Map([["Cellular senescence", senescence]]), batch, at)).toEqual([]);
  });

  test("an AI topic with no article is kept as a plain note", () => {
    const items = aiTreeItems(start, "topic:Q1", branches, new Map(), batch, at);
    const exploration = addExplored(start, batch, items);
    const sasp = items.find((item) => item.label === "SASP")!;
    const state = { conversations: {}, groups: {} } as any;
    const result = keepExploredItems(state, exploration, [sasp.id], { createdAt: at, detached: [sasp.id], newNote: (itemId) => ({ id: `c-${itemId}`, noteId: `n-${itemId}` }) });
    const id = result.kept[sasp.id];
    expect(id).toBe(`c-${sasp.id}`);
    expect(result.state.conversations[id].title).toBe("SASP");
    expect(result.state.conversations[id].notes[0].content).toBe("What senescent cells secrete.");
  });
});
