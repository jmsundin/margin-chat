import { describe, expect, test } from "bun:test";
import {
  liveNearNotes, MAX_TOPIC_GROUP_NAMES, nearNoteBatches, nearNotesKey, nearNotesLine, parseNearNotes, readNearNotes, sameNames, topicGroupNames,
} from "../client/src/lib/walkSteering";
import { createExploreNearNotesService, NEAR_NOTES_LIMITS, validateNearNotesRequest } from "../server/explore/nearNotes.mjs";

const group = (name: string, ...documentIds: string[]) => ({ name, documentIds });

describe("the vault steers a walk, read only", () => {
  test("only the names of topic groups go to AI, biggest first, and never a group with a hidden note", () => {
    const names = topicGroupNames([
      group("Sleep", "a"), group("  Aging   biology ", "b", "c", "d"), group("Private journal", "e", "secret"),
      group("aging biology", "f"), group("Unfiled", "g", "h"), group("Topic", "i"), group("", "j"), group("Empty"),
    ], (id) => id === "secret");
    expect(names).toEqual(["Aging biology", "Sleep"]);
  });

  test("at most 40 names, each cut to a short line", () => {
    const many = Array.from({ length: 60 }, (_, index) => group(`Group ${index} ${"x".repeat(200)}`, ...Array.from({ length: 60 - index }, (_, member) => `d${index}-${member}`)));
    const names = topicGroupNames(many, () => false);
    expect(names).toHaveLength(MAX_TOPIC_GROUP_NAMES);
    expect(names[0].startsWith("Group 0 ")).toBe(true);
    expect(names.every((name) => name.length <= 80)).toBe(true);
  });

  test("the same names in the same order count as no change", () => {
    expect(sameNames(["a", "b"], ["a", "b"])).toBe(true);
    expect(sameNames(["a", "b"], ["b", "a"])).toBe(false);
    expect(sameNames(["a"], ["a", "b"])).toBe(false);
  });

  test("marks are read back from this device, and anything malformed is dropped", () => {
    const stored = { "topic:Q1": { id: "n1", title: "Sleep and memory", similarity: 0.61, extra: "dropped" }, "topic:Q2": { id: "", title: "x", similarity: 0.5 },
      "topic:Q3": { id: "n3", title: "y", similarity: "0.5" }, "topic:Q4": "nope" };
    expect(parseNearNotes(stored)).toEqual({ "topic:Q1": { id: "n1", title: "Sleep and memory", similarity: 0.61 } });
    expect(parseNearNotes([1, 2])).toEqual({});
    const storage = { getItem: (key: string) => key === nearNotesKey("explorer") ? JSON.stringify(stored) : "{broken" };
    expect(Object.keys(readNearNotes(storage, nearNotesKey("explorer")))).toEqual(["topic:Q1"]);
    expect(readNearNotes(storage, "other")).toEqual({});
    expect(readNearNotes(null, "other")).toEqual({});
  });

  test("a mark falls away with its topic, and when its note is gone or hidden", () => {
    const marks = { "topic:Q1": { id: "n1", title: "A", similarity: 0.6 }, "topic:Q2": { id: "n2", title: "B", similarity: 0.6 }, "topic:Q3": { id: "n3", title: "C", similarity: 0.6 } };
    expect(liveNearNotes(marks, () => true, () => true)).toBe(marks);
    expect(Object.keys(liveNearNotes(marks, (id) => id !== "topic:Q2", (id) => id !== "n3"))).toEqual(["topic:Q1"]);
  });

  test("a walk's topics are compared 40 at a time, and the closing line counts the marks", () => {
    expect(nearNoteBatches(Array.from({ length: 95 }, (_, index) => index)).map((batch) => batch.length)).toEqual([40, 40, 15]);
    expect(nearNoteBatches([])).toEqual([]);
    expect(nearNotesLine(0)).toBe("");
    expect(nearNotesLine(1)).toBe("1 of them is near your notes.");
    expect(nearNotesLine(7)).toBe("7 of them are near your notes.");
  });
});

