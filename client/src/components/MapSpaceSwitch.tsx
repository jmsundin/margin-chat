export type MapSpace = "notes" | "explore" | "public";
/**
 * My notes, Explore or Public: your own map, a scratch map of any topic that stays out of your vault, or the
 * shared graph of public topics. Explore is a tab between the other two, where it is offered (More map tools),
 * so nothing needs a button to go back (Jon 12-28).
 */
export function MapSpaceSwitch({ space, explore = false, onChange }: { space: MapSpace; explore?: boolean; onChange(space: MapSpace): void }) {
  return <div className="map-mode-switch map-space-switch" role="group" aria-label="Map">
    <button type="button" aria-pressed={space === "notes"} title="My notes: your own documents on the map" onClick={() => onChange("notes")}>My notes</button>
    {explore || space === "explore" ? <button type="button" aria-pressed={space === "explore"} title="Explore: any topic in a scratch map that stays out of your vault until you save a topic"
      onClick={() => onChange("explore")}>Explore</button> : null}
    <button type="button" aria-pressed={space === "public"} title="Public: topics from Wikipedia, Wikidata and AI that everyone explores together" onClick={() => onChange("public")}>Public</button>
  </div>;
}
