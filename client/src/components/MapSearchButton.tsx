/**
 * The Map's one search: a magnifier that opens the full search (the same as the sidebar's), where
 * your notes, public topics (Wikipedia and AI) and Ask AI all live (thread "Unify Map controls and roadmap layout").
 */
export default function MapSearchButton({ onOpen }: { onOpen: () => void }) {
  return <button type="button" className="map-search-button" aria-label="Search, explore any topic, or ask AI" title="Search, explore any topic, or ask AI"
    onClick={onOpen}>
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><circle cx="11" cy="11" r="6.2" /><path d="m20 20-4.2-4.2" /></svg>
  </button>;
}
