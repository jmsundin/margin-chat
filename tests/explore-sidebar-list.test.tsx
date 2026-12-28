import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import ExploreSidebar, { StoredExploreSidebar } from "../client/src/components/ExploreSidebar";
import { addExplored, emptyExploration, topicItem, type ExploredBatch, type MapExploration } from "../client/src/lib/mapExploration";
import { addRoot } from "../client/src/lib/topicExplorer";
import type { PublicTopic } from "../client/src/lib/publicKnowledge";

const topic = (id: string, label: string): PublicTopic => ({ id, aliases: [], label, description: `${label} description`, wikidataUrl: `https://www.wikidata.org/wiki/${id}`,
  wikipediaUrl: `https://en.wikipedia.org/wiki/${label.replace(/ /g, "_")}`, retrievedAt: "2026-12-28T10:00:00.000Z" });
const batchAt = (id: string, createdAt: string): ExploredBatch => ({ id, title: id, createdAt });
const under = (state: MapExploration, parent: string, batch: ExploredBatch, exploredAt: string, ...topics: PublicTopic[]) =>
  addExplored(state, batch, topics.map((item) => topicItem(item, { parent: { kind: "item", id: parent }, batchId: batch.id, exploredAt }, { via: "Wikipedia" })));

/** The map in the screenshot: Requirements analysis with topics around it, and one topic explored alone. */
function explored() {
  const first = batchAt("explore-1", "2026-12-28T10:00:00.000Z"), second = batchAt("explore-2", "2026-12-28T11:00:00.000Z");
  let state = addRoot(emptyExploration(), topic("Q1", "Requirements analysis"), first);
  state = under(state, "topic:Q1", first, "2026-12-28T10:01:00.000Z", topic("Q2", "Non-functional requirement"), topic("Q3", "Business requirements"), topic("Q4", "Use case"));
  state = under(state, "topic:Q2", first, "2026-12-28T10:02:00.000Z", topic("Q5", "Quality attribute"));
  return addRoot(state, topic("Q6", "Protein folding"), second);
}
const nothing = () => {};

describe("the Explore tab's list of topics", () => {
  test("names every topic on the Explore map and says where each tree is kept", () => {
    const markup = renderToStaticMarkup(<ExploreSidebar state={explored()} selectedId="topic:Q3" savedRoots={{ "topic:Q1": { id: "walk-1" } }} onPickTopic={nothing} onOpenWalk={nothing} />);
    expect(markup).toContain('aria-label="Explored topics"');
    for (const label of ["Requirements analysis", "Non-functional requirement", "Business requirements", "Use case", "Quality attribute", "Protein folding"]) expect(markup).toContain(label);
    expect(markup).toContain("6 topics on this map. Kept outside your vault.");
    expect(markup).toContain("5 topics · saved to your walks");
    expect(markup).toContain("1 topic · on this device only");
    // The topic chosen on the map is marked, and only that one.
    expect(markup.split('aria-current="true"')).toHaveLength(2);
    expect(markup).toMatch(/aria-current="true"[^>]*>\s*<span>Business requirements<\/span>/u);
    // A short list has no search field, and signed out there are no saved walks to list.
    expect(markup).not.toContain("Find an explored topic");
    expect(markup).not.toContain("Saved walks");
  });

  test("an empty map says so, and a signed-in account gets its saved walks", () => {
    const markup = renderToStaticMarkup(<ExploreSidebar state={emptyExploration()} savedRoots={{}} userId="user-1" onPickTopic={nothing} onOpenWalk={nothing} />);
    expect(markup).toContain("Nothing is on the Explore map yet.");
    expect(markup).toContain("Saved walks");
    expect(markup).toContain("Loading your walks…");
  });

  test("a map of eight or more topics gets a search field", () => {
    const batch = batchAt("explore-3", "2026-12-28T12:00:00.000Z");
    const state = under(explored(), "topic:Q6", batch, "2026-12-28T12:01:00.000Z", topic("Q7", "Chaperone"), topic("Q8", "Prion"));
    const markup = renderToStaticMarkup(<ExploreSidebar state={state} savedRoots={{}} onPickTopic={nothing} onOpenWalk={nothing} />);
    expect(markup).toContain('aria-label="Find an explored topic"');
  });

  test("while Explore is closed the list is one folded row until it is opened", () => {
    const folded = renderToStaticMarkup(<ExploreSidebar folded state={explored()} savedRoots={{}} onPickTopic={nothing} onOpenWalk={nothing} />);
    expect(folded).toContain('aria-expanded="false"');
    expect(folded).toContain("<strong>Explored topics</strong><small>6</small>");
    expect(folded).not.toContain("Requirements analysis");
    // Nothing is read from the device until the row can be seen, so the first draw names no topic and no count.
    const stored = renderToStaticMarkup(<StoredExploreSidebar workspaceKey="vault-1" onPickTopic={nothing} onOpenWalk={nothing} />);
    expect(stored).toContain("<strong>Explored topics</strong>");
    expect(stored).not.toContain("<small>");
  });

  test("a topic with topics under it folds, and the starting topic can fold every branch at once", () => {
    const markup = renderToStaticMarkup(<ExploreSidebar state={explored()} savedRoots={{}} onPickTopic={nothing} onOpenWalk={nothing} />);
    expect(markup).toContain('aria-label="Fold the topics under Non-functional requirement"');
    // Topics with nothing under them get no fold button.
    expect(markup).not.toContain("topics under Business requirements");
    expect(markup).toContain('aria-label="Fold every branch under Requirements analysis"');
    // A starting topic whose topics have nothing under them has no branches to fold.
    expect(markup).not.toContain("every branch under Protein folding");
  });
});
