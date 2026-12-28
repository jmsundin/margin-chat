import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import ConversationGraphView from "../client/src/components/ConversationGraphView";
import MapExploreButton from "../client/src/components/MapExploreButton";
import type { ReactNode } from "react";
import type { Conversation } from "../client/src/types";

const createdAt = "2026-12-28T00:00:00.000Z";
const note: Conversation = {
  branchAnchor: null, childIds: [], createdAt, id: "note", kind: "note", messages: [], modelId: "gpt-5", parentId: null,
  serviceId: "openai-api", title: "A note", updatedAt: createdAt,
};

/** The map as it is drawn beside a document, with the row that stays when the map's bar is hidden. */
function dockedRow(exploreActions?: ReactNode) {
  const markup = renderToStaticMarkup(
    <ConversationGraphView
      activeConversationId={note.id}
      conversations={{ [note.id]: note }}
      groups={{}}
      onActivateConversation={() => {}}
      onAssignGroup={() => {}}
      onCreateChildConversation={() => null}
      onOpenConversation={() => {}}
      onToggleGroup={() => {}}
      exploreLayout="canvas"
      onExploreLayoutChange={() => {}}
      exploreLeading={<span data-row="leading">My notes</span>}
      exploreActions={exploreActions}
      onOpenSearch={() => {}}
    />,
  );
  const start = markup.indexOf('<span class="explore-leading-docked">');
  expect(start).toBeGreaterThanOrEqual(0);
  // The row ends with search, the last of its buttons.
  const end = markup.indexOf("</button>", markup.indexOf('aria-label="Search, explore any topic, or ask AI"', start));
  expect(end).toBeGreaterThan(start);
  return markup.slice(start, end);
}

describe("Explore in the map's row beside a document", () => {
  test("the button says what it opens and matches the row's search button", () => {
    const markup = renderToStaticMarkup(<MapExploreButton onOpen={() => {}} />);
    expect(markup).toContain('aria-label="Explore a topic"');
    expect(markup).toContain('class="map-search-button map-explore-button"');
    expect(markup).toContain('type="button"');
  });

  test("sits after the Layout menu and before search", () => {
    const row = dockedRow(<MapExploreButton onOpen={() => {}} />);
    const leading = row.indexOf('data-row="leading"');
    const layout = row.indexOf("explore-layout-menu");
    const explore = row.indexOf('aria-label="Explore a topic"');
    const search = row.indexOf('aria-label="Search, explore any topic, or ask AI"');
    expect(leading).toBeGreaterThanOrEqual(0);
    expect(layout).toBeGreaterThan(leading);
    expect(explore).toBeGreaterThan(layout);
    expect(search).toBeGreaterThan(explore);
  });

  test("the row is unchanged when nothing is passed (More map tools off)", () => {
    const row = dockedRow();
    expect(row).not.toContain('aria-label="Explore a topic"');
    expect(row).toContain("explore-layout-menu");
  });
});
