export type MapSpace = "notes" | "explore";
/**
 * My notes or Explore: your own map, or a private scratch map of any topic that stays out of your vault. What other
 * people shared (branches and roadmaps) shows up inside Explore; there is no separate Public tab (Jon 12-29).
 */
export function MapSpaceSwitch({ space, onChange }: { space: MapSpace; onChange(space: MapSpace): void }) {
  return <div className="map-mode-switch map-space-switch" role="group" aria-label="Map">
    <button type="button" aria-pressed={space === "notes"} title="My notes: your own documents on the map" onClick={() => onChange("notes")}>My notes</button>
    <button type="button" aria-pressed={space === "explore"} title="Explore: any topic in a private scratch map that stays out of your vault until you save a topic"
      onClick={() => onChange("explore")}>Explore</button>
  </div>;
}
