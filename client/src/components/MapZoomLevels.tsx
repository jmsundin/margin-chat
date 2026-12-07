import "./MapZoomLevels.css";

export interface MapZoomCrumb { id: string; label: string; onOpen: () => void }

/**
 * Where the middle of the map is: the theme, topic and block around it, outermost first, with one
 * sentence on the innermost. Each step zooms back out to it.
 */
export function MapZoomTrail({ crumbs, summary }: { crumbs: MapZoomCrumb[]; summary?: string }) {
  if (crumbs.length < 2) return null;
  return <nav className="map-zoom-trail" data-graph-ui="true" aria-label="Where you are on the map" onPointerDown={(event) => event.stopPropagation()}>
    <ol>
      {crumbs.map((crumb, index) => <li key={crumb.id}>
        <button type="button" aria-current={index === crumbs.length - 1 ? "location" : undefined} title={`Zoom to ${crumb.label}`} onClick={crumb.onOpen}>{crumb.label}</button>
      </li>)}
    </ol>
    {summary ? <p>{summary}</p> : null}
  </nav>;
}
