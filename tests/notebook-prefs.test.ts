import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { DEFAULT_NOTEBOOK_PREFS, THINKS_SETTING, parseNotebookPrefs, readNotebookPrefs, saveNotebookPrefs } from "../client/src/lib/notebookPrefs";
import { SYNCED_SETTINGS } from "../client/src/lib/interfaceSettings";

describe("notebook prefs", () => {
  test("defaults to the AI answering only when asked, notes as bubbles", () => {
    expect(parseNotebookPrefs(null)).toEqual(DEFAULT_NOTEBOOK_PREFS);
    expect(DEFAULT_NOTEBOOK_PREFS).toEqual({ aiBehaviour: "asks", marginCards: "stay", marginMode: "bubbles", phoneNotesFrom: "bottom", proactive: false, stance: "supportive" });
  });

  test("reads saved choices", () => {
    expect(parseNotebookPrefs(JSON.stringify({ aiBehaviour: "asks", marginCards: "one", marginMode: "full", phoneNotesFrom: "side", proactive: true, stance: "antagonistic" }), "on")).toEqual({ aiBehaviour: "thinks", marginCards: "one", marginMode: "full", phoneNotesFrom: "side", proactive: true, stance: "antagonistic" });
  });

  test("Thinks with you is on only where the person turned it on", () => {
    // Settings saved before it had its own name carry "thinks" whether or not anyone chose it, so it isn't read.
    expect(parseNotebookPrefs(JSON.stringify({ aiBehaviour: "thinks", stance: "neutral" })).aiBehaviour).toBe("asks");
    expect(parseNotebookPrefs(JSON.stringify({ aiBehaviour: "thinks" }), "off").aiBehaviour).toBe("asks");
    expect(parseNotebookPrefs(JSON.stringify({ aiBehaviour: "asks" }), "on").aiBehaviour).toBe("thinks");
    expect(parseNotebookPrefs(null, "on").aiBehaviour).toBe("thinks");
    expect(parseNotebookPrefs(null, "true").aiBehaviour).toBe("asks");
  });

  test("settings saved before bubbles start from the narrow margin", () => {
    expect(parseNotebookPrefs(JSON.stringify({ marginMode: "right" })).marginMode).toBe("bubbles");
    expect(parseNotebookPrefs(JSON.stringify({ marginMode: "marks" })).marginMode).toBe("bubbles");
  });

  test("ignores broken or unknown values", () => {
    expect(parseNotebookPrefs("{not json")).toEqual(DEFAULT_NOTEBOOK_PREFS);
    expect(parseNotebookPrefs("null")).toEqual(DEFAULT_NOTEBOOK_PREFS);
    expect(parseNotebookPrefs(JSON.stringify({ aiBehaviour: "loud", marginMode: "left", phoneNotesFrom: "top", proactive: "yes", stance: "rude" }))).toEqual(DEFAULT_NOTEBOOK_PREFS);
  });
});

describe("remembering Thinks with you", () => {
  const globals = globalThis as Record<string, unknown>;
  let previous: unknown;
  let store: Map<string, string>;
  beforeEach(() => {
    previous = globals.localStorage;
    store = new Map();
    globals.localStorage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } };
  });
  afterEach(() => { globals.localStorage = previous; });

  test("starts off, and changing another setting doesn't count as choosing", () => {
    expect(readNotebookPrefs().aiBehaviour).toBe("asks");
    saveNotebookPrefs({ stance: "neutral" });
    expect(store.has(THINKS_SETTING)).toBe(false);
    expect(readNotebookPrefs()).toMatchObject({ aiBehaviour: "asks", stance: "neutral" });
  });

  test("an account that had it on only by the old default opens with it off", () => {
    store.set("margin-chat:notebook", JSON.stringify({ aiBehaviour: "thinks", marginMode: "full" }));
    expect(readNotebookPrefs()).toMatchObject({ aiBehaviour: "asks", marginMode: "full" });
  });

  test("keeps what the person chooses, on or off, through other changes", () => {
    saveNotebookPrefs({ aiBehaviour: "thinks" });
    expect(store.get(THINKS_SETTING)).toBe("on");
    expect(readNotebookPrefs().aiBehaviour).toBe("thinks");
    saveNotebookPrefs({ marginMode: "full" });
    expect(store.get(THINKS_SETTING)).toBe("on");
    expect(readNotebookPrefs()).toMatchObject({ aiBehaviour: "thinks", marginMode: "full" });
    // A window that hasn't updated yet reads the choice from the settings saved together.
    expect(JSON.parse(store.get("margin-chat:notebook")!).aiBehaviour).toBe("thinks");
    saveNotebookPrefs({ aiBehaviour: "asks" });
    expect(store.get(THINKS_SETTING)).toBe("off");
    expect(readNotebookPrefs().aiBehaviour).toBe("asks");
  });

  test("the choice arriving from the account or another tab shows at once", () => {
    expect(readNotebookPrefs().aiBehaviour).toBe("asks");
    store.set(THINKS_SETTING, "on");
    expect(readNotebookPrefs().aiBehaviour).toBe("thinks");
  });

  test("the choice is kept on the account, so every device opens the same way", () => {
    expect(SYNCED_SETTINGS).toContain(THINKS_SETTING);
  });
});
