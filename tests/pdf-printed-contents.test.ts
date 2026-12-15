import { describe, expect, test } from "bun:test";
import { findPrintedContents, locatePrintedContents, parsePrintedContents } from "../client/src/lib/pdfPrintedContents";
import { pdfOutlineRoadmapProposal } from "../client/src/lib/pdfRoadmap";

const contents = `CONTENTS
Preface ix
Preface to the First Edition xi
Introduction 1
Chapter 1. A Tutorial Introduction 5
1.1 Getting Started 5
1.2 Variables and Arithmetic
Expressions 8
1.3 The For Statement . . . . . . . 13
Chapter 2. Types, Operators, and Expressions 35
2.1 Variable Names ........ 35
2.2 Data Types and Sizes 36
Index 263`;

// A scan: 14 pages of front matter before printed page 1, so printed page N is PDF page N + 14.
function book() {
  const pages = Array.from({ length: 290 }, (_, index) => `page text ${index + 1}`);
  pages[0] = "THE C PROGRAMMING LANGUAGE";
  pages[4] = contents;
  const put = (printed: number, text: string) => { pages[printed + 14 - 1] += `\n${text}`; };
  pages[8] = "Preface\nThe computing world has";
  pages[10] = "Preface to the First Edition\nC is a general";
  put(1, "INTRODUCTION\nC is a general-purpose");
  put(5, "CHAPTER 1: A Tutorial Introduction\n1.1 Getting Started");
  put(8, "1.2 Variables and Arithmetic Expressions");
  put(14, "1.3 The For Statement"); // a page later than printed
  put(35, "CHAPTER 2: Types, Operators, and Expressions\n2.1 Variable Names");
  put(36, "2.2 Data Types and Sizes");
  put(263, "INDEX");
  return pages;
}

describe("printed table of contents", () => {
  test("reads lines with dots, spaced dots or a bare number, joins wrapped titles and nests by numbering", () => {
    const entries = parsePrintedContents(contents);
    expect(entries.map((entry) => [entry.title, entry.printed, entry.level])).toEqual([
      ["Preface", "ix", 1], ["Preface to the First Edition", "xi", 1], ["Introduction", "1", 1],
      ["Chapter 1. A Tutorial Introduction", "5", 1], ["1.1 Getting Started", "5", 2],
      ["1.2 Variables and Arithmetic Expressions", "8", 2], ["1.3 The For Statement", "13", 2],
      ["Chapter 2. Types, Operators, and Expressions", "35", 1], ["2.1 Variable Names", "35", 2],
      ["2.2 Data Types and Sizes", "36", 2], ["Index", "263", 1],
    ]);
  });

  test("nests by indent when lines are indented, as AI writes them", () => {
    const entries = parsePrintedContents("Part One .... 1\n  Cells .... 3\n    Membranes .... 4\n  Aging .... 9\nPart Two .... 20");
    expect(entries.map((entry) => entry.level)).toEqual([1, 2, 3, 2, 1]);
  });

  test("finds the contents page among the first pages and puts each heading on its real PDF page", () => {
    const pages = book();
    const found = findPrintedContents(pages)!;
    expect(found.pages).toEqual([5]);
    const outline = locatePrintedContents(found.entries, pages, { contentsPages: found.pages })!;
    expect(outline.map((entry) => [entry.title, entry.page])).toEqual([
      ["Preface", 9], ["Preface to the First Edition", 11], ["Introduction", 15],
      ["Chapter 1. A Tutorial Introduction", 19], ["Chapter 2. Types, Operators, and Expressions", 49], ["Index", 277],
    ]);
    expect(outline[3].items.map((entry) => [entry.title, entry.page])).toEqual([
      ["1.1 Getting Started", 19], ["1.2 Variables and Arithmetic Expressions", 22], ["1.3 The For Statement", 28],
    ]);
    // The roadmap made from it links every step to its page.
    const proposal = pdfOutlineRoadmapProposal(outline, { roadmapId: "r", roadmapTitle: "C roadmap", pdfTitle: "C.pdf", pageCount: pages.length })!;
    expect(proposal.stages.map((stage) => stage.title)).toContain("Chapter 1. A Tutorial Introduction");
    expect(proposal.stages.find((stage) => stage.title.startsWith("Chapter 1"))!.steps[1].notes).toBe("Read [[C.pdf#page=22|pages 22–27]] of C.pdf.");
  });

  test("uses the PDF's own page labels when it has them", () => {
    const pages = book();
    const labels = pages.map((_, index) => index < 14 ? "" : String(index - 13));
    const found = findPrintedContents(pages)!;
    const outline = locatePrintedContents(found.entries.filter((entry) => /^\d/u.test(entry.printed)), pages, { labels, contentsPages: found.pages })!;
    expect(outline[0]).toMatchObject({ title: "Introduction", page: 15 });
  });

  test("gives up when the headings aren't in the text, as with a scan without a text layer", () => {
    const pages = book().map((text, index) => index === 4 ? text : "");
    const found = findPrintedContents(pages)!;
    expect(locatePrintedContents(found.entries, pages, { contentsPages: found.pages })).toBeNull();
    expect(findPrintedContents(["", "nothing here", "Just prose 12 words"])).toBeNull();
  });
});

test("a page of prose with numbers in it isn't taken for contents", () => {
  const prose = "The language was designed in 1972\nand first described in 1978\nIt was standardized in 1989\nand again in 1999\nwhich is the version of 2011\nthat most compilers of 2018\nhave followed since 2023\nsome more prose here\nand more prose\nand still more\nwithout any numbers\nat the end\nof its lines\nfor a while";
  expect(findPrintedContents([prose, "x", "y"])).toBeNull();
});
