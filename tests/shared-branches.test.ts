import { describe, expect, test } from "bun:test";
import { countSharedBranches, sharedChildren, sharedLookup, topicFromSharedNode } from "../client/src/lib/sharedBranches";
import { addExplored, emptyExploration, type ExploredBatch } from "../client/src/lib/mapExploration";
import { addRoot, aiTopicId } from "../client/src/lib/topicExplorer";
import type { PublicGraphEdgeNode, PublicGraphNode, PublicGraphTopic } from "../client/src/lib/publicGraphApi";

const at = "2026-12-29T00:00:00.000Z";
const batch: ExploredBatch = { id: "b", title: "Longevity", createdAt: at };
const node = (label: string, wikidataId: string | null): PublicGraphNode => ({ id: `id-${label}`, wikidataId, label, description: "", source: wikidataId ? "wikipedia" : "ai", createdAt: at });
const child = (label: string, wikidataId: string | null, via: PublicGraphEdgeNode["via"], relation = ""): PublicGraphEdgeNode => ({ ...node(label, wikidataId), via, relation });
const shared: PublicGraphTopic = { node: node("Longevity", "Q1"), parents: [], expanded: ["wikipedia", "ai"], children: [
  child("Rapamycin", "Q2", "wikipedia"), child("Autophagy", "Q3", "wikipedia"), child("Rapamycin", "Q2", "ai", "drug"), child("Open questions", null, "ai", "part of"),
] };

describe("branches other people shared, in Explore", () => {
  const start = addRoot(emptyExploration(), topicFromSharedNode(shared.node, at), batch);

  test("go under the topic once each, marked as shared, and leave out what the map has", () => {
    expect(countSharedBranches(start, shared)).toBe(3);
    const items = sharedChildren(start, "topic:Q1", shared, batch, at);
    expect(items.map((item) => [item.id, item.via])).toEqual([
      ["topic:Q2", "Wikipedia · shared"], ["topic:Q3", "Wikipedia · shared"], [`topic:${aiTopicId("Open questions")}`, "AI · part of · shared"],
    ]);
    expect(items.every((item) => item.parent?.kind === "item" && item.parent.id === "topic:Q1")).toBe(true);
    const next = addExplored(start, batch, items);
    expect(countSharedBranches(next, shared)).toBe(0);
    expect(sharedChildren(next, "topic:Q1", shared, batch, at)).toEqual([]);
  });

  test("are asked about by Wikidata ID, and by name only for a topic that came from others", () => {
    expect(sharedLookup(start.items["topic:Q1"])).toEqual({ wikidataId: "Q1" });
    const fromOthers = sharedChildren(start, "topic:Q1", shared, batch, at)[2];
    expect(sharedLookup(fromOthers)).toEqual({ label: "Open questions" });
    // A topic the person's own AI answer named stays between them and their map.
    expect(sharedLookup({ ...fromOthers, via: "AI · part of" })).toBeNull();
    expect(sharedLookup(undefined)).toBeNull();
  });
});
