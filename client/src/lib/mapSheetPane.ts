import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { MapSheetPane } from "./documentSheet";

/**
 * The document's sheet under the map on an upright phone, for whatever on the map has something to show there
 * (Explore's picked topic, a reader pane). Null everywhere else: beside the map on a computer, each keeps its own pane.
 */
export const MapSheetPaneContext = createContext<MapSheetPane | null>(null);

export function useMapSheetPane() { return useContext(MapSheetPaneContext); }

/** Draws `content` in the sheet, over the document. While the sheet is put away there is nowhere to draw it, so nothing shows until it is back. */
export function drawInMapSheet(pane: MapSheetPane, content: ReactNode) {
  return pane.container ? createPortal(content, pane.container) : null;
}
