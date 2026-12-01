import { expect, test } from "bun:test";
import {
  explainVaultQuery, inlineVaultTags, isPlainVaultQuery, matchVaultQuery, parseVaultQuery, requiredVaultWords, vaultQueryHighlightWords, vaultQueryTextRanges,
} from "@margin-chat/workspace-contracts/vaultQuery";

const doc = {
  title: "Meeting notes", path: "Work/Meeting notes",
  content: "# Plan\nWe met at work.\n- [ ] call Bob\n- [x] email Ann\n\n## Fun\nStar Wars is fun",
  tags: ["project", "film/scifi"], properties: { status: "Draft", duration: 3, aliases: null, related: ["Trip", "Budget"] },
};
const match = (query: string, options = {}) => matchVaultQuery(parseVaultQuery(query, options), doc);

test("words, OR, exclusions, phrases and groups read like Obsidian", () => {
  expect(match("meeting bob")).toBe(true); // name + text, not the same line
  expect(match("meeting zebra")).toBe(false);
  expect(match("zebra OR bob")).toBe(true);
  expect(match("meeting -bob")).toBe(false);
  expect(match("meeting -(bob zebra)")).toBe(true);
  expect(match("\"star wars\"")).toBe(true);
  expect(match("\"wars star\"")).toBe(false);
  expect(match("\"say \\\"hi\\\"\"")).toBe(false);
  expect(match("meet work OR zebra yak")).toBe(true);
  expect(match("meeting (zebra OR bob)")).toBe(true);
  expect(match("cal")).toBe(true); // part of a word
});

test("operators, properties, case and regex", () => {
  expect(match("file:meeting")).toBe(true);
  expect(match("file:work")).toBe(false);
  expect(match("path:work")).toBe(true);
  expect(match("content:meeting")).toBe(false);
  expect(match("tag:#film")).toBe(true);
  expect(match("tag:fil")).toBe(false);
  expect(match("line:(met work)")).toBe(true);
  expect(match("line:(met bob)")).toBe(false);
  expect(match("-line:(met bob)")).toBe(true);
  expect(match("block:(met bob)")).toBe(true);
  expect(match("section:(plan bob)")).toBe(true);
  expect(match("section:(plan star)")).toBe(false);
  expect(match("task:ann")).toBe(true);
  expect(match("task-todo:ann")).toBe(false);
  expect(match("task-done:ann")).toBe(true);
  expect(match("[status]")).toBe(true);
  expect(match("[missing]")).toBe(false);
  expect(match("[status:draft]")).toBe(true);
  expect(match("[status:Published OR Draft]")).toBe(true);
  expect(match("[related:trip]")).toBe(true);
  expect(match("[duration:<5]")).toBe(true);
  expect(match("[duration:>5]")).toBe(false);
  expect(match("[aliases:null]")).toBe(true);
  expect(match("/c.ll b/")).toBe(true);
  expect(match("/[/")).toBe(false); // a broken regex is plain text
  expect(match("match-case:star")).toBe(false);
  expect(match("match-case:Star")).toBe(true);
  expect(match("star", { matchCase: true })).toBe(false);
  expect(match("ignore-case:star", { matchCase: true })).toBe(true);
  expect(matchVaultQuery(parseVaultQuery("cafe"), { title: "Café", content: "" })).toBe(true);
});

test("half-typed queries never throw and read sensibly", () => {
  for (const query of ["", "OR", "a OR", "-", "(", ")", "(a", "\"open", "[", "[a:", "tag:", "line:(", "/", "a)b(c"]) {
    expect(() => match(query)).not.toThrow();
  }
  expect(parseVaultQuery("  ").empty).toBe(true);
  expect(match("a OR")).toBe(match("a"));
});

test("helpers: plain queries, required words, ranges, tags and the explanation", () => {
  expect(isPlainVaultQuery(parseVaultQuery("star wars"))).toBe(true);
  expect(isPlainVaultQuery(parseVaultQuery("star -wars"))).toBe(false);
  expect(requiredVaultWords(parseVaultQuery("star (wars OR trek) -jedi line:(x y)"))).toEqual(["star", "x", "y"]);
  expect(vaultQueryTextRanges(parseVaultQuery("star -fun"), "Star stars fun")).toEqual([{ start: 0, end: 4 }, { start: 5, end: 9 }]);
  expect(vaultQueryHighlightWords(parseVaultQuery("star -fun file:x"))).toEqual(["star", "x"]);
  expect(inlineVaultTags("A #work note\n```\n#code\n```\n`#inline` and #2024 and #a/b")).toEqual(["work", "a/b"]);
  expect(explainVaultQuery(parseVaultQuery("meeting (work OR meetup) -personal"))).toBe("Documents with “meeting” and (“work” or “meetup”) and not “personal”.");
});
