/**
 * Explore, for the row that stays when the map's bar is hidden (beside a document on a phone, or in a narrow
 * margin). There the ⋯ menu that holds "Explore a topic" is hidden with the bar, so Explore could not be opened
 * at all (thread "Add Explore to the map's row on a phone"). It sits between Layout and search, and opens the
 * same scratch map as the menu's entry: nothing in it is written to the workspace until something is saved.
 */
export default function MapExploreButton({ onOpen }: { onOpen: () => void }) {
  return <button type="button" className="map-search-button map-explore-button" aria-label="Explore a topic"
    title="Explore any topic in a scratch map that stays out of your workspace" onClick={onOpen}>
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" /></svg>
  </button>;
}
