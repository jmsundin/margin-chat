import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import SheetBar from "../client/src/components/SheetBar";

const noop = () => {};
const workspace = readFileSync(new URL("../client/src/WorkspaceApp.tsx", import.meta.url), "utf8");
const margin = readFileSync(new URL("../client/src/components/DocumentMargin.tsx", import.meta.url), "utf8");
const bar = readFileSync(new URL("../client/src/components/SheetBar.css", import.meta.url), "utf8");
const navigator = readFileSync(new URL("../client/src/components/DocumentNavigator.css", import.meta.url), "utf8");

describe("the bar along the top of a phone sheet", () => {
  test("minimize is on the left, the grip in the middle, maximize on the right", () => {
    const markup = renderToStaticMarkup(<SheetBar full={false} minimizeLabel="Minimize the note" maximizeLabel="Maximize the note" maximizeTitle="Maximize"
      handleLabel="Make the note full screen (or drag to resize)" onMinimize={noop} onMaximize={noop} />);
    expect(markup.startsWith('<div class="note-sheet-top">')).toBe(true);
    const minimize = markup.indexOf('class="note-sheet-size is-min-button" aria-label="Minimize the note" title="Minimize"');
    const grip = markup.indexOf('class="note-sheet-handle" aria-expanded="false" aria-label="Make the note full screen (or drag to resize)"');
    const maximize = markup.indexOf('class="note-sheet-size is-max-button" aria-label="Maximize the note" title="Maximize"');
    expect(minimize).toBeGreaterThan(0);
    expect(grip).toBeGreaterThan(minimize);
    expect(maximize).toBeGreaterThan(grip);
    expect(markup.match(/<button type="button"/g)?.length).toBe(3);
  });

  test("a sheet that fills the screen offers Restore where Maximize was", () => {
    const markup = renderToStaticMarkup(<SheetBar full minimizeLabel="Minimize the note" maximizeLabel="Restore the note" maximizeTitle="Restore"
      handleLabel="Show the page above the note (or drag to resize)" onMinimize={noop} onMaximize={noop} />);
    expect(markup).toContain('aria-label="Restore the note" title="Restore"');
    expect(markup).toContain('aria-expanded="true"');
  });

  test("put away, the left button brings the sheet back", () => {
    const markup = renderToStaticMarkup(<SheetBar className="document-sheet-bar is-put-away" full={false} minimized minimizeLabel="Minimize the document, show only the map"
      restoreLabel="Show the document" maximizeLabel="Maximize the document" maximizeTitle="Maximize" handleLabel="Show the document (or drag up)" onMinimize={noop} onMaximize={noop} />);
    expect(markup.startsWith('<div class="note-sheet-top document-sheet-bar is-put-away">')).toBe(true);
    expect(markup).toContain('class="note-sheet-size is-min-button" aria-label="Show the document" title="Show"');
    expect(markup).not.toContain("Minimize the document");
    expect(markup).toContain('aria-label="Maximize the document"');
  });

  test("a note's sheet and the document's sheet under the map use the same bar", () => {
    expect(margin).toContain("<SheetBar full={sheetFull}");
    expect(workspace).toContain("<SheetBar className={`document-sheet-bar");
    // The whole bar takes the touch, so a pull on it never scrolls or drags the page behind.
    expect(bar).toMatch(/\.note-sheet-top \{[^}]*touch-action: none;/);
    expect(navigator).toContain("html.has-phone-sheet, html.has-phone-sheet body { overscroll-behavior: none; }");
  });
});
