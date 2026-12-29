import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import ConversationGraphView from "../client/src/components/ConversationGraphView";
import { MapSpaceSwitch } from "../client/src/components/MapSpaceSwitch";
import type { ReactNode } from "react";
import type { Conversation } from "../client/src/types";

const createdAt = "2026-12-28T00:00:00.000Z";
const note: Conversation = {
  branchAnchor: null, childIds: [], createdAt, id: "note", kind: "note", messages: [], modelId: "gpt-5", parentId: null,
  serviceId: "openai-api", title: "A note", updatedAt: createdAt,
};

/** The map as it is drawn beside a document, with the row that stays when the map's bar is hidden. */
function dockedRow(exploreLeading: ReactNode) {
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
      exploreLeading={exploreLeading}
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

/** The tabs' names in the order they are drawn, with the pressed one marked. */
function tabs(markup: string) {
  return [...markup.matchAll(/<button type="button" aria-pressed="(true|false)"[^>]*>([^<]+)<\/button>/gu)].map((match) => `${match[2]}${match[1] === "true" ? "*" : ""}`);
}

describe("Explore as a tab of the map", () => {
  test("sits beside My notes, for everyone, with no separate Public tab", () => {
    const markup = renderToStaticMarkup(<MapSpaceSwitch space="notes" onChange={() => {}} />);
    expect(tabs(markup)).toEqual(["My notes*", "Explore"]);
    expect(markup).toContain('class="map-mode-switch map-space-switch"');
  });

  test("is the pressed tab while Explore is open", () => {
    expect(tabs(renderToStaticMarkup(<MapSpaceSwitch space="explore" onChange={() => {}} />))).toEqual(["My notes", "Explore*"]);
  });

  test("rides in the row beside a document, before the Layout menu and search, with no separate Explore button", () => {
    const row = dockedRow(<MapSpaceSwitch space="notes" onChange={() => {}} />);
    const explore = row.indexOf(">Explore</button>");
    const layout = row.indexOf("explore-layout-menu");
    const search = row.indexOf('aria-label="Search, explore any topic, or ask AI"');
    expect(explore).toBeGreaterThanOrEqual(0);
    expect(layout).toBeGreaterThan(explore);
    expect(search).toBeGreaterThan(layout);
    expect(row).not.toContain('aria-label="Explore a topic"');
  });
});
