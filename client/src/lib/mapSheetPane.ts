import { createContext } from "react";
import type { MapSheetPane } from "./documentSheet";

/**
 * The document's sheet under the map on an upright phone, for whatever on the map has something to show there
 * (Explore's picked topic, a reader pane). Null everywhere else: beside the map on a computer, each keeps its own pane.
 */
export const MapSheetPaneContext = createContext<MapSheetPane | null>(null);
