import { describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { findPassageAnchor, findSideDocumentOrigin } from "../client/src/lib/documentConnectors";

const browser = new Window({ url: "http://side-document-curve-ends.test" });
const document = browser.document as unknown as Document;
const shown = (element: Element) => { (element as any).getClientRects = () => [{ left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 }]; return element; };

function panel(html: string) {
  const element = document.createElement("section");
  element.innerHTML = html;
  document.body.append(element);
  for (const node of element.querySelectorAll("*")) shown(node);
  return element;
}

describe("side document curve ends", () => {
  test("a passage whose ref was not registered yet is found in the live document", () => {
    const parent = panel(`<div class="document-body"><h3>Step 1 (<span data-annotation-branches='["side-1"]'>Docker</span>)</h3></div>`);
    const stale = document.createElement("span");
    expect(findPassageAnchor(parent, stale, "side-1")?.textContent).toBe("Docker");
    expect(findPassageAnchor(parent, null, "side-1")?.textContent).toBe("Docker");
    expect(findPassageAnchor(parent, null, "other")).toBeNull();
  });

  test("a registered passage still wins", () => {
    const parent = panel(`<span id="mark" data-annotation-branches='["side-2"]'>Docker</span>`);
    const mark = parent.querySelector("#mark")!;
    expect(findPassageAnchor(parent, mark, "side-2")).toBe(mark);
  });

  test("the side document you're on, whose path replaces its origin line, ends on its own crumb", () => {
    const side = panel(`<header class="document-header"><nav><ol><li><button>How Elasticsearch</button></li><li aria-current="page"><span>Docker</span></li></ol></nav></header><div data-document-block-id="b1">Docker</div>`);
    expect(findSideDocumentOrigin(side, null)?.textContent).toBe("Docker");
    expect(findSideDocumentOrigin(side, null)?.getAttribute("aria-current")).toBe("page");
  });

  test("the origin line is used when it's on screen, and the header when nothing else is", () => {
    const side = panel(`<header class="document-header"><div class="document-origin">Docker</div></header>`);
    const origin = side.querySelector(".document-origin")!;
    expect(findSideDocumentOrigin(side, origin)).toBe(origin);
    origin.remove();
    expect(findSideDocumentOrigin(side, origin)).toBe(side.querySelector(".document-header"));
  });
});
