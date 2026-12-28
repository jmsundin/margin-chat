import { getDocumentBlockAuthorship } from "@margin-chat/workspace-contracts";
import { useFeature } from "../lib/features";
import DismissibleDetails from "./DismissibleDetails";
import { MapGroupingButtons, MapGroupingMenu, type MapGrouping } from "./MapGroupingMenu";
import MapHelp from "./MapHelp";
import { useOutsideDismiss } from "../lib/useOutsideDismiss";
import { getDocumentDockDropEdge } from "../lib/documentDock";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useEffectEvent,
  useId,
  useDeferredValue,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { getCurrentDocumentText, getPrimaryDocumentSources } from "../lib/documentSources";
import GraphTerritoryLayer from "./GraphTerritoryLayer";
import { useJevGroupCategories } from "../lib/useJevGroupCategories";
import { getDocumentNodeFootprint, layoutDocumentMap, type DocumentLayoutMode } from "../lib/documentMapLayout";
import { getGraphNeighborhoodIds } from "../lib/graphNeighborhood";
import { documentConnectionGeometry } from "../lib/documentMapConnections";
import { curvedGraphConnection } from "../lib/graphConnectionCurve";
import { fitMapDotTitles, mapDotDiameter, mapDotTitleIsBold, measureMapDotTitle, measureMapDotTitleWords, MAP_DOT_TITLE_GAP, MAP_DOT_TITLE_LINES, MAP_DOT_TITLE_WIDTH, type MapBox, type MapDotTitle } from "../lib/mapDotNodes";
import { createMapHoverIntent, mapHoverSnippet, placeMapHoverCard, type MapHoverIntent } from "../lib/mapHoverCard";
import { clampPhoneDockSize, PHONE_DOCK_MIN, PHONE_DOCK_SHARE, usePhoneDockLayout } from "../lib/phoneDock";
import { buildMapTerritories, centerNodeInCanvas, fitMapTerritories, fitMapTerritory, fitMapTerritoryOverview, getMapScale, layoutMapTerritoryOverview, layoutFocusedMapTerritory, mapLabelsOverlap, OVERVIEW_NODE_FOOTPRINT as GROUP_NODE_FOOTPRINT, readableNodeSize, type MapTerritory } from "../lib/graphPresentation";
import {
  buildConversationForestGraphScene,
  getUnplacedForestRootIds,
  getConversationGraphNodeDimensions,
  replaceConversationGraphNodes,
  getConversationGraphViewportBounds,
  getGraphCardLimit,
  graphPlacementIntersectsBounds,
  queryConversationGraphNodeSpatialIndex,
  type ConversationGraphDetail,
  type ConversationGraphGroupPlacement,
  type ConversationGraphNodePlacement,
  type ConversationGraphScene,
  type ConversationGraphSemanticLevel,
  type ConversationGraphBounds,
} from "../lib/conversationGraph";
import GraphExplorationPanel, { type GraphExplorationOverviewItem } from "./GraphExplorationPanel";
import GraphOverviewCanvas from "./GraphOverviewCanvas";
import { GraphEvidenceView } from "./GraphEvidenceView";
import { getGraphAnalysisEdges } from "../lib/graphAnalysis";
import { DOCUMENT_RELATION_TYPES, documentGraphEdgeLabel, getDocumentGraphEdges, getDocumentRelationType, type DocumentGraphEdge } from "../lib/documentRelations";
import type { DocumentRelationTypeId } from "../types";
import { layoutNetworkMap } from "../lib/networkMapLayout";
import { finishSubjectClusters, fitGravityCluster, groupSubjects, layoutGravityClusters, type GravityCluster, type GravityClusterGroup, type GravityClusterLayout, type SubjectCluster } from "../lib/gravityClusters";
import { useSubjectCategories } from "../lib/useSubjectCategories";
import { useMuseCategories } from "../lib/useMuseCategories";
import { useTopicEmbeddings } from "../lib/useTopicEmbeddings";
import ClusterMoveMenu from "./ClusterMoveMenu";
import { useClusterLabels } from "../lib/useClusterLabels";
import GraphClusterLayer, { CLUSTER_DOT_SCALE, clusterHues, GraphOverflowDots, labelClusterGroups } from "./GraphClusterLayer";
import { getMapFamilyStyles, type MapFamilyStyle } from "../lib/graphFamilies";
import { EMPTY_MEANING_RING, focusMeaningRing } from "../lib/focusMeaningRing";
import { buildLandscapeScene, landscapeRegionHue, libraryFieldLabels } from "../lib/landscapeScene";
import { useLandscape } from "../lib/useLandscape";
import { useLibrary } from "../lib/useLibrary";
import { GraphLibraryBar, GraphLibraryWorkCard, libraryWorkMarkdown } from "./GraphLibrary";
import { GraphLandscapeLayer, type LandscapeLabel } from "./GraphLandscapeLayer";
import { fitNetworkMapViewport } from "../lib/networkMapLayout";
import MapLensBar from "./MapLensBar";
import CanvasGroupBoxes, { blockLabelFrame } from "./CanvasGroupBoxes";
import CanvasDotField from "./CanvasDotField";
import { canvasDotPlaces, canvasPlaceLinks, layoutCanvasDots, placeTightness, type CanvasDot, type CanvasDotLink, type CanvasDotPlace } from "../lib/canvasDotField";
import { documentSimilarity } from "../lib/similarityBlocks";
import { canvasBoxAt, canvasGroupDropChanges, canvasTopicDropMoves, layoutCanvasGroupBoxes, topicCanvasGroups, type CanvasBlock, type CanvasGroupBox, type CanvasThemeBox, type CanvasTopic } from "../lib/canvasGroupBoxes";
import { blockFallbackName, groupTopicsIntoThemes, mapZoomLevel, mapZoomLevelScale, mapZoomScales, reachableMapZoomLevels, type MapZoomLevel } from "../lib/mapZoomLevels";
import { useMapLevelLabels, type MapLevelTarget } from "../lib/useMapLevelLabels";
import { buildLibrary, type ExploreLayout } from "../lib/exploreLibrary";
import ExploreLibrary from "./ExploreLibrary";
import { pickAroundNeighbours, type AroundLayout, type AroundNeighbour } from "../lib/aroundRings";
import MapSearchButton from "./MapSearchButton";
import FamilyTreeMap from "./FamilyTreeMap";
import ExploreLayoutMenu from "./ExploreLayoutMenu";
import { MapZoomTrail, type MapZoomCrumb } from "./MapZoomLevels";
import { describeSpotlight, spotlightHeat, spotlightNeighbours, type MapSpotlight, type SpotlightHeat } from "../lib/mapSpotlight";
import { countConnections, EMPTY_MAP_LENS, matchMapLens, newLensFilter, readMapLens, type MapLens, type SavedMapLens } from "../lib/mapLens";
import { mapColoring, MAP_COLOR_BY_OPTIONS, readMapColorBy, type MapColorBy } from "../lib/mapColorBy";
import { bundleLinks, edgeSignposts, interpolateViewport, isBigCameraMove, nextInDirection, placeLandmarks, readingOrder, screenGridRegion,
  type Landmark, type PlacedLandmark, type Signpost, type TravelDirection } from "../lib/mapNavigation";
import { readMapPlaces, rememberMapPlaces, stabilizeClusterLayout, type MapPlaces } from "../lib/mapPlaces";
import { MapColorLegend, MapLandmarks, MapSignposts } from "./MapNavigationLayers";
import { getGraphViewMode, isGraphPanelMode, type GraphViewMode, type GraphRelationKind } from "../lib/graphViewModes";
import { GraphViewModeSelects, GraphViewModeTabs } from "./GraphViewModeControls";
import { MORE_GRAPH_VIEW_MODES } from "../lib/graphViewModes";
import { createDefaultGraphNodeLayout } from "../lib/graphLayout";
import "./GraphViewModes.css";
import {
  aggregateGraphEdges, getGraphScopeConversationIds, getGraphWorldBounds,
  getGraphConceptConversationIds, readGraphConcepts, writeGraphConcepts,
  searchGraphSources, resolveGraphEvidence, bestResultPerDocument,
  type GraphConcept, type GraphEvidenceRef, type GraphScope, type GraphAggregatedEdge,
} from "../lib/graphExploration";
import { useGraphExplorationNavigation } from "../lib/useGraphExplorationNavigation";
import { resolveGraphFocusLayout } from "../lib/graphFocusLayout";
import "./GraphMapExploration.css";
import "./GraphFocusLayout.css";
import "./GraphSemanticMap.css";
import { ConversationGroupSelect } from "./ConversationGroupControls";
import {
  excerpt,
  getConversationPath,
} from "../lib/tree";
import {
  getStandaloneNote,
  isStandaloneNoteConversation,
} from "../lib/standaloneNotes";
import {
  buildElkConversationLayout,
  resolveGraphNodeReflow,
  resolveGraphSelectionReflow,
} from "../lib/graphAutoLayout";
import { buildGraphDragPreviewIndex, resolveGraphDragPreview } from "../lib/graphDragPreview";
import {
  getGraphNodesInSelectionBounds,
  getGraphPinchZoomFactor,
  revealGraphBounds,
  type GraphNodeMove,
  type GraphPointer,
  type GraphSelectionBounds,
  type GraphViewport,
} from "../lib/graphInteractions";
import { useGraphInteractions } from "../lib/useGraphInteractions";
import { getZoomThroughProgress, zoomThroughStep, ZOOM_THROUGH_IDLE_MS, ZOOM_THROUGH_TRAVEL, type ZoomThroughCard, type ZoomThroughState } from "../lib/zoomThrough";
import { useGraphContentQueue } from "../lib/useGraphContentQueue";
import { buildThreadSummaries } from "../lib/conversationSearch";
import { getConversationRootId } from "../lib/tree";
export { getGraphNodesInSelectionBounds, getGraphPinchZoomFactor } from "../lib/graphInteractions";
import type {
  Conversation,
  ConversationGroup,
  GraphNodeLayout,
  ThreadSummary,
} from "../types";

const GRAPH_SCALE_MIN = 0.02;
const GRAPH_SCALE_MAX = 6;
const GRAPH_ZOOM_STEP = 1.14;
const GRAPH_GRID_SIZE = 22;
const GRAPH_MINIMAP_MAX_EDGES = 320;
const GRAPH_MINIMAP_MAX_NODES = 280;
const EMPTY_GRAPH_LAYOUTS: Record<string, GraphNodeLayout> = {};
const EMPTY_COUNTS = new Map<string, number>();
const EMPTY_EDGES: ReturnType<typeof getGraphAnalysisEdges> = [];
/** With more links than this touching the cards in view, only the focused document's lines are drawn; the rest become strands. */
const BUSY_LINK_COUNT = 80;
/** With nothing to centre on, lines go quiet once a map has more than this many. */
const CALM_LINE_COUNT = 12;
/** Canvas names regions and well-linked documents once cards are narrower than this on screen. */
const LANDMARK_CARD_WIDTH = 64;
/** Narrower than this on screen, a zoomed-out Canvas card hides its title. */
const CANVAS_TITLE_MIN_WIDTH = 56;
const MINIMAP_STORAGE_KEY = "margin-map-minimap";
const LINES_STORAGE_KEY = "margin-map-lines";
const LINK_LENS_STORAGE_KEY = "margin-map-link-lens";
/** Screen radius of the link lens. */
const LINK_LENS_RADIUS = 120;
/**
 * While the camera is moved by hand, React learns its place at most this often
 * and as soon as it rests; the stage itself moves every pointer tick.
 * Re-rendering every card per tick dropped frames on big maps.
 */
const CAMERA_COMMIT_MS = 64;
/** How long the camera must rest before a long move goes into Back. */
const CAMERA_SETTLE_MS = 700;
/**
 * Card animations stay off this long after the camera was last moved by hand,
 * so the camera's last update reaches the cards before they animate again.
 */
const CAMERA_REST_MS = 200;
/** How long a camera flight takes. */
const CAMERA_FLIGHT_MS = 420;

export type MapScopeChoice = "note" | "around" | "topic" | "all";
// "Note" (just this note's family) is no longer offered: Around already starts at its family
// (thread "Simplify Margin Chat with opt-in features"). A map opened that way shows as Around.
const MAP_SCOPES: { id: MapScopeChoice; label: string; title: string }[] = [
  { id: "around", label: "Around", title: "Notes one and two links away, grouped close around this note" },
  { id: "topic", label: "Topic", title: "This note's topic on the whole map" },
  { id: "all", label: "All", title: "Everything" },
];

/** How much of the map to show, from this note out to everything. */

/** A margin note whose first words are the AI's: one of its questions. */
function isAIQuestionNote(conversation: Conversation) {
  const first = conversation.document?.marginNote ? conversation.document.blocks.find((block) => block.content.trim()) : undefined;
  return Boolean(first) && getDocumentBlockAuthorship(first!, conversation.messages) === "ai";
}

function MapScopeSwitch({ value, onChange }: { value: MapScopeChoice; onChange: (value: MapScopeChoice) => void }) {
  return <div className="graph-map-scope-switch" role="group" aria-label="How much of the map">
    {MAP_SCOPES.map((item) => <button key={item.id} type="button" aria-pressed={(value === "note" ? "around" : value) === item.id} title={item.title} onClick={() => onChange(item.id)}>{item.label}</button>)}
  </div>;
}

/** A note's family: its parent, the notes beside it (the parent's other notes) and the notes inside it. */
function familyIds(conversations: Record<string, Conversation>, id: string) {
  const ids = new Set<string>([id]);
  const conversation = conversations[id];
  if (!conversation) return ids;
  const parent = conversation.parentId ? conversations[conversation.parentId] : undefined;
  if (parent) { ids.add(parent.id); for (const sibling of parent.childIds) if (conversations[sibling]) ids.add(sibling); }
  for (const child of conversation.childIds) if (conversations[child]) ids.add(child);
  return ids;
}

function readStoredJson<T>(key: string | false | undefined, parse: (value: unknown) => T, fallback: T): T {
  if (!key) return fallback;
  try { const raw = localStorage.getItem(key); return raw ? parse(JSON.parse(raw)) : fallback; } catch { return fallback; }
}

function writeStoredJson(key: string | false | undefined, value: unknown) {
  if (!key) return;
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage full or blocked: the lens still works for this visit. */ }
}
/** Below this zoom, large maps draw documents as dots rather than cards. */
const MIN_CARD_SCALE = 0.05;
/** Landscape: below this zoom only points and region names are drawn. */
const LANDSCAPE_CARD_SCALE = 0.2;
const PRE_FIT_GRAPH_CARDS = 40;
/** Most document links drawn at once. */
const MAX_GRAPH_CONNECTIONS = 1_200;

/** Orders cards by id, so a pan that keeps the same cards never moves them around the page. */
const byConversationId = (a: ConversationGraphNodePlacement, b: ConversationGraphNodePlacement) =>
  a.conversationId < b.conversationId ? -1 : a.conversationId > b.conversationId ? 1 : 0;

/** A card already drawn counts as this much nearer the center, so a small pan doesn't swap cards at the budget's edge. */
const SHOWN_CARD_DISTANCE = 0.8;

/**
 * Keeps the cards nearest the viewport center, plus any that must stay cards
 * (selected, active, docked). The rest come back as `overflow`, for dots.
 * Cards in `shownIds` (drawn last time) win close calls, so panning doesn't
 * flicker cards in and out at the edge of the budget.
 * Cards come back in a stable order: the spatial lookup returns them in an
 * order that changes as the camera moves, and React would otherwise move
 * hundreds of cards in the page on every pan.
 */
export function limitGraphCards(placements: ConversationGraphNodePlacement[], bounds: ConversationGraphBounds, limit: number,
  keepIds: Array<string | null | undefined> = [], shownIds?: ReadonlySet<string>) {
  if (placements.length <= limit) return { cards: [...placements].sort(byConversationId), overflow: [] as ConversationGraphNodePlacement[] };
  const keep = new Set(keepIds.filter(Boolean));
  const centerX = (bounds.left + bounds.right) / 2, centerY = (bounds.top + bounds.bottom) / 2;
  const ranked = placements.map((placement) => ({ placement, distance: keep.has(placement.conversationId) ? -1
    : ((placement.x + placement.width / 2 - centerX) ** 2 + (placement.y + placement.height / 2 - centerY) ** 2)
      * (shownIds?.has(placement.conversationId) ? SHOWN_CARD_DISTANCE ** 2 : 1) }));
  ranked.sort((a, b) => a.distance - b.distance);
  return { cards: ranked.slice(0, limit).map((item) => item.placement).sort(byConversationId), overflow: ranked.slice(limit).map((item) => item.placement) };
}
const GRAPH_SPARSE_GROUP_SCALE = 0.35;
const EMPTY_RELATED_ITEMS: Array<{ id: string; score: number }> = [];
const EMPTY_CLUSTERS: GravityCluster[] = [];
const EMPTY_SUBJECTS: SubjectCluster[] = [];
const EMPTY_PLACEMENTS: ConversationGraphNodePlacement[] = [];
const EMPTY_TERRITORY_LAYOUT: ReturnType<typeof layoutMapTerritoryOverview> = [];
const EMPTY_GROUP_BOXES: CanvasGroupBox[] = [];
const EMPTY_THEME_BOXES: CanvasThemeBox[] = [];
const EMPTY_CANVAS_DOTS: CanvasDot[] = [];
const EMPTY_TIGHTNESS: ReadonlyMap<string, number> = new Map();
const EMPTY_DOT_LINKS: CanvasDotLink[] = [];
const EMPTY_LEVEL_TARGETS: MapLevelTarget[] = [];
const EMPTY_NAMES: ReadonlyMap<string, string> = new Map();

const EMPTY_CANVAS_TOPICS: CanvasTopic[] = [];
const EMPTY_IDS: string[] = [];
const EMPTY_BOX_GROUPS: Record<string, ConversationGroup> = {};

type CanvasGrouping = MapGrouping;
const CANVAS_GROUPING_KEY = "margin-map-canvas-grouping";
/** A hue that belongs to a document for good, spread around the color wheel by the golden angle. */
function topicHue(id: string) {
  let hash = 0;
  for (let index = 0; index < id.length; index++) hash = (hash * 31 + id.charCodeAt(index)) >>> 0;
  return Math.round((hash % 997) * 137.508) % 360;
}

/** One line on where the AI's sorting stands. */
function museStatus({ loading, error, total, sorted }: { loading: boolean; error: string | null; total: number; sorted: number }) {
  if (error) return `The AI couldn't sort your documents: ${error}`;
  if (!total) return "No documents the AI can see here. Documents hidden from AI stay in Not sorted.";
  if (loading) return `AI is sorting your documents… ${sorted.toLocaleString()} of ${total.toLocaleString()} done.`;
  return `AI sorted ${sorted.toLocaleString()} of ${total.toLocaleString()} documents. Documents hidden from AI stay in Not sorted.`;
}

function readCanvasGrouping(workspaceKey?: string): CanvasGrouping {
  const saved = readStoredJson<CanvasGrouping | null>(workspaceKey && `${CANVAS_GROUPING_KEY}:${workspaceKey}`,
    (value) => value === "topics" || value === "muse" || value === "groups" || value === "none" ? value : null, null);
  // Before topics, Canvas had one switch for your group boxes; switched off, it was a free canvas.
  return saved ?? readStoredJson<CanvasGrouping>(workspaceKey && `margin-map-canvas-groups:${workspaceKey}`, (value) => value === false ? "none" : "topics", "topics");
}
/** A group box as a placement, so the camera can fit it like a card. */
function groupBoxPlacement(box: Pick<CanvasGroupBox, "id" | "x" | "y" | "width" | "height">): ConversationGraphNodePlacement {
  return { conversationId: box.id, depth: 0, x: box.x, y: box.y, width: box.width, height: box.height };
}

function getGraphSemanticLevel(scale: number): ConversationGraphSemanticLevel {
  return getMapScale(scale) === "groups" ? "territory" : "compact";
}

function getNodeZoomDetail(footprint?: { width: number; height: number }): ConversationGraphDetail {
  if (!footprint) return "compact";
  if (footprint.width >= 360 && footprint.height >= 190) return "reader";
  if (footprint.width >= 210 && footprint.height >= 110) return "preview";
  return "compact";
}

/** On a narrow screen the zoom bar spans most of the bottom edge; Fit keeps group boxes above it. */
function canvasFitBelow(width: number) {
  return width < 640 ? 40 : 0;
}

/** Canvas shows group labels only when zoomed out further than this. */
/** Below this on-screen width, a zoomed-out Canvas card is drawn as a dot. */
const MIN_CANVAS_CARD_WIDTH = 24;

/**
 * On-screen size of a card. Zoomed in, cards grow with the camera. On Canvas
 * (`shrink`) they also shrink with it when zoomed out, showing just a title
 * that stops rendering below 8px, so cards never grow over their neighbors.
 */
export function getCanvasNodeFootprint(placement: ConversationGraphNodePlacement, scale: number, detail: ConversationGraphDetail, shrink = false) {
  if (shrink && scale < 0.9 && detail === "compact") {
    const width = placement.width * scale, height = placement.height * scale;
    // Titles stay at least 9px; a card too narrow to fit a few letters drops it.
    const titleFontSize = Math.max(9, Math.min(14, 20 * scale));
    return { width, height, titleFontSize,
      titleLines: width < CANVAS_TITLE_MIN_WIDTH ? 0 : Math.max(1, Math.min(3, Math.floor((height - 6) / (titleFontSize * 1.3)))) };
  }
  if (scale < 1.15 || detail === "reader") return undefined;
  // An explicitly opened preview keeps its reading space while the camera
  // catches up, then grows along with the surrounding document cards.
  return detail === "preview"
    ? { width: Math.max(330, 200 * scale), height: Math.max(240, 96 * scale) }
    : { width: placement.width * scale, height: placement.height * scale };
}

export interface ConversationGraphViewProps {
  toolbarLeading?: ReactNode;
  /** Shown before Explore's Layout menu, where the map's bar is hidden (beside a document on a phone or in a margin). */
  exploreLeading?: ReactNode;
  /** More buttons for that same row, between the Layout menu and search (Explore, which otherwise lives in the hidden bar's ⋯ menu). */
  exploreActions?: ReactNode;
  /** The Map's one search: a magnifier that opens the app's full search (notes, public topics, Ask AI). Without it the bar keeps its own map search. */
  onOpenSearch?: () => void;
  /** The Layout menu to show in the bar when the map's own one is hidden (the Roadmap layout). */
  toolbarLayout?: ReactNode;
  /** A topic being explored from that search: drawn in place of the layout, after the Layout menu, until it is closed. */
  renderExploreOverlay?: (leading: ReactNode) => ReactNode;
  toolbarTrailing?: ReactNode;
  /** More actions for the map's ⋯ menu (explore, history, add). */
  menuItems?: ReactNode;
  /** Hides Note / Around / Topic / All and zoom, e.g. while a roadmap fills the pane as a course. */
  scopeHidden?: boolean;
  /** Shown last in the ⋯ menu ("More features…"). */
  menuFooter?: ReactNode;
  /** Asks the map to show this much of itself, e.g. everything when a roadmap is turned on so all its steps are in view. */
  scopeRequest?: { choice: MapScopeChoice; requestId: number } | null;
  /** Offers other places to look for a map search; `matchedIds` are the documents it found, best first. */
  renderSearchFallback?: (query: string, close: () => void, matchedIds: string[]) => ReactNode;
  /** Enter in the map search. Returning true means it was handled; otherwise the first match opens. */
  onSearchSubmit?: (query: string, matchedIds: string[]) => boolean;
  /** Puts text in the map search and opens its results, as when a link is pasted on the map. */
  searchRequest?: { query: string; requestId: number } | null;
  searchPlaceholder?: string;
  /** Lights these documents, as Show on Map from search or an answer does. */
  spotlight?: MapSpotlight | null;
  onClearSpotlight?: () => void;
  /** Draws over the map in screen pixels, such as previews of explored topics. */
  renderMapOverlay?: (context: MapOverlayContext) => ReactNode;
  explorerContainer?: HTMLElement | null;
  onOpenExplorer?: () => void;
  onFocusCanvas?: () => void;
  isVisible?: boolean;
  /**
   * Another view covers the map (a roadmap's course in Learn). The map stays mounted, so it can still
   * follow the lesson picked there, but it doesn't sort notes into topics and boxes nobody can see:
   * on a big vault that work took seconds each time a note or a topic name changed.
   */
  covered?: boolean;
  /**
   * The map's box is being dragged to a new size (the document sheet's edge). The map keeps
   * following the box, but every layout keeps the size it was made for until the drag ends:
   * on a phone each step of the drag laid the boxes out again, a third of a second at a time.
   */
  resizing?: boolean;
  renderNodeActions?: (conversation: Conversation) => ReactNode;
  /** Told the map's topic groups (name and members) whenever they change, for Explore's walk to lean toward. */
  onTopicGroups?: (groups: Array<{ name: string; documentIds: string[] }>) => void;
  /** Creates a vault document; the Landscape's library keeps a paper with it. */
  onCreateDocument?: (args: { title: string; content: string }) => string | null;
  renderNodeMenuActions?: (conversation: Conversation) => ReactNode;
  connectingConversationId?: string | null;
  onConnectConversation?: (sourceId: string, targetId: string) => void;
  onRemoveConnection?: (sourceId: string, targetId: string) => void;
  /** Give a connection a relation type, change it, or (`null`) make it untyped; `remove` deletes it. */
  onSetRelation?: (args: { sourceId: string; targetId: string; type: DocumentRelationTypeId | null; previousType: DocumentRelationTypeId | null; remove?: boolean }) => void;
  workspaceKey?: string;
  onFocusRequestHandled?: (requestId: number) => void;
  relatedItems?: Array<{ id: string; score: number }>;
  relatedStatus?: string;
  jev?: { userId: string; enabled: boolean; ready: boolean };
  activeConversationId: string;
  conversations: Record<string, Conversation>;
  threads?: ThreadSummary[];
  focusRequest?: {
    conversationId: string;
    requestId: number;
    openReader?: boolean;
    neighborhoodDepth?: number;
    preserveMapMode?: boolean;
    /** Coming back from Document view: show this document in whichever Map tab is open (Map or Focus), selected and centered. */
    keepViewMode?: boolean;
  } | null;
  graphLayouts?: Record<string, GraphNodeLayout>;
  groups: Record<string, ConversationGroup>;
  onActivateConversation: (conversationId: string) => void;
  onAssignGroup: (conversationId: string, groupId: string | null) => void;
  onCreateChildConversation: (conversationId: string) => string | null;
  /** Double-clicking empty Canvas space makes a new note there, at this map position. */
  onCreateNoteAt?: (position: { x: number; y: number }) => void;
  onOpenConversation: (conversationId: string) => void;
  /** Split beside the document: a tapped dot opens in the document instead of the map's own side panel. */
  onSelectBesideDocument?: (conversationId: string) => void;
  /** Zooming in past a full-screen card opens its document; the map keeps its place. */
  onZoomIntoConversation?: (conversationId: string) => void;
  onToggleGroup: (groupId: string) => void;
  /** `replace` saves each layout exactly as given, so an undo can return cards to never placed. */
  onUpdateGraphNodeLayouts?: (
    nextLayouts: Record<string, Partial<GraphNodeLayout>>,
    options?: { replace?: boolean },
  ) => void;
  renderDockedConversation?: (conversationId: string, source: GraphEvidenceRef | undefined, dock: GraphDockControls) => ReactNode;
  renderExpandedConversation?: (conversationId: string) => ReactNode;
  /** The docked document draws the split pane controls in its own header. */
  dockControlsInHeader?: boolean;
  /** The document selected on the map changed (null when nothing is). */
  onSelectionChange?: (conversationId: string | null) => void;
  /**
   * Explore's layout: Tiles and Clusters draw the map's sections (themes, topics, blocks) as a
   * library to browse; Canvas is the map itself. Leave it out and the map has no Layout menu.
   */
  exploreLayout?: ExploreLayout;
  onExploreLayoutChange?: (layout: ExploreLayout) => void;
  /** Where Explore starts, drawn as the first breadcrumb of Tiles and Clusters. */
  exploreSourceMenu?: (onTop: () => void) => ReactNode;
  /** Tiles or Clusters of a public source (Wikipedia, an AI topic), drawn instead of your notes. */
  renderPublicExplore?: (layout: Exclude<ExploreLayout, "canvas" | "space">, leading: ReactNode) => ReactNode;
  /** Offers Roadmap in the Layout menu: the map laid out as a course (the Roadmaps feature). */
  onRoadmapLayout?: () => void;
  /** How the map around one note is drawn: Rings (the note in the middle, its neighbours around it) or the Canvas. */
  aroundLayout?: AroundLayout;
  onAroundLayoutChange?: (layout: AroundLayout) => void;
  /** Draws Rings around a note: the notes for its inner ring, the Layout menu, and how to move the middle. */
  renderAround?: (around: { centerId: string; neighbours: AroundNeighbour[]; leading: ReactNode; select: (id: string) => void }) => ReactNode;
}

/** Where things are on screen, for drawing over the map. */
export interface MapOverlayContext {
  /** A document's card on screen, or null when this view does not draw it. */
  nodeBox(conversationId: string): { x: number; y: number; width: number; height: number } | null;
  /** The circle a document is drawn as on screen, or null when it is drawn as a card (or not drawn). */
  dotBox?(conversationId: string): { x: number; y: number; width: number; height: number } | null;
  /** Open space just right of the documents on the map, on screen. */
  openSpace: { x: number; y: number };
  size: { width: number; height: number };
  /** Pans, without zooming, so a box on screen is in view. */
  reveal(box: { x: number; y: number; width: number; height: number }): void;
  /** The camera these boxes were measured with. The live camera runs ahead of it while a hand pans. */
  viewport?: GraphViewport;
  /** Follows the live camera between renders, so overlays can move in step with the map. */
  subscribeCamera?: (listener: (viewport: GraphViewport) => void) => () => void;
  liveCamera?: () => GraphViewport;
  /** Canvas is zoomed out to themes or topics, where single notes are not shown. */
  zoomedOut?: boolean;
}

/** Split pane controls that the docked document shows in its own header. */
export interface GraphDockControls {
  /** Move handle, pin and (on phones) collapse, for the start of the header. */
  leading: ReactNode;
  pinned: boolean;
  onTogglePin: () => void;
  onClose: () => void;
  /** Shows another document in this panel, such as a child or a parent from the breadcrumbs. */
  onOpenDocument: (conversationId: string) => void;
}

type GraphDockSide = "left" | "right" | "top" | "bottom";
const GRAPH_DOCK_SIDES: GraphDockSide[] = ["left", "right", "top", "bottom"];
const DOCK_SIDE_STORAGE_KEY = "margin-map-dock-side";
const DOCK_SIZE_STORAGE_KEY = "margin-map-dock-size";

function readDockSide(): GraphDockSide {
  try {
    const side = localStorage.getItem(DOCK_SIDE_STORAGE_KEY);
    return GRAPH_DOCK_SIDES.includes(side as GraphDockSide) ? side as GraphDockSide : "right";
  } catch { return "right"; }
}

/** The panel opens at the old maximum: 640 px, or 60% of a smaller map. */
const DEFAULT_DOCK_SIZE = 640;
const DEFAULT_DOCK_SHARE = 0.6;
/** Resizing can widen the panel until only this much map is left. */
const MIN_MAP_BESIDE_DOCK = 120;

/** The panel size the user dragged to, or null for the default. */
function readDockSize(): number | null {
  try {
    const size = Number(localStorage.getItem(DOCK_SIZE_STORAGE_KEY));
    return Number.isFinite(size) && size > 0 ? size : null;
  } catch { return null; }
}

/** The documents a map search found, best first, each once. */
function stageTransform(viewport: GraphViewport) {
  return `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})`;
}
/**
 * The dot grid layer for a camera: one cell larger than the map each way, shifted by the camera
 * within a cell, so a pan only moves it and never repaints it.
 */
function gridStyle(viewport: GraphViewport) {
  // Far out, the grid thins to every 4th (16th…) point, so its dots don't run together into a grey wash.
  let cell = GRAPH_GRID_SIZE * viewport.scale;
  while (cell > 0 && cell < 12) cell *= 4;
  const offsetX = (viewport.x % cell + cell) % cell, offsetY = (viewport.y % cell + cell) % cell;
  return {
    backgroundSize: `${cell}px ${cell}px`,
    height: `calc(100% + ${2 * cell}px)`,
    transform: `translate(${offsetX - cell}px, ${offsetY - cell}px)`,
    width: `calc(100% + ${2 * cell}px)`,
  };
}
/** Moves the grid layer; it is resized only when the zoom changes. */
function placeGrid(element: HTMLElement, viewport: GraphViewport) {
  const style = gridStyle(viewport);
  element.style.transform = style.transform;
  if (element.style.backgroundSize === style.backgroundSize) return;
  element.style.backgroundSize = style.backgroundSize;
  element.style.width = style.width; element.style.height = style.height;
}

function matchedConversationIds(items: Array<{ evidence: { conversationId: string } }>) {
  return [...new Set(items.map((item) => item.evidence.conversationId))];
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(Math.max(value, minimum), maximum);
}


function normalizeWheelDelta(
  delta: number,
  deltaMode: number,
  viewportSize: number,
) {
  if (deltaMode === 1) {
    return delta * 16;
  }

  if (deltaMode === 2) {
    return delta * Math.max(viewportSize, 1);
  }

  return delta;
}

function sampleGraphItems<T>(items: T[], maximumCount: number) {
  if (items.length <= maximumCount) {
    return [...items];
  }

  const sample: T[] = [];
  const step = items.length / maximumCount;

  for (let index = 0; index < maximumCount; index += 1) {
    sample.push(items[Math.floor(index * step)]);
  }

  return sample;
}

function buildConnectorPath(args: {
  endX: number;
  endY: number;
  startX: number;
  startY: number;
}) {
  return curvedGraphConnection(args).path;
}

function getLatestMessage(
  conversation: Conversation,
  role?: "assistant" | "user",
) {
  return [...conversation.messages]
    .reverse()
    .find((message) => role === undefined || message.role === role);
}

function getConversationPreview(conversation: Conversation, length = 124) {
  if (conversation.document) return excerpt(getCurrentDocumentText(conversation), length) || "This document is empty.";
  const standaloneNote = getStandaloneNote(conversation);

  if (standaloneNote) {
    return standaloneNote.content.trim()
      ? excerpt(standaloneNote.content, length)
      : conversation.publicTopic?.description ? excerpt(conversation.publicTopic.description, length) : "This note is empty.";
  }

  const message =
    getLatestMessage(conversation, "assistant") ??
    getLatestMessage(conversation);

  return message
    ? excerpt(message.content, length)
    : "This chat does not have any messages yet.";
}

/** The words a hover card shows: the document's own text, a note's, or a chat's latest answer. */
function getConversationSnippet(conversation: Conversation) {
  const standaloneNote = conversation.document ? null : getStandaloneNote(conversation);
  const message = conversation.document || standaloneNote ? null : getLatestMessage(conversation, "assistant") ?? getLatestMessage(conversation);
  const text = conversation.document ? getCurrentDocumentText(conversation)
    : standaloneNote ? standaloneNote.content || conversation.publicTopic?.description || "" : message?.content ?? "";
  return mapHoverSnippet(text);
}

const MAP_HOVER_CARD_WIDTH = 264;
/** Tallest the card draws: two title lines, four snippet lines and the counts. */
const MAP_HOVER_CARD_HEIGHT = 150;
/** A tapped card adds a line saying a tap opens the document. */
const MAP_TAP_CARD_HEIGHT = 172;

/**
 * A quick look at a circle: title, opening lines and counts, beside the circle
 * and clear of its neighbors where it can be. A resting mouse opens it and it
 * never takes the pointer, so leaving the circle always closes it. A tap opens
 * it on touch screens, and tapping the card opens the document (`onOpen`).
 */
function MapHoverCard({ conversation, anchor, view, obstacles, rightGap, connections, notes, onOpen }: {
  conversation: Conversation; anchor: MapBox; view: { width: number; height: number }; obstacles: MapBox[];
  rightGap: number; connections: number; notes: number; onOpen?: () => void;
}) {
  const snippet = useMemo(() => getConversationSnippet(conversation), [conversation]);
  const width = Math.min(MAP_HOVER_CARD_WIDTH, view.width - 16), height = onOpen ? MAP_TAP_CARD_HEIGHT : MAP_HOVER_CARD_HEIGHT;
  const placement = placeMapHoverCard(anchor, { width, height }, view, obstacles, rightGap);
  const kind = conversation.publicTopic ? "Topic" : conversation.document?.marginNote ? "Margin note"
    : isStandaloneNoteConversation(conversation) ? "Note" : conversation.document ? "Document" : "Chat";
  const counts = [connections ? `${connections} connection${connections === 1 ? "" : "s"}` : "", notes ? `${notes} margin note${notes === 1 ? "" : "s"}` : ""].filter(Boolean);
  const body = <>
    <span className="graph-map-hover-card-kind">{kind}</span>
    <strong>{conversation.title || "Untitled"}</strong>
    <span className={`graph-map-hover-card-snippet${snippet ? "" : " is-empty"}`}>{snippet || (conversation.document || isStandaloneNoteConversation(conversation) ? "Nothing written yet." : "No messages yet.")}</span>
    {counts.length ? <span className="graph-map-hover-card-counts">{counts.join(" · ")}</span> : null}
  </>;
  const style = { left: placement.left, top: placement.top, width, maxHeight: height };
  // The map pans from a press, so a press on the card stays with the card.
  return onOpen ? <button type="button" className="graph-map-hover-card is-tapped" data-side={placement.side} data-graph-ui="true" style={style}
    aria-label={`Open ${conversation.title || "Untitled"}`} onPointerDown={(event) => event.stopPropagation()} onClick={onOpen}>
    {body}
    <span className="graph-map-hover-card-open">Tap to open</span>
  </button> : <div className="graph-map-hover-card" data-side={placement.side} role="tooltip" aria-hidden="true" style={style}>{body}</div>;
}

function getSourceQuote(conversation: Conversation) {
  if (conversation.publicTopic) return `Wikidata · ${conversation.publicTopic.label}`;
  if (isStandaloneNoteConversation(conversation)) {
    return "Standalone workspace note";
  }

  if (!conversation.branchAnchor) {
    return conversation.parentId
      ? "Started directly from this chat"
      : "Root of this discussion";
  }

  return excerpt(
    conversation.branchAnchor.quote || conversation.branchAnchor.prompt,
    132,
  );
}

export function calculateFitViewport(
  scene: ConversationGraphScene,
  viewportElement: Pick<HTMLDivElement, "clientWidth" | "clientHeight">,
  /** False where cards shrink with the camera (Canvas), so none outgrow their spot. */
  cardsGrow = true,
): GraphViewport {
  const availableWidth = Math.max(240, viewportElement.clientWidth - 56);
  const availableHeight = Math.max(220, viewportElement.clientHeight - 48);
  // Saved and topic-organized positions may be negative. Stage dimensions only
  // describe its positive extent, so fit the authored geometry itself.
  const placements = [...scene.nodes, ...scene.groups];
  const bounds = placements.length ? placements.reduce((current, item) => ({
    left: Math.min(current.left, item.x),
    top: Math.min(current.top, item.y),
    right: Math.max(current.right, item.x + item.width),
    bottom: Math.max(current.bottom, item.y + item.height),
  }), { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }) : {
    left: 0, top: 0, right: scene.width, bottom: scene.height,
  };
  const width = Math.max(1, bounds.right - bounds.left);
  const height = Math.max(1, bounds.bottom - bounds.top);
  let scale = clamp(
    Math.min(availableWidth / width, availableHeight / height),
    Number.EPSILON,
    0.96,
  );
  // Zoomed out, cards are drawn larger than their spot on the map. Leave room
  // for the ones on the edges to show whole.
  const widest = scene.nodes.reduce((maximum, node) => Math.max(maximum, node.width), 0);
  const tallest = scene.nodes.reduce((maximum, node) => Math.max(maximum, node.height), 0);
  for (let pass = 0; pass < 2 && cardsGrow; pass++) {
    const growth = readableNodeSize(scale) * scale - scale;
    if (growth <= 0) break;
    scale = clamp(Math.min(
      Math.max(availableWidth / 2, availableWidth - widest * growth) / width,
      Math.max(availableHeight / 2, availableHeight - tallest * growth) / height,
    ), Number.EPSILON, 0.96);
  }

  return {
    scale,
    x: viewportElement.clientWidth / 2 - (bounds.left + width / 2) * scale,
    y: viewportElement.clientHeight / 2 - (bounds.top + height / 2) * scale,
  };
}

function GraphActionIcon({
  name,
}: {
  name: "add" | "collapse" | "dock" | "expand" | "main" | "open";
}) {
  if (name === "add") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M12 5v14M5 12h14" />
      </svg>
    );
  }

  if (name === "collapse") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M6 12h12" />
      </svg>
    );
  }

  if (name === "dock") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <rect height="14" rx="2" width="18" x="3" y="5" />
        <path d="M12 5v14" />
      </svg>
    );
  }

  if (name === "expand") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" />
      </svg>
    );
  }

  if (name === "main") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="m8 4 8 8-8 8" />
      </svg>
    );
  }

  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M5 6.5h14v10H9l-4 3z" />
    </svg>
  );
}

function GraphNodeAction({
  icon,
  label,
  onClick,
  primary = false,
}: {
  icon: "add" | "collapse" | "dock" | "expand" | "main" | "open";
  label: string;
  onClick: () => void;
  primary?: boolean;
}) {
  return (
    <button
      aria-label={label}
      className={
        primary
          ? "conversation-graph-node-action is-primary"
          : "conversation-graph-node-action"
      }
      onClick={(event) => {
        event.stopPropagation();
        event.currentTarget.closest("details.graph-node-more")?.removeAttribute("open");
        onClick();
      }}
      title={label}
      type="button"
    >
      <GraphActionIcon name={icon} />
    </button>
  );
}

// Camera changes only affect the card shell; parsing text and rendering editors
// waits for admission to the viewport and stays memoized while zooming.
const GraphNodeReader = memo(function GraphNodeReader({ conversation, renderContent }: {
  conversation: Conversation;
  renderContent?: (conversationId: string) => ReactNode;
}) {
  return renderContent?.(conversation.id) ?? <p className="conversation-graph-reader-empty">
    {getCurrentDocumentText(conversation) || getStandaloneNote(conversation)?.content || conversation.messages.map((message) => message.content).join("\n\n") || "This document is empty."}
  </p>;
});

const GraphNodePreview = memo(function GraphNodePreview({ conversation, extended }: { conversation: Conversation; extended: boolean }) {
  const isNote = isStandaloneNoteConversation(conversation);
  return <>
    <span className="conversation-graph-node-source-label">{conversation.publicTopic ? "Public topic · Your private notes" : isNote ? conversation.parentId ? "Child note" : "Workspace note" : conversation.parentId ? "Branched from" : "Discussion"}</span>
    {conversation.branchAnchor ? <blockquote>{getSourceQuote(conversation)}</blockquote> : null}
    <p>{getConversationPreview(conversation, extended ? 600 : 124)}</p>
  </>;
});

function GraphNodeSkeleton() {
  return <div className="graph-node-content-skeleton" role="status" aria-label="Loading document content">
    <span /><span /><span /><span /><span />
  </div>;
}

/** A card's family look; Clusters swaps in the hue of the cluster it sits in. */
function familyStyle(styles: Map<string, MapFamilyStyle>, clusterHueById: Map<string, number | null> | null, id: string): MapFamilyStyle | undefined {
  const style = styles.get(id);
  if (!style || !clusterHueById?.has(id)) return style;
  return { ...style, hue: clusterHueById.get(id)! };
}

function GraphNodeBase({
  zoomScale,
  screenFootprint,
  isConnectionCenter = false,
  isPinned = false,
  isSpaced,
  renderMenuActions,
  renderActions,
  activeConversationId,
  categoryLabel,
  conversation,
  family,
  color,
  lensDimmed = false,
  searchMatch = false,
  spotlightHeat,
  spotlightNear = false,
  lineFocus = false,
  relationFaded = false,
  onHover,
  hoverIntent,
  detailLevel,
  group,
  groups,
  isMoving,
  isMultiSelected,
  isSelected,
  isSelectionMode,
  multiSelectionSize,
  onAddChild,
  onAssignGroup,
  onCollapse,
  onDock,
  onExpand,
  onMakeMain,
  onFocus,
  onSource,
  onMoveStart,
  onBodyPress,
  onLinkStart,
  onOpen,
  onSelect,
  placement,
  contentReady,
  renderReader,
  semanticLevel,
  zoomThroughProgress,
  dot,
}: {
  /** Extra buttons on the card's toolbar and in its ••• menu, drawn here so a card only redraws when its own props change. */
  renderActions?: (conversation: Conversation) => ReactNode;
  renderMenuActions?: (conversation: Conversation) => ReactNode;
  zoomScale: number;
  screenFootprint?: { width: number; height: number; titleFontSize?: number; titleLines?: number };
  isConnectionCenter?: boolean;
  isPinned?: boolean;
  isSpaced?: boolean;
  activeConversationId: string;
  categoryLabel?: string;
  conversation: Conversation;
  /** Parents draw larger than children, and a family shares a hue. */
  family?: MapFamilyStyle;
  /** The map's Color by color, overriding the family hue; null is neutral, undefined keeps the family's. */
  color?: string | null;
  /** Outside the map's filters: drawn grey but kept for orientation, and skipped by Tab. */
  lensDimmed?: boolean;
  /** Found by the map search: lit so the eye finds it among the rest. */
  searchMatch?: boolean;
  /** Lit by Show on Map, brighter the stronger the match. */
  spotlightHeat?: SpotlightHeat;
  /** Linked to a lit document, so kept faintly in view. */
  spotlightNear?: boolean;
  /** Its lines are the ones drawn on a busy map. */
  lineFocus?: boolean;
  /** Not linked to the hovered or selected circle, so it fades back. */
  relationFaded?: boolean;
  onHover?: (conversationId: string | null) => void;
  /** A circle shows its snippet card when the mouse rests on it. */
  hoverIntent?: MapHoverIntent;
  detailLevel: ConversationGraphDetail;
  group: ConversationGroup | null;
  groups: Record<string, ConversationGroup>;
  isMoving: boolean;
  isMultiSelected: boolean;
  isSelected: boolean;
  isSelectionMode: boolean;
  multiSelectionSize: number;
  onAddChild: (conversationId: string) => void;
  onAssignGroup: (conversationId: string, groupId: string | null) => void;
  onCollapse: (conversationId: string) => void;
  onDock: (conversationId: string) => void;
  onExpand: (conversationId: string) => void;
  onMakeMain: (conversationId: string) => void;
  onFocus: (conversationId: string) => void;
  onSource: (conversationId: string) => void;
  onMoveStart: (
    event: ReactPointerEvent<HTMLButtonElement>,
    conversationId: string,
  ) => void;
  /** Dragging from the card's edge handle to another card links the two. */
  onLinkStart?: (
    event: ReactPointerEvent<HTMLButtonElement>,
    conversationId: string,
  ) => void;
  /** Pressing the card itself; on Canvas, dragging from here moves the card. */
  onBodyPress?: (
    event: ReactPointerEvent<HTMLButtonElement>,
    conversationId: string,
  ) => void;
  onOpen: (conversationId: string) => void;
  onSelect: (conversationId: string) => void;
  placement: ConversationGraphNodePlacement;
  contentReady: boolean;
  renderReader?: (conversationId: string) => ReactNode;
  semanticLevel: ConversationGraphSemanticLevel;
  /** How close zooming is to opening this card's document, 0 to 1. */
  zoomThroughProgress?: number;
  /** Drawn as a circle sized by connections with the title below; `titleMax` cuts a title that would reach a neighbor. */
  dot?: MapDotStyle;
}) {
  const isPreview = detailLevel === "preview";
  const isReader = detailLevel === "reader";
  const isNote = isStandaloneNoteConversation(conversation);
  const articleRef = useRef<HTMLElement>(null);
  // Tab skips cards outside the filters, so it steps through the matches.
  useLayoutEffect(() => {
    for (const element of articleRef.current?.querySelectorAll<HTMLElement>("button, summary, a[href], select") ?? []) {
      if (lensDimmed) element.tabIndex = -1; else element.removeAttribute("tabindex");
    }
  }, [lensDimmed, detailLevel]);
  const familyColor = color !== undefined ? color : family?.hue != null ? `hsl(${family.hue} 58% 48%)` : null;
  const moveLabel =
    isMultiSelected && multiSelectionSize > 1
      ? `Move ${multiSelectionSize} selected chats`
      : `Move ${conversation.title}`;
  const nodeStyle = {
    height: `${screenFootprint?.height ?? placement.height}px`,
    left: `${placement.x + (placement.width - (screenFootprint?.width ?? placement.width)) / 2}px`,
    top: `${placement.y + (placement.height - (screenFootprint?.height ?? placement.height)) / 2}px`,
    width: `${screenFootprint?.width ?? placement.width}px`,
    // Opened previews and readers keep full size; overview cards size by family depth.
    // Circles size by connections instead, so every title below them reads at one size.
    transform: `scale(${(screenFootprint ? 1 / zoomScale : readableNodeSize(zoomScale, isPreview || isReader)) * (isPreview || isReader || dot ? 1 : family?.size ?? 1)})`,
    "--map-dot-size": dot ? `${dot.diameter}px` : undefined,
    "--map-dot-title-max": dot?.titleMax !== undefined ? `${dot.titleMax}px` : undefined,
    "--map-dot-title-lines": dot?.titleLines,
    "--map-family-color": familyColor ?? undefined,
    "--map-card-title-size": screenFootprint?.titleFontSize ? `${screenFootprint.titleFontSize}px` : undefined,
    "--map-card-title-lines": screenFootprint?.titleLines,
    "--zoom-through-progress": zoomThroughProgress,
  } as CSSProperties;
  const nodeType =
    conversation.publicTopic ? "Saved topic" : isNote
      ? "Note"
      : conversation.parentId ? "Branch chat" : "Chat";

  return (
    <article
      className={[
        "conversation-graph-node",
        screenFootprint && !dot ? "is-group-compact" : "",
        screenFootprint?.titleLines === 0 || dot?.titleMax === 0 ? "is-title-hidden" : "",
        isConnectionCenter ? "is-connection-center" : "",
        isSpaced ? "is-group-spread" : "",
        isSelected ? "is-selected" : "",
        isPreview ? "is-preview" : "",
        isReader ? "is-reader" : "",
        isMoving ? "is-moving" : "",
        isMultiSelected ? "is-multi-selected" : "",
        isNote ? "is-note" : "",
        // A margin note the AI started (a Thinks with you question, maybe with your answer under it) draws purple,
        // so a thread of questions and answers reads at a glance.
        isAIQuestionNote(conversation) ? "is-ai-note" : "",
        // Public sources you kept (Wikipedia and other topics) draw hollow, your own notes filled.
        conversation.publicTopic ? "is-public" : "",
        lensDimmed ? "is-lens-dimmed" : "",
        searchMatch ? "is-search-match" : "",
        spotlightHeat ? `is-spotlight is-spotlight-heat-${spotlightHeat}` : "",
        spotlightNear ? "is-spotlight-near" : "",
        lineFocus ? "is-line-focus" : "",
        dot && relationFaded ? "is-relation-faded" : "",
        `is-semantic-${semanticLevel}`,
        conversation.id === activeConversationId ? "is-current-main" : "",
        zoomThroughProgress !== undefined ? "is-zooming-through" : "",
        dot ? "is-dot" : "",
        dot?.bold ? "is-dot-bold" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-conversation-id={conversation.id}
      data-family-depth={family ? Math.min(family.depth, 2) : undefined}
      data-family-colored={familyColor !== null || undefined}
      data-network-pinned={isPinned || undefined}
      data-graph-detail={detailLevel}
      data-graph-content={isPreview || isReader ? contentReady ? "ready" : "loading" : undefined}
      data-multi-selected={isMultiSelected ? "true" : undefined}
      onPointerEnter={onHover || hoverIntent ? (event) => { onHover?.(conversation.id); if (hoverIntent && event.pointerType !== "touch") hoverIntent.move(conversation.id, event.clientX, event.clientY); } : undefined}
      onPointerMove={hoverIntent ? (event) => { if (event.pointerType !== "touch" && !event.buttons) hoverIntent.move(conversation.id, event.clientX, event.clientY); } : undefined}
      onPointerLeave={onHover || hoverIntent ? () => { onHover?.(null); hoverIntent?.leave(conversation.id); } : undefined}
      ref={articleRef}
      style={nodeStyle}
    >
      <button
        aria-label={moveLabel}
        className="conversation-graph-node-move-handle"
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => onMoveStart(event, conversation.id)}
        title={moveLabel}
        type="button"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="m12 3-3 3m3-3 3 3M12 3v18m0 0-3-3m3 3 3-3M3 12l3-3m-3 3 3 3M3 12h18m0 0-3-3m3 3-3 3" />
        </svg>
      </button>

      {onLinkStart ? <button
        aria-label={`Link ${conversation.title} to another card`}
        className="conversation-graph-node-link-handle"
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => onLinkStart(event, conversation.id)}
        title="Drag to another card to link them"
        type="button"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12h14m-5-5 5 5-5 5" /></svg>
      </button> : null}

      <button
        aria-label={`${isSelectionMode ? "Select" : "Preview"} ${conversation.title}`}
        aria-pressed={isSelectionMode ? isMultiSelected : isSelected}
        className="conversation-graph-node-select"
        onClick={() => onSelect(conversation.id)}
        onPointerDown={onBodyPress ? (event) => onBodyPress(event, conversation.id) : undefined}
        title={dot?.titleMax !== undefined && !hoverIntent ? conversation.title : undefined}
        type="button"
      >
        <span className="conversation-graph-node-head">
          {dot ? <span aria-hidden="true" className="conversation-graph-node-dot" /> : null}
          <span className="conversation-graph-node-kicker">
            <span>{nodeType}</span>
            {categoryLabel ? <span className="conversation-graph-node-category">{categoryLabel}</span> : null}
            {group ? (
              <span className="conversation-graph-node-group">
                <span
                  aria-hidden="true"
                  style={{ backgroundColor: group.color }}
                />
                {group.name}
              </span>
            ) : null}
            {conversation.id === activeConversationId ? (
              <span aria-hidden="true" className="conversation-graph-main-dot" />
            ) : null}
          </span>
          <strong>{conversation.title}</strong>
        </span>

      </button>

      <div
        aria-label={`Actions for ${conversation.title}`}
        className="conversation-graph-node-actions"
        role="toolbar"
      >
        <GraphNodeAction icon="open" label={`Open ${conversation.title} in chat view`} onClick={() => onOpen(conversation.id)} primary />
        {renderActions?.(conversation)}
        <DismissibleDetails className="graph-node-more" onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); event.currentTarget.open = false; event.currentTarget.querySelector<HTMLElement>("summary")?.focus(); } }} onClick={(event) => event.stopPropagation()}>
          <summary aria-label={`More actions for ${conversation.title}`} title="More actions">•••</summary>
          <div>
        {renderMenuActions?.(conversation)}
        {!isNote ? (
          <GraphNodeAction
            icon="add"
            label={`Add child chat to ${conversation.title}`}
            onClick={() => onAddChild(conversation.id)}
            primary
          />
        ) : null}
        <GraphNodeAction
          icon={isReader ? "collapse" : "expand"}
          label={
            isReader
              ? `Minimize ${conversation.title}`
              : `Expand ${conversation.title}`
          }
          onClick={
            () => (isReader ? onCollapse(conversation.id) : onExpand(conversation.id))
          }
        />
        <GraphNodeAction
          icon="dock"
          label={`Dock ${conversation.title} in split view`}
          onClick={() => onDock(conversation.id)}
        />
        {!isNote && conversation.id !== activeConversationId ? (
          <GraphNodeAction
            icon="main"
            label={`Make ${conversation.title} the main chat`}
            onClick={() => onMakeMain(conversation.id)}
          />
        ) : null}
        <ConversationGroupSelect
          className="is-graph"
          conversationId={conversation.id}
          groups={groups}
          onAssign={onAssignGroup}
        />
          </div>
        </DismissibleDetails>
      </div>

      {(isPreview || isReader) && !contentReady ? <GraphNodeSkeleton /> : null}

      {isPreview && contentReady ? (
        <div className="conversation-graph-node-preview">
          <GraphNodePreview conversation={conversation} extended={Boolean(screenFootprint)} />
          {!screenFootprint ? <div className="graph-map-preview-actions">
            <button type="button" onClick={() => onFocus(conversation.id)}>Focus here</button>
            {conversation.parentId ? <button type="button" onClick={() => onSource(conversation.id)}>Show source</button> : null}
          </div> : null}
        </div>
      ) : null}

      {isReader && contentReady ? (
        <div
          className="conversation-graph-node-reader"
          data-graph-reader-scroll="true"
        >
          <GraphNodeReader conversation={conversation} renderContent={renderReader} />
        </div>
      ) : null}
    </article>
  );
}

export interface MapDotStyle { diameter: number; bold: boolean; titleMax?: number; titleLines?: number }

type GraphNodeProps = Parameters<typeof GraphNodeBase>[0];

/** The per-card callbacks the map hands every card; see nodeHandlersRef. */
type GraphNodeHandlers = {
  addChild: (id: string) => void;
  dock: (id: string) => void;
  expand: (id: string) => void;
  moveStart: (event: ReactPointerEvent<HTMLButtonElement>, id: string) => void;
  bodyPress: (event: ReactPointerEvent<HTMLButtonElement>, id: string) => void;
  linkStart: (event: ReactPointerEvent<HTMLButtonElement>, id: string) => void;
  focus: (id: string) => void;
  source: (id: string) => void;
  select: (id: string) => void;
  collapse: (id: string) => void;
};

/** Props the map rebuilds every render; equal when their fields are. */
const GRAPH_NODE_VALUE_PROPS = new Set<keyof GraphNodeProps>(["dot", "family", "screenFootprint"]);

function sameFields(a: Record<string, unknown> | undefined, b: Record<string, unknown> | undefined) {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/**
 * A pan or a zoom step redraws the map, but a card whose own props are unchanged keeps
 * its DOM. Dots are compared without their bounds, which the card does not draw.
 */
function areGraphNodePropsEqual(previous: GraphNodeProps, next: GraphNodeProps) {
  const keys = Object.keys(next) as (keyof GraphNodeProps)[];
  if (keys.length !== Object.keys(previous).length) return false;
  for (const key of keys) {
    if (key === "dot") {
      const a = previous.dot, b = next.dot;
      if (a !== b && !(a && b && a.diameter === b.diameter && a.bold === b.bold && a.titleMax === b.titleMax && a.titleLines === b.titleLines)) return false;
    } else if (GRAPH_NODE_VALUE_PROPS.has(key)) {
      if (!sameFields(previous[key] as Record<string, unknown> | undefined, next[key] as Record<string, unknown> | undefined)) return false;
    } else if (previous[key] !== next[key]) return false;
  }
  return true;
}

const GraphNode = memo(GraphNodeBase, areGraphNodePropsEqual);

function GraphGroupRegion({
  collapsed,
  group,
  onOpen,
  onToggle,
  placement,
}: {
  collapsed: boolean;
  group: ConversationGroup;
  onOpen: (placement: ConversationGraphGroupPlacement) => void;
  onToggle: (groupId: string) => void;
  placement: ConversationGraphGroupPlacement;
}) {
  if (collapsed) {
    const width = Math.min(300, Math.max(230, placement.width * 0.56));
    const height = 112;
    const style = {
      "--conversation-group-color": group.color,
      height: `${height}px`,
      left: `${placement.x + (placement.width - width) / 2}px`,
      top: `${placement.y + (placement.height - height) / 2}px`,
      width: `${width}px`,
    } as CSSProperties;

    return (
      <article className="conversation-graph-group-node" style={style}>
        <button
          onClick={() => onOpen(placement)}
          type="button"
        >
          <span className="conversation-graph-group-node-kicker">
            Group · {placement.conversationIds.length} chats
          </span>
          <strong>{group.name}</strong>
          <span>Explore group</span>
        </button>
      </article>
    );
  }

  return (
    <section
      aria-label={`Group ${group.name}`}
      className="conversation-graph-group-hull"
      style={
        {
          "--conversation-group-color": group.color,
          height: `${placement.height}px`,
          left: `${placement.x}px`,
          top: `${placement.y}px`,
          width: `${placement.width}px`,
        } as CSSProperties
      }
    >
      <button onClick={() => onToggle(group.id)} type="button">
        <span aria-hidden="true" />
        <strong>{group.name}</strong>
        <small>{placement.conversationIds.length}</small>
        <span aria-hidden="true">−</span>
      </button>
    </section>
  );
}

export default function ConversationGraphView({
  toolbarLeading,
  exploreLeading,
  exploreActions,
  onOpenSearch,
  toolbarLayout,
  renderExploreOverlay,
  toolbarTrailing,
  menuItems,
  menuFooter,
  scopeRequest,
  scopeHidden,
  exploreLayout,
  exploreSourceMenu,
  renderPublicExplore,
  onRoadmapLayout,
  onExploreLayoutChange,
  aroundLayout,
  onAroundLayoutChange,
  renderAround,
  renderSearchFallback,
  onSearchSubmit,
  searchRequest,
  searchPlaceholder = "Search this map…",
  spotlight = null,
  onClearSpotlight,
  onSelectionChange,
  renderMapOverlay,
  explorerContainer,
  onOpenExplorer,
  onFocusCanvas,
  isVisible = true,
  covered = false,
  resizing = false,
  renderNodeActions,
  onTopicGroups,
  onCreateDocument,
  renderNodeMenuActions,
  connectingConversationId,
  onConnectConversation,
  onRemoveConnection,
  onSetRelation,
  workspaceKey,
  onFocusRequestHandled,
  relatedItems = EMPTY_RELATED_ITEMS,
  relatedStatus = "off",
  jev,
  activeConversationId,
  conversations,
  threads,
  focusRequest = null,
  graphLayouts = EMPTY_GRAPH_LAYOUTS,
  groups,
  onActivateConversation,
  onAssignGroup,
  onCreateChildConversation,
  onCreateNoteAt,
  onOpenConversation,
  onSelectBesideDocument,
  onZoomIntoConversation,
  onToggleGroup,
  onUpdateGraphNodeLayouts,
  renderDockedConversation,
  renderExpandedConversation,
  dockControlsInHeader = false,
}: ConversationGraphViewProps) {
  const mapTools = useFeature("mapTools");
  const groupSemantics = useJevGroupCategories({ userId: jev?.userId ?? "", enabled: !!jev?.enabled,
    ready: !!jev?.ready && isVisible, conversations, groups });
  const territoryGroups = useMemo(() => Object.fromEntries(groupSemantics.orderedGroupIds
    .filter((id) => groups[id]).map((id) => [id, groups[id]])), [groups, groupSemantics.orderedGroupIds]);
  const navigationHook = useGraphExplorationNavigation(workspaceKey);
  // A camera moved by hand reaches React a little later (see setCamera); a
  // step into history must not record where React thought the camera was.
  const cameraCommitRef = useRef({ frame: 0, at: 0, pending: false, moved: false });
  const flushCameraRef = useRef<() => void>(() => {});
  const navigation = useMemo(() => ({
    ...navigationHook,
    navigate: (...args: Parameters<typeof navigationHook.navigate>) => { flushCameraRef.current(); navigationHook.navigate(...args); },
    back: () => { flushCameraRef.current(); navigationHook.back(); },
    forward: () => { flushCameraRef.current(); navigationHook.forward(); },
  }), [navigationHook]);
  const { scope, selectedConversationId, detailLevel, dockedConversationId, viewport, source, query, expandedGroups, showRelated, focusedTerritoryId, focusedTerritoryScale } = navigation.state;
  const viewMode = getGraphViewMode(navigation.state);
  const isCanvasMode = navigation.state.viewMode === "canvas";
  const isNetworkMode = navigation.state.viewMode === "network";
  const isClustersMode = navigation.state.viewMode === "clusters";
  // The Map puts documents in boxes by topic, by your groups, or not at all; the setting is per device.
  const [canvasGrouping, setCanvasGroupingState] = useState<CanvasGrouping>(() => readCanvasGrouping(workspaceKey));
  const setCanvasGrouping = useCallback((next: CanvasGrouping) => { setCanvasGroupingState(next); writeStoredJson(workspaceKey && `${CANVAS_GROUPING_KEY}:${workspaceKey}`, next); }, [workspaceKey]);
  // Topics on the Map are the clusters found from links and meaning, drawn as boxes.
  // Tiles and Clusters show the map's topics as a library, whatever the Map groups its boxes by.
  // The map around one document (beside the page, or Note/Around) has no themes or topic boxes to file into
  // sections, so the library came up empty ("0 notes") over the map and hid its scope switch: it stays the map.
  const libraryActive = !!exploreLayout && exploreLayout !== "canvas" && exploreLayout !== "tree" && !scopeHidden && navigation.state.contentLens !== "concepts"
    && scope.kind !== "focus";
  // Around one note (not the Note family view), Explore draws Rings unless Canvas was picked there.
  // Rings are your notes; on Wikipedia or an AI topic Explore draws that source instead.
  const aroundRingsOffered = Boolean(renderAround && onAroundLayoutChange && exploreLayout && onExploreLayoutChange) && !scopeHidden
    && !renderPublicExplore && navigation.state.contentLens !== "concepts";
  const ringsActive = aroundRingsOffered && aroundLayout === "rings" && scope.kind === "focus" && navigation.state.documentLayoutMode !== "family";
  const topicsGrouping = canvasGrouping === "topics" || libraryActive;
  const canvasTopics = isCanvasMode && navigation.state.contentLens !== "concepts" && topicsGrouping;
  const findsTopics = (isClustersMode || canvasTopics) && !covered;
  // AI categories: the AI files each document under a category, drawn as boxes.
  const canvasMuse = isCanvasMode && !covered && navigation.state.contentLens !== "concepts" && canvasGrouping === "muse";
  const isLineageMode = navigation.state.viewMode === "lineage";
  const isLandscapeMode = navigation.state.viewMode === "landscape";
  const panelView = isGraphPanelMode(viewMode) || navigation.state.contentLens === "concepts";
  const showBranches = isLineageMode || navigation.state.relationKinds.includes("branch");
  const showLinks = !isLineageMode && navigation.state.relationKinds.includes("link");
  const focusedNodeId = scope.kind === "focus" ? scope.conversationId : null;
  const documentsOnly = !isCanvasMode && (navigation.state.overviewPresentation === "documents" || !!focusedNodeId || isNetworkMode || isClustersMode || isLineageMode || isLandscapeMode);
  // Tidy up rewrites saved positions, so it only appears where they are shown.
  // Views that compute their own positions offer a Layout choice instead,
  // except Clusters and Network, whose layouts can't be reshaped.
  const showTidyUp = isCanvasMode && !panelView;
  const showLayoutPicker = documentsOnly && !panelView && !isClustersMode && !isNetworkMode;
  const setSelectedConversationId = (id: string | null) => navigation.update({ selectedConversationId: id });
  const reportSelection = useEffectEvent((id: string | null) => onSelectionChange?.(id));
  useEffect(() => { reportSelection(selectedConversationId ?? null); }, [selectedConversationId]);
  const setDetailLevel = (value: ConversationGraphDetail) => navigation.update({ detailLevel: value });
  const setDockedConversationId = (id: string | null) => navigation.update({ dockedConversationId: id, source: null });
  const setViewport = navigation.update;
  const [concepts, setConcepts] = useState<GraphConcept[]>(() => workspaceKey ? readGraphConcepts(workspaceKey) : []);
  const [lens, setLensState] = useState<MapLens>(() => readStoredJson(workspaceKey && `margin-map-lens:${workspaceKey}`, readMapLens, EMPTY_MAP_LENS));
  const [savedLenses, setSavedLensesState] = useState<SavedMapLens[]>(() => readStoredJson(workspaceKey && `margin-map-saved-lenses:${workspaceKey}`,
    (value) => Array.isArray(value) ? value.filter((item) => item && typeof item.id === "string" && typeof item.name === "string").map((item) => ({ ...item, ...readMapLens(item) })) : [], []));
  const [lensOpen, setLensOpen] = useState(() => lens.filters.length > 0);
  const setLens = useCallback((next: MapLens) => { setLensState(next); writeStoredJson(workspaceKey && `margin-map-lens:${workspaceKey}`, next); }, [workspaceKey]);
  const setSavedLenses = useCallback((next: SavedMapLens[]) => { setSavedLensesState(next); writeStoredJson(workspaceKey && `margin-map-saved-lenses:${workspaceKey}`, next); }, [workspaceKey]);
  const [colorBy, setColorByState] = useState<MapColorBy>(() => readStoredJson(workspaceKey && `margin-map-color-by:${workspaceKey}`, readMapColorBy, "family"));
  const setColorBy = useCallback((next: MapColorBy) => { setColorByState(next); writeStoredJson(workspaceKey && `margin-map-color-by:${workspaceKey}`, next); }, [workspaceKey]);
  // The minimap is off until someone asks for it; the setting is per device.
  const [minimapEnabled, setMinimapEnabledState] = useState(() => readStoredJson(MINIMAP_STORAGE_KEY, (value) => value === true, false));
  const setMinimapEnabled = (next: boolean) => { setMinimapEnabledState(next); writeStoredJson(MINIMAP_STORAGE_KEY, next); };
  // "auto": on a busy map, only the selected or hovered document's links are drawn and the rest are bundled.
  const [linesMode, setLinesModeState] = useState<"auto" | "all">(() => readStoredJson(LINES_STORAGE_KEY, (value) => value === "all" ? "all" : "auto", "auto"));
  const setLinesMode = (next: "auto" | "all") => { setLinesModeState(next); writeStoredJson(LINES_STORAGE_KEY, next); };
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  // The link lens: a circle that follows the mouse and shows only the lines inside it, with their names.
  const [linkLensEnabled, setLinkLensEnabledState] = useState(() => readStoredJson(LINK_LENS_STORAGE_KEY, (value) => value === true, false));
  const setLinkLensEnabled = (next: boolean) => { setLinkLensEnabledState(next); writeStoredJson(LINK_LENS_STORAGE_KEY, next); };
  const [linkLensPoint, setLinkLensPoint] = useState<{ x: number; y: number } | null>(null);
  const hoverTimerRef = useRef(0);
  const tracksHoverRef = useRef(false);
  // Hovering only matters while circles fade around it or a busy map hides lines, so it re-renders nothing otherwise.
  const hoverCard = useCallback((id: string | null) => {
    window.clearTimeout(hoverTimerRef.current);
    if (!tracksHoverRef.current && id) return;
    hoverTimerRef.current = window.setTimeout(() => setHoveredId(id), id ? 60 : 120);
  }, []);
  useEffect(() => () => window.clearTimeout(hoverTimerRef.current), []);
  const nodeHandlersRef = useRef<GraphNodeHandlers>(null!);
  const nodeHandlers = useMemo<GraphNodeHandlers>(() => ({
    addChild: (id) => nodeHandlersRef.current.addChild(id),
    dock: (id) => nodeHandlersRef.current.dock(id),
    expand: (id) => nodeHandlersRef.current.expand(id),
    moveStart: (event, id) => nodeHandlersRef.current.moveStart(event, id),
    bodyPress: (event, id) => nodeHandlersRef.current.bodyPress(event, id),
    linkStart: (event, id) => nodeHandlersRef.current.linkStart(event, id),
    focus: (id) => nodeHandlersRef.current.focus(id),
    source: (id) => nodeHandlersRef.current.source(id),
    select: (id) => nodeHandlersRef.current.select(id),
    collapse: (id) => nodeHandlersRef.current.collapse(id),
  }), []);
  // The circle whose snippet card is open; see createMapHoverIntent for when it opens.
  const [snippetId, setSnippetId] = useState<string | null>(null);
  // On touch screens a tap opens the card instead of a resting pointer, and the card stays until the next tap.
  const [snippetTapped, setSnippetTapped] = useState(false);
  const lastPointerTypeRef = useRef("mouse");
  const [hoverIntent] = useState(() => createMapHoverIntent((id) => { setSnippetTapped(false); setSnippetId(id); }));
  useEffect(() => () => hoverIntent.dispose(), [hoverIntent]);
  const [conceptSaveError, setConceptSaveError] = useState(false);
  const [inspectedEdge, setInspectedEdge] = useState<GraphAggregatedEdge | null>(null);
  /** A cluster (or group of clusters) whose details fill the side panel. */
  const [inspectedClusterId, setInspectedClusterId] = useState<string | null>(null);
  const [inspectedPersonalConnection, setInspectedPersonalConnection] = useState<[string, string] | null>(null);
  const [inspectedRelationId, setInspectedRelationId] = useState<string | null>(null);
  const [inspectedOverviewSources, setInspectedOverviewSources] = useState<string[]>([]);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const explorerRef = useRef<HTMLDivElement>(null);
  const explorerTriggerRef = useRef<HTMLButtonElement>(null);
  useOutsideDismiss(searchOpen, () => setSearchOpen(false), searchRef);
  useOutsideDismiss(explorerOpen && !explorerContainer, () => setExplorerOpen(false), explorerRef, explorerTriggerRef);
  const deferredQuery = useDeferredValue(query);
  const dockBodyRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const keyboardHintId = useId();
  const [dockWidth, setDockWidth] = useState<number | null>(readDockSize);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [dockSide, setDockSide] = useState<GraphDockSide>(readDockSide);
  const dockMoveRef = useRef<{ pointerId: number; clientX: number; clientY: number; moved: boolean } | null>(null);
  const [dockDropEdge, setDockDropEdge] = useState<GraphDockSide | null>(null);
  const [dockMoveOpen, setDockMoveOpen] = useState(false);
  const dockMoveTriggerRef = useRef<HTMLButtonElement>(null);
  const dockMoveMenuRef = useRef<HTMLDivElement>(null);
  useOutsideDismiss(dockMoveOpen, () => setDockMoveOpen(false), dockMoveMenuRef, dockMoveTriggerRef);
  const phoneDock = usePhoneDockLayout();
  // A phone's panel fills the bottom half upright and the right half sideways, sized apart from the computer's.
  const activeDockSide: GraphDockSide = phoneDock === "portrait" ? "bottom" : phoneDock === "landscape" ? "right" : dockSide;
  const [phoneDockSize, setPhoneDockSize] = useState<number | null>(null);
  useEffect(() => setPhoneDockSize(null), [phoneDock]);
  const dockVertical = activeDockSide === "top" || activeDockSide === "bottom";
  const dockResizeRef = useRef<{ pointerId: number; client: number; size: number } | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const viewportStateRef = useRef<GraphViewport>(viewport);
  // The camera React knows. A viewport set from elsewhere (Back, a restored
  // location) replaces the live one; one this component committed itself may
  // already be behind the stage, which moved on since.
  const committedViewportRef = useRef<GraphViewport>(viewport);
  if (committedViewportRef.current !== viewport) { committedViewportRef.current = viewport; viewportStateRef.current = viewport; }
  const positionedInitialSceneRef = useRef(navigation.restored);
  const [initialSceneFitted, setInitialSceneFitted] = useState(navigation.restored);
  const revealedSelectionKeyRef = useRef<string | null>(navigation.restored && selectedConversationId ? `${selectedConversationId}:${detailLevel}` : null);
  const preserveSelectionViewRef = useRef<string | null>(null);
  // The document last picked by a click on the map. A click only highlights it, its links and their
  // lines: the camera stays exactly where it is, and the map doesn't re-centre on it (Jon 2026-12-14).
  // Zooming to it stays an explicit step (the Around switch, Fit, double-click to read).
  const pickedOnMapRef = useRef<string | null>(null);
  const handledFocusRequestIdRef = useRef<number | null>(null);
  const restoringHistoryRef = useRef(false);
  const [restoreRevision, setRestoreRevision] = useState(0);
  const [viewportSize, setViewportSize] = useState({ height: 0, width: 0 });
  // The size layouts are made for. It is the measured size, except while the map's box is
  // dragged to a new size: then it stays as it was, and the layouts run once when the drag ends.
  const layoutSizeRef = useRef(viewportSize);
  if (!resizing || !layoutSizeRef.current.width) layoutSizeRef.current = viewportSize;
  const layoutSize = layoutSizeRef.current;
  const [isPanning, setIsPanning] = useState(false);
  const backgroundPressRef = useRef<{ pointerId: number; x: number; y: number; moved: boolean; territoryId?: string } | null>(null);
  const touchPointersRef = useRef(new Map<number, GraphPointer>());
  const suppressTouchClickRef = useRef(false);
  // A mouse press on a Canvas card becomes a move once it travels a few
  // pixels; a press that stays put is still a click that previews the card.
  const cardPressRef = useRef<{ pointerId: number; x: number; y: number; conversationId: string; target: HTMLElement } | null>(null);
  const suppressCardClickRef = useRef(false);
  /** Dragging a link from one Canvas card toward another, in viewport pixels. */
  const [linkDrag, setLinkDrag] = useState<{ pointerId: number; sourceId: string; x: number; y: number; targetId: string | null } | null>(null);
  const linkDragRef = useRef(linkDrag);
  linkDragRef.current = linkDrag;
  const [isMultiSelectActive, setIsMultiSelectActive] = useState(false);
  const [multiSelectedConversationIds, setMultiSelectedConversationIds] =
    useState<Set<string>>(() => new Set());
  const [marqueeBounds, setMarqueeBounds] =
    useState<GraphSelectionBounds | null>(null);
  const [isAutoArranging, setIsAutoArranging] = useState(false);
  const [autoArrangeError, setAutoArrangeError] = useState<string | null>(null);
  const [fitAfterArrange, setFitAfterArrange] = useState(false);
  // Positions Tidy up replaced, so one Undo puts hand-placed cards back.
  const [tidyUndo, setTidyUndo] = useState<Record<string, GraphNodeLayout> | null>(null);
  const fitAsOverviewRef = useRef(false);
  const [movingNodePosition, setMovingNodePosition] = useState<GraphNodeMove | null>(null);
  const movingConversationIds = useMemo(
    () => new Set(movingNodePosition?.conversationIds),
    [movingNodePosition?.conversationIds],
  );
  const activeConversation = conversations[activeConversationId];
  const selectedConversation = selectedConversationId
    ? conversations[selectedConversationId] ?? null
    : null;
  const sceneConversationId =
    selectedConversation?.id ?? activeConversationId;
  const breadcrumbPath = getConversationPath(
    conversations,
    sceneConversationId,
  );
  const semanticLevel = getGraphSemanticLevel(viewport.scale);
  const categorizedThreads = useMemo(() => threads ?? buildThreadSummaries(conversations), [threads, conversations]);
  const categoryLabels = useMemo(() => new Map(categorizedThreads.map((thread) => [thread.id, thread.categoryLabel])), [categorizedThreads]);
  const completeScene = useMemo(
    () =>
      buildConversationForestGraphScene({
        conversations,
        detailLevel: "compact",
        groups,
        semanticLevel: "compact",
        selectedConversationId: sceneConversationId,
        treeLayouts: graphLayouts,
      }),
    [
      conversations,
      graphLayouts,
      groups,
      sceneConversationId,
    ],
  );
  const minimumZoomScale = useMemo(() => {
    const bounds = getGraphWorldBounds([...completeScene.nodes, ...completeScene.groups], 24);
    // A fraction of viewport/world size can be
    // larger than that fit and lock zoom-out. Base the floor on authored extent
    // alone, with enough headroom for every fit and subsequent zoom-out.
    return Math.max(Number.EPSILON, Math.min(GRAPH_SCALE_MIN,
      1 / (Math.max(1, bounds.width, bounds.height) * 1024)));
  }, [completeScene]);
  const documentGraphEdges = useMemo(() => getDocumentGraphEdges(conversations), [conversations]);
  const relationEdgesByDocument = useMemo(() => {
    const index = new Map<string, typeof documentGraphEdges>();
    for (const edge of documentGraphEdges) for (const id of [edge.sourceId, edge.targetId]) {
      const list = index.get(id);
      if (list) list.push(edge); else index.set(id, [edge]);
    }
    return index;
  }, [documentGraphEdges]);
  // Each document's own links, from either end.
  const personalLinksByDocument = useMemo(() => {
    const index = new Map<string, Array<[string, string]>>();
    for (const conversation of Object.values(conversations)) {
      for (const targetId of new Set(conversation.linkedConversationIds ?? [])) {
        const pair: [string, string] = [conversation.id, targetId];
        for (const id of [conversation.id, targetId]) {
          const list = index.get(id);
          if (list) list.push(pair); else index.set(id, [pair]);
        }
      }
    }
    return index;
  }, [conversations]);
  const inspectedRelation = inspectedRelationId ? documentGraphEdges.find((edge) => edge.id === inspectedRelationId) ?? null : null;
  /** Documents one line away: parent, children, links and typed relations. */
  const linkedIdsOf = useCallback((id: string) => {
    const conversation = conversations[id];
    if (!conversation) return [];
    const ids = new Set<string>();
    if (conversation.parentId && conversations[conversation.parentId]) ids.add(conversation.parentId);
    for (const childId of conversation.childIds) if (conversations[childId]) ids.add(childId);
    for (const [sourceId, targetId] of personalLinksByDocument.get(id) ?? []) ids.add(sourceId === id ? targetId : sourceId);
    for (const edge of relationEdgesByDocument.get(id) ?? []) ids.add(edge.sourceId === id ? edge.targetId : edge.sourceId);
    ids.delete(id);
    return [...ids].filter((linkedId) => conversations[linkedId]);
  }, [conversations, personalLinksByDocument, relationEdgesByDocument]);
  const allDocumentConnections = useMemo(() => getGraphAnalysisEdges(conversations)
    .filter((edge) => edge.kind === "branch" ? showBranches : showLinks), [conversations, showBranches, showLinks]);
  const relationshipConversations = useMemo(() => showBranches && showLinks ? conversations
    : Object.fromEntries(Object.entries(conversations).map(([id, conversation]) => [id, { ...conversation,
      parentId: showBranches ? conversation.parentId : null, childIds: showBranches ? conversation.childIds : [],
      linkedConversationIds: showLinks ? conversation.linkedConversationIds : [],
      relations: showLinks ? conversation.relations : undefined,
    }])), [conversations, showBranches, showLinks]);
  const topicEmbeddings = useTopicEmbeddings({ userId: jev?.userId ?? "", enabled: !!jev?.enabled, active: isVisible && (findsTopics || isLandscapeMode || isCanvasMode || scope.kind === "focus") });
  const [showMeaningRing, setShowMeaningRing] = useState(true);
  const linkScopedIds = useMemo(() => {
    const ids = scope.kind === "focus" && navigation.state.documentLayoutMode === "family" ? familyIds(conversations, scope.conversationId)
      : scope.kind === "focus"
      ? getGraphNeighborhoodIds(Object.keys(conversations), allDocumentConnections, scope.conversationId, scope.depth)
      : getGraphScopeConversationIds({ scope, conversations, groups, threads: categorizedThreads, concepts });
    if (showRelated && scope.kind === "focus" && scope.conversationId === activeConversationId) {
      for (const item of relatedItems) if (conversations[item.id]) ids.add(item.id);
    }
    return ids;
  }, [scope, conversations, groups, categorizedThreads, concepts, showRelated, relatedItems, activeConversationId, allDocumentConnections, navigation.state.documentLayoutMode]);
  // Focus draws a last ring of documents close in meaning but not linked: what you might have forgotten to connect.
  const meaningRing = useMemo(() => scope.kind === "focus" && showMeaningRing && navigation.state.documentLayoutMode !== "family"
    ? focusMeaningRing(scope.conversationId, topicEmbeddings.neighbours.get(scope.conversationId), linkScopedIds, conversations)
    : EMPTY_MEANING_RING, [scope, showMeaningRing, topicEmbeddings.neighbours, topicEmbeddings.revision, linkScopedIds, conversations, navigation.state.documentLayoutMode]);
  const scopedIds = useMemo(() => meaningRing.length ? new Set([...linkScopedIds, ...meaningRing.map((item) => item.id)]) : linkScopedIds,
    [linkScopedIds, meaningRing]);
  const meaningRingIds = useMemo(() => meaningRing.map((item) => item.id), [meaningRing]);
  // Rings: linked notes first, then notes close in meaning (the meaning ring, shown even when its switch is off).
  const aroundNeighbours = useMemo(() => {
    if (!ringsActive || scope.kind !== "focus") return [];
    const similar = focusMeaningRing(scope.conversationId, topicEmbeddings.neighbours.get(scope.conversationId), new Set([scope.conversationId]), conversations);
    return pickAroundNeighbours(scope.conversationId, allDocumentConnections, similar, (id) => Boolean(conversations[id]));
  }, [ringsActive, scope, topicEmbeddings.neighbours, topicEmbeddings.revision, allDocumentConnections, conversations]);
  const documentFamily = useMemo(() => {
    if (scope.kind !== "focus" || navigation.state.documentLayoutMode !== "family") return undefined;
    const center = conversations[scope.conversationId];
    if (!center) return undefined;
    const parent = center.parentId ? conversations[center.parentId] : undefined;
    return { centerId: center.id, parentId: parent?.id ?? null, siblingIds: parent ? parent.childIds.filter((id) => conversations[id]) : [center.id],
      childIds: center.childIds.filter((id) => conversations[id]) };
  }, [scope, navigation.state.documentLayoutMode, conversations]);
  const canExpandNeighborhood = useMemo(() => scope.kind === "focus" && getGraphNeighborhoodIds(Object.keys(conversations), allDocumentConnections,
    scope.conversationId, scope.depth + 1).size > scopedIds.size, [scope, conversations, allDocumentConnections, scopedIds]);
  const scopedConversations = useMemo(() => Object.fromEntries(Object.entries(conversations).filter(([id]) => scopedIds.has(id))), [conversations, scopedIds]);
  const unfocusedScene = useMemo(() => {
    if (scope.kind === "all") return showBranches ? completeScene : { ...completeScene, edges: [] };
    const nodes = completeScene.nodes.filter((node) => scopedIds.has(node.conversationId));
    const edges = showBranches ? completeScene.edges.filter((edge) => scopedIds.has(edge.parentConversationId) && scopedIds.has(edge.childConversationId)) : [];
    const groupPlacements = completeScene.groups.flatMap((group) => {
      const members = nodes.filter((node) => group.conversationIds.includes(node.conversationId));
      if (!members.length) return [];
      const bounds = getGraphWorldBounds(members, 24);
      return [{ ...group, conversationIds: members.map((node) => node.conversationId), x: bounds.left, y: bounds.top, width: bounds.width, height: bounds.height }];
    });
    return { ...completeScene, nodes, edges, groups: groupPlacements };
  }, [completeScene, scope.kind, scopedIds, showBranches]);
  // The lens greys out documents outside it; they stay on the map for orientation.
  const lensIds = useMemo(() => unfocusedScene.nodes.map((node) => node.conversationId), [unfocusedScene.nodes]);
  // Outside Evidence, closed documents are circles sized by their connections, titled below.
  const drawsDots = viewMode !== "evidence";
  // The link lens works on the circles map with a mouse; the landscape has no lines to sweep.
  const linkLensAvailable = drawsDots && !panelView && !isLandscapeMode;
  const linkLensActive = linkLensEnabled && linkLensAvailable;
  useEffect(() => {
    const host = viewportRef.current;
    if (!linkLensActive || !host) { setLinkLensPoint(null); return; }
    let frame = 0, next: { x: number; y: number } | null = null;
    const flush = () => { frame = 0; setLinkLensPoint(next); };
    const schedule = (point: { x: number; y: number } | null) => { next = point; if (!frame) frame = requestAnimationFrame(flush); };
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || event.buttons) return;
      const rect = host.getBoundingClientRect();
      schedule({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    };
    const leave = () => schedule(null);
    host.addEventListener("pointermove", move);
    host.addEventListener("pointerleave", leave);
    return () => { cancelAnimationFrame(frame); host.removeEventListener("pointermove", move); host.removeEventListener("pointerleave", leave); };
  }, [linkLensActive]);
  const needsCounts = drawsDots || colorBy === "connections" || lens.filters.some((filter) => filter.kind === "connections");
  const needsEdges = needsCounts || !!spotlight || lens.filters.some((filter) => filter.kind === "near");
  const analysisEdges = useMemo(() => needsEdges ? getGraphAnalysisEdges(conversations) : EMPTY_EDGES, [needsEdges, conversations]);
  const connectionCounts = useMemo(() => needsCounts ? countConnections(analysisEdges) : EMPTY_COUNTS, [needsCounts, analysisEdges]);
  const lensNeighborhood = useCallback((id: string, depth: number) => getGraphNeighborhoodIds(lensIds, analysisEdges, id, depth), [lensIds, analysisEdges]);
  const deferredLens = useDeferredValue(lens);
  const lensMatches = useMemo(() => matchMapLens(lensIds, deferredLens, { conversations, groups, connectionCounts, neighborhood: lensNeighborhood }),
    [lensIds, deferredLens, conversations, groups, connectionCounts, lensNeighborhood]);
  const coloring = useMemo(() => mapColoring(lensIds, colorBy, { conversations, groups, connectionCounts }), [lensIds, colorBy, conversations, groups, connectionCounts]);
  const colorOf = coloring?.colorOf ?? null;
  // A search lights its matches on the map the way a lens does; both at once keep only what passes both.
  const searchMatches = useMemo(() => {
    if (!deferredQuery.trim()) return null;
    return new Set(matchedConversationIds(searchGraphSources(conversations, deferredQuery)).filter((id) => scopedIds.has(id)));
  }, [conversations, deferredQuery, scopedIds]);
  // Show on Map: the lit documents and, faintly, the ones linked to them.
  const spotlightScores = useMemo(() => {
    if (!spotlight) return null;
    const entries = Object.entries(spotlight.scores).filter(([id]) => scopedIds.has(id));
    return entries.length ? new Map(entries) : null;
  }, [spotlight, scopedIds]);
  const spotlightLit = useMemo(() => spotlightScores ? new Set(spotlightScores.keys()) : null, [spotlightScores]);
  const spotlightNear = useMemo(() => spotlightLit && !spotlight?.path ? spotlightNeighbours(spotlightLit, analysisEdges, scopedIds) : null, [spotlightLit, analysisEdges, scopedIds, spotlight?.path]);
  const mapMatches = useMemo(() => {
    const base = lensMatches && searchMatches ? new Set([...lensMatches].filter((id) => searchMatches.has(id))) : lensMatches ?? searchMatches;
    if (!spotlightLit) return base;
    const shown = new Set([...spotlightLit, ...spotlightNear ?? []]);
    return base ? new Set([...shown].filter((id) => base.has(id))) : shown;
  }, [lensMatches, searchMatches, spotlightLit, spotlightNear]);
  const lensDimmed = useCallback((id: string) => !!mapMatches && !mapMatches.has(id), [mapMatches]);
  const isSearchMatch = useCallback((id: string) => !!searchMatches?.has(id), [searchMatches]);
  const territories = useMemo(() => buildMapTerritories(unfocusedScene, territoryGroups), [unfocusedScene, territoryGroups]);
  const focusedTerritory = territories.find((territory) => territory.id === focusedTerritoryId) ?? null;
  // Views with their own document layout (Clusters, Network, Lineage) never
  // browse groups, so zooming them doesn't re-lay out every group.
  const browsingGroups = !isCanvasMode && !documentsOnly && viewportSize.width > 0 && navigation.state.overviewPresentation === "map" && scope.kind === "all" && !focusedTerritory
    && (territories.some((territory) => territory.id !== "__ungrouped__") || unfocusedScene.nodes.length > 4);
  const browsingLayout = useMemo(() => browsingGroups
    ? layoutMapTerritoryOverview(territories, { x: 0, y: 0, scale: viewport.scale }, layoutSize.width || 1000) : EMPTY_TERRITORY_LAYOUT,
  [browsingGroups, territories, viewport.scale, layoutSize.width]);
  const browsingFootprints = useMemo(() => new Map(browsingLayout.flatMap((territory) => territory.contentsVisible
    ? territory.nodes.map((node) => [node.conversationId, territory.nodeFootprint] as const) : [])), [browsingLayout]);
  const focusedLayout = useMemo(() => focusedTerritory ? layoutFocusedMapTerritory(focusedTerritory,
    layoutSize.width && layoutSize.height ? layoutSize : { width: 1000, height: 700 }) : null,
  [focusedTerritory, layoutSize]);
  const compactTerritoryNodes = Boolean(focusedTerritoryId) && (viewport.scale < 0.7 || !!focusedLayout?.arranged) && detailLevel !== "reader";
  const compactFootprint = useMemo(() => {
    const footprint = focusedLayout?.arranged ? focusedLayout.nodeFootprint! : GROUP_NODE_FOOTPRINT;
    const factor = focusedLayout?.arranged ? Math.max(1, viewport.scale / focusedLayout.viewport.scale) : 1;
    return { width: footprint.width * factor, height: footprint.height * factor };
  }, [focusedLayout, viewport.scale]);
  // Kept the same array while the links are: selecting a note or editing one rebuilds the scene,
  // and a new array here re-sorted every topic and box on the map (seconds on a big vault).
  const documentConnections = useSameWhileEqual(useMemo(() => {
    const ids = new Set(unfocusedScene.nodes.map((node) => node.conversationId));
    return [
      ...allDocumentConnections.filter(({ sourceId, targetId }) => ids.has(sourceId) && ids.has(targetId)),
    ];
  }, [unfocusedScene.nodes, allDocumentConnections]), connectionsKey);
  const documentLayoutMode = navigation.state.documentLayoutMode;
  const networkCache = useRef<{ key: string; layout: ReturnType<typeof layoutNetworkMap> } | null>(null);
  const networkLayout = useMemo(() => {
    if (!isNetworkMode) return null;
    const key = JSON.stringify([unfocusedScene.nodes.map((node) => node.conversationId).sort(), documentConnections, navigation.state.networkIteration]);
    if (networkCache.current?.key !== key) networkCache.current = { key, layout: layoutNetworkMap(unfocusedScene.nodes,
      layoutSize.width && layoutSize.height ? layoutSize : { width: 1000, height: 700 }, documentConnections,
      { iteration: navigation.state.networkIteration, pinned: navigation.state.networkPins }) };
    const positions = new Map(networkCache.current.layout.nodes.map((node) => [node.conversationId, node]));
    // Moving or pinning a card must not restart physics for every other card.
    const nodes = unfocusedScene.nodes.map((node) => {
      const placed = positions.get(node.conversationId)!;
      const position = navigation.state.networkPins[node.conversationId] ?? placed;
      return { ...node, x: position.x, y: position.y, width: placed.width, height: placed.height };
    });
    networkCache.current.layout = { ...networkCache.current.layout, nodes };
    return { ...networkCache.current.layout, nodes };
  }, [isNetworkMode, unfocusedScene.nodes, layoutSize, documentConnections, navigation.state.networkIteration, navigation.state.networkPins]);
  const groupBySubject = !!jev?.enabled && topicEmbeddings.vectors.size > 0;
  // Clusters by meaning before naming, so the AI can name them all in one pass.
  const subjectCache = useRef<{ key: string; subjects: SubjectCluster[] } | null>(null);
  const baseSubjects = useMemo(() => {
    if (!findsTopics || !groupBySubject) return EMPTY_SUBJECTS;
    const ids = unfocusedScene.nodes.map((node) => node.conversationId);
    const key = JSON.stringify([[...ids].sort(), documentConnections, topicEmbeddings.revision]);
    if (subjectCache.current?.key !== key) {
      subjectCache.current = { key, subjects: groupSubjects(ids, documentConnections, (id) => topicEmbeddings.vectors.get(id), (id) => topicEmbeddings.neighbours.get(id)) };
    }
    return subjectCache.current.subjects;
  }, [findsTopics, groupBySubject, unfocusedScene.nodes, documentConnections, topicEmbeddings.revision]);
  const subjectCategories = useSubjectCategories({ userId: jev?.userId ?? "", enabled: !!jev?.enabled,
    active: !!jev?.ready && isVisible && findsTopics && groupBySubject, clusters: baseSubjects, conversations });
  const clusterCache = useRef<{ key: string; layout: GravityClusterLayout } | null>(null);
  // Where clusters sat last time, so the map keeps its places as the vault grows (see lib/mapPlaces).
  const placesKey = workspaceKey && `margin-map-places:${workspaceKey}`;
  const placesRef = useRef<MapPlaces | null | undefined>(undefined);
  if (placesRef.current === undefined) placesRef.current = readStoredJson(placesKey, readMapPlaces, null);
  const [placesRevision, setPlacesRevision] = useState(0);
  const topicLayout = useMemo(() => {
    if (!findsTopics) return null;
    const names = groupBySubject ? subjectCategories.names : null;
    const key = JSON.stringify([unfocusedScene.nodes.map((node) => node.conversationId).sort(), documentConnections,
      jev?.enabled ? topicEmbeddings.revision : -1, names ? [...names].sort() : null, placesRevision]);
    const placements = jev?.enabled ? topicEmbeddings.placements : undefined;
    const canvas = layoutSize.width && layoutSize.height ? layoutSize : { width: 1000, height: 700 };
    if (clusterCache.current?.key !== key) {
      const fresh = layoutGravityClusters(unfocusedScene.nodes, canvas, documentConnections,
        { createdAt: (id) => { const time = Date.parse(conversations[id]?.createdAt ?? ""); return Number.isNaN(time) ? undefined : time; },
          ...(groupBySubject ? { topicVector: (id: string) => topicEmbeddings.vectors.get(id), neighboursOf: (id: string) => topicEmbeddings.neighbours.get(id),
            subjects: finishSubjectClusters(baseSubjects, { names: names ?? undefined, placements }) } : {}),
          ...(placements ? { placements } : {}) });
      // Only the whole map is remembered; a focused or filtered scope is laid out on its own.
      const layout = scope.kind === "all" ? stabilizeClusterLayout(fresh, placesRef.current ?? null, documentConnections, canvas) : fresh;
      if (scope.kind === "all") { placesRef.current = rememberMapPlaces(layout); writeStoredJson(placesKey, placesRef.current); }
      clusterCache.current = { key, layout };
    }
    const positions = new Map(clusterCache.current.layout.nodes.map((node) => [node.conversationId, node]));
    const nodes = unfocusedScene.nodes.map((node) => {
      const placed = positions.get(node.conversationId)!;
      return { ...node, x: placed.x, y: placed.y, width: placed.width, height: placed.height };
    });
    return { ...clusterCache.current.layout, nodes };
  }, [findsTopics, unfocusedScene.nodes, layoutSize, documentConnections, groupBySubject, jev?.enabled, topicEmbeddings.revision,
    baseSubjects, subjectCategories.names, placesRevision, scope.kind, placesKey]);
  // Only Clusters lays cards out by its circles; the Map keeps its own boxes.
  const clusterLayout = isClustersMode ? topicLayout : null;
  // Landscape: the server's positions for every document, close in meaning close on the map.
  const library = useLibrary({ userId: jev?.userId ?? "", enabled: !!jev?.enabled, active: isVisible && isLandscapeMode });
  // A PubMed field from the library replaces the vault's landscape; your documents near it are pinned among its papers.
  const libraryMap = isLandscapeMode && library.selectedId ? library.map : null;
  const showingLibrary = isLandscapeMode && !!library.selectedId;
  const [openWorkId, setOpenWorkId] = useState<string | null>(null);
  useEffect(() => { if (!showingLibrary) setOpenWorkId(null); }, [showingLibrary]);
  const landscape = useLandscape({ userId: jev?.userId ?? "", enabled: !!jev?.enabled,
    active: isVisible && isLandscapeMode && !showingLibrary && !topicEmbeddings.loading, revision: topicEmbeddings.revision });
  const landscapeScene = useMemo(() => !isLandscapeMode ? null
    : showingLibrary ? buildLandscapeScene(unfocusedScene.nodes.map((node) => node.conversationId), libraryMap?.own ?? [], { unplacedRow: false })
    : buildLandscapeScene(unfocusedScene.nodes.map((node) => node.conversationId), landscape.positions),
  [isLandscapeMode, showingLibrary, libraryMap, unfocusedScene.nodes, landscape.positions]);
  const libraryOwnIds = useMemo(() => libraryMap ? new Set(libraryMap.own.map((entry) => entry.id)) : null, [libraryMap]);
  const libraryWorkTitles = useMemo(() => new Map((libraryMap?.works ?? []).map((work) => [work.id, work.year ? `${work.title} (${work.year})` : work.title])), [libraryMap]);
  const landscapeLayout = useMemo(() => landscapeScene ? { nodes: landscapeScene.nodes,
    viewport: fitNetworkMapViewport(landscapeScene.nodes, layoutSize.width && layoutSize.height ? layoutSize : { width: 1000, height: 700 }) } : null,
  [landscapeScene, layoutSize]);
  const landscapeRegionClusters = useMemo(() => (landscapeScene?.regions ?? []).map((region) => ({ ...region, hubId: region.hubId as string | null })), [landscapeScene]);
  const landscapeRegionLabels = useClusterLabels({ userId: jev?.userId ?? "", enabled: !!jev?.enabled,
    active: !!jev?.ready && isVisible && isLandscapeMode && !showingLibrary, clusters: landscapeRegionClusters as unknown as GravityCluster[], conversations });
  const landscapePoints = useMemo(() => {
    if (!landscapeScene) return [];
    const own = landscapeScene.nodes.filter((node) => !landscapeScene.unplacedIds.includes(node.conversationId))
      .map((node) => { const region = landscapeScene.regionOf.get(node.conversationId) ?? -1;
        return { id: node.conversationId, x: node.x + node.width / 2, y: node.y + node.height / 2, hue: landscapeRegionHue(region), region }; });
    // Papers first, so your documents draw over them.
    return libraryMap ? [...libraryMap.works.map((work) => ({ id: work.id, x: work.x, y: work.y, hue: landscapeRegionHue(work.region), region: work.region })), ...own] : own;
  }, [landscapeScene, libraryMap]);
  const landscapeLabels = useMemo<LandscapeLabel[]>(() => {
    if (libraryMap) return libraryFieldLabels(libraryMap);
    return (landscapeScene?.regions ?? []).map((region) => ({ id: region.id,
      label: landscapeRegionLabels.labels[region.id]?.label ?? conversations[region.hubId]?.title ?? "Region", x: region.center.x, y: region.center.y,
      radius: region.radius, count: region.memberIds.length }));
  }, [libraryMap, landscapeScene, landscapeRegionLabels, conversations]);
  const selectLandscapePoint = useCallback((id: string) => {
    if (id.startsWith("pubmed:")) setOpenWorkId(id);
    else nodeHandlers.select(id);
  }, [nodeHandlers]);
  const forceLayout = networkLayout ?? clusterLayout ?? landscapeLayout;
  const clusterDots = isClustersMode && !panelView && viewport.scale < CLUSTER_DOT_SCALE;
  const clusterPlacements = useMemo(() => new Map((clusterLayout?.nodes ?? []).map((node) => [node.conversationId, node])), [clusterLayout]);
  // Arranging notes into topics and boxes reads only their titles, families and creation times. Opening
  // or editing a note gives a new `conversations` without changing those, and on a big vault each
  // rearrangement took seconds, so those steps get the same object until something they read changes.
  const layoutConversations = useLayoutConversations(conversations);
  // Parents are drawn larger than their children, and each family shares a hue
  // (in Clusters, the hue of the cluster the card sits in, matching its circle).
  const familyStyles = useMemo(() => getMapFamilyStyles(conversations), [conversations]);
  const cardHues = useMemo(() => {
    if (landscapeScene) return new Map([...landscapeScene.regionOf].map(([id, region]) => [id, landscapeRegionHue(region)]));
    if (!clusterLayout) return null;
    const hues = clusterHues(clusterLayout.clusters);
    return new Map([...clusterLayout.clusterByDocumentId].map(([id, clusterId]) => [id, hues.get(clusterId) ?? null]));
  }, [clusterLayout, landscapeScene]);
  // The widest groups are named first, since they are what a zoomed-out map shows.
  const labelTargets = useMemo(() => {
    if (!topicLayout) return EMPTY_CLUSTERS;
    // The Map's boxes are single clusters, so only those need names there.
    if (!isClustersMode) return topicLayout.clusters.filter((cluster) => !cluster.name);
    const levels = topicLayout.levels;
    // Clusters the AI already filed under a subject need no label of their own.
    return [...(levels.at(-1)?.groups ?? []), ...topicLayout.clusters.filter((cluster) => !cluster.name),
      ...levels.slice(0, -1).reverse().flatMap((level) => level.groups)];
    // The clusters and levels stay the same objects until notes are regrouped; the rest of
    // topicLayout (card positions) changes with every selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topicLayout?.clusters, topicLayout?.levels, isClustersMode]);
  const generatedClusterLabels = useClusterLabels({ userId: jev?.userId ?? "", enabled: !!jev?.enabled,
    active: !!jev?.ready && isVisible && findsTopics, clusters: labelTargets, conversations: layoutConversations });
  const clusterLabels = useMemo(() => {
    if (!topicLayout) return generatedClusterLabels;
    const named = { ...generatedClusterLabels.labels };
    for (const cluster of topicLayout.clusters) if (cluster.name) named[cluster.id] = { label: cluster.name, generated: true };
    return { ...generatedClusterLabels, loading: generatedClusterLabels.loading || subjectCategories.loading,
      labels: labelClusterGroups(named, topicLayout.clusters, topicLayout.levels, groupBySubject ? "Unfiled" : "Unlinked") };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only its clusters and levels are read
  }, [generatedClusterLabels, topicLayout?.clusters, topicLayout?.levels, groupBySubject, subjectCategories.loading]);
  // Each topic as a box on the Map, named the way Clusters named it. Its color comes from its hub
  // document, so a box keeps its color when cards are filed in or out of it.
  const canvasTopicList = useSameWhileEqual(useMemo<CanvasTopic[]>(() => {
    if (!canvasTopics || !topicLayout) return EMPTY_CANVAS_TOPICS;
    return topicLayout.clusters.map((cluster) => ({ id: cluster.id, hubId: cluster.hubId, memberIds: cluster.memberIds,
      label: clusterLabels.labels[cluster.id]?.label ?? (cluster.hubId ? layoutConversations[cluster.hubId]?.title : null) ?? "Topic",
      color: cluster.hubId ? `hsl(${topicHue(cluster.hubId)} 58% 52%)` : "var(--muted)" }));
  }, [canvasTopics, topicLayout?.clusters, clusterLabels.labels, layoutConversations]), JSON.stringify);
  // Explore's walk may lean toward these names (lib/walkSteering); the map itself is not changed by it.
  const reportTopicGroups = useRef(onTopicGroups);
  reportTopicGroups.current = onTopicGroups;
  useEffect(() => {
    const named = canvasTopicList.filter((topic) => topic.hubId !== null && topic.memberIds.length);
    if (named.length) reportTopicGroups.current?.(named.map((topic) => ({ name: topic.label, documentIds: topic.memberIds })));
  }, [canvasTopicList]);
  const clusterCircles = useMemo(() => new Map<string, GravityCluster | GravityClusterGroup>(clusterLayout
    ? [...clusterLayout.clusters, ...clusterLayout.levels.flatMap((level) => level.groups)].map((circle) => [circle.id, circle]) : []),
  [clusterLayout]);
  useEffect(() => { if (!isClustersMode) setInspectedClusterId(null); }, [isClustersMode]);
  const inspectedCluster = isClustersMode && !panelView && inspectedClusterId ? clusterCircles.get(inspectedClusterId) ?? null : null;
  // Breadcrumbs: the cluster last zoomed into and the groups holding it,
  // outermost first. A crumb drops off once the camera leaves it or zooms
  // well out of it.
  const [openedClusterId, setOpenedClusterId] = useState<string | null>(null);
  const clusterTrail = useMemo(() => {
    const opened = isClustersMode && !panelView && openedClusterId ? clusterCircles.get(openedClusterId) : undefined;
    if (!opened || !clusterLayout || !viewportSize.width || !viewportSize.height) return [];
    const parents = new Map<string, GravityClusterGroup>();
    for (const level of clusterLayout.levels) for (const group of level.groups) for (const child of group.childIds) parents.set(child, group);
    const chain: Array<GravityCluster | GravityClusterGroup> = [opened];
    for (let parent = parents.get(opened.id); parent; parent = parents.get(parent.id)) chain.unshift(parent);
    const centerX = (viewportSize.width / 2 - viewport.x) / viewport.scale, centerY = (viewportSize.height / 2 - viewport.y) / viewport.scale;
    const trail: typeof chain = [];
    for (const circle of chain) {
      if (Math.hypot(circle.center.x - centerX, circle.center.y - centerY) > circle.radius
        || viewport.scale < fitGravityCluster(circle, viewportSize).scale * 0.6) break;
      trail.push(circle);
    }
    return trail;
  }, [openedClusterId, clusterCircles, clusterLayout, isClustersMode, panelView, viewport, viewportSize]);
  const documentLayout = useMemo(() => forceLayout ? { ...forceLayout, arranged: true, centerNodeId: null }
    : documentsOnly ? layoutDocumentMap(unfocusedScene.nodes,
    layoutSize.width && layoutSize.height ? layoutSize : { width: 1000, height: 700 },
    { mode: documentLayoutMode, connections: documentConnections, centerNodeId: focusedNodeId ?? undefined, outerRingIds: meaningRingIds, family: documentFamily }) : null,
  [forceLayout, documentsOnly, unfocusedScene.nodes, layoutSize, documentLayoutMode, documentConnections, focusedNodeId, meaningRingIds, documentFamily]);
  const documentFootprint = useMemo(() => getDocumentNodeFootprint(viewport.scale), [viewport.scale]);
  const mapDocumentIds = useMemo(() => canvasMuse ? unfocusedScene.nodes.map((node) => node.conversationId) : EMPTY_IDS,
    [canvasMuse, unfocusedScene.nodes]);
  const museCategories = useMuseCategories({ userId: jev?.userId ?? "", enabled: !!jev?.enabled,
    active: !!jev?.ready && isVisible && canvasMuse, ids: mapDocumentIds, conversations });
  // The Map puts each topic, each Muse category, or each group you made, in a box that owns its space.
  // Kept the same object while the boxes' names, colors and members are: a new one re-sorts the whole map.
  const boxGroups = useSameWhileEqual(useMemo(() => topicsGrouping ? topicCanvasGroups(canvasTopicList)
    : canvasGrouping === "muse" ? museCategories.groups : canvasGrouping === "groups" ? groups : EMPTY_BOX_GROUPS,
    [topicsGrouping, canvasGrouping, canvasTopicList, museCategories.groups, groups]), JSON.stringify);
  const showCanvasGroupBoxes = isCanvasMode && !covered && !panelView && !documentsOnly && Object.keys(boxGroups).length > 0;
  // Boxes take the screen's shape: tall on a phone held upright, wide on a desktop, so Fit leaves room for titles.
  // The space Fit fills (see fitGraph), rounded so small resizes don't rearrange the boxes.
  const boxScreenAspect = layoutSize.width && layoutSize.height
    ? Math.round(10 * Math.max(240, layoutSize.width - 56) / Math.max(220, layoutSize.height - 48 - 40 - canvasFitBelow(layoutSize.width))) / 10 : undefined;
  const boxSimilarity = useMemo(() => showCanvasGroupBoxes ? documentSimilarity({ conversations: layoutConversations, connections: documentConnections,
    vectors: topicEmbeddings.vectors, neighbours: topicEmbeddings.neighbours }) : undefined,
  // eslint-disable-next-line react-hooks/exhaustive-deps -- revision says when vectors or neighbours changed in place
  [showCanvasGroupBoxes, layoutConversations, documentConnections, topicEmbeddings.vectors, topicEmbeddings.neighbours, topicEmbeddings.revision]);
  // With many topics, those alike in meaning are gathered into a few broad themes: one more level to zoom out to.
  const mapThemes = useSameWhileEqual(useMemo(() => showCanvasGroupBoxes && topicsGrouping && boxSimilarity
    ? groupTopicsIntoThemes(canvasTopicList.filter((topic) => topic.hubId !== null && topic.memberIds.length)
      .map((topic) => ({ id: topic.id, label: topic.label, memberIds: topic.memberIds })), boxSimilarity)
      .map((theme) => ({ id: theme.id, label: theme.label, groupIds: theme.topicIds })) : undefined,
  [showCanvasGroupBoxes, topicsGrouping, canvasTopicList, boxSimilarity]), (themes) => JSON.stringify(themes ?? null));
  // Boxes read only each card's id and size, so picking a note (which rebuilds the scene) keeps them.
  const boxNodes = useSameWhileEqual(unfocusedScene.nodes, nodeSizesKey);
  const canvasGroupLayout = useMemo(() => showCanvasGroupBoxes ? layoutCanvasGroupBoxes({ nodes: boxNodes, conversations: layoutConversations, groups: boxGroups,
    noGroupLabel: topicsGrouping ? groupBySubject ? "Unfiled" : "Unlinked" : canvasGrouping === "muse" ? "Not sorted" : "No group",
    similarity: boxSimilarity, screenAspect: boxScreenAspect, themes: mapThemes, clusters: true }) : null,
    [showCanvasGroupBoxes, boxNodes, layoutConversations, boxGroups, topicsGrouping, canvasGrouping, groupBySubject, boxSimilarity, boxScreenAspect, mapThemes]);
  const canvasGroupBoxes = canvasGroupLayout?.boxes ?? EMPTY_GROUP_BOXES;
  const layoutThemeBoxes = canvasGroupLayout?.themes.length ? canvasGroupLayout.themes : EMPTY_THEME_BOXES;
  // Topics, their names and their themes arrive a little after the map opens, and each moves the boxes.
  // While the camera is still where Fit left it, the new arrangement is fitted too; once you have moved, it stays put.
  const lastBoxFitRef = useRef<GraphViewport | null>(null);
  useEffect(() => {
    const fitted = lastBoxFitRef.current, now = viewportStateRef.current;
    if (canvasGroupLayout && fitted && Math.abs(fitted.x - now.x) < 0.5 && Math.abs(fitted.y - now.y) < 0.5 && Math.abs(fitted.scale - now.scale) < 1e-4) setFitAfterArrange(true);
  }, [canvasGroupLayout]);
  // Names and one-sentence summaries for each level: AI's when allowed, else made from titles.
  const levelTargets = useMemo<MapLevelTarget[]>(() => {
    if (!canvasGroupBoxes.length) return EMPTY_LEVEL_TARGETS;
    const labelOf = new Map(canvasGroupBoxes.map((box) => [box.id, box.label]));
    return [
      ...layoutThemeBoxes.map((theme) => ({ id: theme.id, kind: "theme" as const, memberIds: theme.conversationIds, name: theme.label,
        childNames: theme.boxIds.map((id) => labelOf.get(id) ?? "") })),
      ...canvasGroupBoxes.filter((box) => box.kind === "group").map((box) => ({ id: box.id, kind: "topic" as const, memberIds: box.conversationIds, name: box.label })),
      ...canvasGroupBoxes.flatMap((box) => (box.blocks ?? []).filter((block) => block.kind === "alike")
        .map((block) => ({ id: block.id, kind: "block" as const, memberIds: block.conversationIds, name: "", parentName: box.kind === "group" ? box.label : undefined }))),
    ];
  }, [canvasGroupBoxes, layoutThemeBoxes]);
  const levelLabels = useMapLevelLabels({ userId: jev?.userId ?? "", enabled: !!jev?.enabled,
    active: !!jev?.ready && isVisible && showCanvasGroupBoxes, targets: levelTargets, conversations });
  const canvasThemeBoxes = useMemo(() => layoutThemeBoxes.length
    ? layoutThemeBoxes.map((theme) => { const name = levelLabels.labels.get(theme.id)?.name; return name ? { ...theme, label: name } : theme; }) : EMPTY_THEME_BOXES,
  [layoutThemeBoxes, levelLabels.labels]);
  const levelSummaries = useMemo(() => {
    const summaries = new Map<string, string>();
    for (const [id, label] of levelLabels.labels) if (label.summary) summaries.set(id, label.summary);
    return summaries.size ? summaries : EMPTY_NAMES;
  }, [levelLabels.labels]);
  const blockNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const box of canvasGroupBoxes) for (const block of box.blocks ?? []) {
      if (block.kind === "alike") names.set(block.id, levelLabels.labels.get(block.id)?.name ?? blockFallbackName(block.conversationIds.map((id) => conversations[id]?.title ?? "")));
    }
    return names.size ? names : EMPTY_NAMES;
  }, [canvasGroupBoxes, levelLabels.labels, conversations]);
  // Explore's library: the same themes, topics and blocks, as sections inside sections.
  const layoutMenuOnly = exploreLayout && onExploreLayoutChange && !scopeHidden
    // Around one document the map is drawn as Rings or the Canvas, whatever was picked for All; picking Tiles or
    // Clusters there widens it to All, where the library has sections to show.
    ? <ExploreLayoutMenu value={scope.kind === "focus" ? ringsActive ? "rings" : "canvas" : exploreLayout} publicSource={Boolean(renderPublicExplore)}
      roadmap={Boolean(onRoadmapLayout)}
      layouts={scope.kind === "focus" && aroundRingsOffered ? ["rings", "canvas", "tiles", "clusters"] : undefined}
      // The Canvas's Around / Topic / All live under Canvas in this menu, so the bar is the same in every layout.
      canvasOptions={() => <><span>Show</span><MapScopeSwitch value={scopeChoice} onChange={(next) => {
        // Around one note the Canvas may be on while All is drawn as Tiles; widening keeps it the Canvas.
        if (next !== "around" && next !== "note" && exploreLayout !== "canvas") onExploreLayoutChange("canvas");
        chooseScope(next);
      }} /></>}
      onChange={(layout) => {
        if (layout === "roadmap") { onRoadmapLayout?.(); return; }
        if (layout === "rings" || (layout === "canvas" && scope.kind === "focus" && aroundRingsOffered)) { onAroundLayoutChange?.(layout); return; }
        if (scope.kind === "focus") chooseScope("all");
        onExploreLayoutChange(layout);
      }} /> : null;
  const searchButton = onOpenSearch ? <MapSearchButton onOpen={onOpenSearch} /> : null;
  // Layout and search sit in the map's bar beside ⋯ (Jon 12-07). Where that bar is hidden (beside a document on a
  // phone or in a margin) they ride in the layout's own row instead, so every layout keeps the same controls.
  const layoutMenu = layoutMenuOnly ? <span className="explore-leading-docked">{exploreLeading}{layoutMenuOnly}{exploreActions}{searchButton}</span> : null;
  const exploreBar = layoutMenu;
  const libraryRoot = useMemo(() => libraryActive ? buildLibrary({ themes: canvasThemeBoxes, boxes: canvasGroupBoxes, blockNames, summaries: levelSummaries,
    titleOf: (id) => conversations[id]?.title?.trim() || "Untitled" }) : null,
  [libraryActive, canvasThemeBoxes, canvasGroupBoxes, blockNames, levelSummaries, conversations]);
  const displayScene = useMemo(() => documentLayout
    ? replaceConversationGraphNodes(unfocusedScene, documentLayout.nodes)
    : canvasGroupLayout ? replaceConversationGraphNodes(unfocusedScene, canvasGroupLayout.nodes)
    : focusedLayout
    ? replaceConversationGraphNodes(unfocusedScene, focusedLayout.territory.nodes)
    : browsingGroups ? replaceConversationGraphNodes(unfocusedScene, browsingLayout.flatMap((territory) => territory.contentsVisible ? territory.displayNodes : territory.nodes))
    : unfocusedScene, [unfocusedScene, focusedLayout, browsingGroups, browsingLayout, documentLayout, canvasGroupLayout]);
  const scene = useMemo(() => {
    if (!selectedConversation || detailLevel === "compact" || compactTerritoryNodes || browsingGroups || documentsOnly) return displayScene;
    const placements = displayScene.nodes.map((node) => node.conversationId === selectedConversation.id ? {
      ...node,
      ...getConversationGraphNodeDimensions({ conversation: selectedConversation, detailLevel, isSelected: true, mode: "overview", semanticLevel }),
    } : node);
    const footprints = placements.map((node) => {
      const factor = readableNodeSize(viewport.scale, node.conversationId === selectedConversation.id);
      const footprint = getCanvasNodeFootprint(node, viewport.scale, node.conversationId === selectedConversation.id ? detailLevel : "compact", isCanvasMode);
      const width = footprint ? footprint.width / viewport.scale : node.width * factor;
      const height = footprint ? footprint.height / viewport.scale : node.height * factor;
      return { ...node, x: node.x + (node.width - width) / 2, y: node.y + (node.height - height) / 2, width, height };
    });
    const adjusted = resolveGraphFocusLayout({ placements: footprints, selectedConversationId: selectedConversation.id, gapX: 24 / viewport.scale, gapY: 24 / viewport.scale });
    const originalById = new Map(placements.map((node) => [node.conversationId, node]));
    return replaceConversationGraphNodes(displayScene, adjusted.map((node) => {
      const original = originalById.get(node.conversationId)!;
      return { ...original, x: node.x + (node.width - original.width) / 2, y: node.y + (node.height - original.height) / 2 };
    }));
  }, [displayScene, selectedConversation, detailLevel, semanticLevel, viewport.scale, compactTerritoryNodes, browsingGroups, documentsOnly, isCanvasMode]);
  const typicalCardWidth = useMemo(() => {
    const widths = scene.nodes.slice(0, 200).map((node) => node.width).sort((a, b) => a - b);
    return widths[Math.floor(widths.length / 2)] ?? 0;
  }, [scene.nodes]);
  const typicalCardHeight = scene.nodes[0]?.height ?? 96;
  // The Map's zoom levels: themes, topic tiles, named blocks, titles, previews (see lib/mapZoomLevels).
  const zoomScales = useMemo(() => {
    if (!canvasGroupBoxes.length || !typicalCardWidth) return null;
    const sides = canvasGroupBoxes.filter((box) => box.themeId).map((box) => Math.min(box.width, box.height)).sort((a, b) => a - b);
    return mapZoomScales({ cardWidth: typicalCardWidth, cardHeight: typicalCardHeight, cellWidth: typicalCardWidth + 24, topicSide: sides[Math.floor(sides.length / 2)] ?? 0,
      hasThemes: canvasThemeBoxes.length > 0, hasBlocks: blockNames.size > 0 });
  }, [canvasGroupBoxes, canvasThemeBoxes.length, blockNames.size, typicalCardWidth, typicalCardHeight]);
  const zoomLevel = zoomScales ? mapZoomLevel(viewport.scale, zoomScales) : null;
  // Zoomed out too far to tell the circles apart, a group box is a tile with its name.
  const canvasGroupsCollapsed = zoomLevel === "themes" || zoomLevel === "topics";
  // Zoomed out to themes or topics, the Canvas shows every note as a dot gathered in its place, with
  // empty ground for borders, instead of tiles (see lib/canvasDotField).
  const dotFieldLevel = canvasGroupBoxes.length && (zoomLevel === "themes" || zoomLevel === "topics") ? zoomLevel : null;
  const canvasDots = useMemo(() => canvasGroupBoxes.length ? layoutCanvasDots(canvasGroupBoxes) : EMPTY_CANVAS_DOTS, [canvasGroupBoxes]);
  const dotThemesShown = dotFieldLevel === "themes" && canvasThemeBoxes.length > 0;
  const dotPlaces = useMemo(() => dotFieldLevel ? canvasDotPlaces(canvasDots, canvasGroupBoxes, dotThemesShown ? canvasThemeBoxes : EMPTY_THEME_BOXES, dotFieldLevel) : [],
    [dotFieldLevel, canvasDots, canvasGroupBoxes, canvasThemeBoxes, dotThemesShown]);
  const dotPlaceOf = useMemo(() => {
    const themes = new Map(canvasThemeBoxes.map((theme) => [theme.id, theme.color]));
    const boxes = new Map(canvasGroupBoxes.map((box) => [box.id, box.color]));
    return (dot: CanvasDot) => dotThemesShown && dot.themeId && themes.has(dot.themeId)
      ? { placeId: dot.themeId, color: themes.get(dot.themeId)! } : { placeId: dot.boxId, color: boxes.get(dot.boxId) ?? "var(--muted)" };
  }, [canvasThemeBoxes, canvasGroupBoxes, dotThemesShown]);
  const dotTightness = useMemo(() => {
    if (!dotFieldLevel) return EMPTY_TIGHTNESS;
    const inTheme = new Set(dotThemesShown ? canvasThemeBoxes.flatMap((theme) => theme.boxIds) : []);
    return placeTightness([
      ...(dotThemesShown ? canvasThemeBoxes.map((theme) => ({ id: theme.id, memberIds: theme.conversationIds })) : []),
      ...canvasGroupBoxes.filter((box) => !inTheme.has(box.id)).map((box) => ({ id: box.id, memberIds: box.conversationIds })),
    ], boxSimilarity);
  }, [dotFieldLevel, dotThemesShown, canvasThemeBoxes, canvasGroupBoxes, boxSimilarity]);
  const dotLinks = useMemo(() => dotFieldLevel === "topics" ? canvasPlaceLinks(canvasGroupBoxes, documentConnections) : EMPTY_DOT_LINKS,
    [dotFieldLevel, canvasGroupBoxes, documentConnections]);
  // At Blocks, each cluster is one place: a light at its heart (brighter when its notes are closer in
  // meaning) and curves to the clusters its notes link to. Notes then open the clusters up.
  const blockFieldShown = canvasGroupBoxes.length > 0 && zoomLevel === "blocks";
  const blockPlaces = useMemo(() => {
    if (!blockFieldShown) return [] as CanvasDotPlace[];
    return canvasGroupBoxes.flatMap((box) => (box.blocks ?? []).map((block) => ({
      id: block.id, color: box.color, x: block.x + block.width / 2, y: block.y + block.height / 2,
      radius: Math.max(24, Math.max(block.width, block.height) / 2), count: block.conversationIds.length,
    })));
  }, [blockFieldShown, canvasGroupBoxes]);
  const blockTightness = useMemo(() => blockFieldShown
    ? placeTightness(canvasGroupBoxes.flatMap((box) => (box.blocks ?? []).map((block) => ({ id: block.id, memberIds: block.conversationIds }))), boxSimilarity)
    : EMPTY_TIGHTNESS, [blockFieldShown, canvasGroupBoxes, boxSimilarity]);
  const blockLinks = useMemo(() => blockFieldShown
    ? canvasPlaceLinks(canvasGroupBoxes.flatMap((box) => box.blocks ?? []), documentConnections)
    : EMPTY_DOT_LINKS, [blockFieldShown, canvasGroupBoxes, documentConnections]);
  const nodeScreenFootprint = useCallback((placement: ConversationGraphNodePlacement) => {
    const selectedDetail = placement.conversationId === selectedConversationId ? detailLevel : "compact";
    if (selectedDetail === "reader") return undefined;
    return documentsOnly ? documentFootprint : browsingFootprints.get(placement.conversationId)
      ?? (compactTerritoryNodes ? compactFootprint : getCanvasNodeFootprint(placement, viewport.scale, selectedDetail, isCanvasMode));
  }, [selectedConversationId, detailLevel, documentsOnly, documentFootprint, browsingFootprints, compactTerritoryNodes, compactFootprint, viewport.scale, isCanvasMode]);
  const worldBounds = useMemo(() => getGraphWorldBounds([...scene.nodes, ...scene.groups], 24), [scene]);
  const sourceItems = useMemo(() => searchGraphSources(conversations, deferredQuery).filter((item) => scopedIds.has(item.evidence.conversationId)), [conversations, deferredQuery, query, scopedIds]);
  const overviewItems = useMemo<GraphExplorationOverviewItem[]>(() => {
    const items: GraphExplorationOverviewItem[] = [];
    for (const concept of concepts) {
      const ids = [...getGraphConceptConversationIds(concept, conversations)];
      items.push({ id: `concept:${concept.id}`, label: concept.label, kind: "Concept", count: ids.length, description: concept.description, examples: ids.slice(0, 2).map((id) => conversations[id].title) });
    }
    for (const group of Object.values(groups)) {
      const ids = [...new Set(group.conversationIds.filter((id) => conversations[id]))];
      items.push({ id: `group:${group.id}`, label: group.name, kind: "Group", count: ids.length, examples: ids.slice(0, 2).map((id) => conversations[id].title) });
    }
    const ungrouped = [...getGraphScopeConversationIds({ scope: { kind: "ungrouped" }, conversations, groups })];
    if (ungrouped.length) items.push({ id: "ungrouped", label: "Ungrouped", kind: "Ungrouped", count: ungrouped.length, examples: ungrouped.slice(0, 2).map((id) => conversations[id].title) });
    const seen = new Set<string>();
    for (const thread of categorizedThreads) {
      if (seen.has(thread.categoryId)) continue;
      seen.add(thread.categoryId);
      const ids = [...getGraphScopeConversationIds({ scope: { kind: "category", categoryId: thread.categoryId }, conversations, threads: categorizedThreads })];
      items.push({ id: `category:${thread.categoryId}`, label: thread.categoryLabel, kind: "Category", count: ids.length, description: "Activity category", examples: ids.slice(0, 2).map((id) => conversations[id].title) });
    }
    return items;
  }, [concepts, conversations, groups, categorizedThreads]);
  const overviewMemberships = useMemo(() => Object.fromEntries(overviewItems.map((item) => {
    const [kind, ...parts] = item.id.split(":");
    const id = parts.join(":");
    const itemScope: GraphScope = kind === "group" ? { kind, groupId: id }
      : kind === "concept" ? { kind, conceptId: id }
      : kind === "category" ? { kind, categoryId: categorizedThreads.find((thread) => thread.categoryId === id)!.categoryId }
      : { kind: "ungrouped" };
    return [item.id, [...getGraphScopeConversationIds({ scope: itemScope, conversations, groups, concepts, threads: categorizedThreads })]];
  })), [overviewItems, conversations, groups, concepts, categorizedThreads]);
  const showThemeOverview = !panelView && scope.kind === "all" && !selectedConversation && navigation.state.overviewPresentation === "themes";
  const canvasTerritories = useMemo(() => buildMapTerritories(scene, territoryGroups), [scene, territoryGroups]);
  const territoriesPossible = !isCanvasMode && !documentsOnly && !browsingGroups;
  const crowdedLabels = useMemo(() => territoriesPossible && mapLabelsOverlap(unfocusedScene.nodes, viewport.scale),
    [territoriesPossible, unfocusedScene.nodes, viewport.scale]);
  // A few distant notes should remain discoverable after Fit instead of
  // disappearing into one uninformative Ungrouped card. Their titles already
  // retain a readable screen size; aggregate only when they collide or the
  // user deliberately zooms farther out.
  const sparseUngroupedMap = unfocusedScene.nodes.length > 0 && unfocusedScene.nodes.length <= 4 && !unfocusedScene.groups.length;
  const groupScaleThreshold = sparseUngroupedMap ? GRAPH_SPARSE_GROUP_SCALE : 0.7;
  const showTerritories = !isCanvasMode && !documentsOnly && (browsingGroups ? !browsingFootprints.size : !showThemeOverview && !focusedTerritory && (viewport.scale < groupScaleThreshold || (!selectedConversation && crowdedLabels)));
  const mapScale = showTerritories ? "groups" : viewport.scale >= 1.25 ? "working" : "titles";
  const hasRelatedFilter = relatedStatus === "ready" && relatedItems.length > 0;
  const hasMapFilters = true;
  const scopeLabel = scope.kind === "all" ? "All discussions" : scope.kind === "ungrouped" ? "Ungrouped" : scope.kind === "focus" ? `Around ${conversations[scope.conversationId]?.title ?? "removed discussion"}` : overviewItems.find((item) => item.id === `${scope.kind}:${scope.kind === "group" ? scope.groupId : scope.kind === "concept" ? scope.conceptId : scope.categoryId}`)?.label ?? "Unavailable collection";
  const resolvedSource = useMemo(() => source ? resolveGraphEvidence(conversations, source) : null, [conversations, source]);
  const {
    spatialIndex: nodeSpatialIndex,
    placementsById: placementByConversationId,
    orderById: placementOrderByConversationId,
  } = useMemo(
    () => buildGraphDragPreviewIndex(scene.nodes),
    [scene.nodes],
  );
  const viewportBounds = useMemo(
    () =>
      getConversationGraphViewportBounds({
        viewport,
        viewportSize,
      }),
    [viewport, viewportSize],
  );
  // Clusters' dot view draws no cards, so it skips the lookup.
  const nearbyNodePlacements = useMemo(
    () => clusterDots ? EMPTY_PLACEMENTS
      : queryConversationGraphNodeSpatialIndex(
        nodeSpatialIndex,
        viewportBounds,
      ),
    [clusterDots, nodeSpatialIndex, viewportBounds],
  );
  const collapsedGroupPlacements = useMemo(
    () =>
      scene.groups.filter(
        (placement) =>
          !isCanvasMode && !documentsOnly && !browsingGroups && scope.kind === "all" && !expandedGroups.includes(placement.groupId) &&
          groups[placement.groupId]?.collapsed && !placement.conversationIds.includes(selectedConversationId ?? ""),
      ),
    [groups, scene.groups, scope.kind, expandedGroups, selectedConversationId, browsingGroups, documentsOnly, isCanvasMode],
  );
  const hiddenConversationIds = useMemo(
    () => {
      const conversationIds = new Set<string>();
      if (browsingGroups) for (const node of scene.nodes) if (!browsingFootprints.has(node.conversationId)) conversationIds.add(node.conversationId);

      for (const placement of collapsedGroupPlacements) {
        for (const conversationId of placement.conversationIds) {
          conversationIds.add(conversationId);
        }
      }

      return conversationIds;
    },
    [collapsedGroupPlacements, browsingGroups, browsingFootprints, scene.nodes],
  );
  // Zoomed out, cards keep a readable size on screen, so the screen's area
  // decides how many fit before they pile up; far enough out, large maps show
  // only dots. With too many in view, Clusters switches to its dot view and
  // other views keep the cards nearest the center, drawing the rest as dots.
  // Until the viewport is measured and fitted, large maps draw only a few
  // cards, since that first frame is thrown away right after.
  // The screen decides the most cards: a phone carries about a quarter of a desktop window's.
  const cardLimit = getGraphCardLimit(viewportSize);
  const largeMap = scene.nodes.length > cardLimit;
  // Canvas cards shrink with the camera, so only their count and a minimum
  // on-screen size limit them.
  const canvasCards = isCanvasMode && !panelView;
  const cardBudget = canvasCards && viewport.scale * Math.max(...scene.nodes.slice(0, 50).map((node) => node.width), 0) < MIN_CANVAS_CARD_WIDTH ? 0
    : largeMap && viewport.scale < MIN_CARD_SCALE ? 0
    // Far out, the landscape's points are the map; cards come once there is room to read them.
    : isLandscapeMode && landscapePoints.length && viewport.scale < LANDSCAPE_CARD_SCALE ? 0
    : largeMap && (!viewportSize.width || !initialSceneFitted) ? PRE_FIT_GRAPH_CARDS
    : viewport.scale >= 0.9 || !viewportSize.width || canvasCards ? cardLimit
    : Math.min(cardLimit, Math.max(60, Math.round(3 * viewportSize.width * viewportSize.height / (180 * 96))));
  const cardOverflow = nearbyNodePlacements.length > cardBudget;
  const showClusterDots = clusterDots || (isClustersMode && !panelView && cardOverflow);
  const stageHidden = showTerritories || showClusterDots || canvasGroupsCollapsed;
  const shownCardIdsRef = useRef<ReadonlySet<string>>(new Set());
  const { cards: baseRenderedNodePlacements, overflow: overflowNodePlacements } = useMemo(() => {
    if (stageHidden) return { cards: [], overflow: [] };
    const shown = nearbyNodePlacements.filter((placement) => !hiddenConversationIds.has(placement.conversationId));
    const limited = limitGraphCards(shown, viewportBounds, cardBudget, [selectedConversationId, activeConversationId, dockedConversationId], shownCardIdsRef.current);
    shownCardIdsRef.current = new Set(limited.cards.map((placement) => placement.conversationId));
    return limited;
  }, [hiddenConversationIds, nearbyNodePlacements, stageHidden, viewportBounds, cardBudget, selectedConversationId, activeConversationId, dockedConversationId]);
  const previewPlacementByConversationId = useMemo(
    () =>
      movingNodePosition
        ? resolveGraphDragPreview({
            move: movingNodePosition,
            placementsById: placementByConversationId,
            orderById: placementOrderByConversationId,
            spatialIndex: nodeSpatialIndex,
          }).placements
        : new Map<string, ConversationGraphNodePlacement>(),
    [movingNodePosition, nodeSpatialIndex, placementByConversationId, placementOrderByConversationId],
  );
  const renderedNodePlacements = useMemo(() => {
    if (!movingNodePosition) {
      return baseRenderedNodePlacements;
    }

    const visibleConversationIds = new Set(
      baseRenderedNodePlacements.map(
        (placement) => placement.conversationId,
      ),
    );
    const placements = baseRenderedNodePlacements.map(
      (placement) =>
        previewPlacementByConversationId.get(placement.conversationId) ??
        placement,
    );

    for (const placement of previewPlacementByConversationId.values()) {
      if (
        !visibleConversationIds.has(placement.conversationId) &&
        !hiddenConversationIds.has(placement.conversationId) &&
        (placement.conversationId === movingNodePosition.conversationId ||
          graphPlacementIntersectsBounds(placement, viewportBounds))
      ) {
        placements.push(placement);
      }
    }

    return placements;
  }, [
    baseRenderedNodePlacements,
    movingNodePosition,
    previewPlacementByConversationId,
    hiddenConversationIds,
    viewportBounds,
  ]);
  const renderedNodeDetails = useMemo(() => renderedNodePlacements.map((placement) => {
    const selectedDetail = placement.conversationId === selectedConversationId ? detailLevel : "compact";
    const screenFootprint = nodeScreenFootprint(placement);
    const zoomDetail = getNodeZoomDetail(screenFootprint);
    // A docked document already has an editor; its canvas card remains a preview.
    const nodeDetail = zoomDetail === "reader" && dockedConversationId === placement.conversationId ? "preview"
      : zoomDetail !== "compact" ? zoomDetail : screenFootprint ? "compact" : selectedDetail;
    const factor = readableNodeSize(viewport.scale, nodeDetail !== "compact");
    const width = screenFootprint ? screenFootprint.width / viewport.scale : placement.width * factor;
    const height = screenFootprint ? screenFootprint.height / viewport.scale : placement.height * factor;
    const visualBounds = {
      x: placement.x + (placement.width - width) / 2,
      y: placement.y + (placement.height - height) / 2,
      width, height,
    };
    return { placement, screenFootprint, nodeDetail, visualBounds, contentKey: `${placement.conversationId}:${nodeDetail}` };
  }), [renderedNodePlacements, selectedConversationId, detailLevel, nodeScreenFootprint, dockedConversationId, viewport.scale]);
  const maxConnections = useMemo(() => Math.max(0, ...scene.nodes.map((node) => connectionCounts.get(node.conversationId) ?? 0)), [scene.nodes, connectionCounts]);
  const dotNodes = useMemo(() => {
    const dots = new Map<string, MapDotStyle & { bounds: { x: number; y: number; width: number; height: number } }>();
    if (!drawsDots) return dots;
    const scale = viewport.scale;
    const titles: MapDotTitle[] = [], cardScale = new Map<string, number>();
    // Titles also stop at the map's left and right edges.
    const left = -viewport.x, right = left + viewportSize.width;
    const obstacles: MapBox[] = viewportSize.width ? [{ x0: left - 1e6, y0: -1e9, x1: left, y1: 1e9 }, { x0: right, y0: -1e9, x1: right + 1e6, y1: 1e9 }] : [];
    // On a narrow screen the zoom bar covers the bottom edge; titles in boxes, which Fit keeps above it, stop there too.
    const below = canvasGroupBoxes.length ? canvasFitBelow(viewportSize.width) : 0;
    if (below && viewportSize.height) obstacles.push({ x0: left - 1e6, y0: -viewport.y + viewportSize.height - below - 24, x1: right + 1e6, y1: 1e9 });
    // Titles give way to the names of blocks of alike documents.
    if (blockNames.size && !canvasGroupsCollapsed && zoomLevel !== "previews") for (const box of canvasGroupBoxes) for (const block of box.blocks ?? []) {
      const name = blockNames.get(block.id), frame = name ? blockLabelFrame(block, name, scale, typicalCardHeight) : null;
      if (frame) obstacles.push({ x0: frame.x, y0: frame.y, x1: frame.x + frame.width, y1: frame.y + frame.height });
    }
    for (const { placement, screenFootprint, nodeDetail, visualBounds } of renderedNodeDetails) {
      const conversation = conversations[placement.conversationId];
      if (!conversation || hiddenConversationIds.has(placement.conversationId)) continue;
      if (nodeDetail !== "compact") {
        obstacles.push({ x0: visualBounds.x * scale, y0: visualBounds.y * scale, x1: (visualBounds.x + visualBounds.width) * scale, y1: (visualBounds.y + visualBounds.height) * scale });
        continue;
      }
      const connections = connectionCounts.get(placement.conversationId) ?? 0;
      // Zoomed-out Canvas shrinks its cards with the camera; circles shrink along, to half size.
      const shrunk = screenFootprint && "titleLines" in screenFootprint ? screenFootprint : undefined;
      const shrink = shrunk ? Math.min(1, Math.max(0.5, scale / 0.9)) : 1;
      const diameter = Math.round(mapDotDiameter(connections, maxConnections) * shrink), bold = mapDotTitleIsBold(diameter);
      // Screen pixels per card pixel: footprint cards draw at screen size, others stay readable at any zoom.
      const k = screenFootprint ? 1 : readableNodeSize(scale) * scale;
      const x = placement.x + placement.width / 2, y = placement.y + placement.height / 2, radius = diameter / 2 * k / scale;
      dots.set(placement.conversationId, { diameter, bold, bounds: { x: x - radius, y: y - radius, width: radius * 2, height: radius * 2 } });
      cardScale.set(placement.conversationId, k);
      const measured = measureMapDotTitleWords(conversation.title, bold);
      titles.push({ id: placement.conversationId, x: x * scale, y: y * scale, radius: diameter / 2 * k, gap: MAP_DOT_TITLE_GAP * k,
        titleWidth: shrunk?.titleLines === 0 ? 0 : measureMapDotTitle(conversation.title, bold) * k, titleHeight: 16 * k, priority: connections,
        words: measured.words.map((width) => width * k), space: measured.space * k, maxWidth: MAP_DOT_TITLE_WIDTH * k, maxLines: MAP_DOT_TITLE_LINES,
        keep: placement.conversationId === selectedConversationId || placement.conversationId === hoveredId || isSearchMatch(placement.conversationId) });
    }
    for (const [id, fit] of fitMapDotTitles(titles, obstacles)) {
      const dot = dots.get(id)!;
      dot.titleMax = Math.floor(fit.width / cardScale.get(id)!);
      dot.titleLines = fit.lines;
    }
    return dots;
  }, [drawsDots, renderedNodeDetails, conversations, hiddenConversationIds, connectionCounts, maxConnections, viewport, viewportSize.width, viewportSize.height, canvasGroupBoxes, blockNames, canvasGroupsCollapsed, zoomLevel, typicalCardHeight,
    selectedConversationId, hoveredId, isSearchMatch]);
  // Only a circle shows a card; one that opened as a preview, is moving or left the map closes it.
  const hoverCardProps = useMemo(() => {
    const conversation = snippetId ? conversations[snippetId] : undefined;
    if (!snippetId || !conversation || movingConversationIds.size || !viewportSize.width) return null;
    const dot = dotNodes.get(snippetId);
    // Zoomed-out Clusters draws plain dots on a canvas instead of circles with titles.
    const clusterDot = !dot && showClusterDots && !panelView ? clusterPlacements.get(snippetId) : undefined;
    if (!dot && !clusterDot) return null;
    const toScreen = (bounds: { x: number; y: number; width: number; height: number }): MapBox => ({
      x0: bounds.x * viewport.scale + viewport.x, y0: bounds.y * viewport.scale + viewport.y,
      x1: (bounds.x + bounds.width) * viewport.scale + viewport.x, y1: (bounds.y + bounds.height) * viewport.scale + viewport.y,
    });
    const dotAt = (placement: { x: number; y: number; width: number; height: number }, radius: number): MapBox => {
      const x = (placement.x + placement.width / 2) * viewport.scale + viewport.x, y = (placement.y + placement.height / 2) * viewport.scale + viewport.y;
      return { x0: x - radius, y0: y - radius, x1: x + radius, y1: y + radius };
    };
    // Each neighbor's circle and the title under it.
    const obstacles: MapBox[] = [];
    if (clusterDot) {
      const anchor = dotAt(clusterDot, 8);
      for (const [id, placement] of clusterPlacements) {
        if (id === snippetId) continue;
        const box = dotAt(placement, 6);
        if (Math.abs(box.x0 - anchor.x0) < 600 && Math.abs(box.y0 - anchor.y0) < 400) obstacles.push(box);
      }
    }
    if (dot) for (const [id, other] of dotNodes) {
      if (id === snippetId) continue;
      const circle = toScreen(other.bounds), k = (circle.x1 - circle.x0) / other.diameter, center = (circle.x0 + circle.x1) / 2;
      obstacles.push(circle);
      const width = other.titleMax ?? measureMapDotTitle(conversations[id]?.title ?? "", other.bold);
      const top = circle.y1 + MAP_DOT_TITLE_GAP * k;
      if (width) obstacles.push({ x0: center - width * k / 2, y0: top, x1: center + width * k / 2, y1: top + 16 * (other.titleLines ?? 1) * k });
    }
    let notes = 0;
    for (const child of Object.values(conversations)) if (child.parentId === snippetId && child.document?.marginNote) notes += 1;
    // Canvas keeps its link handle just right of the circle.
    return { conversation, anchor: dot ? toScreen(dot.bounds) : dotAt(clusterDot!, 8), view: viewportSize, obstacles, rightGap: isCanvasMode && dot ? 44 : 12,
      connections: connectionCounts.get(snippetId) ?? 0, notes };
  }, [snippetId, dotNodes, conversations, movingConversationIds, viewport, viewportSize, isCanvasMode, connectionCounts, showClusterDots, panelView, clusterPlacements]);
  /** Lines meet a circle's edge rather than the card space around it. */
  const lineBounds = useCallback(<T extends { conversationId: string }>(placement: T): T => {
    const dot = dotNodes.get(placement.conversationId);
    return dot ? { ...placement, ...dot.bounds } : placement;
  }, [dotNodes]);
  const visibleContentKeys = useMemo(() => {
    if (panelView || showTerritories || showThemeOverview || !viewportSize.width || !viewportSize.height) return [];
    const bounds = getConversationGraphViewportBounds({ viewport, viewportSize, overscan: 0 });
    return renderedNodeDetails.filter(({ nodeDetail, visualBounds }) => nodeDetail !== "compact"
      && graphPlacementIntersectsBounds(visualBounds, bounds)).map(({ contentKey }) => contentKey);
  }, [renderedNodeDetails, viewport, viewportSize, showTerritories, showThemeOverview, panelView]);
  const visibleContentSet = useMemo(() => new Set(visibleContentKeys), [visibleContentKeys]);
  const readyContentKeys = useGraphContentQueue(visibleContentKeys, viewport, isVisible);
  const renderedGroupPlacements = useMemo(
    () =>
      scene.groups.filter((placement) =>
        graphPlacementIntersectsBounds(placement, viewportBounds),
      ),
    [scene.groups, viewportBounds],
  );
  const edgeByChildConversationId = useMemo(() => {
    const index = new Map<string, (typeof scene.edges)[number]>();

    for (const edge of scene.edges) {
      index.set(edge.childConversationId, edge);
    }

    return index;
  }, [scene.edges]);
  const renderedEdges = useMemo(() => {
    const edges: Array<(typeof scene.edges)[number] & { path?: string }> = [];

    for (const placement of renderedNodePlacements) {
      const edge = edgeByChildConversationId.get(placement.conversationId);

      if (
        !edge ||
        hiddenConversationIds.has(edge.parentConversationId) ||
        hiddenConversationIds.has(edge.childConversationId)
      ) {
        continue;
      }

      const parentFound = previewPlacementByConversationId.get(
        edge.parentConversationId,
      ) ?? placementByConversationId.get(edge.parentConversationId);
      const parentPlacement = parentFound && lineBounds(parentFound);
      const childFound = previewPlacementByConversationId.get(
        edge.childConversationId,
      ) ?? placementByConversationId.get(edge.childConversationId);
      const childPlacement = childFound && lineBounds(childFound);

      if (!parentPlacement || !childPlacement) {
        continue;
      }

      edges.push({
        ...edge,
        endX: childPlacement.x,
        endY:
          childPlacement.y + Math.min(childPlacement.height / 2, 44),
        startX: parentPlacement.x + parentPlacement.width,
        startY: parentPlacement.y + parentPlacement.height / 2,
        ...(documentsOnly ? documentConnectionGeometry(parentPlacement, childPlacement, documentLayoutMode) : {}),
      });
    }

    return edges;
  }, [
    edgeByChildConversationId,
    hiddenConversationIds,
    previewPlacementByConversationId,
    placementByConversationId,
    renderedNodePlacements,
    scene.edges,
    documentsOnly,
    documentLayoutMode,
    lineBounds,
  ]);
  const groupedEdges = useMemo(() => aggregateGraphEdges(scene, collapsedGroupPlacements).filter((edge) => edge.source.kind === "group" || edge.target.kind === "group"), [scene, collapsedGroupPlacements]);
  const aggregateEdges = useMemo(() => groupedEdges.filter((edge) =>
    graphPlacementIntersectsBounds({ x: Math.min(edge.startX, edge.endX) - 150, y: Math.min(edge.startY, edge.endY) - 30, width: Math.abs(edge.endX - edge.startX) + 300, height: Math.abs(edge.endY - edge.startY) + 60 }, viewportBounds)
  ), [groupedEdges, viewportBounds]);
  const relatedEdges = useMemo(() => {
    if (isLineageMode || !showRelated || relatedStatus !== "ready") return [];
    const originFound = placementByConversationId.get(activeConversationId);
    if (!originFound || hiddenConversationIds.has(activeConversationId)) return [];
    const origin = lineBounds(originFound);
    return relatedItems.flatMap((item) => {
      const targetFound = placementByConversationId.get(item.id);
      const target = targetFound && lineBounds(targetFound);
      if (!target || hiddenConversationIds.has(item.id) || target.conversationId === activeConversationId) return [];
      const geometry = documentsOnly ? documentConnectionGeometry(origin, target, documentLayoutMode)
        : { startX: origin.x + origin.width, startY: origin.y + origin.height / 2, endX: target.x, endY: target.y + target.height / 2, path: undefined };
      return [{ id: item.id, ...geometry }];
    });
  }, [showRelated, relatedStatus, activeConversationId, relatedItems, placementByConversationId, hiddenConversationIds, documentsOnly, documentLayoutMode, isLineageMode, lineBounds]);
  const meaningEdges = useMemo(() => {
    if (!focusedNodeId || !meaningRing.length) return [];
    const originFound = placementByConversationId.get(focusedNodeId);
    if (!originFound || hiddenConversationIds.has(focusedNodeId)) return [];
    const origin = lineBounds(originFound);
    return meaningRing.flatMap((item) => {
      const targetFound = placementByConversationId.get(item.id);
      if (!targetFound || hiddenConversationIds.has(item.id)) return [];
      return [{ ...item, ...documentConnectionGeometry(origin, lineBounds(targetFound), documentLayoutMode) }];
    });
  }, [focusedNodeId, meaningRing, placementByConversationId, hiddenConversationIds, lineBounds, documentLayoutMode]);
  const conversationGroupByConversationId = useMemo(() => {
    const groupByConversationId = new Map<string, ConversationGroup>();

    for (const group of Object.values(groups)) {
      for (const conversationId of group.conversationIds) {
        groupByConversationId.set(conversationId, group);
      }
    }

    return groupByConversationId;
  }, [groups]);
  const minimapNodePlacements = useMemo(() => {
    const sampledPlacements = sampleGraphItems(
      scene.nodes,
      GRAPH_MINIMAP_MAX_NODES,
    );
    const sampledConversationIds = new Set(
      sampledPlacements.map((placement) => placement.conversationId),
    );

    for (const conversationId of [
      activeConversationId,
      selectedConversationId,
    ]) {
      if (!conversationId || sampledConversationIds.has(conversationId)) {
        continue;
      }

      const placement = scene.nodes.find(
        (candidate) => candidate.conversationId === conversationId,
      );

      if (placement) {
        sampledPlacements.push(placement);
        sampledConversationIds.add(conversationId);
      }
    }

    return sampledPlacements;
  }, [activeConversationId, scene.nodes, selectedConversationId]);
  const minimapEdges = useMemo(
    () => sampleGraphItems(scene.edges, GRAPH_MINIMAP_MAX_EDGES),
    [scene.edges],
  );
  const dockedConversation = dockedConversationId
    ? conversations[dockedConversationId] ?? null
    : null;
  const dockPinned = Boolean(dockedConversationId) && navigation.pinnedDockId === dockedConversationId;
  const showMinimap = scene.nodes.length > 4 && !focusedLayout?.arranged && !browsingGroups && !documentsOnly;
  // Styles follow the live camera, so a render in the middle of a pan never puts the stage back.
  const liveViewport = viewportStateRef.current;
  // The stage carries the camera and draws nothing itself, so it needs no size.
  const stageStyle = { transform: stageTransform(liveViewport) } as CSSProperties;
  // Its content is drawn at the size it has on screen: scaled by the zoom React
  // last heard of, inside a layer that undoes exactly that scale. The two cancel,
  // so cards and lines sit where they always did, but the browser keeps their
  // picture in screen pixels (about a screen's worth) and not in map pixels,
  // where a zoomed-out phone had to hold the whole map at full size. Between
  // camera updates only the stage's own transform changes, so a pan still
  // repaints nothing.
  const drawnScale = Math.max(viewport.scale, Number.EPSILON);
  const stageLayerStyle = { transform: `scale(${1 / drawnScale})` } as CSSProperties;
  const stageContentStyle = {
    height: `${scene.height}px`,
    transform: `scale(${drawnScale})`,
    width: `${scene.width}px`,
  } as CSSProperties;
  const gridLayerStyle = gridStyle(liveViewport) as CSSProperties;

  /** Layers drawn outside React (the landscape's points) follow the camera through these. */
  const cameraListenersRef = useRef(new Set<(viewport: GraphViewport) => void>());
  const subscribeCamera = useCallback((listener: (viewport: GraphViewport) => void) => {
    cameraListenersRef.current.add(listener);
    return () => { cameraListenersRef.current.delete(listener); };
  }, []);
  const readLiveCamera = useCallback(() => viewportStateRef.current, []);
  /** Tells React where the camera is now, if it does not know yet. */
  const flushCamera = useCallback(() => {
    const commit = cameraCommitRef.current;
    window.cancelAnimationFrame(commit.frame);
    commit.frame = 0; commit.moved = false;
    if (!commit.pending) return;
    commit.pending = false; commit.at = performance.now();
    committedViewportRef.current = viewportStateRef.current;
    setViewport({ viewport: viewportStateRef.current });
  }, [setViewport]);
  flushCameraRef.current = flushCamera;
  useEffect(() => () => window.cancelAnimationFrame(cameraCommitRef.current.frame), []);
  /**
   * Moves the camera. The stage moves at once, outside React. A move by hand
   * (`deferred`) reaches React once a frame passes with no further move, or
   * every CAMERA_COMMIT_MS while the hand keeps moving; any other move at once.
   */
  const setCamera = useCallback((nextViewport: GraphViewport, deferred = false) => {
    viewportStateRef.current = nextViewport;
    for (const listener of cameraListenersRef.current) listener(nextViewport);
    const stage = stageRef.current;
    if (stage) stage.style.transform = stageTransform(nextViewport);
    const grid = gridRef.current;
    if (grid) placeGrid(grid, nextViewport);
    const commit = cameraCommitRef.current;
    commit.pending = true;
    if (!deferred) { flushCamera(); return; }
    commit.moved = true;
    if (commit.frame) return;
    const tick = () => {
      commit.frame = 0;
      if (commit.moved && performance.now() - commit.at < CAMERA_COMMIT_MS) { commit.moved = false; commit.frame = window.requestAnimationFrame(tick); return; }
      flushCamera();
    };
    commit.frame = window.requestAnimationFrame(tick);
  }, [flushCamera]);
  // Where the camera was when Back last had a place for it. Panning and zooming
  // by hand away from it, far enough, puts it into Back once the camera rests.
  const cameraAnchorRef = useRef<GraphViewport>(viewport);
  const cameraSettleRef = useRef(0);
  const cameraRestRef = useRef(0);
  const flightRef = useRef(0);
  useEffect(() => () => { window.clearTimeout(cameraSettleRef.current); window.clearTimeout(cameraRestRef.current); window.cancelAnimationFrame(flightRef.current); }, []);
  /**
   * Marks the canvas while the camera is in motion, by hand or in a flight;
   * GraphFocusLayout.css switches card animations off under the mark. A zoom
   * restyles every card at each camera update, and animating each step
   * restarted hundreds of animations many times a second on a phone. Set on
   * the element itself, like the camera, so a move costs no render. `restMs`
   * takes the mark off again that long after the last call, so a motion that
   * is cut short can never leave it on.
   */
  const markCameraMoving = useCallback((restMs: number) => {
    window.clearTimeout(cameraRestRef.current);
    const element = viewportRef.current;
    if (!element) return;
    element.toggleAttribute("data-camera-moving", restMs > 0);
    if (restMs > 0) cameraRestRef.current = window.setTimeout(() => viewportRef.current?.removeAttribute("data-camera-moving"), restMs);
  }, []);
  const applyViewport = useCallback((nextViewport: GraphViewport) => {
    setCamera(nextViewport);
    cameraAnchorRef.current = nextViewport;
  }, [setCamera]);
  const moveCameraByHand = useCallback((nextViewport: GraphViewport) => {
    window.cancelAnimationFrame(flightRef.current);
    markCameraMoving(CAMERA_REST_MS);
    setCamera(nextViewport, true);
    window.clearTimeout(cameraSettleRef.current);
    cameraSettleRef.current = window.setTimeout(() => {
      const element = viewportRef.current, anchor = cameraAnchorRef.current, current = viewportStateRef.current;
      if (!element || !isBigCameraMove(anchor, current, { width: element.clientWidth, height: element.clientHeight })) return;
      navigation.recordCamera(anchor);
      cameraAnchorRef.current = current;
    }, CAMERA_SETTLE_MS);
  }, [setCamera, markCameraMoving, navigation.recordCamera]);
  /** Glides the camera to `target`; a long flight goes into Back like a long pan. */
  const flyTo = useCallback((target: GraphViewport, done?: () => void) => {
    const element = viewportRef.current;
    window.cancelAnimationFrame(flightRef.current);
    window.clearTimeout(cameraSettleRef.current);
    const from = viewportStateRef.current;
    const size = { width: element?.clientWidth ?? 0, height: element?.clientHeight ?? 0 };
    if (size.width && isBigCameraMove(cameraAnchorRef.current, target, size)) navigation.recordCamera(cameraAnchorRef.current);
    const still = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!size.width || still) { markCameraMoving(0); applyViewport(target); done?.(); return; }
    const start = performance.now();
    // Cards animate again once the flight lands, so what `done` rearranges still glides into place.
    markCameraMoving(CAMERA_FLIGHT_MS + CAMERA_REST_MS);
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / CAMERA_FLIGHT_MS);
      applyViewport(progress < 1 ? interpolateViewport(from, target, size, progress) : target);
      if (progress < 1) flightRef.current = window.requestAnimationFrame(step);
      else { flightRef.current = 0; markCameraMoving(0); done?.(); }
    };
    flightRef.current = window.requestAnimationFrame(step);
  }, [applyViewport, markCameraMoving, navigation.recordCamera]);
  // Back and Forward land somewhere new; long moves are measured from there.
  useLayoutEffect(() => { cameraAnchorRef.current = viewportStateRef.current; }, [restoreRevision]);
  /** Landscape: a region's name flies the camera to frame the region. */
  const openLandscapeRegion = useCallback((regionId: string) => {
    const region = landscapeLabels.find((item) => item.id === regionId);
    const element = viewportRef.current;
    if (!region || !element) return;
    const width = element.clientWidth, height = element.clientHeight;
    const scale = Math.max(LANDSCAPE_CARD_SCALE * 1.05, Math.min(1, Math.min(width, height) / (region.radius * 2.4)));
    flyTo({ scale, x: width / 2 - region.x * scale, y: height / 2 - region.y * scale });
  }, [landscapeLabels, flyTo]);
  const landscapeStatus = !isLandscapeMode ? null
    : !jev?.enabled ? "The landscape places documents by meaning, which needs AI assistance. Turn it on in Settings to see it."
    // The library bar reports its own progress and errors.
    : showingLibrary ? (libraryMap && !libraryMap.works.length ? "None of these papers could be placed yet." : null)
    : landscape.status === "error" ? landscape.error ?? "Loading the landscape failed."
    : !landscapePoints.length ? (landscape.status === "ready" ? "No document has a place yet. Documents get one once they are embedded." : "Placing your documents by meaning…")
    : landscape.status === "laying-out" ? "Laying the landscape out again with your newest documents…"
    : landscape.tooLarge ? "Too many documents to lay out again at once; new documents are placed beside their nearest ones."
    : null;

  // Canvas landmarks for a zoomed-out board: families of 3+ documents as regions, well-linked documents as places.
  const landmarkPool = useMemo<Landmark[]>(() => {
    // Group boxes carry their own names, so signposts would only pile on top of them.
    if (!isCanvasMode || panelView || canvasGroupBoxes.length || scene.nodes.length < 12) return [];
    const rootOf = (id: string) => {
      let current = id;
      for (let guard = 0; guard < 64; guard++) {
        const parentId = conversations[current]?.parentId;
        if (!parentId || !conversations[parentId]) break;
        current = parentId;
      }
      return current;
    };
    const families = new Map<string, { x: number; y: number; count: number }>();
    const landmarks: Landmark[] = [];
    for (const node of scene.nodes) {
      const x = node.x + node.width / 2, y = node.y + node.height / 2;
      const root = rootOf(node.conversationId);
      const family = families.get(root) ?? { x: 0, y: 0, count: 0 };
      family.x += x; family.y += y; family.count++;
      families.set(root, family);
      const links = linkedIdsOf(node.conversationId).length;
      if (links >= 3) landmarks.push({ id: `doc:${node.conversationId}`, x, y: node.y - 4, label: conversations[node.conversationId]?.title || "Untitled",
        detail: `${links} links`, priority: links });
    }
    for (const [root, family] of families) {
      if (family.count < 3) continue;
      landmarks.push({ id: `family:${root}`, x: family.x / family.count, y: family.y / family.count, region: true,
        label: conversations[root]?.title || "Untitled", detail: `${family.count} documents`, priority: 1000 + family.count });
    }
    return landmarks;
  }, [isCanvasMode, panelView, canvasGroupBoxes.length, scene.nodes, conversations, linkedIdsOf]);

  // ⌘[ and ⌘] (Ctrl on Windows and Linux) go Back and Forward in the map, as in a browser.
  const handleHistoryShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || (event.key !== "[" && event.key !== "]")) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("input, textarea, select, [contenteditable=''], [contenteditable='true'], [data-graph-reader-scroll]")) return;
    const direction = event.key === "[" ? "back" : "forward";
    if (direction === "back" ? !navigation.canGoBack : !navigation.canGoForward) return;
    event.preventDefault();
    restoreHistory(direction);
  });
  useEffect(() => {
    if (!isVisible || panelView) return;
    const listener = (event: KeyboardEvent) => handleHistoryShortcut(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [isVisible, panelView]);

  const applyManualViewport = useCallback((nextViewport: GraphViewport) => {
    const previous = viewportStateRef.current;
    const canvas = viewportRef.current;
    if (isCanvasMode || browsingGroups || documentsOnly) { moveCameraByHand(nextViewport); return; }
    if (!focusedTerritoryId && !showTerritories && nextViewport.scale < previous.scale && nextViewport.scale < groupScaleThreshold && canvas) {
      interactions.cancel();
      const overview = fitMapTerritoryOverview(territories, { width: canvas.clientWidth, height: canvas.clientHeight });
      viewportStateRef.current = overview;
      navigation.update({ viewport: overview, selectedConversationId: null, dockedConversationId: null, source: null, detailLevel: "compact", overviewPresentation: "map" });
      return;
    }
    const returnToAtlas = focusedTerritoryId && focusedTerritoryScale
      && nextViewport.scale < previous.scale && nextViewport.scale < focusedTerritoryScale * 0.8;
    if (!returnToAtlas) { moveCameraByHand(nextViewport); return; }
    const returningFromGrid = !!focusedLayout;
    const atlasViewport = returningFromGrid && canvas ? fitMapTerritoryOverview(buildMapTerritories(completeScene, territoryGroups),
      { width: canvas.clientWidth, height: canvas.clientHeight }, { maxScale: 0.65 }) : nextViewport;
    viewportStateRef.current = atlasViewport;
    setInspectedEdge(null);
    setInspectedPersonalConnection(null); setInspectedRelationId(null);
    setSearchOpen(false);
    setExplorerOpen(false);
    navigation.update({ viewport: atlasViewport, ...(returningFromGrid ? { scope: { kind: "all" } as GraphScope } : {}), focusedTerritoryId: null, focusedTerritoryScale: null,
      selectedConversationId: null, dockedConversationId: null, source: null,
      detailLevel: "compact", expandedGroups: [] });
    if (returningFromGrid) { fitAsOverviewRef.current = true; setFitAfterArrange(true); }
  }, [applyViewport, moveCameraByHand, focusedTerritoryId, focusedTerritoryScale, focusedLayout, completeScene, territoryGroups, navigation.update, showTerritories, groupScaleThreshold, territories, browsingGroups, documentsOnly, isCanvasMode]);

  const nodeVisualBounds = useMemo(() => new Map(renderedNodeDetails.map(({ placement, visualBounds }) => [placement.conversationId, visualBounds])), [renderedNodeDetails]);
  const overlayContext = useMemo<MapOverlayContext | null>(() => {
    if (!renderMapOverlay || panelView || !viewportSize.width || !viewportSize.height) return null;
    const toScreen = (box: { x: number; y: number; width: number; height: number }) => ({
      x: viewport.x + box.x * viewport.scale, y: viewport.y + box.y * viewport.scale, width: box.width * viewport.scale, height: box.height * viewport.scale });
    return {
      nodeBox: (id) => {
        if (showTerritories || hiddenConversationIds.has(id)) return null;
        const bounds = nodeVisualBounds.get(id);
        if (bounds) return toScreen(bounds);
        // Drawn as a dot, or just off screen: start from its center.
        const placement = placementByConversationId.get(id);
        if (!placement) return null;
        const center = toScreen({ x: placement.x + placement.width / 2, y: placement.y + placement.height / 2, width: 0, height: 0 });
        return { x: center.x - 6, y: center.y - 6, width: 12, height: 12 };
      },
      dotBox: (id) => {
        const dot = !showTerritories && !hiddenConversationIds.has(id) ? dotNodes.get(id) : undefined;
        return dot ? toScreen(dot.bounds) : null;
      },
      openSpace: { x: viewport.x + worldBounds.right * viewport.scale, y: viewport.y + (worldBounds.top + worldBounds.height / 2) * viewport.scale },
      size: viewportSize,
      reveal: (box) => {
        const margin = 24, top = 64;
        let dx = 0, dy = 0;
        if (box.x + box.width > viewportSize.width - margin) dx = viewportSize.width - margin - (box.x + box.width);
        if (box.x + dx < margin) dx = margin - box.x;
        if (box.y + box.height > viewportSize.height - margin) dy = viewportSize.height - margin - (box.y + box.height);
        if (box.y + dy < top) dy = top - box.y;
        const current = viewportStateRef.current;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) applyViewport({ ...current, x: current.x + dx, y: current.y + dy });
      },
      viewport, subscribeCamera, liveCamera: readLiveCamera, zoomedOut: canvasGroupsCollapsed,
    };
  }, [renderMapOverlay, panelView, viewportSize, viewport, showTerritories, hiddenConversationIds, nodeVisualBounds, placementByConversationId, worldBounds, applyViewport, dotNodes, subscribeCamera, readLiveCamera, canvasGroupsCollapsed]);

  // A new Show on Map frames what it lit.
  const framedSpotlightRef = useRef<number | null>(null);
  useEffect(() => {
    const viewportElement = viewportRef.current;
    if (!isVisible || !spotlight || !spotlightLit || framedSpotlightRef.current === spotlight.requestId) return;
    if (!viewportElement?.clientWidth || !viewportElement.clientHeight) return;
    const nodes = scene.nodes.filter((node) => spotlightLit.has(node.conversationId));
    if (!nodes.length) return;
    framedSpotlightRef.current = spotlight.requestId;
    applyViewport(calculateFitViewport({ ...scene, nodes, groups: [] }, viewportElement, !isCanvasMode));
  }, [isVisible, spotlight, spotlightLit, scene, applyViewport, isCanvasMode, viewportSize.width]);

  useEffect(() => {
    if (!searchRequest) return;
    navigation.update({ query: searchRequest.query });
    setSearchOpen(true);
    searchInputRef.current?.focus({ preventScroll: true });
  }, [searchRequest?.requestId]);

  const interactions = useGraphInteractions({
    getViewport: () => viewportStateRef.current,
    toWorld: (point) => clientPointToWorld(point.clientX, point.clientY),
    getSelection: (bounds) => getGraphNodesInSelectionBounds(
      queryConversationGraphNodeSpatialIndex(nodeSpatialIndex, {
        left: bounds.x,
        top: bounds.y,
        right: bounds.x + bounds.width,
        bottom: bounds.y + bounds.height,
      }),
      bounds,
    ).filter((id) => !hiddenConversationIds.has(id)),
    onViewport: applyManualViewport,
    onPanning: setIsPanning,
    onNodePreview: setMovingNodePosition,
    onNodeCommit: commitNodeMove,
    onMarquee: setMarqueeBounds,
    onSelection: setMultiSelectedConversationIds,
  });

  const fitGraph = useCallback(() => {
    const viewportElement = viewportRef.current;

    if (panelView || !isVisible || !viewportElement?.clientWidth || !viewportElement.clientHeight) {
      return;
    }

    const canvas = { width: viewportElement.clientWidth, height: viewportElement.clientHeight };
    if (isCanvasMode) {
      // Group boxes put their names on their top edge; leave room for them, and fit the boxes, not just their cards.
      // The zoom bar sits over the bottom edge; keep the last row of titles above it.
      const room = canvasGroupBoxes.length ? 40 : 0, below = canvasGroupBoxes.length ? canvasFitBelow(viewportElement.clientWidth) : 0;
      const fit = calculateFitViewport(canvasGroupBoxes.length ? { ...scene, nodes: [...canvasGroupBoxes, ...layoutThemeBoxes].map(groupBoxPlacement) } : scene,
        { clientWidth: viewportElement.clientWidth, clientHeight: viewportElement.clientHeight - room - below }, false);
      applyViewport({ ...fit, y: fit.y + room });
      lastBoxFitRef.current = { ...fit, y: fit.y + room };
      fitAsOverviewRef.current = false;
      return;
    }
    if (showingLibrary && landscapePoints.length) {
      // A field's papers are points, not cards; frame all of them with your pinned documents.
      const nodes = landscapePoints.map((point) => ({ x: point.x - 40, y: point.y - 40, width: 80, height: 80 })) as unknown as ConversationGraphScene["nodes"];
      applyViewport(calculateFitViewport({ ...scene, nodes, groups: [] }, viewportElement));
      fitAsOverviewRef.current = false;
      return;
    }
    if (forceLayout) { applyViewport(calculateFitViewport({ ...scene, groups: [] }, viewportElement)); fitAsOverviewRef.current = false; return; }
    if (documentsOnly) {
      applyViewport(layoutDocumentMap(unfocusedScene.nodes, canvas, { mode: documentLayoutMode, connections: documentConnections, centerNodeId: focusedNodeId ?? undefined, outerRingIds: meaningRingIds, family: documentFamily }).viewport);
      fitAsOverviewRef.current = false;
      return;
    }
    if (browsingGroups) { applyViewport(fitMapTerritoryOverview(territories, canvas)); fitAsOverviewRef.current = false; return; }
    const territory = canvasTerritories.find((item) => item.id === focusedTerritoryId);
    if (territory) {
      const fitted = detailLevel === "reader" ? fitMapTerritory(territory, canvas, { selectedNodeId: selectedConversationId })
        : layoutFocusedMapTerritory(focusedTerritory ?? territory, canvas).viewport;
      applyViewport(fitted);
      navigation.update({ focusedTerritoryScale: fitted.scale });
    } else {
      const standardFit = canvasTerritories.length ? fitMapTerritories(canvasTerritories, canvas, { maxScale: 0.96, selectedNodeId: selectedConversationId })
        : calculateFitViewport(scene, viewportElement);
      const aggregate = fitAsOverviewRef.current || showTerritories || standardFit.scale < groupScaleThreshold || (!selectedConversation && mapLabelsOverlap(unfocusedScene.nodes, standardFit.scale));
      applyViewport(aggregate && canvasTerritories.length ? fitMapTerritoryOverview(canvasTerritories, canvas,
        { maxScale: Math.min(0.69, groupScaleThreshold - 0.01) }) : standardFit);
    }
    fitAsOverviewRef.current = false;
  }, [layoutThemeBoxes, applyViewport, scene, canvasTerritories, focusedTerritory, focusedTerritoryId, selectedConversationId, detailLevel, isVisible, groupScaleThreshold, selectedConversation, unfocusedScene.nodes, navigation.update, showTerritories, browsingGroups, territories, documentsOnly, documentLayoutMode, documentConnections, focusedNodeId, panelView, isCanvasMode, forceLayout, canvasGroupBoxes, showingLibrary, landscapePoints]);
  // The landscape arrives after the view opens; frame it once when its points first come.
  // Opening it with points already loaded keeps the camera the view had.
  // Switching between your vault and a PubMed field (or a field's papers arriving) frames the new set too.
  const landscapeWaitingRef = useRef(false);
  const landscapeSourceRef = useRef<string | null>(null);
  const landscapeSource = !isLandscapeMode ? null : showingLibrary ? `library:${library.selectedId}:${libraryMap ? "map" : "loading"}` : "vault";
  useEffect(() => {
    const previous = landscapeSourceRef.current;
    landscapeSourceRef.current = landscapeSource;
    if (!landscapeSource) { landscapeWaitingRef.current = false; return; }
    if (previous && previous !== landscapeSource) landscapeWaitingRef.current = true;
    if (!landscapePoints.length) { landscapeWaitingRef.current = true; return; }
    if (!landscapeWaitingRef.current || !viewportSize.width) return;
    landscapeWaitingRef.current = false;
    fitGraph();
  }, [landscapeSource, landscapePoints.length, viewportSize.width, fitGraph]);

  const fitLensMatches = useCallback(() => {
    const viewportElement = viewportRef.current;
    if (!viewportElement?.clientWidth || !viewportElement.clientHeight || !lensMatches?.size) return;
    const nodes = scene.nodes.filter((node) => lensMatches.has(node.conversationId));
    if (nodes.length) applyViewport(calculateFitViewport({ ...scene, nodes, groups: [] }, viewportElement, !isCanvasMode));
  }, [lensMatches, scene, applyViewport, isCanvasMode]);

  useEffect(() => {
    if (!isVisible || !viewportSize.width || !viewportSize.height || navigation.state.groupOverviewVersion === 1) return;
    // Cameras saved for the former scattered regions use a different origin.
    // Refit each legacy overview once, including entries restored by Back.
    navigation.update({ groupOverviewVersion: 1 });
    if (showTerritories) { fitAsOverviewRef.current = true; setFitAfterArrange(true); }
  }, [isVisible, viewportSize, navigation.state.groupOverviewVersion, navigation.update, showTerritories]);

  useEffect(() => {
    if (!isVisible || !focusedLayout?.arranged || !focusedTerritoryScale || Math.abs(focusedTerritoryScale - focusedLayout.viewport.scale) < 0.000001) return;
    applyViewport(focusedLayout.viewport);
    navigation.update({ focusedTerritoryScale: focusedLayout.viewport.scale });
  }, [isVisible, focusedLayout, focusedTerritoryScale, applyViewport, navigation.update]);

  useEffect(() => {
    if (!isVisible || !documentsOnly || !viewportSize.width || !viewportSize.height || navigation.state.documentLayoutVersion === 1) return;
    // Older document cameras were fitted to distant authored positions. Migrate
    // once; subsequent manual zoom and history restores keep their exact camera.
    navigation.update({ documentLayoutVersion: 1 });
    fitGraph();
  }, [isVisible, documentsOnly, viewportSize, navigation.state.documentLayoutVersion, navigation.update, fitGraph]);

  function applyTidyUp(nextLayouts: Record<string, Partial<GraphNodeLayout>>) {
    if (!onUpdateGraphNodeLayouts) return;
    const previous = Object.fromEntries(Object.keys(nextLayouts).map((id) => [id, graphLayouts[id] ?? createDefaultGraphNodeLayout()]));
    onUpdateGraphNodeLayouts(nextLayouts);
    sectionRef.current?.querySelector(".graph-map-layout-options")?.removeAttribute("open");
    setTidyUndo(Object.keys(previous).length ? previous : null);
    setFitAfterArrange(true);
  }

  function undoTidyUp() {
    if (!tidyUndo) return;
    onUpdateGraphNodeLayouts?.(tidyUndo, { replace: true });
    setTidyUndo(null);
    setFitAfterArrange(true);
  }

  async function autoArrangeGraph() {
    if (isAutoArranging || !scene.nodes.length) {
      return;
    }

    setIsAutoArranging(true);
    setAutoArrangeError(null);

    try {
      const nextLayouts = await buildElkConversationLayout({
        conversations,
        placements: scene.nodes,
      });

      applyTidyUp(nextLayouts);
    } catch (error) {
      console.error("Unable to auto-arrange the conversation graph.", error);
      setAutoArrangeError("Auto-arrange could not complete.");
    } finally {
      setIsAutoArranging(false);
    }
  }

  const revealSelectedConversation = useCallback(() => {
    if (focusedNodeId) { fitGraph(); return; }
    const viewportElement = viewportRef.current;
    if (!isVisible || !viewportElement?.clientWidth || !viewportElement.clientHeight) return;

    if (!viewportElement || !selectedConversation) {
      fitGraph();
      return;
    }

    const scale = detailLevel === "reader" ? 0.9 : Math.max(0.82, Math.min(viewportStateRef.current.scale, 1.12));
    const placements = browsingGroups
      ? layoutMapTerritoryOverview(territories, { x: 0, y: 0, scale }, viewportElement.clientWidth).flatMap((territory) => territory.displayNodes)
      : scene.nodes;
    const selectedPlacement = placements.find(
      (placement) => placement.conversationId === selectedConversation.id,
    );

    if (!selectedPlacement) {
      fitGraph();
      return;
    }

    applyViewport(centerNodeInCanvas(selectedPlacement, viewportElement.getBoundingClientRect(), scale));
  }, [applyViewport, detailLevel, fitGraph, scene, selectedConversation, isVisible, browsingGroups, territories, focusedNodeId]);
  const pickedSelectionShown = () => !!selectedConversationId && pickedOnMapRef.current === selectedConversationId;
  const keepConversationVisible = useCallback((conversationId: string) => {
    const element = viewportRef.current;
    const placement = scene.nodes.find((node) => node.conversationId === conversationId);
    if (!isVisible || !element?.clientWidth || !element.clientHeight || !placement) return;
    const current = viewportStateRef.current;
    if (browsingGroups && !browsingFootprints.has(conversationId)) return;
    const factor = readableNodeSize(current.scale, conversationId === selectedConversationId && detailLevel !== "compact");
    const footprint = nodeScreenFootprint(placement);
    const width = footprint ? footprint.width / current.scale : placement.width * factor;
    const height = footprint ? footprint.height / current.scale : placement.height * factor;
    const next = revealGraphBounds({
      x: placement.x + (placement.width - width) / 2,
      y: placement.y + (placement.height - height) / 2 - 40 / current.scale,
      width, height: height + 40 / current.scale,
    }, current, { width: element.clientWidth, height: element.clientHeight });
    if (next.x !== current.x || next.y !== current.y) applyViewport(next);
  }, [applyViewport, detailLevel, isVisible, scene.nodes, selectedConversationId, browsingGroups, browsingFootprints, nodeScreenFootprint]);
  const focusedCanvasSizeRef = useRef<{ id: string; width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const viewId = focusedTerritoryId ?? (documentsOnly ? `__${viewMode}__` : browsingGroups ? "__groups__" : null);
    const previous = focusedCanvasSizeRef.current;
    focusedCanvasSizeRef.current = viewId ? { id: viewId, ...viewportSize } : null;
    if (!previous?.width || !previous.height || previous.id !== viewId
      || (previous.width === viewportSize.width && previous.height === viewportSize.height)) return;
    if (panelView || !isVisible || (!focusedLayout?.arranged && !browsingGroups && !documentsOnly) || restoringHistoryRef.current) return;
    // ResizeObserver fires before the new grid columns are committed. Reveal
    // the selection here, against the placements that are actually rendered.
    // A document picked on the map (its page opening beside it) is only kept in view, never refitted.
    if (focusedNodeId && !pickedSelectionShown()) fitGraph();
    else if (selectedConversation) keepConversationVisible(selectedConversation.id);
    else if (documentsOnly) fitGraph();
    else if (browsingGroups && browsingFootprints.size) applyViewport({ ...viewportStateRef.current,
      x: viewportStateRef.current.x + (viewportSize.width - previous.width) / 2,
      y: viewportStateRef.current.y + (viewportSize.height - previous.height) / 2 });
    else if (browsingGroups) fitGraph();
    else if (focusedLayout) applyViewport(focusedLayout.viewport);
  }, [focusedTerritoryId, viewportSize, focusedLayout, isVisible, selectedConversation, keepConversationVisible, applyViewport, browsingGroups, fitGraph, browsingFootprints.size, documentsOnly, focusedNodeId, viewMode, panelView]);
  const revealOnResize = useEffectEvent(() => {
    if (panelView || restoringHistoryRef.current) return;
    if (focusedNodeId && !pickedSelectionShown()) fitGraph();
    else if (selectedConversation) keepConversationVisible(selectedConversation.id);
    else if (focusedTerritory || showTerritories) fitGraph();
  });
  const neighborhoodShape = useMemo(() => focusedNodeId ? JSON.stringify([
    focusedNodeId, unfocusedScene.nodes.map((node) => node.conversationId), documentConnections,
  ]) : null, [focusedNodeId, unfocusedScene.nodes, documentConnections]);
  const previousNeighborhoodShape = useRef(neighborhoodShape);
  useLayoutEffect(() => {
    const previous = previousNeighborhoodShape.current;
    previousNeighborhoodShape.current = neighborhoodShape;
    if (isVisible && neighborhoodShape && neighborhoodShape !== previous && !restoringHistoryRef.current) fitGraph();
  }, [neighborhoodShape, isVisible, fitGraph]);

  useEffect(() => {
    if (focusedTerritoryId && !focusedTerritory) navigation.update({ focusedTerritoryId: null, focusedTerritoryScale: null });
  }, [focusedTerritoryId, focusedTerritory, navigation.update]);

  useEffect(() => {
    if (selectedConversationId && !selectedConversation) {
      setSelectedConversationId(null);
      setDetailLevel("compact");
    }
  }, [selectedConversation, selectedConversationId]);

  useEffect(() => {
    if (
      !isVisible || !focusRequest ||
      handledFocusRequestIdRef.current === focusRequest.requestId ||
      !conversations[focusRequest.conversationId]
    ) {
      return;
    }

    handledFocusRequestIdRef.current = focusRequest.requestId;
    preserveSelectionViewRef.current = null;
    const neighborhoodDepth = focusRequest.neighborhoodDepth;
    if (focusRequest.keepViewMode && !panelView) {
      const id = focusRequest.conversationId;
      // The document opened because it was clicked on this map: it is already highlighted, and the view stays put.
      if (pickedOnMapRef.current === id) {
        if (selectedConversationId !== id) {
          revealedSelectionKeyRef.current = `${id}:${detailLevel}`;
          navigation.update({ selectedConversationId: id });
        }
        onFocusRequestHandled?.(focusRequest.requestId);
        return;
      }
      pickedOnMapRef.current = null;
      if (scope.kind === "focus") {
        // Focus: the ring moves to the document, unless it is already at its centre.
        if (scope.conversationId !== id) focusConnections(id, scope.depth, documentLayoutMode);
        else if (selectedConversationId !== id) navigation.update({ selectedConversationId: id });
      } else {
        // Map: the document is selected and centered. If it was already selected and its middle is in view, the camera stays put.
        // The side panel follows only if it was open.
        const placement = scene.nodes.find((node) => node.conversationId === id);
        const camera = viewportStateRef.current;
        const width = viewportRef.current?.clientWidth ?? 0, height = viewportRef.current?.clientHeight ?? 0;
        const centerX = placement ? (placement.x + placement.width / 2) * camera.scale + camera.x : NaN;
        const centerY = placement ? (placement.y + placement.height / 2) * camera.scale + camera.y : NaN;
        const inView = selectedConversationId === id && !browsingGroups && centerX >= 0 && centerX <= width && centerY >= 0 && centerY <= height;
        revealedSelectionKeyRef.current = inView ? `${id}:${isCanvasMode ? "compact" : "preview"}` : null;
        const outsideGroup = !!focusedTerritory && !focusedTerritory.nodes.some((node) => node.conversationId === id);
        navigation.navigate({ selectedConversationId: id, detailLevel: isCanvasMode ? "compact" : "preview", source: null,
          ...(!scopedIds.has(id) ? { scope: { kind: "all" } as GraphScope, query: "" } : {}),
          ...(outsideGroup ? { focusedTerritoryId: null, focusedTerritoryScale: null } : {}),
          ...(dockedConversationId && dockedConversationId !== id ? { dockedConversationId: id, readerScroll: 0 } : {}),
          expandedGroups: Object.values(groups).filter((group) => group.conversationIds.includes(id)).map((group) => group.id) });
        setFitAfterArrange(false);
      }
      onFocusRequestHandled?.(focusRequest.requestId);
      return;
    }
    if (neighborhoodDepth) {
      focusConnections(focusRequest.conversationId, neighborhoodDepth);
      onFocusRequestHandled?.(focusRequest.requestId);
      return;
    }
    if (panelView) {
      openEvidence({ conversationId: focusRequest.conversationId, sourceKind: "conversation" });
      onFocusRequestHandled?.(focusRequest.requestId);
      return;
    }
    revealedSelectionKeyRef.current = null;
    // Canvas and the computed views open a document in the side panel.
    const inPanel = documentsOnly || isCanvasMode;
    if (inPanel) setDockCollapsed(false);
    navigation.navigate({
      focusedTerritoryId: null, focusedTerritoryScale: null,
      overviewPresentation: documentsOnly ? "documents" : "canvas",
      scope: neighborhoodDepth ? { kind: "focus", conversationId: focusRequest.conversationId, depth: neighborhoodDepth } : { kind: "all" }, selectedConversationId: focusRequest.conversationId,
      detailLevel: isCanvasMode ? "compact" : focusRequest.openReader && !documentsOnly ? "reader" : "preview", query: "",
      ...(inPanel ? { dockedConversationId: focusRequest.conversationId, readerScroll: 0 } : {}),
      expandedGroups: Object.values(groups).filter((group) => group.conversationIds.includes(focusRequest.conversationId)).map((group) => group.id),
    });
    setFitAfterArrange(false);
    onFocusRequestHandled?.(focusRequest.requestId);
  }, [conversations, focusRequest, groups, navigation.navigate, onFocusRequestHandled, isVisible, documentsOnly, panelView, isCanvasMode]);

  useEffect(() => {
    if (dockedConversationId && !dockedConversation) closeDock();
  }, [dockedConversation, dockedConversationId]);

  useEffect(() => {
    if (!isVisible || positionedInitialSceneRef.current) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      positionedInitialSceneRef.current = true;
      revealedSelectionKeyRef.current = null;
      fitGraph();
      setInitialSceneFitted(true);
    });

    return () => window.cancelAnimationFrame(frame);
  }, [fitGraph, isVisible]);

  useEffect(() => {
    if (!isVisible || !fitAfterArrange) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      fitGraph();
      setFitAfterArrange(false);
    });

    return () => window.cancelAnimationFrame(frame);
  }, [fitAfterArrange, fitGraph, isVisible]);

  useEffect(() => {
    const selectionKey = selectedConversation
      ? `${selectedConversation.id}:${detailLevel}`
      : null;
    if (!isVisible || panelView) return;

    if (restoringHistoryRef.current) {
      restoringHistoryRef.current = false;
      revealedSelectionKeyRef.current = selectionKey;
      return;
    }
    if (!selectionKey) {
      revealedSelectionKeyRef.current = null;
      return;
    }

    if (revealedSelectionKeyRef.current === selectionKey) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      revealedSelectionKeyRef.current = selectionKey;
      if (focusedNodeId) fitGraph();
      else if (preserveSelectionViewRef.current === selectionKey && selectedConversation) keepConversationVisible(selectedConversation.id);
      else revealSelectedConversation();
    });

    return () => window.cancelAnimationFrame(frame);
  }, [
    detailLevel,
    revealSelectedConversation,
    keepConversationVisible,
    selectedConversation,
    navigation.state,
    isVisible,
    focusedNodeId,
    fitGraph,
    panelView,
  ]);

  useEffect(() => {
    if (!dockedConversationId) return;
    const saved = navigation.state.readerScroll;
    let secondFrame = 0;
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        if (!saved) return;
        const scroller = dockBodyRef.current?.querySelector<HTMLElement>(".panel-body, .conversation-graph-dock-fallback");
        if (scroller) scroller.scrollTop = saved;
      });
    });
    return () => { window.cancelAnimationFrame(firstFrame); window.cancelAnimationFrame(secondFrame); };
  }, [dockedConversationId, source, restoreRevision]);

  useEffect(() => {
    const viewportElement = viewportRef.current;

    if (!isVisible || !viewportElement || typeof ResizeObserver === "undefined") {
      return;
    }

    let measuredSize = {
      height: viewportElement.clientHeight,
      width: viewportElement.clientWidth,
    };
    setViewportSize(measuredSize);
    const responsiveResizeObserver = new ResizeObserver(() => {
      const nextSize = {
        height: viewportElement.clientHeight,
        width: viewportElement.clientWidth,
      };
      // Observing a canvas always produces an initial notification. A restored
      // camera should move only when the available canvas actually changes.
      if (nextSize.width === measuredSize.width && nextSize.height === measuredSize.height) return;
      measuredSize = nextSize;
      setViewportSize(nextSize);
      revealOnResize();
    });

    responsiveResizeObserver.observe(viewportElement);
    return () => responsiveResizeObserver.disconnect();
  }, [isVisible]);

  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (!isVisible || event.key !== "Escape") {
        return;
      }

      if (interactions.cancel()) return;

      if (isMultiSelectActive) {
        setMarqueeBounds(null);
        setMultiSelectedConversationIds(new Set());
        setIsMultiSelectActive(false);
        return;
      }

      if (detailLevel === "reader") {
        setDetailLevel("preview");
        return;
      }

      if (selectedConversationId) {
        setSelectedConversationId(null);
        setDetailLevel("compact");
        return;
      }

      if (dockedConversationId && !navigation.pinnedDockId) {
        setDockedConversationId(null);
        return;
      }
      if (focusedTerritoryId) showAllGroups();
    }

    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [
    detailLevel,
    dockedConversationId,
    isMultiSelectActive,
    isVisible,
    interactions,
    selectedConversationId,
    focusedTerritoryId,
  ]);

  // Zooming through a card into its document (see lib/zoomThrough).
  const zoomThroughRef = useRef<ZoomThroughState>(null);
  const [zoomThrough, setZoomThrough] = useState<{ id: string; progress: number } | null>(null);
  const openedDocumentRef = useRef<string | null>(null);
  const [returningFromDocument, setReturningFromDocument] = useState(false);
  useEffect(() => {
    if (!zoomThrough) return;
    const timer = window.setTimeout(() => { zoomThroughRef.current = null; setZoomThrough(null); }, ZOOM_THROUGH_IDLE_MS);
    return () => window.clearTimeout(timer);
  }, [zoomThrough]);
  // Back from the document: step out a little, so the map around it shows.
  useEffect(() => {
    const id = openedDocumentRef.current;
    const element = viewportRef.current;
    if (!isVisible || !id || !element?.clientWidth) return;
    openedDocumentRef.current = null;
    const placement = placementByConversationId.get(id);
    if (placement) {
      const scale = Math.max(minimumZoomScale, viewportStateRef.current.scale / ZOOM_THROUGH_TRAVEL);
      applyViewport({ scale, x: element.clientWidth / 2 - (placement.x + placement.width / 2) * scale,
        y: element.clientHeight / 2 - (placement.y + placement.height / 2) * scale });
    }
    setReturningFromDocument(true);
    const timer = window.setTimeout(() => setReturningFromDocument(false), 400);
    return () => { window.clearTimeout(timer); setReturningFromDocument(false); };
  // Runs when the map is shown again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVisible]);

  /** The card showing a document under the point, or the one already being zoomed through. */
  function zoomThroughCardAt(localX: number, localY: number, current: GraphViewport): ZoomThroughCard | null {
    const held = zoomThroughRef.current && performance.now() - zoomThroughRef.current.at < ZOOM_THROUGH_IDLE_MS ? zoomThroughRef.current.id : null;
    const worldX = (localX - current.x) / current.scale, worldY = (localY - current.y) / current.scale;
    let found: ZoomThroughCard | null = null;
    for (const { placement, nodeDetail, visualBounds } of renderedNodeDetails) {
      if (nodeDetail !== "reader") continue;
      const card = { id: placement.conversationId, ...visualBounds };
      if (card.id === held) return card;
      if (!found && worldX >= card.x && worldX <= card.x + card.width && worldY >= card.y && worldY <= card.y + card.height) found = card;
    }
    return found;
  }

  function setScaleAtPoint(nextScale: number, localX: number, localY: number) {
    const current = viewportStateRef.current;
    const element = viewportRef.current;
    const card = onZoomIntoConversation && !panelView && nextScale > current.scale && element?.clientWidth
      ? zoomThroughCardAt(localX, localY, current) : null;
    if (card && element) {
      const step = zoomThroughStep({ current, requestedScale: nextScale, point: { x: localX, y: localY }, card,
        size: { width: element.clientWidth, height: element.clientHeight }, maxScale: GRAPH_SCALE_MAX,
        state: zoomThroughRef.current, now: performance.now() });
      zoomThroughRef.current = step.state;
      setZoomThrough(step.state ? { id: card.id, progress: getZoomThroughProgress(step.state.travel) } : null);
      applyManualViewport(step.viewport);
      if (step.open) {
        openedDocumentRef.current = card.id;
        onZoomIntoConversation?.(card.id);
      }
      return;
    }
    if (zoomThroughRef.current) { zoomThroughRef.current = null; setZoomThrough(null); }
    const scale = clamp(nextScale, minimumZoomScale, GRAPH_SCALE_MAX);

    if (scale === current.scale) {
      return;
    }

    const worldX = (localX - current.x) / current.scale;
    const worldY = (localY - current.y) / current.scale;

    applyManualViewport({
      scale,
      x: localX - worldX * scale,
      y: localY - worldY * scale,
    });
  }

  function zoomByStep(direction: "in" | "out") {
    const viewportElement = viewportRef.current;

    if (!viewportElement) {
      return;
    }

    setScaleAtPoint(
      viewportStateRef.current.scale *
        (direction === "in" ? GRAPH_ZOOM_STEP : 1 / GRAPH_ZOOM_STEP),
      viewportElement.clientWidth / 2,
      viewportElement.clientHeight / 2,
    );
  }

  function handleCanvasKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (panelView) return;
    const onCard = event.target instanceof HTMLElement && event.target.classList.contains("conversation-graph-node-select");
    if ((event.target !== event.currentTarget && !onCard) || event.ctrlKey || event.metaKey || event.altKey || showThemeOverview) return;
    const current = viewportStateRef.current;
    const travel = ({ ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" } as const)[event.key as "ArrowLeft"];
    // With a document selected, arrows travel to the nearest document that way, linked ones first; Shift+arrows pan.
    if (travel && selectedConversationId && !event.shiftKey && !isMultiSelectActive) {
      event.preventDefault();
      travelFrom(selectedConversationId, travel);
      return;
    }
    const step = event.shiftKey && !selectedConversationId ? 120 : 60;
    const direction = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[event.key];
    if (onCard && !direction && event.key !== "n" && event.key !== "N") return;
    if (direction) applyManualViewport({ ...current, x: current.x + direction[0], y: current.y + direction[1] });
    else if ((event.key === "n" || event.key === "N") && mapMatches?.size) stepMatch(event.shiftKey ? -1 : 1);
    else if ((event.key === "l" || event.key === "L") && !onCard && linkLensAvailable) setLinkLensEnabled(!linkLensEnabled);
    else if (event.key === "+" || event.key === "=") zoomByStep("in");
    else if (event.key === "-" || event.key === "_") zoomByStep("out");
    else if (event.key === "Home" || event.key === "0") { if (isCanvasMode) fitGraph(); else showAllGroups(); }
    else return;
    event.preventDefault();
  }

  function startTouchGesture(event: ReactPointerEvent<HTMLDivElement>) {
    suppressCardClickRef.current = false;
    if (panelView) return;
    if (event.pointerType !== "touch") suppressTouchClickRef.current = false;
    const target = event.target as Element;
    if (event.pointerType !== "touch" || showThemeOverview || target.closest("[data-graph-reader-scroll]") || (target.closest("[data-graph-ui]") && !target.closest(".graph-territory, .canvas-group-box-name, .map-preview-card"))) return;
    const touches = touchPointersRef.current;
    if (!touches.size) suppressTouchClickRef.current = false;
    if (touches.size >= 2) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    touches.set(event.pointerId, { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY });
    if (touches.size !== 2) return;
    const [first, second] = [...touches.values()];
    event.preventDefault();
    event.stopPropagation();
    backgroundPressRef.current = null;
    suppressTouchClickRef.current = true;
    interactions.startPinch(first, second, minimumZoomScale, GRAPH_SCALE_MAX);
    event.currentTarget.setPointerCapture(first.pointerId);
    event.currentTarget.setPointerCapture(second.pointerId);
  }

  const handleViewportWheel = useEffectEvent((event: WheelEvent) => {
    if (panelView) return;
    const viewportElement = viewportRef.current;

    if (!viewportElement) {
      return;
    }

    const deltaX = normalizeWheelDelta(
      event.deltaX,
      event.deltaMode,
      viewportElement.clientWidth,
    );
    const deltaY = normalizeWheelDelta(
      event.deltaY,
      event.deltaMode,
      viewportElement.clientHeight,
    );

    const readerRoot =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>("[data-graph-reader-scroll]")
        : null;
    const graphUiRoot =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>("[data-graph-ui]")
        : null;
    // Reading and editing owns ordinary scrolling, including at either end of
    // the document. Pinch/Ctrl-wheel still belongs to the camera.
    if (readerRoot && !event.ctrlKey && !event.metaKey) return;
    // Tiles and Clusters cover the canvas: the hidden map must not zoom under them, and a pinch
    // there must not zoom the whole page either.
    if (event.target instanceof Element && event.target.closest(".explore-library")) {
      if (event.ctrlKey || event.metaKey) event.preventDefault();
      return;
    }

    // Group headings, Canvas group names, clickable SVG edges and public preview cards belong to the
    // pannable canvas; only overlays and controls should keep ordinary wheel events for themselves.
    const isMapSurface = graphUiRoot?.closest(".graph-territory, .canvas-group-box-name, .conversation-graph-edges, .map-preview-card");
    if (graphUiRoot && !isMapSurface && !event.ctrlKey && !event.metaKey) {
      return;
    }

    event.preventDefault();

    if (event.ctrlKey || event.metaKey) {
      const rect = viewportElement.getBoundingClientRect();
      const zoomFactor = getGraphPinchZoomFactor(deltaY);

      setScaleAtPoint(
        viewportStateRef.current.scale * zoomFactor,
        event.clientX - rect.left,
        event.clientY - rect.top,
      );
      return;
    }

    const current = viewportStateRef.current;
    const isShiftScrolling = event.shiftKey && Math.abs(deltaX) < 0.5;

    applyManualViewport({
      ...current,
      x: current.x - (isShiftScrolling ? deltaY : deltaX),
      y: current.y - (isShiftScrolling ? 0 : deltaY),
    });
  });

  useEffect(() => {
    const viewportElement = viewportRef.current;

    if (!viewportElement) {
      return;
    }

    function handleWheel(event: WheelEvent) {
      handleViewportWheel(event);
    }

    viewportElement.addEventListener("wheel", handleWheel, { passive: false });
    return () => viewportElement.removeEventListener("wheel", handleWheel);
  }, [handleViewportWheel]);

  function startPan(event: ReactPointerEvent<HTMLDivElement>) {
    if (panelView) return;
    if (
      interactions.isActive() ||
      event.button !== 0 ||
      (event.target as HTMLElement).closest(
        "button, .conversation-graph-node, [data-graph-reader-scroll], [data-graph-ui]",
      )
    ) return;

    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    if (isMultiSelectActive) {
      interactions.startMarquee(event, event.shiftKey, multiSelectedConversationIds);
    } else {
      const region = browsingGroups || showTerritories ? (event.target as Element).closest<HTMLElement>(".graph-territory-region") : null;
      backgroundPressRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false,
        territoryId: region?.dataset.territoryId };
      interactions.startPan(event);
    }
  }

  function startNodeMove(
    event: ReactPointerEvent<HTMLButtonElement>,
    conversationId: string,
  ) {
    if ((documentsOnly && !isNetworkMode) || event.button !== 0 || interactions.isActive()) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    beginNodeMove(event, conversationId);
  }

  function beginNodeMove(start: { pointerId: number; clientX: number; clientY: number }, conversationId: string) {
    const conversationIds = multiSelectedConversationIds.has(conversationId)
      ? [...multiSelectedConversationIds].filter((id) => conversations[id])
      : [conversationId];
    interactions.startNode(start, conversationId, conversationIds);
  }

  function viewportPoint(clientX: number, clientY: number) {
    const bounds = viewportRef.current?.getBoundingClientRect();
    return { x: clientX - (bounds?.left ?? 0), y: clientY - (bounds?.top ?? 0) };
  }

  function linkTargetAt(clientX: number, clientY: number, sourceId: string) {
    const element = document.elementFromPoint?.(clientX, clientY);
    const id = element?.closest<HTMLElement>(".conversation-graph-node[data-conversation-id]")?.dataset.conversationId;
    return id && id !== sourceId && conversations[id] ? id : null;
  }

  function startLink(event: ReactPointerEvent<HTMLButtonElement>, conversationId: string) {
    if (event.button !== 0 || interactions.isActive() || !onConnectConversation) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setLinkDrag({ pointerId: event.pointerId, sourceId: conversationId, ...viewportPoint(event.clientX, event.clientY), targetId: null });
  }

  function createNoteAtPointer(event: ReactMouseEvent<HTMLDivElement>) {
    if (!isCanvasMode || panelView || !onCreateNoteAt || isMultiSelectActive) return;
    if ((event.target as HTMLElement).closest("button, a, input, textarea, select, .conversation-graph-node, [data-graph-ui], [data-graph-reader-scroll]")) return;
    const point = viewportPoint(event.clientX, event.clientY);
    const { width, height } = getConversationGraphNodeDimensions({ conversation: conversations[activeConversationId] ?? Object.values(conversations)[0],
      detailLevel: "compact", isSelected: false, mode: "overview", semanticLevel: "compact" });
    onCreateNoteAt({ x: Math.round((point.x - viewport.x) / viewport.scale - width / 2), y: Math.round((point.y - viewport.y) / viewport.scale - height / 2) });
  }

  function pressNodeBody(event: ReactPointerEvent<HTMLButtonElement>, conversationId: string) {
    // Touch keeps dragging a card to pan the map; the move handle still works there.
    cardPressRef.current = null;
    if (!isCanvasMode || panelView || event.pointerType === "touch" || event.button !== 0 || interactions.isActive() || !onUpdateGraphNodeLayouts) return;
    cardPressRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, conversationId, target: event.currentTarget };
  }

  function commitNodeMove(move: GraphNodeMove) {
    if (isNetworkMode) {
      if (Math.abs(move.deltaX) < 0.5 && Math.abs(move.deltaY) < 0.5) return;
      const pins = { ...navigation.state.networkPins };
      for (const id of move.conversationIds) {
        const node = placementByConversationId.get(id);
        if (node) pins[id] = { x: node.x + move.deltaX, y: node.y + move.deltaY };
      }
      navigation.update({ networkPins: pins });
      return;
    }
    if (documentsOnly) return;
    if (Math.abs(move.deltaX) < 0.5 && Math.abs(move.deltaY) < 0.5) return;
    // Group boxes arrange their own cards: dropping cards into another box regroups them, and
    // they settle into its grid. Your free arrangement, shown with Groups off, is left as it was.
    if (canvasGroupBoxes.length) {
      const anchor = placementByConversationId.get(move.conversationId);
      const target = anchor && canvasBoxAt(canvasGroupBoxes, { x: anchor.x + anchor.width / 2 + move.deltaX, y: anchor.y + anchor.height / 2 + move.deltaY });
      if (!target) return;
      // A topic is filed by meaning on the server, so moving into one is remembered there; without Jev, topics come from links alone and can't be changed by hand.
      if (canvasMuse) { const name = target.kind === "group" ? boxGroups[target.id]?.name : undefined; if (name) museCategories.fileUnder(move.conversationIds, name); }
      else if (canvasTopics) { if (jev?.enabled) for (const [id, anchorId] of canvasTopicDropMoves({ ids: move.conversationIds, topics: canvasTopicList, target })) void topicEmbeddings.moveDocument(id, anchorId).catch(() => {}); }
      else for (const [id, groupId] of canvasGroupDropChanges({ ids: move.conversationIds, conversations, groups, target })) onAssignGroup(id, groupId);
      return;
    }
    // Focus spacing is transient. A deliberate drag starts at the displayed
    // position, but collision settlement and persistence use the authored map.
    const originalPlacements = new Map(unfocusedScene.nodes.map((node) => [node.conversationId, node]));
    const movedIds = new Set(move.conversationIds);
    const commitPlacements = unfocusedScene.nodes.map((node) => {
      const displayed = placementByConversationId.get(node.conversationId);
      return movedIds.has(node.conversationId) && displayed ? { ...node, x: displayed.x, y: displayed.y } : node;
    });
    const anchorPlacement = commitPlacements.find((node) => node.conversationId === move.conversationId);
    // Preview work is bounded, but release always settles the complete scene.
    const reflowedNodes = move.conversationIds.length > 1
      ? resolveGraphSelectionReflow({
          conversationIds: move.conversationIds,
          deltaX: move.deltaX,
          deltaY: move.deltaY,
          placements: commitPlacements,
        })
      : anchorPlacement
        ? resolveGraphNodeReflow({
            anchorConversationId: move.conversationId,
            placements: commitPlacements,
            x: anchorPlacement.x + move.deltaX,
            y: anchorPlacement.y + move.deltaY,
          })
        : commitPlacements;
    setTidyUndo(null);
    const nextLayouts = Object.fromEntries(
      reflowedNodes.filter((placement) => {
        const current = originalPlacements.get(placement.conversationId);
        return !current || Math.abs(current.x - placement.x) >= 0.5 || Math.abs(current.y - placement.y) >= 0.5;
      }).map((placement) => [placement.conversationId, {
        positioned: true,
        x: Math.round(placement.x),
        y: Math.round(placement.y),
      }]),
    ) as Record<string, Partial<GraphNodeLayout>>;
    // Trees no one placed sit in Canvas's grid. Once a card is moved by hand,
    // pin each of them where it is shown, so nothing else shifts around it.
    const unplacedRootIds = getUnplacedForestRootIds(conversations, graphLayouts);
    if (unplacedRootIds.length) {
      const shownPlacements = new Map(completeScene.nodes.map((node) => [node.conversationId, node]));
      for (const rootId of unplacedRootIds) {
        const shown = shownPlacements.get(rootId);
        if (shown) nextLayouts[rootId] = { ...nextLayouts[rootId], treeOriginX: Math.round(shown.x), treeOriginY: Math.round(shown.y) };
      }
    }
    onUpdateGraphNodeLayouts?.(nextLayouts);
  }

  function handleViewportPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (touchPointersRef.current.has(event.pointerId)) touchPointersRef.current.set(event.pointerId, { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY });
    const press = backgroundPressRef.current;
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 4) press.moved = true;
    const link = linkDragRef.current;
    if (link?.pointerId === event.pointerId) {
      setLinkDrag({ ...link, ...viewportPoint(event.clientX, event.clientY), targetId: linkTargetAt(event.clientX, event.clientY, link.sourceId) });
      event.preventDefault();
      return;
    }
    const cardPress = cardPressRef.current;
    if (cardPress?.pointerId === event.pointerId && Math.hypot(event.clientX - cardPress.x, event.clientY - cardPress.y) > 4) {
      cardPressRef.current = null;
      if (!interactions.isActive() && cardPress.target.isConnected) {
        suppressCardClickRef.current = true;
        cardPress.target.setPointerCapture(event.pointerId);
        beginNodeMove({ pointerId: cardPress.pointerId, clientX: cardPress.x, clientY: cardPress.y }, cardPress.conversationId);
      }
    }
    if (interactions.move(event)) event.preventDefault();
  }

  function handleViewportPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const link = linkDragRef.current;
    if (link?.pointerId === event.pointerId) {
      setLinkDrag(null);
      const targetId = linkTargetAt(event.clientX, event.clientY, link.sourceId);
      if (targetId) onConnectConversation?.(link.sourceId, targetId);
      return;
    }
    const press = backgroundPressRef.current;
    backgroundPressRef.current = null;
    cardPressRef.current = null;
    // The click that follows a card drag is swallowed; a drag released off the
    // card produces no click, so don't let the flag eat a later one.
    if (suppressCardClickRef.current) window.setTimeout(() => { suppressCardClickRef.current = false; });
    interactions.end(event);
    if (touchPointersRef.current.delete(event.pointerId) && suppressTouchClickRef.current) {
      const remaining = [...touchPointersRef.current.values()][0];
      if (remaining) interactions.startPan(remaining);
      return;
    }
    if (press?.pointerId === event.pointerId && !press.moved && Math.hypot(event.clientX - press.x, event.clientY - press.y) <= 4) {
      const territory = press.territoryId && territories.find((candidate) => candidate.id === press.territoryId);
      if (territory) fitTerritory(territory);
      else if (selectedConversationId) navigation.navigate({ selectedConversationId: null, detailLevel: "compact" });
    }
  }

  function handleViewportPointerCancel(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.type === "lostpointercapture" && event.currentTarget.hasPointerCapture(event.pointerId)) return;
    // Releasing an already finished capture must not cancel the remaining finger.
    if (event.pointerType === "touch" && !touchPointersRef.current.has(event.pointerId)) return;
    touchPointersRef.current.delete(event.pointerId);
    backgroundPressRef.current = null;
    cardPressRef.current = null;
    if (linkDragRef.current?.pointerId === event.pointerId && event.type === "pointercancel") setLinkDrag(null);
    interactions.end(event, false);
  }

  function renderDockLeading(conversation: Conversation) {
    const title = conversation.title || "Untitled document";
    const otherSide: GraphDockSide = dockSide === "right" ? "left" : "right";
    return <div className="conversation-graph-dock-leading">
      <button type="button" ref={dockMoveTriggerRef} className="conversation-graph-dock-grip" aria-label={`Move ${title} panel`}
        aria-haspopup="dialog" aria-expanded={dockMoveOpen}
        title="Drag to a side of the map, or click to choose a position"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          dockMoveRef.current = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, moved: false };
        }}
        onPointerMove={(event) => {
          const move = dockMoveRef.current;
          if (move?.pointerId !== event.pointerId) return;
          if (Math.hypot(event.clientX - move.clientX, event.clientY - move.clientY) > 8) move.moved = true;
          const bounds = workspaceRef.current?.getBoundingClientRect();
          if (move.moved && bounds) setDockDropEdge(getDocumentDockDropEdge(bounds, event.clientX, event.clientY));
        }}
        onPointerUp={(event) => {
          const move = dockMoveRef.current;
          if (move?.pointerId !== event.pointerId || !move.moved) return;
          const bounds = workspaceRef.current?.getBoundingClientRect();
          if (bounds) moveDock(getDocumentDockDropEdge(bounds, event.clientX, event.clientY));
          setDockDropEdge(null);
        }}
        onPointerCancel={() => { dockMoveRef.current = null; setDockDropEdge(null); }}
        onClick={() => {
          const dragged = dockMoveRef.current?.moved;
          dockMoveRef.current = null;
          if (!dragged) setDockMoveOpen((open) => !open);
        }}>
        <svg viewBox="0 0 16 16" aria-hidden="true" fill="currentColor"><circle cx="5.5" cy="3.5" r="1.3"/><circle cx="10.5" cy="3.5" r="1.3"/><circle cx="5.5" cy="8" r="1.3"/><circle cx="10.5" cy="8" r="1.3"/><circle cx="5.5" cy="12.5" r="1.3"/><circle cx="10.5" cy="12.5" r="1.3"/></svg>
      </button>
      {dockMoveOpen ? createPortal(<div ref={dockMoveMenuRef} className="conversation-graph-dock-move" role="dialog" aria-label={`Move ${title} panel`}
        style={dockMovePosition()}
        onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setDockMoveOpen(false); dockMoveTriggerRef.current?.focus(); } }}>
        <p>Position in map</p>
        <div className="conversation-graph-dock-move-actions">
          {GRAPH_DOCK_SIDES.map((side) => <button type="button" key={side} aria-pressed={dockSide === side}
            aria-label={`Move panel to the ${side}`}
            onClick={() => { moveDock(side); setDockMoveOpen(false); dockMoveTriggerRef.current?.focus(); }}>
            {side[0].toUpperCase() + side.slice(1)}
          </button>)}
        </div>
      </div>, document.body) : null}
      <button type="button" className="conversation-graph-dock-pin" aria-pressed={dockPinned}
        aria-label={dockPinned ? `Unpin ${title} from the side panel` : `Pin ${title} in the side panel`}
        title={dockPinned ? "Pinned: other documents won't replace this one. Click to unpin." : "Pin: keep this document open while you browse the map"}
        onClick={() => navigation.setPinnedDockId(dockPinned ? null : conversation.id)}>
        <svg viewBox="0 0 18 18" aria-hidden="true" fill={dockPinned ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="m10 2 6 6-2 1-1 4-2 1-7-7 1-2 4-1 1-2Z"/><path d="m7 11-5 5" fill="none"/></svg>
      </button>
      <button className="conversation-graph-dock-collapse" type="button" aria-expanded={!dockCollapsed}
        aria-label={dockCollapsed ? `Expand ${title}` : `Collapse ${title}`} onClick={() => setDockCollapsed((value) => !value)}>
        {dockCollapsed ? "Expand" : "Collapse"}
      </button>
      {dockCollapsed ? <strong className="conversation-graph-dock-title" title={title}>{title}</strong> : null}
    </div>;
  }

  function dockMovePosition(): CSSProperties {
    const anchor = dockMoveTriggerRef.current?.getBoundingClientRect();
    if (!anchor) return {};
    return { top: Math.min(anchor.bottom + 4, window.innerHeight - 120), left: Math.max(8, Math.min(anchor.left, window.innerWidth - 248)) };
  }

  const dockMinimum = phoneDock ? PHONE_DOCK_MIN : dockVertical ? 200 : 280;
  function dockAvailable() {
    return (dockVertical ? workspaceRef.current?.clientHeight : workspaceRef.current?.clientWidth) || 1000;
  }
  // Until the user resizes it, the panel is wide enough for a document and its children.
  function currentDockSize() {
    if (phoneDock && phoneDockSize !== null) return phoneDockSize;
    if (dockWidth !== null && !phoneDock) return dockWidth;
    const bounds = dockBodyRef.current?.parentElement?.getBoundingClientRect();
    return (dockVertical ? bounds?.height : bounds?.width) || Math.round(Math.min(DEFAULT_DOCK_SIZE, dockAvailable() * DEFAULT_DOCK_SHARE));
  }
  const dockMaximum = Math.max(dockMinimum, dockAvailable() - MIN_MAP_BESIDE_DOCK);

  function resizeDock(size: number) {
    if (phoneDock) { setPhoneDockSize(clampPhoneDockSize(size, dockAvailable())); return; }
    const next = Math.round(clamp(size, dockMinimum, Math.max(dockMinimum, dockAvailable() - MIN_MAP_BESIDE_DOCK)));
    setDockWidth(next);
    try { localStorage.setItem(DOCK_SIZE_STORAGE_KEY, String(next)); }
    catch { /* The size still applies for this visit. */ }
  }

  function openDocumentInDock(id: string) {
    if (!conversations[id]) return;
    if (dockPinned) navigation.setPinnedDockId(id);
    navigation.navigate({ selectedConversationId: id, dockedConversationId: id, source: null });
  }

  function closeDock() {
    setDockMoveOpen(false);
    navigation.setPinnedDockId(null);
    setDockedConversationId(null);
  }

  function moveDock(side: GraphDockSide) {
    setDockSide(side);
    try { localStorage.setItem(DOCK_SIDE_STORAGE_KEY, side); }
    catch { /* The panel still moves for this visit. */ }
  }

  function handleDockResizeKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    // The key pointing away from the panel's edge grows it.
    const grow = { right: "ArrowLeft", left: "ArrowRight", bottom: "ArrowUp", top: "ArrowDown" }[activeDockSide];
    const shrink = { right: "ArrowRight", left: "ArrowLeft", bottom: "ArrowDown", top: "ArrowUp" }[activeDockSide];
    if (event.key === grow) resizeDock(currentDockSize() + 24);
    else if (event.key === shrink) resizeDock(currentDockSize() - 24);
    else if (event.key === "Home") resizeDock(0);
    else if (event.key === "End") resizeDock(Infinity);
    else return;
    event.preventDefault();
  }

  function clientPointToWorld(clientX: number, clientY: number) {
    const viewportElement = viewportRef.current;
    const current = viewportStateRef.current;
    if (!viewportElement) return { x: 0, y: 0 };
    const rect = viewportElement.getBoundingClientRect();
    return {
      x: (clientX - rect.left - current.x) / current.scale,
      y: (clientY - rect.top - current.y) / current.scale,
    };
  }

  function toggleMultiSelect() {
    interactions.cancel();
    setIsMultiSelectActive((active) => {
      if (active) {
        setMultiSelectedConversationIds(new Set());
        setMarqueeBounds(null);
      }
      return !active;
    });
  }

  /** A tap on a dot shows its card first; the card's own tap opens the document. */
  function selectFromMap(conversationId: string) {
    const isDot = dotNodes.has(conversationId) || (showClusterDots && !panelView && clusterPlacements.has(conversationId));
    // Split beside the document, the document below is the card: a tap opens it there straight away.
    if (lastPointerTypeRef.current !== "touch" || !isDot || isMultiSelectActive || connectingConversationId || onSelectBesideDocument) {
      selectConversation(conversationId);
      return;
    }
    hoverIntent.cancel();
    setSnippetTapped(true);
    setSnippetId(conversationId);
  }

  function openTappedCard(conversationId: string) {
    setSnippetTapped(false);
    setSnippetId(null);
    if (dockedConversationId === conversationId && selectedConversationId === conversationId) return;
    selectConversation(conversationId);
  }

  function selectConversation(conversationId: string) {
    if (!conversations[conversationId]) {
      return;
    }

    if (isMultiSelectActive) {
      setMultiSelectedConversationIds((currentIds) => {
        const nextIds = new Set(currentIds);

        if (nextIds.has(conversationId)) {
          nextIds.delete(conversationId);
        } else {
          nextIds.add(conversationId);
        }

        return nextIds;
      });
      return;
    }

    if (onSelectBesideDocument) {
      setSnippetTapped(false);
      setSnippetId(null);
      pickedOnMapRef.current = conversationId;
      preserveSelectionViewRef.current = null;
      revealedSelectionKeyRef.current = `${conversationId}:compact`;
      navigation.navigate({ selectedConversationId: conversationId, detailLevel: "compact", source: null, dockedConversationId: null });
      onSelectBesideDocument(conversationId);
      return;
    }

    // Canvas cards stay put: selecting one outlines it and opens it in the
    // side panel to read and edit, as the computed views already do.
    const opensInPanel = compactTerritoryNodes || browsingGroups || documentsOnly || isCanvasMode;
    if (selectedConversationId === conversationId && !(opensInPanel && dockedConversationId !== conversationId)) {
      navigation.navigate({ selectedConversationId: null, detailLevel: "compact" });
      return;
    }

    setInspectedEdge(null);
    setInspectedClusterId(null);
    setSearchOpen(false);
    setExplorerOpen(false);
    if (opensInPanel) setDockCollapsed(false);
    onFocusCanvas?.();
    const outsideGroup = !!focusedTerritory && !focusedTerritory.nodes.some((node) => node.conversationId === conversationId);
    // A click highlights; it never moves the camera. Leaving a focused group is the one exception,
    // since the document isn't drawn until the map widens to show it.
    pickedOnMapRef.current = outsideGroup ? null : conversationId;
    preserveSelectionViewRef.current = null;
    revealedSelectionKeyRef.current = outsideGroup ? null : `${conversationId}:${isCanvasMode ? "compact" : "preview"}`;
    navigation.navigate({ selectedConversationId: conversationId, detailLevel: isCanvasMode ? "compact" : "preview", source: null,
      ...(!scopedIds.has(conversationId) ? { scope: { kind: "all" } as GraphScope } : {}),
      ...(outsideGroup
        ? { focusedTerritoryId: null, focusedTerritoryScale: null, overviewPresentation: "canvas" as const } : {}),
      ...(opensInPanel ? { dockedConversationId: conversationId, readerScroll: 0 } : {}) });
  }

  function expandConversation(conversationId: string) {
    if (!conversations[conversationId]) {
      return;
    }
    const placement = scene.nodes.find((node) => node.conversationId === conversationId);
    const canvas = viewportRef.current;
    if ((documentsOnly || browsingGroups || compactTerritoryNodes) && placement && canvas) {
      const footprint = documentsOnly ? documentFootprint : browsingFootprints.get(conversationId) ?? compactFootprint;
      const scale = clamp(viewport.scale * Math.max(360, Math.min(600, canvas.clientWidth - 48)) / footprint.width,
        viewport.scale, GRAPH_SCALE_MAX);
      const targetPlacement = browsingGroups
        ? layoutMapTerritoryOverview(territories, { x: 0, y: 0, scale }, canvas.clientWidth)
          .flatMap((territory) => territory.displayNodes).find((node) => node.conversationId === conversationId) ?? placement
        : placement;
      preserveSelectionViewRef.current = `${conversationId}:preview`;
      navigation.navigate({ selectedConversationId: conversationId, detailLevel: "preview", source: null,
        dockedConversationId: null,
        viewport: centerNodeInCanvas(targetPlacement, { width: canvas.clientWidth, height: canvas.clientHeight }, scale) });
      return;
    }

    preserveSelectionViewRef.current = null;
    navigation.navigate({ selectedConversationId: conversationId, detailLevel: "reader", source: null, dockedConversationId: null });
  }

  function dockConversation(conversationId: string) {
    if (!conversations[conversationId]) {
      return;
    }

    setDockCollapsed(false);
    preserveSelectionViewRef.current = `${conversationId}:preview`;
    navigation.navigate({ dockedConversationId: conversationId, selectedConversationId: conversationId, detailLevel: "preview", source: null, readerScroll: 0 });
  }

  function addChildConversation(parentConversationId: string) {
    const childConversationId = onCreateChildConversation(
      parentConversationId,
    );

    if (!childConversationId) {
      return;
    }

    navigation.navigate({ scope: { kind: "all" }, focusedTerritoryId: null, focusedTerritoryScale: null, selectedConversationId: childConversationId, detailLevel: "preview", expandedGroups: [] });
  }

  function changeScope(nextScope: GraphScope) {
    if (nextScope.kind === "focus") { focusConnections(nextScope.conversationId, nextScope.depth); return; }
    setInspectedEdge(null);
    setInspectedOverviewSources([]);
    setMultiSelectedConversationIds(new Set());
    setIsMultiSelectActive(false);
    navigation.navigate({ scope: nextScope, focusedTerritoryId: null, focusedTerritoryScale: null, query: "", selectedConversationId: null,
      detailLevel: "compact", expandedGroups: [], overviewPresentation: documentsOnly ? "documents" : "map" });
    setFitAfterArrange(true);
  }

  function rememberModeCamera() {
    return { ...navigation.state.modeCameras, [viewMode]: {
      viewport, scopeKey: JSON.stringify(scope), focusedTerritoryId, focusedTerritoryScale,
    } };
  }

  function chooseViewMode(nextMode: GraphViewMode) {
    interactions.cancel();
    setInspectedEdge(null);
    setInspectedPersonalConnection(null); setInspectedRelationId(null);
    setInspectedOverviewSources([]);
    setMultiSelectedConversationIds(new Set());
    setIsMultiSelectActive(false);
    const focusId = selectedConversationId && conversations[selectedConversationId] ? selectedConversationId : activeConversationId;
    const baseScope = scope.kind === "focus" ? navigation.state.scopeBeforeFocus ?? { kind: "all" } as GraphScope : scope;
    const nextScope: GraphScope = nextMode === "focus"
      ? { kind: "focus", conversationId: focusId, depth: scope.kind === "focus" ? scope.depth : 1 } : baseScope;
    const modeCameras = rememberModeCamera();
    const nextSelection = selectedConversationId ?? (nextMode === "focus" ? focusId : null);
    // Back from Focus to the Map: the document at the ring's centre stays in view, centered.
    const centerSelection = nextMode === "canvas" && scope.kind === "focus" && !!nextSelection;
    const camera = modeCameras[nextMode];
    const restoredCamera = !centerSelection && camera?.scopeKey === JSON.stringify(nextScope) ? camera : null;
    const nextDetail = detailLevel === "reader" ? "preview" : detailLevel;
    revealedSelectionKeyRef.current = nextSelection && !centerSelection ? `${nextSelection}:${nextDetail}` : null;
    restoringHistoryRef.current = !centerSelection;
    fitAsOverviewRef.current = false;
    setFitAfterArrange(!isGraphPanelMode(nextMode) && !restoredCamera && !centerSelection);
    navigation.navigate({ viewMode: nextMode, contentLens: "documents", modeCameras, scope: nextScope,
      documentViewMode: !isGraphPanelMode(nextMode) ? nextMode : !isGraphPanelMode(viewMode) ? viewMode : navigation.state.documentViewMode,
      scopeBeforeFocus: nextMode === "focus" ? baseScope : null,
      selectedConversationId: nextSelection, detailLevel: nextDetail,
      dockedConversationId: dockedConversationId ?? (detailLevel === "reader" ? selectedConversationId : null),
      overviewPresentation: nextMode === "canvas" ? "canvas" : nextMode === "topics" ? "map" : "documents",
      documentLayoutMode: nextMode === "lineage" ? documentLayoutMode === "tree-down" ? "tree-down" : "tree-right"
        : nextMode === "focus" || nextMode === "network" || nextMode === "clusters" ? "connections" : documentLayoutMode,
      focusedTerritoryId: nextMode === "topics" ? restoredCamera?.focusedTerritoryId ?? null : null,
      focusedTerritoryScale: nextMode === "topics" ? restoredCamera?.focusedTerritoryScale ?? null : null,
      ...(restoredCamera ? { viewport: restoredCamera.viewport } : {}),
    });
  }

  function toggleRelation(kind: GraphRelationKind) {
    const kinds = navigation.state.relationKinds;
    navigation.update({ relationKinds: kinds.includes(kind) ? kinds.filter((value) => value !== kind) : [...kinds, kind] });
  }

  const [topicPicked, setTopicPicked] = useState(false);
  const [topicReveal, setTopicReveal] = useState<string | null>(null);
  const scopeChoice: MapScopeChoice = scope.kind === "focus" ? documentLayoutMode === "family" ? "note" : "around"
    : topicPicked ? "topic" : "all";
  function chooseScope(next: MapScopeChoice) {
    const center = selectedConversationId && conversations[selectedConversationId] ? selectedConversationId
      : scope.kind === "focus" ? scope.conversationId : activeConversationId;
    if (next === "note") { focusConnections(center, 1, "family"); return; }
    if (next === "around") { focusConnections(center, 2, "connections"); return; }
    setTopicPicked(next === "topic");
    if (scope.kind === "focus" || !isCanvasMode) chooseViewMode("canvas");
    if (next === "topic") { navigation.update({ selectedConversationId: center }); setTopicReveal(center); }
    // A lit roadmap frames its own steps once the wider map is drawn; otherwise fit everything.
    else if (spotlight) framedSpotlightRef.current = null;
    else setFitAfterArrange(true);
  }
  useEffect(() => { if (scopeRequest) chooseScope(scopeRequest.choice); }, [scopeRequest?.requestId]);
  // The library is the whole vault, so opening Tiles or Clusters widens a narrower scope to All.
  useEffect(() => { if (libraryActive && (scopeChoice !== "all" || !isCanvasMode)) chooseScope("all"); }, [libraryActive]);
  // Topic: the map at a distance where this note's topic box and its neighbours read together.
  useEffect(() => {
    if (!topicReveal || scope.kind === "focus") return;
    const handle = window.setTimeout(() => {
      const viewportElement = viewportRef.current;
      const placement = scene.nodes.find((node) => node.conversationId === topicReveal);
      setTopicReveal(null);
      if (!viewportElement || !placement) { fitGraph(); return; }
      applyViewport(centerNodeInCanvas(placement, viewportElement.getBoundingClientRect(), 0.55));
    }, 120);
    return () => window.clearTimeout(handle);
  }, [topicReveal, scope.kind, scene.nodes]);

  function focusConnections(conversationId: string, depth = 1, mode: DocumentLayoutMode = "connections") {
    if (!conversations[conversationId]) return;
    pickedOnMapRef.current = null;
    interactions.cancel();
    setInspectedEdge(null);
    setInspectedPersonalConnection(null); setInspectedRelationId(null);
    setInspectedOverviewSources([]);
    setMultiSelectedConversationIds(new Set());
    setIsMultiSelectActive(false);
    setSearchOpen(false);
    setExplorerOpen(false);
    fitAsOverviewRef.current = false;
    revealedSelectionKeyRef.current = `${conversationId}:compact`;
    preserveSelectionViewRef.current = null;
    navigation.navigate({ viewMode: "focus", contentLens: "documents", modeCameras: rememberModeCamera(), scopeBeforeFocus: scope.kind === "focus" ? navigation.state.scopeBeforeFocus : scope,
      scope: { kind: "focus", conversationId, depth: Math.max(1, Math.floor(depth)) },
      selectedConversationId: conversationId, dockedConversationId: null, detailLevel: "compact", source: null,
      focusedTerritoryId: null, focusedTerritoryScale: null, overviewPresentation: "documents", documentLayoutMode: mode,
      documentLayoutVersion: 1, query: "", expandedGroups: [], showRelated: false });
    onFocusCanvas?.();
    setFitAfterArrange(true);
  }

  function openGroup(placement: ConversationGraphGroupPlacement) {
    const territory = territories.find((item) => item.id === placement.groupId);
    if (territory) fitTerritory(territory);
  }

  function selectCluster(cluster: GravityCluster | GravityClusterGroup) {
    if (inspectedClusterId === cluster.id) { setInspectedClusterId(null); return; }
    setInspectedEdge(null);
    setSearchOpen(false);
    setExplorerOpen(false);
    navigation.navigate({ selectedConversationId: null, dockedConversationId: null, detailLevel: "compact", source: null });
    setInspectedClusterId(cluster.id);
  }

  function openCluster(cluster: GravityCluster) {
    const canvas = viewportRef.current;
    if (!canvas) return;
    interactions.cancel();
    setOpenedClusterId(cluster.id);
    applyManualViewport(fitGravityCluster(cluster, { width: canvas.clientWidth, height: canvas.clientHeight }));
  }

  /** A frame's name zooms the Canvas to that group, staying on the Canvas. */
  function chooseCanvasGrouping(next: CanvasGrouping) {
    interactions.cancel();
    setMultiSelectedConversationIds(new Set());
    setIsMultiSelectActive(false);
    setCanvasGrouping(next);
    setFitAfterArrange(true);
  }

  /**
   * Flies to a zoom level. With a theme, box or block, the camera centres on it and zooms as far as
   * shows all of it without leaving the level; without one it stays on whatever is in the middle of the map.
   */
  function zoomToLevel(level: MapZoomLevel, target?: { x: number; y: number; width: number; height: number }) {
    const canvas = viewportRef.current;
    if (!canvas?.clientWidth || !canvas.clientHeight || !zoomScales) return;
    interactions.cancel();
    const width = canvas.clientWidth, height = canvas.clientHeight, current = viewportStateRef.current;
    const centre = { x: (width / 2 - current.x) / current.scale, y: (height / 2 - current.y) / current.scale };
    if (!target && (level === "themes" || level === zoomLevels[0])) {
      // The broadest level shows the whole map: as Fit shows it, or further out when Fit would still show a closer level.
      const left = Math.min(...canvasGroupBoxes.map((box) => box.x)), top = Math.min(...canvasGroupBoxes.map((box) => box.y));
      const right = Math.max(...canvasGroupBoxes.map((box) => box.x + box.width)), bottom = Math.max(...canvasGroupBoxes.map((box) => box.y + box.height));
      const fit = Math.min((width - 56) / Math.max(1, right - left), (height - 130) / Math.max(1, bottom - top));
      const ceiling = level === "themes" ? zoomScales.topicsFrom * 0.92 : level === "topics" ? zoomScales.blocksFrom * 0.92
        : level === "blocks" ? zoomScales.notesFrom * 0.94 : zoomScales.previewsFrom * 0.9;
      const scale = Math.min(fit, ceiling);
      flyTo(cameraOn({ x: (left + right) / 2, y: (top + bottom) / 2 - 16 / scale }, scale));
      return;
    }
    if (!target) {
      // Stay on what the middle of the map shows at that level.
      if (level === "topics") target = canvasThemeBoxes.find((theme) => canvasBoxAt([theme as unknown as CanvasGroupBox], centre)) ?? undefined;
      else if (level === "blocks" || level === "notes") target = canvasBoxAt(canvasGroupBoxes, centre) ?? undefined;
    }
    const [floor, ceiling] = level === "topics" ? [zoomScales.topicsFrom * 1.12, zoomScales.blocksFrom * 0.9]
      : level === "blocks" ? [zoomScales.blocksFrom * 1.06, zoomScales.notesFrom * 0.94]
      : level === "notes" ? [zoomScales.notesFrom * 1.06, zoomScales.previewsFrom * 0.9] : [zoomScales.previewsFrom * 1.04, zoomScales.previewsFrom * 1.04];
    if (level === "previews") {
      // The document nearest the middle keeps its place.
      let nearest: { x: number; y: number } | null = null, best = Infinity;
      for (const node of scene.nodes) {
        const x = node.x + node.width / 2, y = node.y + node.height / 2, distance = Math.hypot(x - centre.x, y - centre.y);
        if (distance < best) { best = distance; nearest = { x, y }; }
      }
      flyTo(cameraOn(nearest ?? centre, floor));
      return;
    }
    const scale = target ? Math.max(floor, Math.min(ceiling, Math.min((width - 80) / Math.max(1, target.width), (height - 150) / Math.max(1, target.height))))
      : Math.max(floor, Math.min(ceiling, mapZoomLevelScale(level, zoomScales)));
    flyTo(cameraOn(target ? { x: target.x + target.width / 2, y: target.y + target.height / 2 } : centre, scale));
  }

    function fitCanvasGroupBox(box: CanvasGroupBox) {
    // A topic tile opens one step in: its named blocks when it has them, else its documents.
    if (canvasGroupsCollapsed && zoomScales) { zoomToLevel(box.blocks?.some((block) => blockNames.has(block.id)) ? "blocks" : "notes", box); return; }
    const canvas = viewportRef.current;
    if (!canvas?.clientWidth || !canvas.clientHeight) return;
    interactions.cancel();
    const fit = calculateFitViewport({ ...scene, nodes: [groupBoxPlacement(box)], groups: [] }, { clientWidth: canvas.clientWidth, clientHeight: canvas.clientHeight - 40 }, false);
    applyManualViewport({ ...fit, y: fit.y + 40 });
  }

  function fitTerritory(territory: MapTerritory) {
    interactions.cancel();
    setInspectedEdge(null);
    setInspectedPersonalConnection(null); setInspectedRelationId(null);
    setInspectedOverviewSources([]);
    setMultiSelectedConversationIds(new Set());
    setIsMultiSelectActive(false);
    navigation.navigate({ viewMode: "topics", contentLens: "documents", modeCameras: rememberModeCamera(), focusedTerritoryId: territory.id, focusedTerritoryScale: null, selectedConversationId: null,
      dockedConversationId: null, source: null, detailLevel: "compact", overviewPresentation: "map",
      expandedGroups: [...new Set([...expandedGroups, territory.id])] });
    // Wait for a closing reader to give its space back before computing the fit.
    setFitAfterArrange(true);
  }

  function showAllGroups() {
    interactions.cancel();
    setInspectedEdge(null);
    setInspectedPersonalConnection(null); setInspectedRelationId(null);
    setInspectedOverviewSources([]);
    setMultiSelectedConversationIds(new Set());
    setIsMultiSelectActive(false);
    fitAsOverviewRef.current = true;
    navigation.navigate({ viewMode: "topics", contentLens: "documents", modeCameras: rememberModeCamera(), scope: { kind: "all" }, focusedTerritoryId: null, focusedTerritoryScale: null,
      selectedConversationId: null, dockedConversationId: null, source: null,
      detailLevel: "compact", expandedGroups: [], overviewPresentation: "map", query: "" });
    setFitAfterArrange(true);
  }

  function showDocuments() {
    interactions.cancel();
    setInspectedEdge(null);
    setInspectedPersonalConnection(null); setInspectedRelationId(null);
    setInspectedOverviewSources([]);
    setMultiSelectedConversationIds(new Set());
    setIsMultiSelectActive(false);
    setSearchOpen(false);
    setExplorerOpen(false);
    fitAsOverviewRef.current = false;
    navigation.navigate({ viewMode: null, contentLens: "documents", modeCameras: rememberModeCamera(), scope: { kind: "all" }, focusedTerritoryId: null, focusedTerritoryScale: null,
      selectedConversationId: null, dockedConversationId: null, source: null, detailLevel: "compact",
      expandedGroups: [], overviewPresentation: "documents", documentLayoutVersion: 1, query: "",
      // "Around focused node" has no center once every document shows; trees carry over.
      ...(focusedNodeId && documentLayoutMode === "connections" ? { documentLayoutMode: "auto" as const } : {}) });
    setFitAfterArrange(true);
  }

  function chooseDocumentLayout(mode: DocumentLayoutMode) {
    interactions.cancel();
    setInspectedEdge(null);
    setInspectedPersonalConnection(null); setInspectedRelationId(null);
    setAutoArrangeError(null);
    navigation.navigate({ documentLayoutMode: mode, selectedConversationId: focusedNodeId,
      dockedConversationId: null, source: null, detailLevel: "compact" });
    setFitAfterArrange(true);
  }

  function openOverviewItem(id: string) {
    if (id === "ungrouped") return changeScope({ kind: "ungrouped" });
    const separator = id.indexOf(":");
    const kind = id.slice(0, separator);
    const value = id.slice(separator + 1);
    if (kind === "concept") { navigation.update({ selectedConceptId: value }); changeScope({ kind, conceptId: value }); }
    if (kind === "group") changeScope({ kind, groupId: value });
    if (kind === "category") {
      const category = categorizedThreads.find((thread) => thread.categoryId === value);
      if (category) changeScope({ kind, categoryId: category.categoryId });
    }
  }

  function openEvidence(evidence: GraphEvidenceRef) {
    if (!conversations[evidence.conversationId]) return;
    setInspectedEdge(null);
    setInspectedOverviewSources([]);
    revealedSelectionKeyRef.current = null;
    preserveSelectionViewRef.current = null;
    setDockCollapsed(false);
    if (panelView) {
      revealedSelectionKeyRef.current = `${evidence.conversationId}:preview`;
      navigation.navigate({ selectedConversationId: evidence.conversationId, dockedConversationId: evidence.conversationId,
        detailLevel: "preview", source: evidence, readerScroll: 0 });
      return;
    }
    const withinFocusedTerritory = focusedTerritory?.nodes.some((node) => node.conversationId === evidence.conversationId);
    navigation.navigate({
      scope: scopedIds.has(evidence.conversationId) ? scope : { kind: "all" },
      overviewPresentation: documentsOnly ? "documents" : withinFocusedTerritory ? "map" : "canvas",
      focusedTerritoryId: withinFocusedTerritory ? focusedTerritoryId : null,
      focusedTerritoryScale: withinFocusedTerritory ? focusedTerritoryScale : null,
      selectedConversationId: evidence.conversationId, dockedConversationId: evidence.conversationId,
      detailLevel: "preview", source: evidence, readerScroll: 0,
      expandedGroups: [...new Set([...expandedGroups, ...Object.values(groups).filter((group) => group.conversationIds.includes(evidence.conversationId)).map((group) => group.id)])],
    });
  }

  function branchEvidence(conversation: Conversation): GraphEvidenceRef | null {
    const anchor = conversation.branchAnchor;
    return anchor ? { conversationId: anchor.sourceConversationId, sourceKind: anchor.sourceBlockId ? "document" : "message", sourceBlockId: anchor.sourceBlockId, messageId: anchor.sourceMessageId, quote: anchor.quote, startOffset: anchor.startOffset, endOffset: anchor.endOffset } : conversation.parentId ? { conversationId: conversation.parentId, sourceKind: "conversation" } : null;
  }

  function saveConcepts(next: GraphConcept[]) {
    setConcepts(next);
    setConceptSaveError(workspaceKey ? !writeGraphConcepts(workspaceKey, next) : true);
  }

  function addSelectionToConcept(id: string) {
    if (!selectedConversation) return;
    const member: GraphEvidenceRef = source?.conversationId === selectedConversation.id ? source : { conversationId: selectedConversation.id, sourceKind: "conversation" };
    saveConcepts(concepts.map((concept) => concept.id !== id || concept.members.some((item) => JSON.stringify(item) === JSON.stringify(member)) ? concept : { ...concept, members: [...concept.members, member] }));
  }

  function restoreHistory(direction: "back" | "forward") {
    window.cancelAnimationFrame(flightRef.current);
    window.clearTimeout(cameraSettleRef.current);
    setInspectedEdge(null);
    setInspectedOverviewSources([]);
    setFitAfterArrange(false);
    fitAsOverviewRef.current = false;
    restoringHistoryRef.current = true;
    setRestoreRevision((value) => value + 1);
    if (direction === "back") navigation.back(); else navigation.forward();
  }

  /** A camera at the current zoom (or `scale`) centered on a map point. */
  function cameraOn(point: { x: number; y: number }, scale = viewportStateRef.current.scale): GraphViewport {
    const element = viewportRef.current;
    return { scale, x: (element?.clientWidth ?? 0) / 2 - point.x * scale, y: (element?.clientHeight ?? 0) / 2 - point.y * scale };
  }
  /** Moves keyboard focus to a document's card once it is drawn. */
  function focusCard(id: string) {
    const find = () => sectionRef.current?.querySelector<HTMLElement>(`[data-conversation-id="${CSS.escape(id)}"] .conversation-graph-node-select`);
    const card = find();
    if (card) { card.focus({ preventScroll: true }); return; }
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => find()?.focus({ preventScroll: true })));
  }
  function goToDocument(id: string) {
    const point = placementCenter(id);
    if (!point) return;
    navigation.update({ selectedConversationId: id });
    keepConversationVisible(id);
    focusCard(id);
  }
  function travelFrom(id: string, direction: TravelDirection) {
    const origin = placementCenter(id);
    if (!origin) return;
    const withCenters = (ids: Iterable<string>) => [...ids].flatMap((other) => {
      const point = other === id ? undefined : placementCenter(other);
      return point ? [{ id: other, ...point }] : [];
    });
    const next = nextInDirection(origin, withCenters(linkedIdsOf(id)), direction)
      ?? nextInDirection(origin, withCenters(renderedNodePlacements.map((placement) => placement.conversationId)), direction);
    if (next) goToDocument(next);
  }
  function matchOrder() {
    if (!mapMatches?.size) return [];
    const items = scene.nodes.filter((node) => mapMatches.has(node.conversationId))
      .map((node) => ({ id: node.conversationId, x: node.x + node.width / 2, y: node.y + node.height / 2 }));
    return readingOrder(items, Math.max(80, typicalCardWidth * 0.75));
  }
  /** Steps the selection through filter matches in reading order, gliding to each. */
  function stepMatch(direction: 1 | -1) {
    const order = matchOrder();
    if (!order.length) return;
    const at = order.findIndex((item) => item.id === selectedConversationId);
    const next = order[at < 0 ? direction > 0 ? 0 : order.length - 1 : (at + direction + order.length) % order.length];
    navigation.update({ selectedConversationId: next.id });
    const element = viewportRef.current;
    const current = viewportStateRef.current;
    const screen = { x: current.x + next.x * current.scale, y: current.y + next.y * current.scale };
    const onScreen = element && screen.x > 40 && screen.y > 60 && screen.x < element.clientWidth - 40 && screen.y < element.clientHeight - 80;
    if (!onScreen) flyTo(cameraOn(next, Math.max(current.scale, Math.min(1, LANDMARK_CARD_WIDTH * 2 / Math.max(1, typicalCardWidth)))));
  }
  function openSignpost(signpost: Signpost) {
    const element = viewportRef.current;
    if (signpost.ids.length === 1) {
      const id = signpost.ids[0], point = placementCenter(id);
      if (!point) return;
      flyTo(cameraOn(point), () => { if (id !== selectedConversationId) goToDocument(id); else focusCard(id); });
      return;
    }
    const ids = new Set([...signpost.ids, ...(selectedConversationId ? [selectedConversationId] : [])]);
    const nodes = scene.nodes.filter((node) => ids.has(node.conversationId));
    if (element && nodes.length) flyTo(calculateFitViewport({ ...scene, nodes, groups: [] }, element, !isCanvasMode));
  }
  function openLandmark(landmark: PlacedLandmark) {
    const element = viewportRef.current;
    if (!element) return;
    if (landmark.id.startsWith("doc:")) {
      const id = landmark.id.slice(4), point = placementCenter(id);
      if (point) flyTo(cameraOn(point, Math.max(viewportStateRef.current.scale, LANDMARK_CARD_WIDTH * 2.5 / Math.max(1, typicalCardWidth))), () => goToDocument(id));
      return;
    }
    const rootId = landmark.id.slice("family:".length);
    const family = new Set<string>();
    const stack = [rootId];
    while (stack.length && family.size < 5000) {
      const id = stack.pop()!;
      if (family.has(id) || !conversations[id]) continue;
      family.add(id);
      stack.push(...conversations[id].childIds);
    }
    const nodes = scene.nodes.filter((node) => family.has(node.conversationId));
    if (nodes.length) flyTo(calculateFitViewport({ ...scene, nodes, groups: [] }, element, false));
  }
  /** Adds a "near the selected document" filter and opens the filter bar. */
  function filterToNeighbors(id: string) {
    setLens({ filters: [...lens.filters.filter((filter) => filter.kind !== "near"), newLensFilter("near", Date.now(), id)] });
    setLensOpen(true);
  }

  if (!activeConversation) {
    return null;
  }

  const minimapScale = Math.min(112 / Math.max(1, worldBounds.width), 66 / Math.max(1, worldBounds.height));
  const worldViewport = {
    height: viewportSize.height / viewport.scale,
    width: viewportSize.width / viewport.scale,
    x: -viewport.x / viewport.scale,
    y: -viewport.y / viewport.scale,
  };
  const minimapViewport = {
    height:
      Math.min(worldBounds.bottom, worldViewport.y + worldViewport.height) -
      Math.max(worldBounds.top, worldViewport.y),
    width:
      Math.min(worldBounds.right, worldViewport.x + worldViewport.width) -
      Math.max(worldBounds.left, worldViewport.x),
    x: Math.max(worldBounds.left, worldViewport.x),
    y: Math.max(worldBounds.top, worldViewport.y),
  };
  const showMinimapViewport =
    minimapViewport.height > 0 && minimapViewport.width > 0;
  // Only links touching a drawn card are drawn, up to a budget, so a large
  // vault never puts thousands of paths on the canvas.
  const renderedCardIds = new Set(renderedNodePlacements.map((placement) => placement.conversationId));
  let connectionBudget = MAX_GRAPH_CONNECTIONS;
  const drawsConnection = (sourceId: string, targetId: string) =>
    (renderedCardIds.has(sourceId) || renderedCardIds.has(targetId)) && connectionBudget-- > 0;
  // Links are looked up from the drawn cards, so a render never walks every
  // link in the vault.
  let drawnPersonalLinks: Array<[string, string]> = [];
  let drawnRelationEdges: typeof documentGraphEdges = [];
  if (showLinks) {
    const seenLinks = new Set<string>(), seenEdges = new Set<string>();
    for (const id of renderedCardIds) {
      for (const pair of personalLinksByDocument.get(id) ?? []) {
        const key = `${pair[0]}\n${pair[1]}`;
        if (!seenLinks.has(key)) { seenLinks.add(key); drawnPersonalLinks.push(pair); }
      }
      for (const edge of relationEdgesByDocument.get(id) ?? []) {
        if (!seenEdges.has(edge.id)) { seenEdges.add(edge.id); drawnRelationEdges.push(edge); }
      }
    }
  }
  const scenePlacement = (id: string) => previewPlacementByConversationId.get(id) ?? placementByConversationId.get(id);
  const lineScenePlacement = (id: string) => { const placement = scenePlacement(id); return placement && lineBounds(placement); };
  const placementCenter = (id: string) => {
    const placement = scenePlacement(id);
    return placement ? { x: placement.x + placement.width / 2, y: placement.y + placement.height / 2 } : undefined;
  };
  // A busy map draws only the selected or hovered document's links, sharp,
  // and sums the rest into strands between regions (clusters, or patches of
  // the screen elsewhere), so thousands of lines don't become a hairball.
  // The landscape places documents by meaning, not by links, so it draws only the selected or hovered document's.
  const busyLines = isLandscapeMode || (linesMode === "auto" && drawnPersonalLinks.length + drawnRelationEdges.length > BUSY_LINK_COUNT);
  // Documents whose circle sits under the link lens; their lines show, named, and every other line fades.
  const linkLens = linkLensActive && linkLensPoint ? linkLensPoint : null;
  const inLinkLens = (id: string) => {
    const point = linkLens && placementCenter(id);
    return !!point && Math.hypot(viewport.x + point.x * viewport.scale - linkLens.x, viewport.y + point.y * viewport.scale - linkLens.y) <= LINK_LENS_RADIUS;
  };
  const touchesLens = (sourceId: string, targetId: string) => inLinkLens(sourceId) || inLinkLens(targetId);
  tracksHoverRef.current = busyLines || drawsDots;
  const lineFocusIds = new Set([selectedConversationId, busyLines ? hoveredId : null].filter((id): id is string => !!id && !!conversations[id]));
  // While a busy map hides lines, the hovered or selected document's linked cards light up.
  const lineFocusNeighbors = new Set(busyLines ? [...lineFocusIds].flatMap(linkedIdsOf) : []);
  // Hovering or selecting a circle fades every circle and line not linked to it, so its neighbourhood stands out.
  const relationFocusIds = new Set(drawsDots && !zoomThrough && !linkLens ? [selectedConversationId, hoveredId]
    .filter((id): id is string => !!id && !!conversations[id] && dotNodes.has(id)) : []);
  const relationNeighbors = new Set([...relationFocusIds].flatMap(linkedIdsOf));
  const relationFaded = (id: string) => relationFocusIds.size > 0 && !relationFocusIds.has(id) && !relationNeighbors.has(id);
  // Hovering a circle fades every other line back hard; a picked document alone keeps them as calm lines (below).
  const hoveringLines = !!hoveredId && relationFocusIds.has(hoveredId) && hoveredId !== selectedConversationId;
  const lineFaded = (sourceId: string, targetId: string) => linkLens ? !touchesLens(sourceId, targetId)
    : hoveringLines && !relationFocusIds.has(sourceId) && !relationFocusIds.has(targetId);
  let linkBundles: ReturnType<typeof bundleLinks> = [];
  if (busyLines) {
    const touchesFocus = (sourceId: string, targetId: string) => lineFocusIds.has(sourceId) || lineFocusIds.has(targetId) || touchesLens(sourceId, targetId);
    const hidden = [
      ...drawnPersonalLinks.filter(([sourceId, targetId]) => !touchesFocus(sourceId, targetId)),
      ...drawnRelationEdges.filter((edge) => !touchesFocus(edge.sourceId, edge.targetId)).map((edge) => [edge.sourceId, edge.targetId] as [string, string]),
    ];
    const cell = screenGridRegion(viewport.scale, 360);
    const regionOf = clusterLayout ? (id: string) => clusterLayout.clusterByDocumentId.get(id)
      : (id: string) => { const point = placementCenter(id); return point && cell(point); };
    // Single stray lines are left out; hovering or selecting a document brings its own back.
    // The landscape's regions already say what belongs together, so it sums no strands.
    if (!isLandscapeMode) linkBundles = bundleLinks(hidden, regionOf, placementCenter, 48).filter((bundle) => bundle.count >= 2);
    drawnPersonalLinks = drawnPersonalLinks.filter(([sourceId, targetId]) => touchesFocus(sourceId, targetId));
    drawnRelationEdges = drawnRelationEdges.filter((edge) => touchesFocus(edge.sourceId, edge.targetId));
  }
  // Calm lines: only the lines touching the picked document (or the one the map is centred on) keep
  // their colour and arrow; the rest are drawn thin and grey, so a crowded neighbourhood reads as
  // shapes, not a tangle. Picking another circle brings its lines forward; hovering one fades the rest.
  const lineAnchorIds = new Set([selectedConversationId ?? (documentsOnly ? documentLayout?.centerNodeId : null)]
    .filter((id): id is string => !!id && !!conversations[id]));
  const calmLines = linesMode === "auto" && !busyLines && !linkLens && !hoveringLines
    && (lineAnchorIds.size > 0 || drawnPersonalLinks.length + drawnRelationEdges.length > CALM_LINE_COUNT);
  const lineQuiet = (sourceId: string, targetId: string) => calmLines && !lineAnchorIds.has(sourceId) && !lineAnchorIds.has(targetId);
  const mapOverlaysShown = !panelView && !showThemeOverview && viewportSize.width > 0;
  // Signposts on the screen's edge toward the selected document's links (and the document itself) when they are off screen.
  const signposts: Signpost[] = mapOverlaysShown && selectedConversationId && !zoomThrough ? edgeSignposts(
    [selectedConversationId, ...linkedIdsOf(selectedConversationId)].flatMap((id) => {
      const point = placementCenter(id);
      return point ? [{ id, x: viewport.x + point.x * viewport.scale, y: viewport.y + point.y * viewport.scale }] : [];
    }).slice(0, 400), viewportSize, { top: 52, right: 16, bottom: 64, left: 16 }, 120) : [];
  // Circles keep their titles until they hide, so their signposts wait until then too.
  const landmarks = mapOverlaysShown && landmarkPool.length && typicalCardWidth * viewport.scale < (drawsDots ? CANVAS_TITLE_MIN_WIDTH : LANDMARK_CARD_WIDTH)
    ? placeLandmarks(landmarkPool, viewport, viewportSize) : [];
  // The levels this map has, for the trail of what the middle of the map is in: theme, topic, block. Zooming the map itself
  // moves between levels; there is no separate control for them (Jon, 2026-12-07).
  const zoomLevels = zoomLevel && zoomScales && mapOverlaysShown && viewportSize.width ? reachableMapZoomLevels(zoomScales,
    Math.min((viewportSize.width - 56) / Math.max(1, Math.max(...canvasGroupBoxes.map((box) => box.x + box.width)) - Math.min(...canvasGroupBoxes.map((box) => box.x))),
      (viewportSize.height - 130) / Math.max(1, Math.max(...canvasGroupBoxes.map((box) => box.y + box.height)) - Math.min(...canvasGroupBoxes.map((box) => box.y)))),
    { hasThemes: canvasThemeBoxes.length > 0, hasBlocks: blockNames.size > 0 }) : [];
  const zoomTrail: MapZoomCrumb[] = [];
  let zoomTrailSummary: string | undefined;
  if (zoomLevel && zoomLevels.length > 1 && !zoomThrough) {
    const centre = { x: (viewportSize.width / 2 - viewport.x) / viewport.scale, y: (viewportSize.height / 2 - viewport.y) / viewport.scale };
    // You are "in" something once it is under the middle of the map and takes up half the screen one way or the other.
    const inside = (rect: { x: number; y: number; width: number; height: number }) => centre.x >= rect.x && centre.x <= rect.x + rect.width && centre.y >= rect.y && centre.y <= rect.y + rect.height
      && (rect.width * viewport.scale >= viewportSize.width / 2 || rect.height * viewport.scale >= viewportSize.height / 2);
    zoomTrail.push({ id: "all", label: "All", onOpen: fitGraph });
    const theme = zoomLevel !== "themes" ? canvasThemeBoxes.find(inside) : undefined;
    if (theme) { zoomTrail.push({ id: theme.id, label: theme.label, onOpen: () => zoomToLevel("topics", theme) }); zoomTrailSummary = levelSummaries.get(theme.id); }
    const box = !canvasGroupsCollapsed ? canvasGroupBoxes.find(inside) : undefined;
    if (box) {
      zoomTrail.push({ id: box.id, label: box.label, onOpen: () => zoomToLevel(box.blocks?.some((block) => blockNames.has(block.id)) ? "blocks" : "notes", box) });
      zoomTrailSummary = levelSummaries.get(box.id);
      const block: CanvasBlock | undefined = zoomLevel !== "blocks" ? box.blocks?.find((item) => blockNames.has(item.id) && inside(item)) : undefined;
      if (block) zoomTrail.push({ id: block.id, label: blockNames.get(block.id)!, onOpen: () => zoomToLevel("notes", block) });
    }
  }
  const matchPosition = (lensOpen || searchMatches) && selectedConversationId && mapMatches?.has(selectedConversationId)
    ? matchOrder().findIndex((item) => item.id === selectedConversationId) + 1 || null : null;

  function openExplorer() {
    setSearchOpen(false);
    if (onOpenExplorer) onOpenExplorer();
    else setExplorerOpen((open) => !open);
  }
  const explorationContent = <div className="graph-map-explorer-content" hidden={!isVisible}>
          <GraphExplorationPanel
            overviewItems={overviewItems} sourceItems={scope.kind === "concept" && !query.trim() ? (concepts.find((concept) => concept.id === scope.conceptId)?.members ?? []).map((evidence, index) => {
              const resolved = resolveGraphEvidence(conversations, evidence);
              return { id: `member-${index}`, title: conversations[evidence.conversationId]?.title ?? "Removed source", preview: evidence.quote || excerpt(resolved.content ?? "This source is no longer available.", 180), sourceLabel: resolved.status === "missing" || resolved.status === "stale" ? "Source needs review" : "Discusses concept · added by you", evidence };
            }) : sourceItems}
            concepts={concepts} scopeLabel={scopeLabel} scopeKind={scope.kind} scopeKey={JSON.stringify(scope)}
            selectedConversationTitle={selectedConversation?.title}
            selectedConceptId={scope.kind === "concept" ? scope.conceptId : undefined}
            query={query} onQueryChange={(value) => navigation.update({ query: value })}
            onOpenOverviewItem={openOverviewItem} onSelectSource={openEvidence}
            onCreateConcept={(label, description) => {
              const members: GraphEvidenceRef[] = selectedConversation ? [source?.conversationId === selectedConversation.id ? source : { conversationId: selectedConversation.id, sourceKind: "conversation" }] : [];
              const concept = { id: crypto.randomUUID(), label, description, members };
              saveConcepts([...concepts, concept]);
              changeScope({ kind: "concept", conceptId: concept.id });
            }}
            onUpdateConcept={(concept) => saveConcepts(concepts.map((item) => item.id === concept.id ? concept : item))}
            onDeleteConcept={(id) => { saveConcepts(concepts.filter((concept) => concept.id !== id)); if (scope.kind === "concept" && scope.conceptId === id) changeScope({ kind: "all" }); }}
            onAddSelectionToConcept={addSelectionToConcept}
            onFocusSelection={() => { if (selectedConversation) changeScope({ kind: "focus", conversationId: selectedConversation.id, depth: 1 }); }}
            onShowBranchSource={selectedConversation?.parentId ? () => { const evidence = branchEvidence(selectedConversation); if (evidence) openEvidence(evidence); } : undefined}
          />
          {conceptSaveError ? <p className="graph-map-storage-error" role="status">Concept changes could not be saved on this device. Keep this view open to retain them.</p> : null}
  </div>;

  // Views outside the toolbar tabs are named on the options button so the active view stays visible.
  const secondaryViewLabel = navigation.state.contentLens === "concepts" ? "Concepts"
    : MORE_GRAPH_VIEW_MODES.find((item) => item.id === viewMode)?.label;
  function closeViewOptions() { sectionRef.current?.querySelector(".graph-map-view-options")?.removeAttribute("open"); }
  // How the current view is arranged and what it is doing lives in the view options menu, not a row under the toolbar.
  const clusterStatus = !findsTopics || !jev?.enabled ? null
    : topicEmbeddings.loading ? "Grouping by subject…"
    : topicEmbeddings.warning ? topicEmbeddings.warning
    : clusterLabels.loading ? "Naming clusters…" : null;
  const modeSettings = panelView ? null : isNetworkMode ? <div className="graph-mode-context" aria-label="Network layout controls">
      <span>Layout stays still until you relax it. Drag a document to pin its position.</span>
      <button type="button" onClick={() => { navigation.update({ networkIteration: navigation.state.networkIteration + 1 }); setFitAfterArrange(true); }}>Relax network</button>
      {selectedConversationId ? <button type="button" aria-pressed={Boolean(navigation.state.networkPins[selectedConversationId])} onClick={() => {
        const pins = { ...navigation.state.networkPins }; const node = placementByConversationId.get(selectedConversationId);
        if (pins[selectedConversationId]) delete pins[selectedConversationId]; else if (node) pins[selectedConversationId] = { x: node.x, y: node.y };
        navigation.update({ networkPins: pins });
      }}>{navigation.state.networkPins[selectedConversationId] ? "Unpin selected" : "Pin selected"}</button> : null}
      {Object.keys(navigation.state.networkPins).length ? <button type="button" onClick={() => navigation.update({ networkPins: {} })}>Clear pins ({Object.keys(navigation.state.networkPins).length})</button> : null}
    </div> : isClustersMode || viewMode === "topics" ? <div className="graph-mode-context" aria-label="Cluster view status">
      {isClustersMode ? <>
        <span>{groupBySubject ? "Documents gather around their most connected hub, and clusters on the same subject join."
          : "Documents gather around their most connected hub."} Zoom out for topics and dots, zoom in to read.</span>
        {!jev?.enabled ? <span>Turn on Jev to group clusters by subject and name them; hub titles are shown until then.</span>
          : clusterStatus ? <span>{clusterStatus}</span> : null}
        <button type="button" onClick={() => { closeViewOptions(); fitGraph(); }}>Show all clusters</button>
        {scope.kind === "all" ? <button type="button" title="Clusters keep their places as your vault grows. This lays the map out from scratch."
          onClick={() => { closeViewOptions(); placesRef.current = null; writeStoredJson(placesKey, null); setPlacesRevision((value) => value + 1); setFitAfterArrange(true); }}>Lay out afresh</button> : null}
      </> : <>
        <span>Documents sit in the groups you made. Zoom into a group to see its documents.</span>
        <button type="button" onClick={() => { closeViewOptions(); showAllGroups(); }}>Show all groups</button>
      </>}
    </div> : isCanvasMode ? <div className="graph-mode-context" aria-label="Map status">
      <span>{canvasGrouping === "topics" ? `Documents sit in boxes by topic, found from their links${groupBySubject ? " and meaning" : ""}. Drop a card in another box to file it there.`
        : canvasGrouping === "muse" ? "AI files each document under a category. Drop a card in another box to file it there yourself."
        : canvasGrouping === "groups" ? "Documents sit in the groups you made. Drop a card in another box to move it to that group."
        : "Your own board: documents stay where you put them."} Drag a card to move it{onCreateNoteAt ? ", double-click empty space to add a note" : ""}{onConnectConversation ? ", drag from a card's edge to link it" : ""}.</span>
      {canvasTopics && !jev?.enabled ? <span>Turn on Jev to group topics by meaning and name them; hub titles are shown until then.</span>
        : canvasTopics && clusterStatus ? <span>{clusterStatus}</span> : null}
      {canvasMuse ? !jev?.enabled ? <span>Turn on Jev to let AI sort your documents.</span> : <>
        <span>{museStatus(museCategories)}</span>
        {museCategories.error || museCategories.waiting ? <button type="button" onClick={museCategories.sortMore}>
          {museCategories.error ? "Try again" : `Sort the other ${museCategories.waiting.toLocaleString()}`}</button> : null}
        {museCategories.sorted && !museCategories.loading ? <button type="button" title="Forget the AI's categories (not the ones you filed yourself) and sort every document again"
          onClick={() => { closeViewOptions(); museCategories.sortAgain(); }}>Sort again</button> : null}
      </> : null}
    </div> : viewMode === "documents" ? <div className="graph-mode-context" aria-label="All documents status">
      <span>Every document, laid out by its connections. Use Layout at the bottom of the map to change the shape.</span>
      {selectedConversation ? <button type="button" onClick={() => { closeViewOptions(); focusConnections(selectedConversation.id, 1, documentLayoutMode); }}>Focus on {selectedConversation.title}</button> : null}
    </div> : null;

  // Cards are memoized, so the handlers they receive stay the same between renders
  // and reach the latest closure through this ref.
  nodeHandlersRef.current = {
    addChild: addChildConversation,
    dock: dockConversation,
    expand: expandConversation,
    moveStart: startNodeMove,
    bodyPress: pressNodeBody,
    linkStart: startLink,
    focus: (id) => changeScope({ kind: "focus", conversationId: id, depth: 1 }),
    source: (id) => { const evidence = branchEvidence(conversations[id]); if (evidence) openEvidence(evidence); },
    select: (id) => connectingConversationId && onConnectConversation ? onConnectConversation(connectingConversationId, id) : selectFromMap(id),
    collapse: (id) => {
      const detail = renderedNodeDetails.find((item) => item.placement.conversationId === id);
      const canvas = viewportRef.current;
      if (detail?.screenFootprint) {
        if (canvas) applyManualViewport(centerNodeInCanvas(detail.placement,
          { width: canvas.clientWidth, height: canvas.clientHeight }, viewport.scale * 200 / detail.screenFootprint.width));
      } else setDetailLevel("preview");
    },
  };

  return (
    <section ref={sectionRef} className="conversation-graph graph-map-exploration semantic-map" aria-label="Conversation graph" data-view-mode={viewMode} data-content-lens={navigation.state.contentLens} data-map-scale={mapScale} data-map-presentation={documentsOnly ? "documents" : navigation.state.overviewPresentation} data-focused-node-id={focusedNodeId ?? undefined} data-has-selection={Boolean(selectedConversation)}>
      <div className={`graph-map-navigation${toolbarLeading ? " has-workspace-controls" : ""}`} role="toolbar" aria-label="Map exploration">
        {toolbarLeading}
        {onOpenSearch ? null : <div className={`graph-map-search${searchOpen || query ? " is-open" : ""}`} ref={searchRef} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setSearchOpen(false); }}>
          <input type="search" ref={searchInputRef} aria-label="Search this map" placeholder={searchPlaceholder} value={query}
            onFocus={() => setSearchOpen(true)} onChange={(event) => { navigation.update({ query: event.target.value }); setSearchOpen(true); }}
            onKeyDown={(event) => {
              if (event.key === "Escape") { event.stopPropagation(); setSearchOpen(false); return; }
              if (event.key !== "Enter" || event.nativeEvent.isComposing || !query.trim()) return;
              event.preventDefault();
              const matches = searchGraphSources(conversations, query).filter((item) => scopedIds.has(item.evidence.conversationId));
              if (onSearchSubmit?.(query.trim(), matchedConversationIds(matches))) { setSearchOpen(false); return; }
              if (matches[0]) { setSearchOpen(false); onFocusCanvas?.(); openEvidence(matches[0].evidence); }
            }} />
          {searchOpen && query.trim() ? <div className="graph-map-search-results" aria-label="Map search results">
            {bestResultPerDocument(sourceItems).slice(0, 5).map((item) => <button type="button" key={item.id} onClick={() => { setSearchOpen(false); onFocusCanvas?.(); openEvidence(item.evidence); }}>
              <strong>{markMatch(item.title, query.trim())}</strong><span>{markMatch(item.preview, query.trim())}</span>
            </button>)}
            {!sourceItems.length && !renderSearchFallback ? <p>No matching chats or notes in this view.</p> : null}
            {renderSearchFallback && deferredQuery === query ? renderSearchFallback(query.trim(), () => setSearchOpen(false), matchedConversationIds(sourceItems)) : null}
            <button type="button" onClick={openExplorer}>View all results · {sourceItems.length}</button>
          </div> : null}
        </div>}
        {scopeHidden || libraryActive || layoutMenuOnly ? null : <><MapScopeSwitch value={scopeChoice} onChange={chooseScope} />
        <span className="graph-map-scope-count" title={scopeLabel}>{scopedIds.size} note{scopedIds.size === 1 ? "" : "s"}</span></>}
        {/* Read out where the map is; the switch and the count show it on screen. */}
        <span className="graph-map-scope public-map-visually-hidden" aria-live="polite">{focusedTerritory ? `${focusedTerritory.label} · ${focusedTerritory.nodes.length} sources` : `${scopeLabel} · ${scopedIds.size} of ${Object.keys(conversations).length} sources`}</span>
        <span className="graph-map-bar-spacer" />
        {/* On the Canvas the count of notes on screen sits beside Layout; Tiles and Clusters show it in their own path. */}
        {layoutMenuOnly && !libraryActive && !(ringsActive && scope.kind === "focus") ? <small className="explore-layout-bar-count" title={scopeLabel}>{scopedIds.size} note{scopedIds.size === 1 ? "" : "s"}</small> : null}
        {toolbarLayout ?? layoutMenuOnly}
        {toolbarTrailing}
        <DismissibleDetails className="graph-map-view-options" onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); event.currentTarget.open = false; event.currentTarget.querySelector<HTMLElement>("summary")?.focus(); } }}>
          <summary aria-label="Map options" title={mapTools ? "Map options: grouping, filter, explore, history, add, layout" : "Map options: filter and layout"}><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>{secondaryViewLabel ? <span className="graph-map-view-options-active">{secondaryViewLabel}</span> : null}
            {clusterStatus ? <span className="graph-map-view-options-status" role="status" title={clusterStatus}><span className="public-map-visually-hidden">{clusterStatus}</span></span> : null}</summary>
          <div>
            {/* Simple map: Filter and Layout. More map tools (a feature) adds the rest. */}
            {mapTools ? <div className="graph-map-menu-travel" role="group" aria-label="Move around the map">
              <button type="button" aria-label="Back in map" title="Back in map" disabled={!navigation.canGoBack} onClick={() => restoreHistory("back")}><span aria-hidden="true">←</span></button>
              <button type="button" aria-label="Forward in map" title="Forward in map" disabled={!navigation.canGoForward} onClick={() => restoreHistory("forward")}><span aria-hidden="true">→</span></button>
              {isCanvasMode ? null : <button type="button" className="graph-map-all-groups" aria-label="Zoom out to all groups" onClick={() => { closeViewOptions(); showAllGroups(); }}>All groups</button>}
            </div> : null}
            {/* The bar keeps search, the scope and Roadmaps; grouping, Filter and everything else live here. */}
            <div className="graph-map-menu-main" role="group" aria-label="Map views">
              {mapTools && isCanvasMode && !panelView ? <><span className="graph-map-menu-label">Group by</span>
                <MapGroupingButtons value={canvasGrouping} onChange={(next) => { closeViewOptions(); chooseCanvasGrouping(next); }} /></> : null}
              <button type="button" className="graph-map-lens-toggle" aria-pressed={lensOpen} aria-expanded={lensOpen}
                onClick={() => { closeViewOptions(); setLensOpen(!lensOpen); }}>Filter{lens.filters.length ? <span className="graph-map-lens-badge">{lens.filters.length}</span> : null}</button>
              {menuItems}
              {mapTools ? <>
              {showTidyUp ? <button type="button" aria-pressed={isMultiSelectActive} onClick={() => { closeViewOptions(); toggleMultiSelect(); }}>
                {isMultiSelectActive ? "Stop selecting cards" : "Select several cards"}</button> : null}
              {showTidyUp && !showCanvasGroupBoxes ? <button type="button" disabled={isAutoArranging || !scene.nodes.length}
                onClick={() => { closeViewOptions(); autoArrangeGraph(); }}>{isAutoArranging ? "Arranging…" : "Tidy up: auto-arrange cards"}</button> : null}
              {scope.kind === "focus" && topicEmbeddings.neighbours.has(scope.conversationId) && documentLayoutMode !== "family" ? <button type="button" aria-pressed={showMeaningRing}
                onClick={() => { closeViewOptions(); setShowMeaningRing(!showMeaningRing); }}>{showMeaningRing ? "Hide notes similar in meaning" : "Show notes similar in meaning"}</button> : null}
              {/* A click only highlights, so re-centring on the picked document is this explicit step. */}
              {selectedConversation && focusedNodeId !== selectedConversation.id && !panelView ? <button type="button" onClick={() => { closeViewOptions(); focusConnections(selectedConversation.id, scope.kind === "focus" ? scope.depth : 1, scope.kind === "focus" ? documentLayoutMode : undefined); }}>Focus connections</button> : null}
              {scope.kind === "focus" && !panelView ? <div className="graph-map-neighborhood" role="group" aria-label="Focused connections">
                <button type="button" disabled={!canExpandNeighborhood} onClick={() => { closeViewOptions(); focusConnections(scope.conversationId, scope.depth + 1, documentLayoutMode); }}>Show more connections</button>
                <button type="button" onClick={() => { closeViewOptions(); showDocuments(); }}>All documents</button>
              </div> : null}
              </> : null}
              {showLayoutPicker ? <><span className="graph-map-menu-label">Layout</span><div className="graph-map-layout-options" role="group" aria-label="Layout">
                {([
                  ["auto", "Auto layout"],
                  ["tree-right", "Tree: left to right"],
                  ["tree-down", "Tree: top down"],
                  ["connections", focusedNodeId ? "Around focused node" : "Most connections"],
                ] as const).filter(([mode]) => !isLineageMode || mode === "tree-right" || mode === "tree-down").map(([mode, label]) => <button type="button" key={mode} aria-pressed={documentLayoutMode === mode}
                  onClick={() => { closeViewOptions(); chooseDocumentLayout(mode); }}>{label}</button>)}
              </div></> : null}
              {mapTools ? <><span className="graph-map-menu-label">View</span>
              <GraphViewModeTabs mode={viewMode} lens={navigation.state.contentLens} onModeChange={(mode) => { closeViewOptions(); chooseViewMode(mode); }} /></> : null}
            </div>
            {mapTools ? <>
            <button type="button" ref={explorerTriggerRef} aria-label="Explore map collections and sources" onClick={() => { closeViewOptions(); openExplorer(); }}>Explore groups and sources</button>
            {modeSettings}
            <GraphViewModeSelects mode={viewMode} lens={navigation.state.contentLens} onModeChange={(mode) => { closeViewOptions(); chooseViewMode(mode); }}
              onLensChange={(lens) => {
                closeViewOptions();
                if (lens === "documents" && viewMode === "evidence") chooseViewMode(navigation.state.documentViewMode);
                else { navigation.navigate({ contentLens: lens }); setFitAfterArrange(false); }
              }} />
            {panelView ? null : <div className="graph-map-display-options" aria-label="Map display">
              <label>Color by
                <select value={colorBy} onChange={(event) => setColorBy(event.target.value as MapColorBy)}>
                  {MAP_COLOR_BY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              <label><input type="checkbox" checked={linesMode === "auto"} onChange={(event) => setLinesMode(event.target.checked ? "auto" : "all")} /> Calm lines: only the picked document's lines in colour</label>
              <small>Other lines stay thin and grey; on busy maps they are summed into strands between areas.</small>
              {showMinimap ? <label><input type="checkbox" checked={minimapEnabled} onChange={(event) => setMinimapEnabled(event.target.checked)} /> Minimap</label> : null}
              {linkLensAvailable ? <label title="Press L on the map to turn it on or off"><input type="checkbox" checked={linkLensEnabled} onChange={(event) => setLinkLensEnabled(event.target.checked)} /> Link lens: show only the lines under the mouse, with their names</label> : null}
            </div>}
            {scope.kind === "all" && !selectedConversation && !focusedTerritory ? <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); setInspectedOverviewSources([]); navigation.navigate({ viewMode: "topics", contentLens: "documents", modeCameras: rememberModeCamera(), overviewPresentation: showThemeOverview ? "map" : "themes", focusedTerritoryId: null, focusedTerritoryScale: null }); }}>{showThemeOverview ? "Show map" : "Show themes"}</button> : null}
            {hasMapFilters ? <fieldset className="graph-map-filters"><legend>Lines</legend><div className="graph-map-context-controls" data-graph-ui="true">
                <label><input type="checkbox" checked={showBranches} disabled={isLineageMode} onChange={() => toggleRelation("branch")} /> Branch ancestry</label>
                <label><input type="checkbox" checked={showLinks} disabled={isLineageMode} onChange={() => toggleRelation("link")} /> Authored links</label>
                {isLineageMode ? <small>Lineage follows parent → child branch ancestry.</small> : null}
                {hasRelatedFilter ? <label><input type="checkbox" checked={showRelated} onChange={(event) => { navigation.update({ showRelated: event.target.checked }); setFitAfterArrange(true); }} /> Possibly related to {conversations[activeConversationId]?.title}</label> : null}
                {showRelated && relatedStatus === "ready" ? <small>Suggestions from up to 40 recent items; relevance is not a factual relationship.</small> : null}
              </div></fieldset> : null}
            </> : null}
            {menuFooter}
          </div>
        </DismissibleDetails>
        {/* Search is the bar's last icon (Jon 12-07). */}
        {searchButton}
      </div>
      {lensOpen && !panelView ? <MapLensBar lens={lens} onChange={setLens} ids={lensIds} matched={lensMatches} conversations={conversations} groups={groups}
        saved={savedLenses} onFitMatches={fitLensMatches}
        selectedId={selectedConversationId} matchPosition={matchPosition} onStepMatch={stepMatch}
        onSave={(name) => setSavedLenses([...savedLenses.filter((item) => item.name !== name), { id: `lens-${Date.now().toString(36)}`, name, filters: lens.filters }])}
        onApplySaved={(item) => setLens({ filters: item.filters })}
        onDeleteSaved={(id) => setSavedLenses(savedLenses.filter((item) => item.id !== id))} /> : null}
      {spotlight && !spotlight.path && !panelView ? <div className="graph-map-neighborhood graph-map-spotlight" role="region" aria-label="Shown on the Map">
        <div><strong>{spotlight.label}</strong>
          <span>{spotlightScores ? `${describeSpotlight(spotlightScores.values())}${spotlightNear?.size ? ` · ${spotlightNear.size} linked` : ""}` : "None of these documents are on this map"}</span></div>
        {onClearSpotlight ? <button type="button" onClick={onClearSpotlight}>Clear</button> : null}
      </div> : null}

      {explorerContainer ? createPortal(explorationContent, explorerContainer) : explorerOpen ?
        <div ref={explorerRef} className="graph-map-explorer-popover" data-graph-ui="true" onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setExplorerOpen(false); } }}>
          <button type="button" className="graph-map-explorer-close" onClick={() => setExplorerOpen(false)}>Close explorer</button>
          {explorationContent}
        </div> : null}
      <div
        className={
          `conversation-graph-workspace${dockedConversation || inspectedCluster ? " has-docked-chat" : ""}${!dockedConversation || activeDockSide === "right" ? "" : ` is-dock-${activeDockSide}`}${phoneDock ? ` is-phone-dock-${phoneDock}` : ""}`
        }
        ref={workspaceRef}
        style={{ "--personal-map-dock-width": dockWidth === null ? `min(${DEFAULT_DOCK_SIZE}px, ${DEFAULT_DOCK_SHARE * 100}%)` : `${dockWidth}px`,
          "--phone-dock-size": phoneDockSize === null ? `${PHONE_DOCK_SHARE * 100}%` : `${phoneDockSize}px` } as CSSProperties}
      >
        <div
          className={`conversation-graph-viewport${panelView ? " is-analysis-view" : ""}${isPanning ? " is-panning" : ""}${returningFromDocument ? " is-returning-from-document" : ""}${showThemeOverview ? " is-theme-overview" : ""}${movingNodePosition ? " is-moving-nodes" : ""}`}
          aria-label="Personal map canvas"
          data-canvas-level={showCanvasGroupBoxes && zoomLevel ? zoomLevel : undefined}
          aria-describedby={keyboardHintId}
          tabIndex={0}
          onKeyDown={handleCanvasKeyDown}
          onFocusCapture={(event) => {
            const node = (event.target as HTMLElement).closest<HTMLElement>("[data-conversation-id]");
            if (node?.dataset.conversationId) keepConversationVisible(node.dataset.conversationId);
          }}
          onClickCapture={(event) => {
            const dragged = suppressCardClickRef.current;
            suppressCardClickRef.current = false;
            if (dragged || (suppressTouchClickRef.current && event.detail > 0)) { event.preventDefault(); event.stopPropagation(); }
          }}
          onLostPointerCapture={handleViewportPointerCancel}
          onPointerCancel={handleViewportPointerCancel}
          onPointerDown={startPan}
          onPointerDownCapture={(event) => {
            lastPointerTypeRef.current = event.pointerType;
            if (!(event.target as Element).closest?.(".graph-map-hover-card")) {
              hoverIntent.cancel();
              if (snippetTapped) { setSnippetTapped(false); setSnippetId(null); }
            }
            startTouchGesture(event);
          }}
          onWheelCapture={hoverIntent.cancel}
          onPointerMove={handleViewportPointerMove}
          onPointerUp={handleViewportPointerUp}
          onDoubleClick={createNoteAtPointer}
          ref={viewportRef}
        >
          <div ref={gridRef} className="conversation-graph-grid" style={gridLayerStyle} aria-hidden="true" />
          {renderExploreOverlay && layoutMenu ? renderExploreOverlay(layoutMenu)
            : ringsActive && scope.kind === "focus" && renderAround ? renderAround({ centerId: scope.conversationId, neighbours: aroundNeighbours, leading: layoutMenu, select: selectConversation })
            : exploreLayout === "tree" && !scopeHidden && !renderPublicExplore ? <FamilyTreeMap conversations={conversations}
              startId={scope.kind === "focus" ? scope.conversationId : selectedConversationId ?? null} leading={exploreBar} onOpen={selectConversation} />
            : exploreLayout && exploreLayout !== "canvas" && exploreLayout !== "space" && exploreLayout !== "tree" && !scopeHidden && renderPublicExplore ? renderPublicExplore(exploreLayout, exploreBar)
            : libraryRoot && exploreLayout && exploreLayout !== "canvas" ? <ExploreLibrary root={libraryRoot} layout={exploreLayout} conversations={conversations}
              links={documentConnections} selectedId={selectedConversationId} similarity={exploreLayout === "space" ? boxSimilarity : undefined} leading={exploreBar} sourceMenu={exploreSourceMenu} onOpenNote={selectConversation} />
            // On the Canvas the Layout menu and the topic search float in the top left corner rather than taking a row.
            // It keeps the same pieces as Tiles and Clusters: where Explore starts, and how many notes are on screen.
            : exploreBar ? <div className={`explore-layout-float${exploreSourceMenu ? "" : " is-docked-only"}`} data-graph-ui="true">{exploreBar}
              {exploreSourceMenu ? exploreSourceMenu(() => chooseScope("all")) : null}</div> : null}
          {panelView ? <div className="graph-mode-panel" data-graph-ui="true">
            {viewMode === "evidence" || navigation.state.contentLens === "concepts" ? <>
              <GraphEvidenceView concepts={concepts} conversations={conversations}
                selectedConceptId={navigation.state.selectedConceptId} selectedConversationId={selectedConversationId}
                onSelectConcept={(id) => navigation.update({ selectedConceptId: id })} onSaveConcepts={saveConcepts}
                onOpenEvidence={openEvidence} lens={navigation.state.contentLens === "concepts" ? "concepts" : "evidence"} />
              {conceptSaveError ? <p className="graph-map-storage-error" role="status">Concept changes could not be saved on this device. Keep this view open to retain them.</p> : null}
            </> : null}
          </div> : <>
          {showThemeOverview ? <GraphOverviewCanvas items={overviewItems} memberships={overviewMemberships} conversations={relationshipConversations} selectedTopicId={navigation.state.overviewTopicId} onSelectTopic={(id) => navigation.update({ overviewTopicId: id })} onOpen={openOverviewItem} onInspectConnection={setInspectedOverviewSources} /> : null}
          <nav
            aria-label="Graph node hierarchy"
            className="conversation-graph-node-breadcrumbs"
            data-graph-ui="true"
          >
            {breadcrumbPath.map((conversation, index) => {
              const isCurrent = index === breadcrumbPath.length - 1;

              return (
                <span key={conversation.id}>
                  {index > 0 ? (
                    <span
                      aria-hidden="true"
                      className="conversation-graph-breadcrumb-separator"
                    >
                      ›
                    </span>
                  ) : null}
                  <button
                    aria-current={isCurrent ? "page" : undefined}
                    data-breadcrumb-conversation-id={conversation.id}
                    onClick={() => selectConversation(conversation.id)}
                    title={conversation.title}
                    type="button"
                  >
                    {conversation.title}
                  </button>
                </span>
              );
            })}
          </nav>

          {dotFieldLevel ? <CanvasDotField dots={canvasDots} places={dotPlaces} colorOf={dotPlaceOf} tightness={dotTightness} links={dotLinks}
            viewport={liveViewport} subscribeCamera={subscribeCamera} liveCamera={readLiveCamera} /> : null}
          {blockFieldShown ? <CanvasDotField dots={EMPTY_CANVAS_DOTS} places={blockPlaces} colorOf={dotPlaceOf} tightness={blockTightness} links={blockLinks}
            viewport={liveViewport} subscribeCamera={subscribeCamera} liveCamera={readLiveCamera} /> : null}
          {canvasGroupBoxes.length ? <CanvasGroupBoxes boxes={canvasGroupBoxes} themes={canvasThemeBoxes} level={zoomLevel ?? undefined} viewport={liveViewport} collapsed={canvasGroupsCollapsed} dotted={!!dotFieldLevel}
            cardHeight={typicalCardHeight} summaries={levelSummaries} blockNames={blockNames}
            onOpen={fitCanvasGroupBox} onOpenTheme={(theme) => zoomToLevel("topics", theme)} onOpenBlock={(block) => zoomToLevel("notes", block)}
            subscribeCamera={subscribeCamera} liveCamera={readLiveCamera} /> : null}
          {!showThemeOverview && !documentsOnly && !isCanvasMode ? <GraphTerritoryLayer territories={browsingGroups || showTerritories ? territories : canvasTerritories} conversations={relationshipConversations} viewport={viewport}
            semanticLabels={groupSemantics.categoryLabels}
            mode={browsingGroups || showTerritories ? "overview" : "canvas"} activeTerritoryId={focusedTerritory?.id}
            selectedNodeId={selectedConversationId}
            nodeFootprint={showTerritories ? GROUP_NODE_FOOTPRINT : nodeScreenFootprint}
            onOpen={fitTerritory} /> : null}
          {linkLens ? <div className="map-link-lens" aria-hidden="true" style={{ left: linkLens.x - LINK_LENS_RADIUS, top: linkLens.y - LINK_LENS_RADIUS,
            width: LINK_LENS_RADIUS * 2, height: LINK_LENS_RADIUS * 2 }} /> : null}
          {hoverCardProps ? <MapHoverCard {...hoverCardProps} onOpen={snippetTapped ? () => openTappedCard(hoverCardProps.conversation.id) : undefined} /> : null}
          {landscapeScene && landscapePoints.length ? <GraphLandscapeLayer points={landscapePoints} matched={mapMatches} glowing={spotlightLit ?? searchMatches}
            emphasized={libraryOwnIds} selectedId={openWorkId ?? selectedConversationId} viewport={viewport} size={viewportSize} subscribeCamera={subscribeCamera}
            labels={landscapeLabels} showLabels={viewport.scale < LANDSCAPE_CARD_SCALE * 1.5} hostRef={viewportRef}
            titleOf={(id) => libraryWorkTitles.get(id) ?? (conversations[id]?.title || "Untitled")} onSelect={selectLandscapePoint} onOpenLabel={openLandscapeRegion} /> : null}
          {isLandscapeMode && !panelView && jev?.enabled ? <GraphLibraryBar fields={library.fields} selectedId={library.selectedId} progress={library.progress}
            error={library.error} onShowVault={library.showVault} onOpen={(field) => { void library.open(field); }}
            onAdd={(query, size) => { void library.add(query, size); }} onRemove={(fieldId) => { void library.remove(fieldId); }} /> : null}
          {showingLibrary && openWorkId ? <GraphLibraryWorkCard key={openWorkId} workId={openWorkId} expectedUserId={jev?.userId} onClose={() => setOpenWorkId(null)}
            onKeep={onCreateDocument ? (work) => Boolean(onCreateDocument({ title: work.title, content: libraryWorkMarkdown(work) })) : undefined} /> : null}
          {isLandscapeMode && !panelView && landscapeStatus ? <p className="graph-landscape-status" role="status" data-graph-ui="true">{landscapeStatus}</p> : null}
          {overflowNodePlacements.length && !(landscapeScene && landscapePoints.length) ? <GraphOverflowDots placements={overflowNodePlacements} viewport={viewport} size={viewportSize} matched={mapMatches} colorOf={colorOf} subscribeCamera={subscribeCamera} liveCamera={readLiveCamera} /> : null}
          {isClustersMode && !panelView && clusterLayout ? <GraphClusterLayer clusters={clusterLayout.clusters} levels={clusterLayout.levels} placements={clusterPlacements}
            connections={documentConnections} labels={clusterLabels.labels} viewport={viewport} size={viewportSize} showDots={showClusterDots}
            selectedId={selectedConversationId} titles={(id) => conversations[id]?.title || "Untitled"}
            onOpenCluster={openCluster} onSelectDocument={selectFromMap}
            onSelectCluster={selectCluster} selectedClusterId={inspectedCluster?.id ?? null} matched={mapMatches}
            hoverIntent={isMultiSelectActive || connectingConversationId ? undefined : hoverIntent} cardId={snippetId}
            colorOf={colorOf} bundleBusyLinks={linesMode === "auto"} /> : null}
          {linkDrag && placementByConversationId.get(linkDrag.sourceId) ? (() => {
            const source = placementByConversationId.get(linkDrag.sourceId)!;
            const x1 = viewport.x + (source.x + source.width / 2) * viewport.scale, y1 = viewport.y + (source.y + source.height / 2) * viewport.scale;
            return <svg className={`graph-link-drag${linkDrag.targetId ? " has-target" : ""}`} aria-hidden="true" width={viewportSize.width} height={viewportSize.height}>
              <line x1={x1} y1={y1} x2={linkDrag.x} y2={linkDrag.y} />
              <circle cx={linkDrag.x} cy={linkDrag.y} r={linkDrag.targetId ? 7 : 5} />
            </svg>;
          })() : null}
          {linkDrag?.targetId && conversations[linkDrag.targetId] ? <p className="graph-link-drag-hint" role="status">Link to {conversations[linkDrag.targetId].title || "Untitled"}</p> : null}
          {clusterTrail.length ? <nav className="graph-cluster-breadcrumbs" data-graph-ui="true" aria-label="Where you are in the clusters"><ol>
            <li><button type="button" onClick={() => { interactions.cancel(); setOpenedClusterId(null); fitGraph(); }}>All clusters</button></li>
            {clusterTrail.map((circle, index) => <li key={circle.id}><button type="button"
              aria-current={index === clusterTrail.length - 1 ? "location" : undefined}
              onClick={() => openCluster(circle)}>{clusterLabels.labels[circle.id]?.label ?? "Cluster"}</button></li>)}
          </ol></nav> : null}
          <div
            ref={stageRef}
            className="conversation-graph-stage"
            data-group-layout={focusedLayout?.arranged ? "spaced" : undefined}
            data-document-layout={documentsOnly ? documentLayout?.arranged ? "spaced" : "authored" : undefined}
            data-document-layout-mode={documentsOnly ? documentLayoutMode : undefined}
            data-document-center-node-id={documentsOnly ? documentLayout?.centerNodeId ?? undefined : undefined}
            data-focused-node-id={focusedNodeId ?? undefined}
            hidden={stageHidden}
            data-rendered-edge-count={renderedEdges.length}
            data-rendered-node-count={renderedNodePlacements.length}
            data-scene-node-count={scene.nodes.length}
            style={stageStyle}
          >
            <div className="conversation-graph-stage-layer" style={stageLayerStyle}>
            <div className="conversation-graph-stage-content" style={stageContentStyle}>
            {marqueeBounds ? (
              <div
                aria-hidden="true"
                className="conversation-graph-selection-marquee"
                style={{
                  height: `${marqueeBounds.height}px`,
                  left: `${marqueeBounds.x}px`,
                  top: `${marqueeBounds.y}px`,
                  width: `${marqueeBounds.width}px`,
                }}
              />
            ) : null}

            {renderedGroupPlacements.filter((placement) => collapsedGroupPlacements.some((item) => item.groupId === placement.groupId)).map((placement) => {
              const group = groups[placement.groupId];

              return group ? (
                <GraphGroupRegion
                  collapsed={
                    collapsedGroupPlacements.some((item) => item.groupId === group.id)
                  }
                  group={group}
                  key={group.id}
                  onOpen={openGroup}
                  onToggle={(id) => {
                    navigation.navigate({ scope: { kind: "all" }, expandedGroups: expandedGroups.filter((item) => item !== id) });
                    if (!groups[id]?.collapsed || !expandedGroups.includes(id)) onToggleGroup(id);
                  }}
                  placement={placement}
                />
              ) : null;
            })}

            <svg
              aria-label="Chat branch relationships"
              className="conversation-graph-edges"
              height={scene.height}
              role="img"
              viewBox={`0 0 ${scene.width} ${scene.height}`}
              width={scene.width}
            >
              <title>Chat branch relationships</title>
              {/* Inside a cluster, each document's curve to its parent: the family's own branch lines when those are on, else the parent it is most like. */}
              {canvasGroupsCollapsed || blockFieldShown ? null : canvasGroupBoxes.flatMap((box) => (box.blocks ?? []).flatMap((block) => (block.parents ?? []).flatMap(([parentId, childId]) => {
                if (block.kind === "family" && showBranches) return [];
                if (hiddenConversationIds.has(parentId) || hiddenConversationIds.has(childId)) return [];
                const from = lineScenePlacement(parentId), to = lineScenePlacement(childId);
                if (!from || !to) return [];
                const geometry = curvedGraphConnection({ startX: from.x + from.width / 2, startY: from.y + from.height / 2, endX: to.x + to.width / 2, endY: to.y + to.height / 2 });
                return [<path key={`spoke-${block.id}-${childId}`} className="canvas-cluster-spoke" d={geometry.path} style={{ "--group-color": box.color } as CSSProperties}
                  data-lens-dimmed={lensDimmed(parentId) || lensDimmed(childId) || undefined} data-relation-faded={lineFaded(parentId, childId) || undefined} />];
              })))}
              {linkBundles.map((bundle) => <g key={bundle.id} className="graph-map-bundle" data-bundle-count={bundle.count} data-relation-faded={relationFocusIds.size > 0 || !!linkLens || undefined}>
                <path d={curvedGraphConnection({ startX: bundle.from.x, startY: bundle.from.y, endX: bundle.to.x, endY: bundle.to.y }).path}
                  style={{ strokeWidth: Math.min(14, 1.5 + Math.log2(bundle.count) * 1.6) / viewport.scale }} />
              </g>)}
              {drawnPersonalLinks.flatMap(([sourceId, targetId]) => {
                const placement = lineScenePlacement(sourceId);
                const target = lineScenePlacement(targetId);
                if (!placement || !target || hiddenConversationIds.has(sourceId) || hiddenConversationIds.has(targetId)) return [];
                if (!drawsConnection(placement.conversationId, targetId)) return [];
                const x1 = placement.x + placement.width / 2;
                const y1 = placement.y + placement.height / 2;
                const x2 = target.x + target.width / 2;
                const y2 = target.y + target.height / 2;
                const geometry = documentsOnly ? documentConnectionGeometry(placement, target, documentLayoutMode)
                  : curvedGraphConnection({ startX: x1, startY: y1, endX: x2, endY: y2 });
                return [<g key={`personal-${placement.conversationId}-${targetId}`} className="graph-personal-connection" data-lens-dimmed={lensDimmed(sourceId) || lensDimmed(targetId) || undefined} data-relation-faded={lineFaded(sourceId, targetId) || undefined} data-line-quiet={lineQuiet(sourceId, targetId) || undefined} data-graph-ui="true" role="button" tabIndex={0} aria-label={`My connection: ${conversations[placement.conversationId].title} and ${conversations[targetId].title}`} onClick={() => setInspectedPersonalConnection([placement.conversationId, targetId])} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setInspectedPersonalConnection([placement.conversationId, targetId]); } }}>
                  <path className="graph-map-edge-hit" d={geometry.path} />
                  <path className="graph-personal-connection-line" d={geometry.path} />
                  <text x={geometry.labelX} y={geometry.labelY - 8}>My connection</text>
                </g>];
              })}
              <defs>
                {[...DOCUMENT_RELATION_TYPES.map((type) => type.id), "mention"].map((id) => <marker key={id} id={`graph-relation-arrow-${id}`} className={`graph-relation-arrow is-${id}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" /></marker>)}
              </defs>
              {drawnRelationEdges.flatMap((edge) => {
                const placement = lineScenePlacement(edge.sourceId);
                const target = lineScenePlacement(edge.targetId);
                if (!placement || !target || hiddenConversationIds.has(edge.sourceId) || hiddenConversationIds.has(edge.targetId)) return [];
                if (!drawsConnection(edge.sourceId, edge.targetId)) return [];
                const geometry = documentsOnly ? documentConnectionGeometry(placement, target, documentLayoutMode)
                  : curvedGraphConnection({ startX: placement.x + placement.width / 2, startY: placement.y + placement.height / 2,
                    endX: target.x + target.width / 2, endY: target.y + target.height / 2 });
                const label = documentGraphEdgeLabel(edge);
                const typeClass = edge.type ?? "mention";
                const open = () => { setInspectedPersonalConnection(null); setInspectedRelationId(edge.id); };
                const quiet = lineQuiet(edge.sourceId, edge.targetId);
                return [<g key={edge.id} className={`graph-relation-edge is-${typeClass} is-${edge.kind}${edge.origin === "ai" ? " is-ai" : ""}${linkLens && touchesLens(edge.sourceId, edge.targetId) ? " is-in-link-lens" : ""}`} data-lens-dimmed={lensDimmed(edge.sourceId) || lensDimmed(edge.targetId) || undefined} data-relation-faded={lineFaded(edge.sourceId, edge.targetId) || undefined} data-line-quiet={quiet || undefined} data-graph-ui="true" role="button" tabIndex={0}
                  aria-label={`${label}: ${conversations[edge.sourceId].title} ${edge.directed ? "to" : "and"} ${conversations[edge.targetId].title}`}
                  onClick={open} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); } }}>
                  <path className="graph-map-edge-hit" d={geometry.path} />
                  <path className="graph-relation-edge-line" d={geometry.path} style={edge.weight !== undefined && !quiet ? { strokeWidth: 1 + edge.weight * 3 } : undefined}
                    markerEnd={edge.directed && !quiet ? `url(#graph-relation-arrow-${typeClass})` : undefined} />
                  <text x={geometry.labelX} y={geometry.labelY - 8}>{label}</text>
                </g>];
              })}
              {(showBranches ? aggregateEdges : []).map((edge) => {
                const geometry = curvedGraphConnection(edge);
                return <g key={edge.id} className="graph-map-aggregate-edge" data-graph-ui="true" role="button" tabIndex={0} aria-label={`Inspect ${edge.count} branch relationship${edge.count === 1 ? "" : "s"}`} onClick={() => setInspectedEdge(edge)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setInspectedEdge(edge); } }}>
                  <path className="conversation-graph-edge" d={geometry.path} />
                  <path className="graph-map-edge-hit" d={geometry.path} />
                  <text x={geometry.labelX} y={geometry.labelY - 8}>{edge.count} branch{edge.count === 1 ? "" : "es"}</text>
                </g>;
              })}
              {meaningEdges.map((edge) => <g key={`meaning-${edge.id}`} className="graph-map-meaning-edge" data-lens-dimmed={lensDimmed(edge.id) || undefined}>
                <path d={edge.path ?? buildConnectorPath(edge)} /><title>Close in meaning, not linked: {conversations[edge.id].title} ({Math.round(edge.similarity * 100)}% similar)</title></g>)}
              {relatedEdges.map((edge) => <g key={`related-${edge.id}`} className="graph-map-related-edge"><path d={edge.path ?? buildConnectorPath(edge)} /><title>Possibly related: {conversations[edge.id].title}</title></g>)}
              {(showBranches ? renderedEdges : []).map((edge) => (
                <g key={`${edge.parentConversationId}-${edge.childConversationId}`} data-lens-dimmed={lensDimmed(edge.parentConversationId) || lensDimmed(edge.childConversationId) || undefined}
                  data-relation-faded={lineFaded(edge.parentConversationId, edge.childConversationId) || undefined}
                  data-line-quiet={(!edge.isSelectedPath && lineQuiet(edge.parentConversationId, edge.childConversationId)) || undefined}>
                  <path className="graph-map-edge-hit" data-graph-ui="true" d={edge.path ?? buildConnectorPath(edge)} role="button" tabIndex={0} aria-label={`Show branch source for ${conversations[edge.childConversationId]?.title}`} onClick={() => { const evidence = branchEvidence(conversations[edge.childConversationId]); if (evidence) openEvidence(evidence); }} onKeyDown={(event) => { if (event.key === "Enter") { const evidence = branchEvidence(conversations[edge.childConversationId]); if (evidence) openEvidence(evidence); } }} />
                  <path
                    className={
                      edge.isSelectedPath
                        ? "conversation-graph-edge is-selected-path"
                        : "conversation-graph-edge"
                    }
                    d={edge.path ?? buildConnectorPath(edge)}
                    data-child-conversation-id={edge.childConversationId}
                    data-parent-conversation-id={edge.parentConversationId}
                  />
                  <circle
                    className={
                      edge.isSelectedPath
                        ? "conversation-graph-edge-port is-selected-path"
                        : "conversation-graph-edge-port"
                    }
                    cx={edge.startX}
                    cy={edge.startY}
                    r="4"
                  />
                </g>
                ))}
            </svg>

            {renderedNodeDetails.map(({ placement, screenFootprint, nodeDetail, contentKey }) => {
              const conversation = conversations[placement.conversationId];
              const group =
                conversationGroupByConversationId.get(
                  placement.conversationId,
                ) ?? null;

              return conversation ? (
                <GraphNode
                  zoomScale={viewport.scale}
                  screenFootprint={screenFootprint}
                  isConnectionCenter={documentsOnly && documentLayout?.centerNodeId === placement.conversationId}
                  isPinned={isNetworkMode && Boolean(navigation.state.networkPins[placement.conversationId])}
                  isSpaced={documentsOnly || browsingGroups || focusedLayout?.arranged}
                  renderActions={renderNodeActions}
                  renderMenuActions={renderNodeMenuActions}
                  activeConversationId={activeConversationId}
                  categoryLabel={isCanvasMode ? undefined : categoryLabels.get(getConversationRootId(conversations, conversation.id) ?? conversation.id)}
                  conversation={conversation}
                  family={familyStyle(familyStyles, cardHues, conversation.id)}
                  color={colorOf ? colorOf.get(conversation.id) ?? null : undefined}
                  lensDimmed={lensDimmed(conversation.id)}
                  searchMatch={isSearchMatch(conversation.id)}
                  spotlightHeat={!spotlight?.path && spotlightScores?.has(conversation.id) ? spotlightHeat(spotlightScores.get(conversation.id)!) : undefined}
                  spotlightNear={spotlightNear?.has(conversation.id)}
                  lineFocus={lineFocusNeighbors.has(conversation.id)}
                  relationFaded={relationFaded(conversation.id)}
                  onHover={hoverCard}
                  hoverIntent={dotNodes.has(conversation.id) && !isMultiSelectActive && !connectingConversationId ? hoverIntent : undefined}
                  detailLevel={nodeDetail}
                  group={group}
                  groups={groups}
                  isMoving={movingConversationIds.has(conversation.id)}
                  isMultiSelected={multiSelectedConversationIds.has(
                    conversation.id,
                  )}
                  isSelected={conversation.id === selectedConversation?.id}
                  isSelectionMode={isMultiSelectActive}
                  key={conversation.id}
                  multiSelectionSize={multiSelectedConversationIds.size}
                  onAddChild={nodeHandlers.addChild}
                  onAssignGroup={onAssignGroup}
                  onCollapse={nodeHandlers.collapse}
                  onDock={nodeHandlers.dock}
                  onExpand={nodeHandlers.expand}
                  onMakeMain={onActivateConversation}
                  onFocus={nodeHandlers.focus}
                  onSource={nodeHandlers.source}
                  onMoveStart={nodeHandlers.moveStart}
                  onBodyPress={isCanvasMode ? nodeHandlers.bodyPress : undefined}
                  onLinkStart={isCanvasMode && onConnectConversation && !isMultiSelectActive ? nodeHandlers.linkStart : undefined}
                  onOpen={onOpenConversation}
                  onSelect={nodeHandlers.select}
                  placement={placement}
                  contentReady={visibleContentSet.has(contentKey) && readyContentKeys.has(contentKey)}
                  renderReader={renderExpandedConversation}
                  semanticLevel={semanticLevel}
                  zoomThroughProgress={zoomThrough?.id === conversation.id ? zoomThrough.progress : undefined}
                  dot={dotNodes.get(conversation.id)}
                />
              ) : null;
            })}
            </div>
            </div>
          </div>
          {overlayContext ? renderMapOverlay!(overlayContext) : null}

          {zoomThrough && conversations[zoomThrough.id] ? <div className="graph-zoom-through-hint" role="status">
            <span>Keep zooming to open <strong>{conversations[zoomThrough.id].title}</strong></span>
            <span className="graph-zoom-through-meter" aria-hidden="true"><span style={{ transform: `scaleX(${zoomThrough.progress})` }} /></span>
          </div> : null}
          {inspectedPersonalConnection && conversations[inspectedPersonalConnection[0]] && conversations[inspectedPersonalConnection[1]] ? <section className="graph-map-edge-inspector" data-graph-ui="true" aria-label="My connection details">
            <header><strong>My connection</strong><button type="button" aria-label="Close my connection" onClick={() => setInspectedPersonalConnection(null)}>×</button></header>
            <p>{conversations[inspectedPersonalConnection[0]].title} ↔ {conversations[inspectedPersonalConnection[1]].title}</p>
            <p>You added this relationship to your workspace.</p>
            {onSetRelation ? <label className="graph-relation-type-picker">Relation type
              <select value="" onChange={(event) => { const type = event.target.value as DocumentRelationTypeId; if (!type) return;
                onSetRelation({ sourceId: inspectedPersonalConnection[0], targetId: inspectedPersonalConnection[1], type, previousType: null }); setInspectedPersonalConnection(null); setInspectedRelationId(null); }}>
                <option value="">Untyped connection</option>
                {DOCUMENT_RELATION_TYPES.map((type) => <option key={type.id} value={type.id}>{conversations[inspectedPersonalConnection[0]].title} {type.label.toLowerCase()} {conversations[inspectedPersonalConnection[1]].title}</option>)}
              </select>
            </label> : null}
            {onRemoveConnection ? <button type="button" onClick={() => { onRemoveConnection(...inspectedPersonalConnection); setInspectedPersonalConnection(null); setInspectedRelationId(null); }}>Remove connection</button> : null}
          </section> : null}
          {inspectedRelation ? <RelationInspector edge={inspectedRelation} conversations={conversations} onClose={() => setInspectedRelationId(null)}
            onOpenSource={() => { const evidence = relationEvidence(inspectedRelation); setInspectedRelationId(null); openEvidence(evidence); }}
            onSetRelation={onSetRelation ? (type, remove) => {
              onSetRelation({ sourceId: inspectedRelation.sourceId, targetId: inspectedRelation.targetId, type,
                previousType: inspectedRelation.kind === "relation" ? inspectedRelation.type : null, remove });
              setInspectedRelationId(null);
            } : undefined} /> : null}
          {inspectedEdge ? <section className="graph-map-edge-inspector" data-graph-ui="true" aria-label="Branch connection details">
            <header><strong>{inspectedEdge.count} branch relationship{inspectedEdge.count === 1 ? "" : "s"}</strong><button type="button" aria-label="Close connection details" onClick={() => setInspectedEdge(null)}>×</button></header>
            {inspectedEdge.memberEdges.map((edge) => <button type="button" key={`${edge.parentConversationId}-${edge.childConversationId}`} onClick={() => { const child = conversations[edge.childConversationId]; const evidence = child && branchEvidence(child); if (evidence) openEvidence(evidence); }}>
              {conversations[edge.parentConversationId]?.title ?? "Removed source"} → {conversations[edge.childConversationId]?.title ?? "Removed discussion"}<small>Branched from · show source</small>
            </button>)}
          </section> : null}
          {inspectedOverviewSources.length ? <section className="graph-map-edge-inspector graph-map-overview-inspector" data-graph-ui="true" aria-label="Sources behind this connection">
            <header><strong>Sources behind this connection</strong><button type="button" aria-label="Close connection sources" onClick={() => setInspectedOverviewSources([])}>×</button></header>
            {inspectedOverviewSources.map((id) => conversations[id] ? <button type="button" key={id} onClick={() => openEvidence({ conversationId: id, sourceKind: "conversation" })}>{conversations[id].title}<small>Open original source</small></button> : null)}
          </section> : null}
          {scene.nodes.length === 0 ? <p className="graph-map-empty">{scope.kind === "concept" ? "Add a source to this concept from the overview or search results." : "No discussions in this view. Return to All groups to explore."}</p> : null}
          {landmarks.length ? <MapLandmarks landmarks={landmarks} onOpen={openLandmark} /> : null}
          {signposts.length ? <MapSignposts signposts={signposts} selectedId={selectedConversationId}
            title={(id) => conversations[id]?.title || "Untitled"} onOpen={openSignpost} /> : null}
          {coloring && mapOverlaysShown ? <MapColorLegend coloring={coloring} colorBy={colorBy} onColorBy={setColorBy}
            onFilter={(item) => { if (!item.filter) return; setLens({ filters: [...lens.filters, { ...item.filter, id: newLensFilter(item.filter.kind).id }] }); setLensOpen(true); }} /> : null}
          {zoomTrail.length > 1 ? <MapZoomTrail crumbs={zoomTrail} summary={zoomTrailSummary} /> : null}
          <MapHelp id={keyboardHintId}>
            <span>{isMultiSelectActive
              ? multiSelectedConversationIds.size
                ? isCanvasMode ? "Drag a selected card to move them together · Shift-drag to add more" : "Drag a selected chat's move handle to move the group · Shift-drag to add more"
                : "Drag across chats to select them · Shift-drag adds to the selection"
              : detailLevel === "compact"
              ? isCanvasMode ? "Drag a card to move it · Click a card for a preview · Drag empty space to pan · Pinch or Ctrl-scroll to zoom" : "Click a chat for a preview · Drag to pan · Pinch to zoom"
              : detailLevel === "preview"
                ? "Expand to read here · Dock to keep the graph interactive"
                : "Scroll inside the chat · Minimize or dock when ready"}</span>
            <span>{selectedConversation ? "Arrow keys go to the nearest document that way · Shift+arrows pan" : "Arrow keys pan"} · + / − zoom · Home shows all groups · Tab explores chats{mapMatches?.size ? " · N / Shift+N step through matches" : ""} · ⌘[ / ⌘] back and forward</span>
          </MapHelp>

          <div
            className="conversation-graph-zoom is-floating"
            style={scopeHidden ? { display: "none" } : undefined}
            data-graph-ui="true"
            role="group"
            aria-label="Graph navigation"
          >
            {showTidyUp && !showCanvasGroupBoxes && tidyUndo ? <button type="button" className="graph-map-tidy-undo" onClick={undoTidyUp}>Undo tidy up</button> : null}
            {/* Only zoom lives here; the scope switch at the top does what Center, Neighbors and Layout did. */}
            <button
              aria-label="Zoom out"
              onClick={() => zoomByStep("out")}
              type="button"
            >
              −
            </button>
            <button onClick={fitGraph} type="button">{focusedTerritory ? "Fit group" : "Fit"}</button>
            <button
              aria-label="Zoom in"
              onClick={() => zoomByStep("in")}
              type="button"
            >
              +
            </button>
          </div>

          {autoArrangeError ? (
            <p className="conversation-graph-layout-error" role="status">
              {autoArrangeError}
            </p>
          ) : null}

          {showMinimap && minimapEnabled ? (
            <div className="conversation-graph-minimap" aria-label="Discussion minimap" data-graph-ui="true" onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              const x = worldBounds.left + ((event.clientX - rect.left) / rect.width) * worldBounds.width;
              const y = worldBounds.top + ((event.clientY - rect.top) / rect.height) * worldBounds.height;
              applyManualViewport({ scale: viewport.scale, x: viewportSize.width / 2 - x * viewport.scale, y: viewportSize.height / 2 - y * viewport.scale });
            }}>
              <svg
                aria-hidden="true"
                height={Math.max(28, worldBounds.height * minimapScale)}
                viewBox={`${worldBounds.left} ${worldBounds.top} ${worldBounds.width} ${worldBounds.height}`}
                width={Math.max(48, worldBounds.width * minimapScale)}
              >
                {minimapEdges.map((edge) => (
                  <path
                    className="conversation-graph-minimap-edge"
                    d={buildConnectorPath(edge)}
                    key={`minimap-${edge.parentConversationId}-${edge.childConversationId}`}
                  />
                ))}
                {minimapNodePlacements.map((placement) => (
                  <rect
                    className={`conversation-graph-minimap-node${placement.conversationId === selectedConversation?.id ? " is-selected" : ""}${lensDimmed(placement.conversationId) ? " is-lens-dimmed" : ""}`}
                    style={colorOf?.get(placement.conversationId) ? { fill: colorOf.get(placement.conversationId)! } : undefined}
                    height={placement.height}
                    key={`minimap-${placement.conversationId}`}
                    rx="8"
                    width={placement.width}
                    x={placement.x}
                    y={placement.y}
                  />
                ))}
                {showMinimapViewport ? (
                  <rect
                    className="conversation-graph-minimap-viewport"
                    height={minimapViewport.height}
                    rx="10"
                    width={minimapViewport.width}
                    x={minimapViewport.x}
                    y={minimapViewport.y}
                  />
                ) : null}
              </svg>
            </div>
          ) : null}
          </>}
        </div>

        {dockedConversation && dockDropEdge ? <div className={`conversation-graph-dock-drop is-${dockDropEdge}`} aria-hidden="true">
          <span>Place panel {dockDropEdge}</span>
        </div> : null}
        {dockedConversation ? (
          <>
          <div className="conversation-graph-dock-resize" role="separator" tabIndex={0}
            aria-label="Resize docked chat" aria-orientation={dockVertical ? "horizontal" : "vertical"} aria-valuemin={dockMinimum} aria-valuemax={dockMaximum} aria-valuenow={currentDockSize()}
            title={dockVertical ? "Drag to resize; use Up and Down arrow keys" : "Drag to resize; use Left and Right arrow keys"}
            onKeyDown={handleDockResizeKeyDown}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              event.currentTarget.focus({ preventScroll: true });
              event.currentTarget.setPointerCapture(event.pointerId);
              const dockBounds = dockBodyRef.current?.parentElement?.getBoundingClientRect();
              dockResizeRef.current = { pointerId: event.pointerId, client: dockVertical ? event.clientY : event.clientX,
                size: (dockVertical ? dockBounds?.height : dockBounds?.width) || currentDockSize() };
            }}
            onPointerMove={(event) => {
              const resize = dockResizeRef.current;
              if (resize?.pointerId !== event.pointerId) return;
              const delta = (dockVertical ? event.clientY : event.clientX) - resize.client;
              resizeDock(resize.size + (activeDockSide === "right" || activeDockSide === "bottom" ? -delta : delta));
            }}
            onPointerUp={() => { dockResizeRef.current = null; }}
            onPointerCancel={() => { dockResizeRef.current = null; }}
            onLostPointerCapture={() => { dockResizeRef.current = null; }}
          />
          <aside
            aria-label={`Docked chat: ${dockedConversation.title}`}
            className={`conversation-graph-dock${dockCollapsed ? " is-collapsed" : ""}${dockControlsInHeader ? " has-document-header" : ""}`}
          >
            {dockControlsInHeader ? null : <div className="conversation-graph-dock-controls">
              {dockCollapsed ? <strong>{dockedConversation.title}</strong> : null}
              <button className="conversation-graph-dock-collapse" type="button" aria-expanded={!dockCollapsed}
                aria-label={dockCollapsed ? "Expand docked chat" : "Collapse docked chat"} onClick={() => setDockCollapsed((value) => !value)}>
                {dockCollapsed ? "Expand" : "Collapse"}
              </button>
              <button
                aria-label={`Close ${dockedConversation.title} split view`}
                onClick={closeDock}
                type="button"
              >
                ×
              </button>
            </div>}
            {findsTopics && jev?.enabled && topicLayout?.clusterByDocumentId.has(dockedConversation.id) ? <div className="graph-dock-cluster-move">
              <ClusterMoveMenu
                documentTitle={dockedConversation.title}
                currentClusterId={topicLayout.clusterByDocumentId.get(dockedConversation.id) ?? null}
                targets={topicLayout.clusters.flatMap((cluster) => {
                  const anchorId = cluster.hubId ?? cluster.memberIds.find((id) => id !== dockedConversation.id);
                  return anchorId && anchorId !== dockedConversation.id
                    ? [{ id: cluster.id, label: clusterLabels.labels[cluster.id]?.label ?? "Cluster", anchorId }] : [];
                })}
                movedByHand={topicEmbeddings.placements.has(dockedConversation.id)}
                onMove={(anchorId) => topicEmbeddings.moveDocument(dockedConversation.id, anchorId)} />
            </div> : null}
            {source && resolvedSource ? <section className="graph-map-evidence" aria-label="Source passage">
              <div><strong>{source.sourceKind === "document" ? "Document passage" : source.sourceKind === "message" ? "Source message" : source.sourceKind === "standalone-note" ? "Source note" : "Selected discussion"}</strong><button type="button" onClick={() => navigation.update({ source: null })}>Close passage</button></div>
              {resolvedSource.status === "missing" || resolvedSource.status === "stale" ? <p role="status">{resolvedSource.status === "missing" ? "The source has been removed." : "The quoted passage has changed. Review the current text; the old quote is not highlighted."}</p> : null}
              {resolvedSource.status === "recovered" ? <p>Passage found at its updated position.</p> : null}
              {source.quote && !resolvedSource.highlight ? <blockquote>{source.quote}</blockquote> : null}
              {resolvedSource.content ? <p className="graph-map-source-text">{resolvedSource.highlight ? <>{resolvedSource.content.slice(Math.max(0, resolvedSource.highlight.startOffset - 180), resolvedSource.highlight.startOffset)}<mark>{resolvedSource.content.slice(resolvedSource.highlight.startOffset, resolvedSource.highlight.endOffset)}</mark>{resolvedSource.content.slice(resolvedSource.highlight.endOffset, resolvedSource.highlight.endOffset + 220)}</> : excerpt(resolvedSource.content, 460)}</p> : null}
            </section> : null}
            <div className="conversation-graph-dock-body" ref={dockBodyRef} onScrollCapture={(event) => { if (event.target instanceof HTMLElement) navigation.update({ readerScroll: event.target.scrollTop }); }}>
              {renderDockedConversation?.(dockedConversation.id, resolvedSource?.evidence ?? source ?? undefined, {
                leading: renderDockLeading(dockedConversation),
                pinned: dockPinned,
                onTogglePin: () => navigation.setPinnedDockId(dockPinned ? null : dockedConversation.id),
                onClose: closeDock,
                onOpenDocument: openDocumentInDock,
              }) ?? (
                <div className="conversation-graph-dock-fallback">
                  {getPrimaryDocumentSources(dockedConversation).map((item) => (
                    <p key={item.sourceBlockId ?? item.messageId ?? item.noteId}>{item.content}</p>
                  ))}
                </div>
              )}
            </div>
          </aside>
          </>
        ) : inspectedCluster ? <>
          <div className="conversation-graph-dock-gap" aria-hidden="true" />
          <aside aria-label={`Cluster: ${clusterLabels.labels[inspectedCluster.id]?.label ?? "Cluster"}`} className="conversation-graph-dock graph-cluster-dock">
          <GraphClusterPanel cluster={inspectedCluster} labels={clusterLabels.labels} circles={clusterCircles} conversations={conversations}
            onClose={() => setInspectedClusterId(null)} onZoomIn={() => openCluster(inspectedCluster)}
            onSelectCluster={selectCluster} onOpenDocument={selectConversation} />
        </aside>
        </> : null}
      </div>
    </section>
  );
}

const CLUSTER_PANEL_DOCUMENTS = 60;

/** Details about one cluster or group of clusters, shown in the map's side panel. */
function GraphClusterPanel({ cluster, labels, circles, conversations, onClose, onZoomIn, onSelectCluster, onOpenDocument }: {
  cluster: GravityCluster | GravityClusterGroup;
  labels: Record<string, { label: string; generated: boolean }>;
  circles: Map<string, GravityCluster | GravityClusterGroup>;
  conversations: Record<string, Conversation>;
  onClose: () => void;
  onZoomIn: () => void;
  onSelectCluster: (cluster: GravityCluster | GravityClusterGroup) => void;
  onOpenDocument: (id: string) => void;
}) {
  const label = labels[cluster.id];
  const name = label?.label ?? "Cluster";
  const children = "childIds" in cluster ? cluster.childIds.flatMap((id) => circles.get(id) ?? []) : [];
  const parent = [...circles.values()].find((circle) => "childIds" in circle && circle.childIds.includes(cluster.id));
  const hub = cluster.hubId ? conversations[cluster.hubId] : null;
  const documents = cluster.memberIds.filter((id) => conversations[id]);
  const count = (value: number, one: string, many: string) => `${value.toLocaleString("en-US")} ${value === 1 ? one : many}`;
  return <div className="graph-cluster-panel">
    <header>
      <div>
        <h2>{name}</h2>
        <p>{children.length ? `${count(children.length, "topic", "topics")} · ` : ""}{count(documents.length, "document", "documents")}
          {label?.generated ? " · named by Luna" : cluster.hubId === null && !children.length ? " · not linked to other documents" : ""}</p>
      </div>
      <button type="button" aria-label={`Close ${name} details`} onClick={onClose}>×</button>
    </header>
    <button type="button" className="graph-cluster-panel-zoom" onClick={onZoomIn}>
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9" /></svg>
      Zoom into {name}
    </button>
    {parent ? <section><h3>Part of</h3><ul><li><button type="button" onClick={() => onSelectCluster(parent)}>{labels[parent.id]?.label ?? "Cluster"}<small>{count(parent.memberIds.length, "document", "documents")}</small></button></li></ul></section> : null}
    {hub ? <section><h3>Most connected</h3><ul><li><button type="button" onClick={() => onOpenDocument(hub.id)}>{hub.title || "Untitled"}</button></li></ul></section> : null}
    {children.length ? <section><h3>Topics</h3><ul>
      {[...children].sort((a, b) => b.memberIds.length - a.memberIds.length).map((child) => <li key={child.id}>
        <button type="button" onClick={() => onSelectCluster(child)}>{labels[child.id]?.label ?? "Cluster"}<small>{count(child.memberIds.length, "document", "documents")}</small></button>
      </li>)}
    </ul></section> : <section><h3>Documents</h3><ul>
      {documents.slice(0, CLUSTER_PANEL_DOCUMENTS).map((id) => <li key={id}><button type="button" onClick={() => onOpenDocument(id)}>{conversations[id].title || "Untitled"}</button></li>)}
    </ul>{documents.length > CLUSTER_PANEL_DOCUMENTS ? <small>And {count(documents.length - CLUSTER_PANEL_DOCUMENTS, "more document", "more documents")}. Zoom in to see them all.</small> : null}</section>}
  </div>;
}

/** Where a relation's evidence lives in its source document. */
function relationEvidence(edge: DocumentGraphEdge): GraphEvidenceRef {
  if (edge.sourceBlockId) return { conversationId: edge.sourceId, sourceKind: "document", sourceBlockId: edge.sourceBlockId };
  if (edge.sourceMessageId) return { conversationId: edge.sourceId, sourceKind: "message", messageId: edge.sourceMessageId };
  return { conversationId: edge.sourceId, sourceKind: "conversation" };
}

const RELATION_ORIGIN_COPY = { user: "You added this relation.", ai: "Suggested by AI.", import: "Imported with the document." } as const;

function RelationInspector({ edge, conversations, onClose, onOpenSource, onSetRelation }: {
  edge: DocumentGraphEdge;
  conversations: Record<string, Conversation>;
  onClose: () => void;
  onOpenSource: () => void;
  onSetRelation?: (type: DocumentRelationTypeId | null, remove?: boolean) => void;
}) {
  const label = documentGraphEdgeLabel(edge);
  const source = conversations[edge.sourceId];
  const target = conversations[edge.targetId];
  const inverse = edge.type ? getDocumentRelationType(edge.type)?.inverseLabel : null;
  return <section className="graph-map-edge-inspector graph-relation-inspector" data-graph-ui="true" aria-label={`${label} details`}>
    <header><strong>{label}</strong><button type="button" aria-label={`Close ${label.toLowerCase()} details`} onClick={onClose}>×</button></header>
    <p>{source.title} {edge.directed ? "→" : "↔"} {target.title}</p>
    {inverse && edge.directed ? <small>{target.title}: {inverse.toLowerCase()} {source.title}</small> : null}
    {edge.kind === "mention" ? <p>Written as a link in {source.title}.{edge.type ? " The inline field gives it its type." : ""}</p>
      : <p>{edge.origin ? RELATION_ORIGIN_COPY[edge.origin] : "Saved in the document's properties."}</p>}
    {edge.weight !== undefined ? <p>Strength {Math.round(edge.weight * 100)}%</p> : null}
    {edge.note ? <blockquote>{edge.note}</blockquote> : null}
    <button type="button" onClick={onOpenSource}>{edge.sourceBlockId || edge.sourceMessageId ? "Show the passage" : `Open ${source.title}`}</button>
    {onSetRelation ? <label className="graph-relation-type-picker">{edge.kind === "mention" ? "Save as a relation" : "Relation type"}
      <select value={edge.kind === "relation" ? edge.type ?? "" : ""} onChange={(event) => onSetRelation((event.target.value || null) as DocumentRelationTypeId | null)}>
        {edge.kind === "mention" ? <option value="" disabled>Choose a type</option> : <option value="">Untyped connection</option>}
        {DOCUMENT_RELATION_TYPES.map((type) => <option key={type.id} value={type.id}>{type.label}</option>)}
      </select>
    </label> : null}
    {onSetRelation && edge.kind === "relation" ? <button type="button" onClick={() => onSetRelation(null, true)}>Remove relation</button> : null}
  </section>;
}

/** The searched words marked in a result, so you can see why it matched. */
function markMatch(text: string, term: string): ReactNode {
  if (!term) return text;
  const parts = text.split(new RegExp(`(${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "giu"));
  return parts.length < 2 ? text : parts.map((part, at) => at % 2 ? <mark key={at} className="graph-map-search-mark">{part}</mark> : part);
}

/** `conversations`, kept the same object while every note's title, family and creation time stay the same. */
function useLayoutConversations(conversations: Record<string, Conversation>): Record<string, Conversation> {
  const kept = useRef<{ key: string; conversations: Record<string, Conversation> } | null>(null);
  return useMemo(() => {
    const key = layoutConversationsKey(conversations);
    if (kept.current?.key !== key) kept.current = { key, conversations };
    return kept.current.conversations;
  }, [conversations]);
}

function layoutConversationsKey(conversations: Record<string, Conversation>): string {
  const parts: string[] = [];
  for (const id of Object.keys(conversations).sort()) {
    const conversation = conversations[id];
    parts.push(`${id}\u0001${conversation.title}\u0001${conversation.parentId ?? ""}\u0001${conversation.childIds.join("\u0002")}\u0001${conversation.createdAt ?? ""}`);
  }
  return parts.join("\u0000");
}

/** `value`, kept the same object while `keyOf` gives the same key, so memos that read it don't run again. */
function useSameWhileEqual<T>(value: T, keyOf: (value: T) => string | undefined): T {
  const kept = useRef<{ source: T; key: string | undefined; value: T } | null>(null);
  const current = kept.current;
  if (!current || current.source !== value) {
    const key = keyOf(value);
    kept.current = current && current.key === key ? { source: value, key, value: current.value } : { source: value, key, value };
  }
  return kept.current!.value;
}

function connectionsKey(connections: readonly unknown[]) {
  return JSON.stringify(connections);
}

function nodeSizesKey(nodes: ConversationGraphNodePlacement[]) {
  return nodes.map((node) => `${node.conversationId}\u0001${node.width}\u0001${node.height}\u0001${node.depth}`).join("\u0000");
}
