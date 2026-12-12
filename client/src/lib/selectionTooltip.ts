const SELECTION_TOOLTIP_GAP_PX = 12;

export function isNativeSelectionInteraction(event: Pick<PointerEvent, "pointerType" | "target">, selection: Selection | null) {
  if (!selection || selection.isCollapsed || !selection.rangeCount) return false;
  // iOS selection handles aren't DOM nodes, so their event target may be outside
  // the selected block. Never remove the native range at the start of a touch.
  if (event.pointerType === "touch") return true;
  const source = (selection.anchorNode instanceof Element ? selection.anchorNode : selection.anchorNode?.parentElement)
    ?.closest("[data-selection-source], [data-message-bubble='true']");
  return Boolean(source && event.target instanceof Node && source.contains(event.target));
}

export function getSelectionTooltipLayout(args: {
  rect: {
    height: number;
    left: number;
    top: number;
    width: number;
  };
  tooltipHeight: number;
  tooltipWidth: number;
  viewportHeight: number;
  viewportTop?: number;
  viewportMargin: number;
  viewportWidth: number;
}) {
  const halfTooltipWidth = args.tooltipWidth / 2;
  const minimumLeft = halfTooltipWidth + args.viewportMargin;
  const maximumLeft =
    args.viewportWidth - halfTooltipWidth - args.viewportMargin;
  const left =
    minimumLeft > maximumLeft
      ? args.viewportWidth / 2
      : Math.min(
          Math.max(args.rect.left + args.rect.width / 2, minimumLeft),
          maximumLeft,
        );
  const viewportTop = args.viewportTop ?? 0;
  const rectTop = args.rect.top - viewportTop;
  const selectionBottom = rectTop + args.rect.height;
  const topBelow = Math.max(
    selectionBottom + SELECTION_TOOLTIP_GAP_PX,
    args.viewportMargin,
  );
  const availableBelow = Math.max(
    args.viewportHeight - topBelow - args.viewportMargin,
    0,
  );
  const availableAbove = Math.max(
    rectTop - SELECTION_TOOLTIP_GAP_PX - args.viewportMargin,
    0,
  );
  // A selection that runs past the bottom of the screen (Select All, a long
  // drag) leaves no room below. When it fills most of the screen, or the popup
  // won't fit whole above it, dock the popup at the bottom of the screen over
  // the selected text instead of squeezing it into a strip over the document
  // header. The toolbar and its Ask AI prompt then open in the same place.
  const fitsAbove = args.tooltipHeight <= availableAbove;
  const fillsScreen = rectTop < args.viewportHeight / 2;
  if (args.tooltipHeight > availableBelow && (!fitsAbove || fillsScreen)
    && selectionBottom > args.viewportHeight - args.viewportMargin) {
    const maxHeight = Math.max(args.viewportHeight - args.viewportMargin * 2, 0);
    return {
      left,
      maxHeight,
      placement: "docked" as const,
      top: Math.max(args.viewportHeight - args.viewportMargin - args.tooltipHeight, args.viewportMargin) + viewportTop,
    };
  }
  // A destination picker can be taller than either side of the selection.
  // Keep it on the roomier side rather than clipping it into a tiny strip above.
  const renderAbove = args.tooltipHeight > availableBelow && availableAbove > availableBelow;
  const top = renderAbove
    ? Math.max(
        rectTop - SELECTION_TOOLTIP_GAP_PX - args.tooltipHeight,
        args.viewportMargin,
      )
    : topBelow;

  return {
    left,
    maxHeight: renderAbove ? availableAbove : availableBelow,
    placement: renderAbove ? "above" as const : "below" as const,
    top: top + viewportTop,
  };
}

export function writeSelectedQuoteToClipboard(args: {
  clipboardData: Pick<DataTransfer, "setData"> | null;
  isEditingText: boolean;
  quote: string;
}) {
  if (args.isEditingText || !args.clipboardData) {
    return false;
  }

  args.clipboardData.setData("text/plain", args.quote);
  return true;
}
