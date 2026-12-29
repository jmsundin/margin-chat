import { afterAll, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { emptyExploration, type ExploredBatch } from "../client/src/lib/mapExploration";
import { addRoot, explorerStorageKey } from "../client/src/lib/topicExplorer";
import type { PublicTopic } from "../client/src/lib/publicKnowledge";

// Explore keeps its map on the device, so the test gives it a device to read from.
const store = new Map<string, string>();
const globals = globalThis as { window?: unknown };
const previousWindow = globals.window;
afterAll(() => { globals.window = previousWindow; });
globals.window = { localStorage: {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => { store.set(key, value); },
  removeItem: (key: string) => { store.delete(key); },
} };
const { default: TopicExplorer } = await import("../client/src/components/TopicExplorer");

const topic: PublicTopic = { id: "Q1", aliases: [], label: "Systems design", description: "Designing systems", wikidataUrl: "https://www.wikidata.org/wiki/Q1",
  wikipediaUrl: "https://en.wikipedia.org/wiki/Systems_design", retrievedAt: "2026-12-28T10:00:00.000Z" };
const batch: ExploredBatch = { id: "explore-1", title: "Systems design", createdAt: "2026-12-28T10:00:00.000Z" };
store.set(explorerStorageKey("with-topics"), JSON.stringify(addRoot(emptyExploration(), topic, batch)));

function bar(workspaceKey: string, options: { tabs?: boolean; signedIn?: boolean } = {}) {
  const markup = renderToStaticMarkup(<TopicExplorer workspaceKey={workspaceKey} savedTopics={{}} mapTitles={[]}
    onKeep={() => ({})} onOpenDocument={() => {}} onClose={() => {}}
    account={options.signedIn ? { userId: "u1", canAsk: false } as never : undefined}
    leading={options.tabs === false ? undefined : <span data-tabs="map">My notes | Explore | Public</span>} />);
  const start = markup.indexOf("<header");
  return markup.slice(start, markup.indexOf("</header>", start));
}

describe("Explore's bar", () => {
  test("as one of the map's tabs it starts with the tabs and has no button back to the map", () => {
    const markup = bar("with-topics", { signedIn: true });
    expect(markup).toContain('class="topic-explorer-bar has-tabs"');
    expect(markup.indexOf('data-tabs="map"')).toBeLessThan(markup.indexOf("topic-explorer-search-open"));
    expect(markup).not.toContain("Back to my map");
    expect(markup).not.toContain("Start over");
  });

  test("search is a button a phone can open wide, and the field has a Cancel for it", () => {
    const markup = bar("with-topics");
    expect(markup).toContain('class="topic-explorer-search-open"');
    expect(markup).toContain('class="topic-explorer-search is-compact can-expand"');
    expect(markup).toContain('class="topic-explorer-search-cancel">Cancel</button>');
    expect(markup).toContain('placeholder="Explore another topic…"');
  });

  test("More holds every tool by name: Layout, Saved walks and Clear this map", () => {
    const markup = bar("with-topics", { signedIn: true });
    const more = markup.indexOf('class="topic-explorer-more"');
    expect(more).toBeGreaterThan(markup.indexOf("topic-explorer-search-open"));
    // Beside the map only Layout sits in the bar; the rest is in More's own list.
    const list = markup.indexOf('class="topic-explorer-tools-menu"');
    expect(markup.indexOf("Layout</span>", more)).toBeLessThan(list);
    expect(markup.indexOf("<span>Saved walks</span>", more)).toBeGreaterThan(list);
    const order = ["Layout</span>", "<span>Saved walks</span>", "<span>Clear this map</span>"].map((words) => markup.indexOf(words, more));
    for (const at of order) expect(at).toBeGreaterThan(more);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(markup).toContain('aria-label="Arrange topics as"');
  });

  test("signed out there are no saved walks to list", () => {
    expect(bar("with-topics")).not.toContain("Saved walks");
  });

  test("an empty map has nothing to search from, arrange or clear, and keeps its other tools", () => {
    const markup = bar("nothing-yet", { signedIn: true });
    expect(markup).toContain('data-tabs="map"');
    expect(markup).not.toContain("topic-explorer-search-open");
    expect(markup).not.toContain("Clear this map");
    expect(markup).not.toContain("Arrange topics as");
    expect(markup).toContain('class="topic-explorer-tools"');
    expect(markup).toContain("<span>Saved walks</span>");
  });

  test("notes open in the app's split beside the map, so Explore has no picker or pane of its own", () => {
    expect(bar("with-topics", { signedIn: true })).not.toContain("Open a note beside");
  });

  test("without the tabs it keeps the button back to the map", () => {
    const markup = bar("with-topics", { tabs: false });
    expect(markup).toContain('class="topic-explorer-bar"');
    expect(markup).toContain('aria-label="Back to my map"');
  });
});
