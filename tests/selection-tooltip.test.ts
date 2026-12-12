import { describe, expect, test } from "bun:test";
import {
  getSelectionTooltipLayout,
  writeSelectedQuoteToClipboard,
} from "../client/src/lib/selectionTooltip";

describe("selected text popup positioning", () => {
  test("keeps actions above the software keyboard in a scrolled visual viewport", () => {
    const layout = getSelectionTooltipLayout({
      rect: { height: 24, left: 30, top: 510, width: 250 },
      tooltipHeight: 64, tooltipWidth: 366, viewportHeight: 360,
      viewportTop: 220, viewportMargin: 12, viewportWidth: 390,
    });
    expect(layout.placement).toBe("above");
    expect(layout.top).toBe(434);
    expect(layout.top + 64).toBeLessThan(580);
  });
  test("places the popup below the selected text", () => {
    const layout = getSelectionTooltipLayout({
      rect: { height: 36, left: 240, top: 180, width: 160 },
      tooltipHeight: 240,
      tooltipWidth: 360,
      viewportHeight: 800,
      viewportMargin: 16,
      viewportWidth: 1000,
    });

    expect(layout.top).toBe(228);
    expect(layout.maxHeight).toBe(556);
    expect(layout.placement).toBe("below");
  });

  test("places the popup above the last selected line when it cannot fit below", () => {
    const layout = getSelectionTooltipLayout({
      rect: { height: 22, left: 240, top: 700, width: 160 },
      tooltipHeight: 260,
      tooltipWidth: 360,
      viewportHeight: 800,
      viewportMargin: 16,
      viewportWidth: 1000,
    });

    expect(layout.top).toBe(428);
    expect(layout.maxHeight).toBe(672);
    expect(layout.placement).toBe("above");
  });

  test("keeps the popup horizontally inside the viewport", () => {
    expect(
      getSelectionTooltipLayout({
        rect: { height: 20, left: 4, top: 80, width: 40 },
        tooltipHeight: 240,
        tooltipWidth: 360,
        viewportHeight: 600,
        viewportMargin: 16,
        viewportWidth: 390,
      }).left,
    ).toBe(195);
  });

  test("uses the roomier side for a destination picker taller than either gap", () => {
    const layout = getSelectionTooltipLayout({
      rect: { height: 130, left: 80, top: 176, width: 200 },
      tooltipHeight: 570, tooltipWidth: 440,
      viewportHeight: 835, viewportMargin: 16, viewportWidth: 801,
    });
    expect(layout.placement).toBe("below");
    expect(layout.top).toBe(318);
    expect(layout.maxHeight).toBe(501);
  });
});

describe("selection taller than the screen", () => {
  // Jon 2026-12-12: Select All, then Ask AI, squeezed the prompt into a strip over the header.
  test("docks the Ask AI prompt at the bottom of the screen when the selection runs off it", () => {
    const layout = getSelectionTooltipLayout({
      rect: { height: 4000, left: 380, top: 150, width: 1050 },
      tooltipHeight: 260, tooltipWidth: 760,
      viewportHeight: 1300, viewportMargin: 16, viewportWidth: 2000,
    });
    expect(layout.placement).toBe("docked");
    expect(layout.top).toBe(1300 - 16 - 260);
    expect(layout.maxHeight).toBe(1300 - 32);
  });
  test("stays on screen when the selection starts above and ends below the screen", () => {
    const layout = getSelectionTooltipLayout({
      rect: { height: 6000, left: 380, top: -2000, width: 1050 },
      tooltipHeight: 56, tooltipWidth: 420,
      viewportHeight: 900, viewportMargin: 16, viewportWidth: 1400,
    });
    expect(layout.placement).toBe("docked");
    expect(layout.top).toBe(900 - 16 - 56);
  });
  test("docks the toolbar too, so Ask AI opens where the toolbar was", () => {
    const layout = getSelectionTooltipLayout({
      rect: { height: 4000, left: 380, top: 120, width: 1050 },
      tooltipHeight: 56, tooltipWidth: 420,
      viewportHeight: 900, viewportMargin: 16, viewportWidth: 1400,
    });
    expect(layout.placement).toBe("docked");
  });
  test("keeps a small toolbar above a long selection that starts low on the screen", () => {
    const layout = getSelectionTooltipLayout({
      rect: { height: 4000, left: 380, top: 600, width: 1050 },
      tooltipHeight: 56, tooltipWidth: 420,
      viewportHeight: 900, viewportMargin: 16, viewportWidth: 1400,
    });
    expect(layout.placement).toBe("above");
  });
});

describe("selected text copying", () => {
  test("writes the saved quote when the original DOM selection is gone", () => {
    const copied: Record<string, string> = {};
    const handled = writeSelectedQuoteToClipboard({
      clipboardData: {
        setData(type, value) {
          copied[type] = value;
        },
      },
      isEditingText: false,
      quote: "The selected passage",
    });

    expect(handled).toBe(true);
    expect(copied["text/plain"]).toBe("The selected passage");
  });

  test("preserves native copying while editing the branch prompt", () => {
    let writeCount = 0;

    expect(
      writeSelectedQuoteToClipboard({
        clipboardData: {
          setData() {
            writeCount += 1;
          },
        },
        isEditingText: true,
        quote: "The selected passage",
      }),
    ).toBe(false);
    expect(writeCount).toBe(0);
  });
});
