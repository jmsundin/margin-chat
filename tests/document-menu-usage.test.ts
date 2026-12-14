import { describe, expect, test } from "bun:test";
import { DEFAULT_SHORTCUTS, parseMenuUsage, recordUse, settleRow } from "../client/src/lib/documentMenuUsage";
import { isThinksShortcut } from "../client/src/lib/notebookPrefs";

const DAY = 24 * 60 * 60 * 1000;

describe("the ⋯ menu's learned shortcut row", () => {
  test("starts with Read aloud, Map, History and Full screen", () => {
    expect(parseMenuUsage(null).row).toEqual([...DEFAULT_SHORTCUTS]);
    expect(parseMenuUsage("not json").row).toEqual([...DEFAULT_SHORTCUTS]);
  });

  test("a well-used action replaces the weakest shortcut in its slot, and the others keep their places", () => {
    let usage = parseMenuUsage(null);
    const start = 1_000 * DAY;
    for (let i = 0; i < 5; i += 1) usage = recordUse(usage, "rename", start + i);
    for (let i = 0; i < 3; i += 1) usage = recordUse(usage, "readAloud", start + i);
    usage = recordUse(usage, "map", start);
    usage = recordUse(usage, "fullScreen", start);
    const settled = settleRow(usage, start + 10);
    expect(settled.row).toEqual(["readAloud", "map", "rename", "fullScreen"]);
  });

  test("changes at most once a day, and never for a near tie", () => {
    let usage = parseMenuUsage(null);
    const start = 2_000 * DAY;
    usage = settleRow(usage, start);
    for (let i = 0; i < 9; i += 1) usage = recordUse(usage, "pin", start + i);
    expect(settleRow(usage, start + DAY / 2).row).toEqual([...DEFAULT_SHORTCUTS]);
    expect(settleRow(usage, start + DAY + 1).row).toContain("pin");
    // A newcomer only a little ahead of the weakest shortcut doesn't take its place.
    let close = settleRow(parseMenuUsage(null), start);
    for (const action of ["readAloud", "map", "history", "fullScreen"] as const) for (let i = 0; i < 4; i += 1) close = recordUse(close, action, start);
    for (let i = 0; i < 4; i += 1) close = recordUse(close, "rename", start);
    expect(settleRow(close, start + DAY + 1).row).toEqual([...DEFAULT_SHORTCUTS]);
  });

  test("older clicks count for less", () => {
    let usage = parseMenuUsage(null);
    const start = 3_000 * DAY;
    for (let i = 0; i < 4; i += 1) usage = recordUse(usage, "close", start);
    usage = recordUse(usage, "map", start + 28 * DAY);
    expect(usage.scores.close!).toBeCloseTo(1, 1);
  });
});

test("⌥⌘T / Ctrl+Alt+T turns Thinks with you on or off, read from the key's position", () => {
  const base = { code: "KeyT", metaKey: true, ctrlKey: false, altKey: true, shiftKey: false, isComposing: false };
  expect(isThinksShortcut(base)).toBe(true);
  expect(isThinksShortcut({ ...base, metaKey: false, ctrlKey: true })).toBe(true);
  expect(isThinksShortcut({ ...base, altKey: false })).toBe(false);
  expect(isThinksShortcut({ ...base, shiftKey: true })).toBe(false);
  expect(isThinksShortcut({ ...base, code: "KeyY" })).toBe(false);
});
