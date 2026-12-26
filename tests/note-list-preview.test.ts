import { describe, expect, test } from "bun:test";
import { noteListPreview, orderNoteRows, plainNoteText } from "../client/src/lib/noteListPreview";

describe("a note read in the phone's list of notes", () => {
  test("shows as plain words, without the markdown that starts a line or marks emphasis", () => {
    expect(plainNoteText("## Why it matters\n- **Telomeres** shorten\n> a quote\n1. first")).toBe("Why it matters\nTelomeres shorten\na quote\nfirst");
  });
  test("a short note shows whole, with nothing more to show", () => {
    expect(noteListPreview("One thought.")).toEqual({ shown: "One thought.", more: false });
  });
  test("a longer note shows its first paragraph, and says there is more", () => {
    expect(noteListPreview("First paragraph.\n\nSecond paragraph.")).toEqual({ shown: "First paragraph.", more: true });
  });
  test("a long first paragraph is cut at a word", () => {
    const preview = noteListPreview("word ".repeat(200), 60);
    expect(preview.more).toBe(true);
    expect(preview.shown.endsWith("word…")).toBe(true);
    expect(preview.shown.length).toBeLessThanOrEqual(61);
  });
  test("a note with no words shows nothing", () => {
    expect(noteListPreview("")).toEqual({ shown: "", more: false });
  });
});

describe("the order of the list", () => {
  test("notes about the whole page first, then notes down the page", () => {
    const rows = [{ id: "late", top: 900 }, { id: "about", top: null }, { id: "early", top: 120 }, { id: "about-2", top: null }];
    expect(orderNoteRows(rows).map((row) => row.id)).toEqual(["about", "about-2", "early", "late"]);
  });
  test("notes on the same line keep the order they were given in", () => {
    const rows = [{ id: "b", top: 200 }, { id: "a", top: 200 }];
    expect(orderNoteRows(rows).map((row) => row.id)).toEqual(["b", "a"]);
  });
});
