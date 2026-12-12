import { afterAll, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";

// The Markdown renderer sanitizes with DOMPurify, which needs a window when it loads (see code-cells.test.ts).
const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: new Window({ url: "http://fixture.test" }) });
afterAll(() => {
  if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
  else delete (globalThis as { window?: unknown }).window;
});
const { default: DOMPurify } = await import("dompurify");
if (typeof DOMPurify.sanitize !== "function") Object.assign(DOMPurify, DOMPurify(globalThis.window as never));
const { renderMarkdownToHtml, renderObsidianMarkdownToHtml } = await import("../client/src/lib/markdown");
const { getRichDocumentFallbackReason } = await import("../client/src/lib/richDocumentMarkdown");
const { liveBlockInfo, splitSpan } = await import("../client/src/lib/liveDocument");
const { splitDocumentMarkdown } = await import("../client/src/lib/editableDocument");

const DRAWING = '<svg viewBox="0 0 10 10" onload="alert(1)">\n  <title>Lessons map</title>\n  <style>body { display: none }</style>\n\n  <script>alert(2)</script>\n  <rect width="10" height="10"/>\n</svg>';

describe("SVG drawn into a document", () => {
  test("shows as a picture of itself, never as live markup", () => {
    for (const render of [renderObsidianMarkdownToHtml, renderMarkdownToHtml]) {
      const html = render(`Intro\n\n${DRAWING}\n\nAfter`);
      expect(html).toContain('<p class="markdown-svg-picture markdown-svg-picture-fill"><img src="data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22');
      expect(html).toContain('alt="Lessons map"');
      // Its scripts and styles stay inside the image, where they never run or reach the page.
      expect(html).not.toContain("<svg");
      expect(html).not.toContain("<style");
      expect(html).not.toContain("&lt;svg");
      expect(html).toContain("<p>After</p>");
      const src = /src="([^"]+)"/u.exec(html)![1];
      expect(decodeURIComponent(src.slice(src.indexOf(",") + 1))).toContain("<rect width=\"10\" height=\"10\"/>\n</svg>");
    }
  });

  test("keeps its own width when it has one", () => {
    expect(renderObsidianMarkdownToHtml('<svg width="120" height="40"><rect/></svg>')).toContain('<p class="markdown-svg-picture"><img');
  });

  test("SVG in code stays code, and an unclosed tag stays text", () => {
    expect(renderObsidianMarkdownToHtml("```html\n<svg><rect/></svg>\n```")).toContain("message-code-block");
    expect(renderObsidianMarkdownToHtml("```html\n<svg><rect/></svg>\n```")).not.toContain("<img");
    expect(renderObsidianMarkdownToHtml("<svg><rect/>")).not.toContain("<img");
  });

  test("the editors keep it as one picture, blank lines and all", () => {
    expect(getRichDocumentFallbackReason(DRAWING)).toBe("SVG picture");
    const content = `Intro.\n\n${DRAWING}\n\nAfter.`;
    const { kind, parts } = liveBlockInfo(content);
    expect(kind).toBe("text");
    expect(parts.map((part: { from: number; to: number }) => content.slice(part.from, part.to))).toEqual([DRAWING]);
    // Splitting the text into blocks never cuts the drawing at its blank line.
    expect(splitDocumentMarkdown(content).map((part: string) => part.trim())).toEqual(["Intro.", DRAWING, "After."]);
    expect(splitSpan(content).map((span: { from: number; to: number }) => content.slice(span.from, span.to))).toEqual(["Intro.", DRAWING, "After."]);
  });
});
