import { afterAll, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";

// Two quick drags of a document edge must not count as a double-click, which resets the width.
const browser = new Window({ url: "http://divider.test" });
const names = ["Element", "PointerEvent", "MouseEvent"] as const;
const saved = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
for (const name of names) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: (browser as any)[name] });
afterAll(() => {
  for (const [name, descriptor] of saved) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete (globalThis as any)[name];
  }
});
const { startDividerDragGuard, DIVIDER_CLICK_SLOP_PX } = await import("../client/src/lib/dividerDragGuard");

function setup() {
  const document = browser.document as unknown as Document;
  document.body.innerHTML = `<div id="edge" role="separator"></div><p id="text">Words</p>`;
  const resets: string[] = [];
  // Stands in for React's listener on the app root, which runs after the guard's capture listener on the document.
  document.body.addEventListener("dblclick", (event) => resets.push((event.target as HTMLElement).id));
  const stop = startDividerDragGuard(document);
  const at = (id: string) => document.getElementById(id)!;
  const pointer = (target: EventTarget, type: string, x: number) =>
    target.dispatchEvent(new (browser as any).PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX: x, clientY: 200 }));
  /** One press on the edge: down at `from`, moved to `to`, then up there. */
  function press(from: number, to: number) {
    pointer(at("edge"), "pointerdown", from);
    if (to !== from) pointer(browser, "pointermove", to);
    pointer(browser, "pointerup", to);
  }
  const doubleClick = (id = "edge") => at(id).dispatchEvent(new (browser as any).MouseEvent("dblclick", { bubbles: true, detail: 2 }));
  return { press, doubleClick, resets, stop, document };
}

describe("a divider resets only on a real double-click", () => {
  test("letting go of an edge and grabbing it again at once is two drags, not a reset", () => {
    const { press, doubleClick, resets, stop } = setup();
    press(500, 580);
    press(580, 620);
    doubleClick();
    expect(resets).toEqual([]);
    stop();
  });

  test("a drag followed by a quick still click does not reset either", () => {
    const { press, doubleClick, resets, stop } = setup();
    press(500, 580);
    press(580, 580);
    doubleClick();
    expect(resets).toEqual([]);
    stop();
  });

  test("two still clicks reset, also right after a drag, and a tiny wobble still counts as a click", () => {
    const { press, doubleClick, resets, stop } = setup();
    press(500, 580);
    press(580, 580);
    press(580, 580 + DIVIDER_CLICK_SLOP_PX - 1);
    doubleClick();
    expect(resets).toEqual(["edge"]);
    stop();
  });

  test("double-clicks elsewhere on the page are left alone", () => {
    const { press, doubleClick, resets, stop } = setup();
    press(500, 580);
    press(580, 640);
    doubleClick("text");
    expect(resets).toEqual(["text"]);
    stop();
  });
});
