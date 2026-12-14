import { describe, expect, test } from "bun:test";
import { createEmptyState } from "../client/src/initialState";
import { buildRelatedIndex, currentPassageAt, describeWhen, findRelatedNote } from "../client/src/lib/relatedBeside";
import { bestBlockFor, connectionPrompt, findConnectionPair, noteExcerpt } from "../client/src/lib/connections";
import type { Conversation } from "../client/src/types";

const NOW = Date.parse("2026-12-14T12:00:00Z");
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
function doc(id: string, text: string, updatedAt = daysAgo(120), extra: Partial<Conversation> = {}): Conversation {
  const root = createEmptyState().conversations[createEmptyState().rootId];
  return { ...root, id, title: id, parentId: null, childIds: [], messages: [], kind: "note", updatedAt,
    document: { schemaVersion: 1, prompts: [], generations: [], blocks: text.split("\n\n").map((content, i) => ({ id: `${id}-b${i}`, kind: "markdown", content, createdAt: updatedAt, updatedAt })) }, ...extra } as Conversation;
}
const vault = (...docs: Conversation[]) => ({ conversations: Object.fromEntries(docs.map((d) => [d.id, d])) });
const inFolder = (folder: string) => ({ vaultFile: { path: `${folder}/x.md` } } as unknown as Partial<Conversation>);

const RAPA = "Weekly rapamycin blocks mTOR for a day, so autophagy switches on without the immune suppression of daily transplant doses. The PEARL trial gave lean mass gains. Fasting might switch on autophagy too.";
const FASTING = "Long fasting windows lower insulin and switch on autophagy in the liver. Cold plunges in the morning before the commute felt easier on fasting days. Ketones rose after sixteen hours.";
const CELLO = "Practising the prelude of the first suite slowly with a metronome. Bowing the string crossings evenly is the hard part of the piece.";
const FILLER = ["Groceries list for the weekend party with friends and family", "Notes on the novel chapter about the lighthouse keeper and his daughter", "Garden planting schedule for tomatoes peppers and basil in spring"];

describe("when a note was written, in words", () => {
  test("names the month, the year when it isn't this one, and last month", () => {
    expect(describeWhen(Date.parse("2026-03-12T09:00:00Z"), NOW)).toBe("in March");
    expect(describeWhen(Date.parse("2025-03-12T09:00:00Z"), NOW)).toBe("in March 2025");
    expect(describeWhen(Date.parse("2026-11-12T09:00:00Z"), NOW)).toBe("last month");
    expect(describeWhen(0, NOW)).toBeNull();
  });

  test("a related note says when it was written", () => {
    const index = buildRelatedIndex(vault(doc("Rapamycin dosing", RAPA, "2026-03-12T09:00:00Z"), doc("Cello", CELLO), ...FILLER.map((t, i) => doc(`F${i}`, t))), NOW);
    const pick = findRelatedNote({ index, now: NOW, exclude: new Set(),
      passage: "Thinking about trying a weekly rapamycin dose next year. The point is to block mTOR briefly so autophagy can clean up, without hurting immunity." });
    expect(pick?.when).toBe("in March");
  });
});

describe("the passage being written", () => {
  test("is the most recently changed block, with its id for the margin hint", () => {
    const writing = doc("Draft", "Old intro line here.\n\nNew thoughts about rapamycin and mTOR.", daysAgo(0));
    writing.document!.blocks[1].updatedAt = new Date(NOW).toISOString();
    const at = currentPassageAt(writing);
    expect(at.blockId).toBe("Draft-b1");
    expect(at.text).toContain("rapamycin");
  });
});

