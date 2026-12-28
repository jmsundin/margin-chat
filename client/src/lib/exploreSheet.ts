import type { ExploredItem } from "./mapExploration";
import { wikipediaTitle } from "./wikipedia";

/** What the document's sheet under the map shows for a topic picked in Explore on a phone. */
export type ExploreSheetTarget = { kind: "document"; id: string } | { kind: "article"; title: string };

/**
 * A topic picked in Explore is a Wikipedia topic, not a document. So the sheet shows the note the topic already
 * became when it is in the vault, and otherwise its Wikipedia article to read. Nothing is made or saved for it.
 * Anything that is not a topic (a mapped page, an AI answer) leaves the sheet as it is.
 */
export function exploreSheetTarget(item: ExploredItem | undefined, savedTopics: Record<string, string>): ExploreSheetTarget | null {
  if (item?.source.kind !== "topic") return null;
  const saved = savedTopics[item.source.topic.id];
  if (saved) return { kind: "document", id: saved };
  return { kind: "article", title: (wikipediaTitle(item.source.topic.wikipediaUrl) ?? item.label).replace(/_/g, " ") };
}
