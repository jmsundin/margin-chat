import { describe, expect, test } from "bun:test";
import { findSentenceIn, formatClock, readAloudSentences, readAloudTimeline, sentenceAtSecond, skipTarget } from "../client/src/lib/readAloud";

describe("read aloud", () => {
  test("reads headings, paragraphs and list items, not front matter or code", () => {
    const sentences = readAloudSentences([
      { id: "a", content: "---\ntitle: Notes\ntags: x\n---\n# Sleep\n\nSleep matters. It **really** does!\n\n```js\nconst x = 1;\n```\n- One [link](https://x.y) here.\n![pic](a.png)" },
    ], "en");
    expect(sentences.map((sentence) => sentence.text)).toEqual(["Sleep", "Sleep matters.", "It really does!", "One link here."]);
    expect(sentences[0].heading).toBe(true);
    expect(sentences.map((sentence) => sentence.index)).toEqual([0, 1, 2, 3]);
  });

  test("skips by seconds land on sentences", () => {
    const sentences = Array.from({ length: 10 }, () => ({ text: "x".repeat(147) })); // 10 s each
    const { starts, total } = readAloudTimeline(sentences);
    expect(total).toBeCloseTo(100);
    expect(sentenceAtSecond(starts, 35)).toBe(3);
    // 5 s into sentence 5, back 10 s → sentence 4; back 30 s → sentence 2.
    expect(skipTarget(starts, total, 5, 5, -10)).toBe(4);
    expect(skipTarget(starts, total, 5, 5, -30)).toBe(2);
    // Just started: back goes to the previous sentence, not the same one.
    expect(skipTarget(starts, total, 5, 0.5, -1)).toBe(4);
    expect(skipTarget(starts, total, 5, 1, 30)).toBe(8);
    expect(skipTarget(starts, total, 9, 1, 30)).toBe(9);
    expect(skipTarget(starts, total, 0, 1, -30)).toBe(0);
    // At 2× speed, 10 s of listening is 20 s of text.
    expect(skipTarget(starts, total, 5, 1, 10, 2)).toBe(7);
  });

  test("finds a sentence on screen despite Markdown and spacing", () => {
    const text = "Intro. Sleep matters.It really  does! Sleep matters.";
    expect(findSentenceIn(text, "It really does!")).toEqual({ start: 21, end: 37 });
    const second = findSentenceIn(text, "Sleep matters.", 22);
    expect(second?.start).toBe(38);
    expect(findSentenceIn(text, "Not here.")).toBeNull();
  });

  test("clock", () => {
    expect(formatClock(65)).toBe("1:05");
    expect(formatClock(3725)).toBe("1:02:05");
  });
});