describe("the near-notes request on the server", () => {
  const member = { id: "member", billing: { hasAccess: true } };
  const topics = [{ id: "topic:Q1", label: "  Glymphatic   system ", description: "Waste clearance pathway of the brain" }, { id: "topic:Q2", label: "Tax", description: 7 }];

  test("takes 1 to 40 named topics and nothing else", () => {
    expect(validateNearNotesRequest({ topics })).toEqual([
      { id: "topic:Q1", label: "Glymphatic system", description: "Waste clearance pathway of the brain" }, { id: "topic:Q2", label: "Tax", description: "" }]);
    expect(() => validateNearNotesRequest({})).toThrow();
    expect(() => validateNearNotesRequest({ topics: [] })).toThrow();
    expect(() => validateNearNotesRequest({ topics: Array.from({ length: NEAR_NOTES_LIMITS.topics + 1 }, (_, index) => ({ id: `t${index}`, label: "x" })) })).toThrow();
    expect(() => validateNearNotesRequest({ topics: [{ id: "a", label: "" }] })).toThrow();
    expect(() => validateNearNotesRequest({ topics: [{ id: "a", label: "x" }, { id: "a", label: "y" }] })).toThrow();
    expect(() => validateNearNotesRequest({ topics: [{ id: "a", label: "x".repeat(201) }] })).toThrow();
  });

  function service(found: any = { near: [], indexed: true }) {
    const calls: any[] = [], contexts: any[] = [];
    const near = createExploreNearNotesService({
      vaultPassages: { available: true, nearTexts: async (args: any) => { calls.push(args); return found; } },
      createUsageContext: async (args: any) => { contexts.push(args); return { usageMeter: "meter", signal: args.signal }; },
      database: null,
    });
    return { near, calls, contexts };
  }

  test("sends only names and descriptions to be compared, metered, and answers with note titles", async () => {
    const { near, calls, contexts } = service({ indexed: true, near: [
      { id: "topic:Q1", similarity: 0.612, note: { id: "n1", sourceKind: "conversation", kind: "document", title: "Sleep and memory", content: "never passed on" } }] });
    const answer = await near.near({ payload: { topics, noteText: "ignored" }, user: member });
    expect(answer).toEqual({ indexed: true, near: [{ id: "topic:Q1", similarity: 0.612, note: { id: "n1", title: "Sleep and memory", kind: "document", sourceKind: "conversation" } }] });
    expect(calls).toHaveLength(1);
    expect(calls[0].userId).toBe("member");
    expect(calls[0].sourceKind).toBe("conversation");
    expect(calls[0].texts).toEqual([{ id: "topic:Q1", title: "Glymphatic system", content: "Waste clearance pathway of the brain" }, { id: "topic:Q2", title: "Tax", content: "" }]);
    expect(contexts[0].operation).toBe("explore-near-notes");
    expect(JSON.stringify(answer)).not.toContain("never passed on");
  });

  test("needs an account with AI, and says so before anything is embedded", async () => {
    const { near, calls } = service();
    await expect(near.near({ payload: { topics }, user: null })).rejects.toMatchObject({ statusCode: 401 });
    await expect(near.near({ payload: { topics }, user: { id: "free", billing: { hasAccess: false } } })).rejects.toMatchObject({ statusCode: 402 });
    await expect(near.near({ payload: { topics: [] }, user: member })).rejects.toMatchObject({ statusCode: 400 });
    expect(calls).toHaveLength(0);
  });

  test("with no search index it answers that nothing is indexed, without a charge", async () => {
    const contexts: any[] = [];
    const near = createExploreNearNotesService({ vaultPassages: { available: false }, createUsageContext: async (args: any) => { contexts.push(args); return {}; }, database: null });
    expect(await near.near({ payload: { topics }, user: member })).toEqual({ near: [], indexed: false });
    expect(contexts).toHaveLength(0);
  });

  test("passes on that search by meaning is off", async () => {
    const { near } = service({ near: [], indexed: false, warning: "Search by meaning is off in Settings. Exact-word search still works.", warningKind: "off" });
    expect(await near.near({ payload: { topics }, user: member })).toMatchObject({ near: [], indexed: false, warningKind: "off" });
  });
});
