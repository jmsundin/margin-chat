import { expect, test } from "bun:test";
import { readOpenPdfPages, shareOpenPdf } from "../client/src/lib/pdfDocuments";
import { loadVaultFileContext } from "../client/src/lib/vaultFileContext";
import { pdfTextForAIWithin } from "../client/src/lib/vaultFileDocuments";
import { vaultFileInstruction } from "../server/chat/fileContext.mjs";

function fakePdf(pages: string[], reads: number[]) {
  return { numPages: pages.length, fingerprints: [`doc-${pages.length}`],
    async getPage(number: number) {
      reads.push(number);
      return { async getTextContent() { return { items: [{ str: pages[number - 1] }] }; }, cleanup() {} };
    } } as never;
}

test("Ask AI reads an open PDF from the viewer's copy and never loads the file again", async () => {
  const reads: number[] = [];
  const done = shareOpenPdf("Books/Guide.pdf", fakePdf(["Intro", "Attention"], reads));
  let fileReads = 0;
  const media = { async read() { fileReads += 1; return null; }, async save() { return ""; } };
  const context = await loadVaultFileContext(media, { file: { path: "Books/Guide.pdf", kind: "pdf" } as never, page: 2 });
  expect(context.text).toBe("[Page 1]\nIntro\n\n[Page 2]\nAttention");
  expect(context.page).toBe(2);
  expect(fileReads).toBe(0);
  // A second question reuses the text already read.
  await loadVaultFileContext(media, { file: { path: "Books/Guide.pdf", kind: "pdf" } as never });
  expect(reads).toEqual([1, 2]);
  done();
  expect(readOpenPdfPages("Books/Guide.pdf")).toBeNull();
  // Closed: the file is asked for, and when it isn't on the device only its name goes.
  expect((await loadVaultFileContext(media, { file: { path: "Books/Guide.pdf", kind: "pdf" } as never })).note).toContain("isn't available");
  expect(fileReads).toBe(1);
});

test("a book too long to send keeps the pages around the one being read", () => {
  const pages = Array.from({ length: 100 }, (_, index) => `Text of page ${index + 1}. ${"x".repeat(80)}`);
  const text = pdfTextForAIWithin(pages, 1_000, 60);
  expect(text.length).toBeLessThanOrEqual(1_000);
  expect(text).toContain("[Page 60]\nText of page 60.");
  expect(text).toContain("[Page 59]");
  expect(text).toContain("[Page 61]");
  expect(text).not.toContain("[Page 1]\n");
  expect(text.indexOf("[Page 59]")).toBeLessThan(text.indexOf("[Page 60]"));
  expect(pdfTextForAIWithin(["a", "b"], 1_000)).toBe("[Page 1]\na\n\n[Page 2]\nb");
});

test("the model gets the page being read and the two pages either side before pages that only share words", () => {
  const pages = Array.from({ length: 60 }, (_, index) => `[Page ${index + 1}]\n${index === 49 ? "attention attention scaling" : ""} ${"Filler text. ".repeat(380)}`).join("\n\n");
  const result = vaultFileInstruction({ name: "Guide.pdf", kind: "pdf", text: pages, page: 13 }, { query: "Why does attention scaling matter?", mode: "fast" })!;
  // Fast mode fits about two pages of this book: the page itself and a neighbour win over the page that matches the words.
  expect(result.instruction).toContain("[Page 13]");
  expect(result.instruction).toContain("[Page 12]");
  expect(result.instruction).not.toContain("[Page 50]");
  expect(result.instruction).toContain("The user is asking from page 13.");
  const roomy = vaultFileInstruction({ name: "Guide.pdf", kind: "pdf", text: pages, page: 13 }, { query: "Why does attention scaling matter?", mode: "thorough" })!;
  for (const page of [11, 12, 13, 14, 15, 50]) expect(roomy.instruction).toContain(`[Page ${page}]`);
});
