import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { createEmptyState } from "../client/src/initialState";
import type { Conversation } from "../client/src/types";

const at = "2026-12-01T01:00:00.000Z";
function doc(id: string, title: string, text: string, extra: Partial<Conversation> = {}): Conversation {
  const root = createEmptyState().conversations[createEmptyState().rootId];
  return { ...root, id, title, parentId: null, childIds: [], messages: [], kind: "note", updatedAt: at,
    document: { schemaVersion: 1, prompts: [], generations: [], blocks: [{ id: `${id}-b`, kind: "markdown", content: text, createdAt: at, updatedAt: at }] }, ...extra } as Conversation;
}

const win = new Window({ url: "http://localhost/" });
const saved: Record<string, unknown> = {};
const globals = ["window", "document", "navigator", "localStorage", "HTMLElement", "Node", "Event", "MouseEvent", "requestIdleCallback", "cancelIdleCallback"];
beforeAll(() => {
  for (const key of globals) saved[key] = (globalThis as Record<string, unknown>)[key];
  Object.assign(globalThis, { window: win, document: win.document, navigator: win.navigator, localStorage: win.localStorage,
    HTMLElement: win.HTMLElement, Node: win.Node, Event: win.Event, MouseEvent: win.MouseEvent, IS_REACT_ACT_ENVIRONMENT: true });
  Object.assign(win, { requestIdleCallback: undefined, setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout });
});
afterAll(() => { for (const key of globals) (globalThis as Record<string, unknown>)[key] = saved[key]; });

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const TEXT = "Deep sleep replays the day's memories and clears waste from the brain with cerebrospinal fluid during slow wave sleep.";

describe("Keep reading after Link", () => {
  test("keeps the same list, less the note just linked, without asking again", async () => {
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { DocumentRelatedReading } = await import("../client/src/components/RelatedReading");
    const { relatedContentKey, resetRelatedDocumentCaches } = await import("../client/src/lib/useRelatedDocuments");
    resetRelatedDocumentCaches();

    const others = ["a", "b", "c", "d", "e", "f", "g"].map((id) => doc(id, `Note ${id.toUpperCase()}`, `Something about ${id} that is long enough to count as a note here.`));
    let page = doc("page", "Sleep", TEXT);
    const state = () => ({ conversations: Object.fromEntries([page, ...others].map((d) => [d.id, d])) });
    let asked = 0;
    // The server would answer differently the second time; the list must not change to it.
    const relatedCloud = async () => {
      asked += 1;
      const ids = asked === 1 ? ["a", "b", "c", "d", "e", "f"] : ["f", "g", "b"];
      return { indexed: true, results: ids.map((id, i) => ({ id, title: `Note ${id.toUpperCase()}`, similarity: 0.9 - i * 0.05, sourceKind: "conversation", snippet: `passage ${id}` })) };
    };

    const host = win.document.createElement("div");
    win.document.body.appendChild(host);
    const root = createRoot(host as unknown as HTMLElement);
    const render = () => root.render(<DocumentRelatedReading conversation={page} state={state()} relatedCloud={relatedCloud as never}
      onOpen={() => undefined} onOpenBeside={() => undefined} onKeepArticle={() => undefined}
      onLink={(id) => {
        page = { ...page, linkedConversationIds: [...(page.linkedConversationIds ?? []), id], updatedAt: "2026-12-02T00:00:00.000Z" };
        render();
      }} />);
    await act(async () => { render(); });
    await act(async () => { await wait(1000); });
    const titles = () => [...host.querySelectorAll(".related-reading-open strong")].map((node) => node.textContent);
    const before = titles();
    expect(before.slice(0, 3)).toEqual(["Note A", "Note B", "Note C"]);

    const linkButtons = [...host.querySelectorAll(".related-reading-actions .is-primary")];
    await act(async () => { (linkButtons[0] as unknown as HTMLElement).click(); });
    await act(async () => { await wait(1200); });
    expect(titles()).toEqual(before.filter((title) => title !== "Note A"));
    expect(asked).toBe(1);

    // Linking doesn't change what the page says; writing does.
    const linked = { ...page };
    expect(relatedContentKey(linked)).toBe(relatedContentKey(doc("page", "Sleep", TEXT)));
    expect(relatedContentKey(doc("page", "Sleep", `${TEXT} And more.`))).not.toBe(relatedContentKey(linked));
    await act(async () => { root.unmount(); });
  });
});
