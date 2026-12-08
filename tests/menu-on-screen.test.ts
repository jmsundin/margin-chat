import { expect, test } from "bun:test";
import { Window } from "happy-dom";

// A window of its own: nothing is put on globalThis, so the tests that run after this file still see Bun, not a browser.
const window = new Window({ width: 390, height: 844 });
const { keepPanelOnScreen } = await import("../client/src/components/DismissibleDetails");

function menu(left: number, width: number, position = "absolute") {
  const details = window.document.createElement("details");
  details.innerHTML = `<summary>Layout</summary><div style="position: ${position}"></div>`;
  window.document.body.append(details);
  details.open = true;
  const panel = details.querySelector("div") as unknown as HTMLElement;
  panel.getBoundingClientRect = () => ({ left, right: left + width, width, top: 0, bottom: 100, height: 100, x: left, y: 0, toJSON() {} });
  return { details: details as unknown as HTMLDetailsElement, panel };
}

test("a menu opening near a phone's right edge slides back on screen", () => {
  const { details, panel } = menu(304, 170);
  keepPanelOnScreen(details, 390);
  expect(panel.style.translate).toBe("-92px 0");
});

test("a menu that fits, or that the page doesn't position, is left alone", () => {
  const fits = menu(20, 200);
  keepPanelOnScreen(fits.details, 390);
  expect(fits.panel.style.translate).toBe("");
  const inline = menu(304, 170, "static");
  keepPanelOnScreen(inline.details, 390);
  expect(inline.panel.style.translate).toBe("");
});

test("a menu wider than the screen keeps its left edge on screen, and closing it resets the slide", () => {
  const { details, panel } = menu(100, 500);
  keepPanelOnScreen(details, 390);
  expect(panel.style.translate).toBe("-92px 0");
  details.open = false;
  keepPanelOnScreen(details, 390);
  expect(panel.style.translate).toBe("");
});

test("a menu in a short pane that clips it scrolls inside the pane instead of losing its last rows", () => {
  const pane = window.document.createElement("div");
  pane.setAttribute("style", "overflow: hidden");
  (pane as unknown as HTMLElement).getBoundingClientRect = () => ({ left: 0, right: 390, width: 390, top: 44, bottom: 329, height: 285, x: 0, y: 44, toJSON() {} });
  window.document.body.append(pane);
  const { details, panel } = menu(20, 200);
  pane.append(details as unknown as Node);
  panel.getBoundingClientRect = () => ({ left: 20, right: 220, width: 200, top: 93, bottom: 344, height: 251, x: 20, y: 93, toJSON() {} });
  keepPanelOnScreen(details, 390);
  expect(panel.style.maxHeight).toBe("228px");
  expect(panel.style.overflowY).toBe("auto");
  details.open = false;
  keepPanelOnScreen(details, 390);
  expect(panel.style.maxHeight).toBe("");
});

test("a menu that fits in its pane keeps its full height", () => {
  const { details, panel } = menu(20, 200);
  keepPanelOnScreen(details, 390);
  expect(panel.style.maxHeight).toBe("");
});
