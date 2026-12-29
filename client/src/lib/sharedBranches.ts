import { topicItem, topicItemId, type ExploredBatch, type ExploredItem, type MapExploration } from "./mapExploration";
import type { PublicGraphEdgeNode, PublicGraphNode, PublicGraphTopic } from "./publicGraphApi";
import type { PublicTopic } from "./publicKnowledge";
import { aiTopicId, hasWikipediaArticle } from "./topicExplorer";
import { wikipediaArticleUrl } from "./wikipedia";

/**
 * Branches other people shared, on the private Explore map. Explore only looks them up; a topic reaches
 * the shared graph when the person shares it themselves (Share branches, or a shared roadmap).
 */

/** A shared topic as one of Explore's own. */
export function topicFromSharedNode(node: PublicGraphNode, retrievedAt = new Date().toISOString()): PublicTopic {
  return { id: node.wikidataId ?? aiTopicId(node.label), aliases: [], label: node.label, description: node.description,
    wikidataUrl: node.wikidataId ? `https://www.wikidata.org/wiki/${node.wikidataId}` : "",
    ...(node.source === "wikipedia" ? { wikipediaUrl: wikipediaArticleUrl(node.label) } : {}), retrievedAt };
}

const SHARED = " · shared";
const sourceNames = { wikipedia: "Wikipedia", wikidata: "Wikidata", ai: "AI" } as const;
const sharedVia = (child: PublicGraphEdgeNode) => `${sourceNames[child.via]}${child.relation ? ` · ${child.relation}` : ""}${SHARED}`;

/**
 * How to ask for what others shared about a topic on the map, or null when nobody can have shared it.
 * A topic only AI named is asked about by name, and only when it came from the shared graph, so the
 * names in someone's private AI answers are not sent anywhere.
 */
export function sharedLookup(item: ExploredItem | undefined): { wikidataId: string } | { label: string } | null {
  if (item?.source.kind !== "topic") return null;
  if (hasWikipediaArticle(item.source.topic)) return { wikidataId: item.source.topic.id };
  return item.via.endsWith(SHARED) ? { label: item.label } : null;
}

/** The shared branches of a topic that are not on the map yet, each once, as children of `parentId`. */
export function sharedChildren(state: MapExploration, parentId: string, shared: PublicGraphTopic, batch: ExploredBatch, exploredAt: string): ExploredItem[] {
  const taken = new Set(Object.keys(state.items));
  return shared.children.flatMap((child) => {
    const topic = topicFromSharedNode(child, exploredAt);
    const id = topicItemId(topic);
    if (taken.has(id)) return [];
    taken.add(id);
    return [topicItem(topic, { parent: { kind: "item", id: parentId }, batchId: batch.id, exploredAt },
      { via: sharedVia(child), connection: { kind: "related", label: child.relation || "shared branch" } })];
  });
}

/** How many branches others shared that this map does not have. */
export function countSharedBranches(state: MapExploration, shared: PublicGraphTopic): number {
  return new Set(shared.children.map((child) => topicItemId(topicFromSharedNode(child))).filter((id) => !state.items[id])).size;
}