describe("connection questions", () => {
  test("pairs two older notes that share an idea but never link, from different folders", () => {
    const state = vault(doc("Rapamycin dosing", RAPA, daysAgo(200), inFolder("Drugs")), doc("Fasting log", FASTING, daysAgo(90), inFolder("Diary")),
      doc("Cello", CELLO, daysAgo(300), inFolder("Music")), ...FILLER.map((t, i) => doc(`F${i}`, t, daysAgo(60), inFolder(`Misc${i}`))));
    const pair = findConnectionPair({ index: buildRelatedIndex(state, NOW), state, now: NOW });
    expect(pair).not.toBeNull();
    expect([pair!.a.id, pair!.b.id].sort()).toEqual(["Fasting log", "Rapamycin dosing"]);
    expect(pair!.shared).toContain("autophagy");
  });

  test("no pair when they already link, sit in one folder, are put off, or one is skipped", () => {
    const linked = vault(doc("Rapamycin dosing", RAPA, daysAgo(200), { ...inFolder("Drugs"), linkedConversationIds: ["Fasting log"] }), doc("Fasting log", FASTING, daysAgo(90), inFolder("Diary")),
      doc("Cello", CELLO, daysAgo(300), inFolder("Music")), ...FILLER.map((t, i) => doc(`F${i}`, t, daysAgo(60), inFolder(`Misc${i}`))));
    expect(findConnectionPair({ index: buildRelatedIndex(linked, NOW), state: linked, now: NOW })).toBeNull();
    const sameFolder = vault(doc("Rapamycin dosing", RAPA, daysAgo(200), inFolder("Health")), doc("Fasting log", FASTING, daysAgo(90), inFolder("Health")),
      doc("Cello", CELLO, daysAgo(300), inFolder("Music")), ...FILLER.map((t, i) => doc(`F${i}`, t, daysAgo(60), inFolder(`Misc${i}`))));
    expect(findConnectionPair({ index: buildRelatedIndex(sameFolder, NOW), state: sameFolder, now: NOW })).toBeNull();
    const apart = vault(doc("Rapamycin dosing", RAPA, daysAgo(200), inFolder("Drugs")), doc("Fasting log", FASTING, daysAgo(90), inFolder("Diary")),
      doc("Cello", CELLO, daysAgo(300), inFolder("Music")), ...FILLER.map((t, i) => doc(`F${i}`, t, daysAgo(60), inFolder(`Misc${i}`))));
    const index = buildRelatedIndex(apart, NOW);
    const today = Math.floor(NOW / 86_400_000);
    expect(findConnectionPair({ index, state: apart, now: NOW, log: { shown: 0, ignored: 0, notes: { "Fasting log": { due: today + 14, gap: 30 } } } })).toBeNull();
    expect(findConnectionPair({ index, state: apart, now: NOW, skip: new Set(["Rapamycin dosing"]) })).toBeNull();
  });

  test("the question names the other note as a link and carries what it says", () => {
    const other = doc("Fasting log", FASTING);
    const prompt = connectionPrompt({ title: "Fasting [log]", excerpt: noteExcerpt(other) });
    expect(prompt).toContain("[[Fasting log]]");
    expect(prompt).toContain("Ketones rose");
    expect(prompt).toMatch(/one short question/i);
    expect(noteExcerpt(doc("Long", "word ".repeat(1000)), 100).length).toBeLessThanOrEqual(101);
  });

  test("the question is pinned to the passage with the most shared words", () => {
    expect(bestBlockFor([{ id: "a", content: "Intro." }, { id: "b", content: "Autophagy switches on when fasting." }, { id: "c", content: "" }], ["autophagy", "fasting"])).toBe("b");
    expect(bestBlockFor([{ id: "a", content: "" }, { id: "b", content: "Nothing shared." }], ["autophagy"])).toBe("b");
  });
});

describe("shared words as phrases", () => {
  test("words that stand together in the note read as one phrase", async () => {
    const { joinPhrases } = await import("../client/src/lib/connections");
    expect(joinPhrases(["heart", "rate", "sleep"], "Resting heart rate rose after poor sleep.")).toEqual(["heart rate", "sleep"]);
    expect(joinPhrases(["rate", "heart"], "Heart rate.")).toEqual(["heart rate"]);
    expect(joinPhrases(["autophagy", "fasting"], "Fasting and autophagy.")).toEqual(["autophagy", "fasting"]);
  });
});
