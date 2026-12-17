import { createContext, useContext } from "react";

/**
 * With the document beside the map closed, the map's bar shows a button that brings it back
 * (thread "Improve the roadmap and map screens"). Null when the document is already showing.
 */
export const MapShowDocumentContext = createContext<(() => void) | null>(null);

/**
 * The Map's one search: a magnifier that opens the full search (the same as the sidebar's), where
 * your notes, public topics (Wikipedia and AI) and Ask AI all live (thread "Unify Map controls and roadmap layout").
 * It is always the last of the bar's buttons, so the button that opens the document again rides after it.
 */
export default function MapSearchButton({ onOpen }: { onOpen: () => void }) {
  const showDocument = useContext(MapShowDocumentContext);
  return <>
    <button type="button" className="map-search-button" aria-label="Search, explore any topic, or ask AI" title="Search, explore any topic, or ask AI"
      onClick={onOpen}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><circle cx="11" cy="11" r="6.2" /><path d="m20 20-4.2-4.2" /></svg>
    </button>
    {showDocument ? <button type="button" className="map-search-button map-show-document-button" aria-label="Show document beside the map" title="Show document beside the map"
      onClick={showDocument}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="4" width="17" height="16" rx="2" /><path d="M14 4v16" /><path d="M16.5 8.5h1.5M16.5 11.5h1.5M16.5 14.5h1.5" /></svg>
    </button> : null}
  </>;
}
