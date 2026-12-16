import type { ReactElement, ReactNode } from "react";
import DismissibleDetails from "./DismissibleDetails";
import { EXPLORE_LAYOUTS, EXPLORE_LAYOUT_LABELS, type ExploreLayout } from "../lib/exploreLibrary";

/**
 * Around one note, Explore can also draw Rings: the note in the middle with its neighbours around it.
 * Roadmap is the map laid out as a course, in order (when the Roadmaps feature is on).
 */
export type ExploreMenuLayout = ExploreLayout | "rings" | "roadmap";
const LABELS: Record<ExploreMenuLayout, { name: string; description: string }> = {
  ...EXPLORE_LAYOUT_LABELS,
  rings: { name: "Around this note", description: "This note in the middle, your linked notes and public topics around it. Tap a topic to go there." },
  roadmap: { name: "Roadmap", description: "Notes in order, as a course you follow step by step" },
};

const ICONS: Record<ExploreMenuLayout, ReactElement> = {
  roadmap: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 21V4" /><path d="M5 4h11l-2 3.5 2 3.5H5" /><circle cx="15" cy="18" r="2" /><path d="M8 18h5" /></svg>,
  rings: <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" /><circle cx="12" cy="12" r="6.5" strokeDasharray="2 2.5" /><circle cx="12" cy="12" r="10" strokeDasharray="3 3" /></svg>,
  tiles: <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="3" width="10" height="18" rx="1.5" /><rect x="15" y="3" width="6" height="8" rx="1.5" /><rect x="15" y="13" width="6" height="8" rx="1.5" /></svg>,
  clusters: <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="8" cy="9" r="5" /><circle cx="17.5" cy="7.5" r="3.5" /><circle cx="15" cy="17.5" r="4" /></svg>,
  tree: <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="6" cy="5" r="2" /><path d="M6 7c0 5 2 6 7 6M6 7c0 9 2 11 7 11" /><circle cx="15" cy="13" r="1.6" /><circle cx="15" cy="18" r="1.6" /></svg>,
  space: <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3 20 7.5v9L12 21l-8-4.5v-9L12 3Z" /><path d="M4 7.5 12 12l8-4.5M12 12v9" /></svg>,
  canvas: <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="7" height="5" rx="1" /><rect x="14" y="9" width="7" height="5" rx="1" /><rect x="5" y="15" width="7" height="5" rx="1" /><path d="M10 7h2.5a1.5 1.5 0 0 1 1.5 1.5V9M8.5 15v-1.5a1.5 1.5 0 0 1 1.5-1.5h4" /></svg>,
};

/** Explore's Layout menu: the same notes drawn as Tiles, Clusters or the free Canvas. */
export default function ExploreLayoutMenu({ value, onChange, publicSource = false, layouts: offered = EXPLORE_LAYOUTS, roadmap = false, canvasOptions, canvasDescription }: {
  /** Offers Roadmap after the other layouts. */
  roadmap?: boolean;
  value: ExploreMenuLayout; onChange: (layout: ExploreMenuLayout) => void;
  /** Choices that only mean something on the Canvas (how much of the map it shows), under its entry while it is on. */
  canvasOptions?: () => ReactNode;
  /** What Canvas means here, when it is not your own free canvas (the Public space's shared graph). */
  canvasDescription?: string;
  /** The layouts to offer; around one note Rings comes first. */
  layouts?: readonly ExploreMenuLayout[];
  /** On Wikipedia or an AI topic, Canvas grows a graph from the topic you are on. */
  publicSource?: boolean;
}) {
  const layouts: readonly ExploreMenuLayout[] = roadmap && !offered.includes("roadmap") ? [...offered, "roadmap"] : offered;
  return <DismissibleDetails className="explore-layout-menu" onKeyDown={(event) => {
    if (event.key !== "Escape") return;
    event.stopPropagation(); event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus();
  }}>
    <summary aria-label={`Layout: ${LABELS[value].name}`} title="Layout: how Explore draws your notes">
      {ICONS[value]}<span className="explore-layout-name">{LABELS[value].name}</span><span aria-hidden="true">▾</span>
    </summary>
    <div role="menu" aria-label="Layout">
      {layouts.map((layout) => <button type="button" role="menuitemradio" key={layout} aria-checked={layout === value}
        onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); onChange(layout); }}>
        {ICONS[layout]}<span>{LABELS[layout].name}<small>{layout === "canvas" && canvasDescription ? canvasDescription : publicSource && layout === "canvas" ? "A graph you grow from the topic you are on" : LABELS[layout].description}</small></span>
      </button>)}
      {canvasOptions && value === "canvas" ? <div className="explore-layout-canvas-options" onClick={(event) => {
        if ((event.target as Element).closest("button")) event.currentTarget.closest("details")?.removeAttribute("open");
      }}>{canvasOptions()}</div> : null}
    </div>
  </DismissibleDetails>;
}
