import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactElement, type ReactNode } from "react";
import { createPortal } from "react-dom";
import ExploreSidebar from "./ExploreSidebar";
import WikipediaPane from "./WikipediaPane";
import { isPassageNote, type PassageNote } from "../lib/wikipediaReader";
import type { PublicTopic } from "../lib/publicKnowledge";
import type { PublicMapAccount } from "./PublicTopicInsights";
import { askAboutNote, type PrivateAnswer } from "../lib/publicMapApi";
import { expandWikipediaTopic, resolveWikipediaTitles, searchWikipediaTopics, wikipediaArticleOutline, wikipediaTitle, wikipediaTitleForTopic } from "../lib/wikipedia";
import { estimateWalk, runWalk, walkSettings, walkSummary, WALK_ARTICLE_CHOICES, WALK_LIMITS, type WalkArticle, type WalkProgress, type WalkResult, type WalkSettings } from "../lib/exploreWalk";
import { aiWalkPicker, estimateWalkPickCost, findNearNotes, formatWalkEstimate, walkPickSummary } from "../lib/exploreWalkApi";
import { liveNearNotes, nearNotesKey, nearNotesLine, readNearNotes, type NearNote, type NearNotes, type NearNoteTopic } from "../lib/walkSteering";
import { deleteSavedWalk, listSavedWalks, readSavedWalk, saveWalk, savedWalkLine, type SavedWalkMeta } from "../lib/exploreWalksApi";
import { askConfirm } from "./ConfirmDialog";
import ExploreLibrary from "./ExploreLibrary";
import { findCommunities } from "../lib/graphCommunities";
import { buildWalkLibrary, walkLines, walkSimilarity } from "../lib/walkLibrary";
import { pinsOf } from "../lib/explorePins";
import { ApiError } from "../lib/apiError";
import { requestSubtopics } from "../lib/exploreSubtopicsApi";
import { addExplored, publicTopicFromAnswer, setExpansion, topicItem, type ExploredBatch, type ExploredItem, type MapExploration } from "../lib/mapExploration";
import {
  addExplorerLinks, addRoot, aiChildren, aiSearchQuestion, aiTreeItems, arrange, ARRANGEMENTS, boundsOf, childrenIndex, clampScale, descendants, expansionKey, explorePath, explorerLinksKey, explorerStorageKey, fitView, hasWikipediaArticle,
  addSavedWalk, arrangePinned, foundItems, isArrangement, liveExplorerLinks, readExplorer, readExplorerLinks, removeBranch, rootOf, subtopicNames, SUGGESTED_TOPICS, treeDepth, walkKnown, walkLinkPairs, walkTree, walkTreeSignature, wikipediaChildren,
  type ExplorerArrangement, type ExplorerLinks, type ExplorerSource, type ExplorerView,
} from "../lib/topicExplorer";
import { countSharedBranches, sharedChildren, sharedLookup, topicFromSharedNode } from "../lib/sharedBranches";
import { expandPublicGraphTopic, findPublicGraphTopic, hidePublicGraphTopic, openPublicGraphTopic, recentPublicGraphTopics, type PublicGraphNode, type PublicGraphTopic, type PublicGraphTrail } from "../lib/publicGraphApi";
import { createPublicRoadmap, readActivePublicRoadmap, rememberActivePublicRoadmap, type PublicRoadmapView } from "../lib/publicRoadmapsApi";
import type { RoadmapStatus } from "../types";
import { MapPathPickBanner } from "./MapPaths";
import { githubRepoFromText, readRepoMemory } from "../lib/repoGraph";
import "./TopicExplorer.css";

const PublicLearn = lazy(() => import("./PublicLearn"));
const RepoExplorer = lazy(() => import("./RepoExplorer"));

const NO_TOPIC_GROUPS: readonly string[] = [];
const errorMessage = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;
const browserStorage = () => { try { return window.localStorage; } catch { return undefined; } };
const MENU_WIDTH = 248;
/** A walk: steps that lead on from one topic to the next. Used for Walk from here and for the list of saved walks. */
const WALK_ICON = <><circle cx="4.5" cy="18.5" r="1.8" /><circle cx="11" cy="12.5" r="1.8" /><path d="M6 17.2 9.6 13.8M12.6 11.2 18.5 5.5M14 5.5h4.5V10" /></>;
const ARRANGEMENT_KEY = "margin-topic-explorer-arrangement";
/**
 * Landscapes: the same topics grouped by how they link to each other, in levels, drawn by the
 * layouts the vault's Map uses. They sit in the arrangement menu beside the map arrangements.
 */
type Landscape = "tiles" | "clusters" | "space";
const LANDSCAPES: Array<{ id: Landscape; label: string; hint: string }> = [
  { id: "tiles", label: "Tiles", hint: "Groups of linked topics as rooms, sized by what they hold" },
  { id: "clusters", label: "Clusters", hint: "Groups inside groups that open as you zoom in" },
  { id: "space", label: "3D", hint: "Topics in space, near the ones they link to. Drag to turn" },
];
const isLandscape = (value: unknown): value is Landscape => LANDSCAPES.some((item) => item.id === value);
const LANDSCAPE_KEY = "margin-topic-explorer-landscape";
/** What other people shared, and how this person may add to it. Without it Explore is only the private map. */
export interface ExploreSharing {
  signedIn: boolean;
  /** An admin can hide a bad topic or roadmap from everyone. */
  canHide: boolean;
  /** The person's own history of shared topics they brought in (Settings → History). */
  trail: PublicGraphTrail;
  /** Roadmaps people shared, when Roadmaps are on. */
  roadmaps?: {
    /** Copies a shared roadmap and its lessons into the vault; null when this account can't. */
    onAddRoadmap: ((view: PublicRoadmapView, progress: Record<string, RoadmapStatus>) => { id: string } | { error: string }) | null;
    onAddTopic(node: PublicGraphNode): { id: string; existed: boolean } | { error: string };
  };
}
type Positions = Record<string, { x: number; y: number }>;
/** The size the walk form opens on: the last one used on this device. */
const WALK_SETTINGS_KEY = "margin-topic-explorer-walk";
/** How a walk chooses links: Wikipedia's own order, or AI among the same links, leaning toward `focus`. */
/** `useMap`: AI may lean toward the map's topic groups, and articles near a note are marked. Read only. */
interface WalkOptions { ai: boolean; focus: string; useMap: boolean }
type WalkFormMemory = Partial<WalkSettings> & { ai?: boolean; useMap?: boolean };
const isWalkSettings = (value: unknown): value is WalkFormMemory => value !== null && typeof value === "object" && !Array.isArray(value);
/**
 * Which saved walk each starting topic on this map belongs to, and what its tree looked like when
 * it was last saved, so a tree that changed is saved again and one that did not is left alone.
 */
type SavedWalkIds = Record<string, { id: string; signature: string; ai?: boolean }>;
const isSavedWalkIds = (value: unknown): value is SavedWalkIds => value !== null && typeof value === "object" && !Array.isArray(value)
  && Object.values(value).every((entry) => entry && typeof entry === "object" && typeof (entry as { id: unknown }).id === "string" && typeof (entry as { signature: unknown }).signature === "string");
const walksKey = (workspaceKey: string) => `${explorerStorageKey(workspaceKey)}:walks`;
const walkProgressText = (label: string, progress: WalkProgress, newest = "") =>
  `Walking from ${label} · step ${progress.step} of ${progress.steps} · ${progress.found} of up to ${progress.maxArticles} articles${progress.reading ? ` · reading ${progress.reading}` : ""}${newest ? ` · newest: ${newest}` : ""}`;
/** The last few topics a walk found, for the notice of a landscape, which holds still until the walk ends. */
const newestLine = (labels: string[]) => labels.slice(-3).map((label) => label.length > 40 ? `${label.slice(0, 39)}…` : label).join(", ");

function readJson<T>(key: string, valid: (value: unknown) => value is T, fallback: T): T {
  try { const value = JSON.parse(browserStorage()?.getItem(key) ?? "null"); return valid(value) ? value : fallback; }
  catch { return fallback; }
}
const isPositions = (value: unknown): value is Positions => value !== null && typeof value === "object" && !Array.isArray(value)
  && Object.values(value).every((point) => point && typeof point === "object" && Number.isFinite((point as { x: number }).x) && Number.isFinite((point as { y: number }).y));

/** Something to open Explore on: a topic already on its map, a saved walk, a topic to start from (`ai` also asks for its sub-topics), or words to find one by. */
export interface ExploreShowRequest { topicId?: string; walk?: SavedWalkMeta; start?: PublicTopic; ai?: boolean; title?: string; request: number }

/**
 * Explore mode: a scratch map for any topic. Search or pick a topic, click a
 * node, and grow a subgraph from Wikipedia or AI. Nothing reaches the
 * person's own map until they save a node.
 */
export default function TopicExplorer({ workspaceKey, account, savedTopics, mapTitles, onCreateDocument, onKeep, onOpenDocument, onClose, leading, startTitle, topicGroups = NO_TOPIC_GROUPS, isOpenNote, sidebar, showRequest, sharing }: {
  workspaceKey: string;
  account?: PublicMapAccount;
  /** Wikidata ids already in the vault, to the document each became. */
  savedTopics: Record<string, string>;
  /** Recent document titles, offered as starting topics. */
  mapTitles: string[];
  /** Saves explored nodes into the vault; returns the document each became. */
  onKeep(exploration: MapExploration, ids: string[]): Record<string, string>;
  /** Opens one of the person's documents in the app's own split beside the map (the one Map uses), not a second pane in Explore. */
  onOpenDocument(id: string): void;
  onClose(): void;
  /**
   * The map's My notes | Explore tabs, drawn at the start of the bar. With them Explore is one of the
   * map's spaces: there is no button back to the map, and Escape does not leave.
   */
  leading?: ReactNode;
  /** Makes a document in the vault, under `parentId` when given; returns its id. */
  onCreateDocument?: (args: { title: string; content: string; parentId?: string }) => string | null;
  /** A Wikipedia article to start from, such as the topic Explore was on when Canvas was picked. */
  startTitle?: string;
  /** Names of the map's topic groups that a walk's AI may lean toward. Names only, never note text. */
  topicGroups?: readonly string[];
  /** Whether a note still exists and may be shown as near a topic (not hidden from AI). */
  isOpenNote?: (id: string) => boolean;
  /** The sidebar's Explore tab: where the list of this map's topics is drawn, and what follows a pick there (a phone closes the sidebar). */
  sidebar?: { container: HTMLElement | null; onPicked?: () => void };
  /** A topic or a saved walk picked in that tab while Explore was closed. A new `request` asks again. */
  showRequest?: ExploreShowRequest | null;
  sharing?: ExploreSharing;
}) {
  /** A GitHub repository being explored instead of topics. */
  const [repoUrl, setRepoUrl] = useState<string | null>(null);
  const [repoDraft, setRepoDraft] = useState("");
  const [hasRecentRepos] = useState(() => readRepoMemory(browserStorage()).recent.length > 0);
  const [state, setState] = useState<MapExploration>(() => readExplorer(browserStorage(), workspaceKey));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<ExplorerView>({ x: 0, y: 0, scale: 1 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [busy, setBusy] = useState<{ id: string | null; label: string; progress: string; controller: AbortController; stop?: boolean } | null>(null);
  /** Links between topics beyond the parent lines, found by walks. On this device, beside the map. */
  const [links, setLinks] = useState<ExplorerLinks>(() => readExplorerLinks(browserStorage(), workspaceKey));
  /**
   * `tidy` offers the Tidy button beside a walk's closing line, while the map is still held as the walk left it.
   * `undo` offers Undo beside the line that says the map was cleared.
   */
  const [message, setMessage] = useState<{ text: string; error: boolean; tidy?: boolean; undo?: boolean } | null>(null);
  /** What Clear this map took away, kept until the next change to the map so Undo can put it back. */
  const cleared = useRef<{ state: MapExploration; positions: Positions; links: ExplorerLinks; near: NearNotes; passageNotes: PassageNote[]; focusId: string | null; savedWalks: SavedWalkIds } | null>(null);
  /** On a phone the bar keeps the tabs, search and More; this is More's list, open or not. */
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!toolsOpen) return;
    const onDown = (event: PointerEvent) => { if (!toolsRef.current?.contains(event.target as Node)) setToolsOpen(false); };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [toolsOpen]);
  const [revealIds, setRevealIds] = useState<{ ids: string[]; request: number } | null>(null);
  const [arrangement, setArrangement] = useState<ExplorerArrangement>(() => readJson(ARRANGEMENT_KEY, isArrangement, "tree"));
  /** A landscape drawn in place of the map arrangement, or null for the map. */
  const [landscape, setLandscape] = useState<Landscape | null>(() => readJson<Landscape | null>(LANDSCAPE_KEY, (value): value is Landscape | null => value === null || isLandscape(value), null));
  const [positions, setPositions] = useState<Positions>(() => readJson(`${explorerStorageKey(workspaceKey)}:canvas`, isPositions, {}));
  /**
   * Where every topic sat when a walk began, plus where each topic it found was put. While this is
   * set the map is held: topics are added beside the one that led to them and nothing already
   * placed moves. It lasts until the person tidies the map or picks an arrangement; it is not saved.
   */
  const [hold, setHold] = useState<Positions | null>(null);
  /** The map as it was when the running walk began, which is what a landscape keeps drawing until the walk ends. */
  const [walkBase, setWalkBase] = useState<{ state: MapExploration } | null>(null);
  /** The topic in the middle of the Focus arrangement. */
  const [focusId, setFocusId] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  /** The reading pane on the left: a Wikipedia article. A note opens in the app's split beside the map instead. */
  const [articleTitle, setArticleTitle] = useState<string | null>(null);
  const [passageNotes, setPassageNotes] = useState<PassageNote[]>(() => readJson(`${explorerStorageKey(workspaceKey)}:passages`, (value): value is PassageNote[] => Array.isArray(value) && value.every(isPassageNote), []));
  const canvasRef = useRef<HTMLDivElement>(null);
  // New nodes come into view: the whole map when it fits, otherwise the node and its branches.
  const fitted = useRef(false);
  /** The view as the map last fitted it, and what it fitted: every topic, or the ones just added. */
  const autoFit = useRef<{ view: ExplorerView; ids: string[] | null } | null>(null);
  const fittedSize = useRef({ width: 0, height: 0 });
  /** The walk that is running, or the last one that ran: a walk that another one replaced leaves the map's hold alone. */
  const walkToken = useRef<object | null>(null);
  const busyRef = useRef<typeof busy>(null);
  const counter = useRef(0);
  const latest = useRef({ state, view, size, arrangement, landscape });
  latest.current = { state, view, size, arrangement, landscape };
  const linksRef = useRef(links);
  linksRef.current = links;
  /** Topics a walk found near one of the person's notes. On this device, beside the map; the vault is only read. */
  const [near, setNear] = useState<NearNotes>(() => readNearNotes(browserStorage(), nearNotesKey(explorerStorageKey(workspaceKey))));
  const nearRef = useRef(near);
  nearRef.current = near;
  // A mark falls away with its topic, and when its note is deleted or hidden from AI.
  const nearShown = useMemo(() => liveNearNotes(near, (id) => Boolean(state.items[id]), isOpenNote ?? (() => true)), [near, state.items, isOpenNote]);
  /** Saved walks on the account that the trees on this map belong to. */
  const [savedWalks, setSavedWalks] = useState<SavedWalkIds>(() => readJson(walksKey(workspaceKey), isSavedWalkIds, {}));
  const savedWalksRef = useRef(savedWalks);
  savedWalksRef.current = savedWalks;
  const savingWalks = useRef(new Set<string>());
  const saveRefused = useRef(false);
  /** Bumped when a walk is saved, so an open list of walks reads again. */
  const [walksChanged, setWalksChanged] = useState(0);

  useEffect(() => {
    setState(readExplorer(browserStorage(), workspaceKey)); setSelectedId(null);
    setPositions(readJson(`${explorerStorageKey(workspaceKey)}:canvas`, isPositions, {}));
    setLinks(readExplorerLinks(browserStorage(), workspaceKey));
    setSavedWalks(readJson(walksKey(workspaceKey), isSavedWalkIds, {}));
    setHold(null); setWalkBase(null);
  }, [workspaceKey]);
  useEffect(() => {
    try { browserStorage()?.setItem(explorerLinksKey(workspaceKey), JSON.stringify(links)); } catch { /* Links between topics are optional. */ }
  }, [links, workspaceKey]);
  useEffect(() => { try { browserStorage()?.setItem(ARRANGEMENT_KEY, JSON.stringify(arrangement)); } catch { /* Remembering the arrangement is optional. */ } }, [arrangement]);
  useEffect(() => { try { browserStorage()?.setItem(LANDSCAPE_KEY, JSON.stringify(landscape)); } catch { /* Remembering the landscape is optional. */ } }, [landscape]);
  useEffect(() => {
    try { browserStorage()?.setItem(`${explorerStorageKey(workspaceKey)}:canvas`, JSON.stringify(positions)); } catch { /* Canvas spots are optional. */ }
  }, [positions, workspaceKey]);
  useEffect(() => {
    try { browserStorage()?.setItem(`${explorerStorageKey(workspaceKey)}:passages`, JSON.stringify(passageNotes.slice(-300))); } catch { /* Unsaved passage notes stay for this visit. */ }
  }, [passageNotes, workspaceKey]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try { browserStorage()?.setItem(explorerStorageKey(workspaceKey), JSON.stringify(state)); }
      catch { /* Exploring still works when browser storage is full or blocked. */ }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [state, workspaceKey]);
  useEffect(() => () => busyRef.current?.controller.abort(), []);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const measure = () => setSize({ width: canvas.clientWidth, height: canvas.clientHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  // A walk shows its topics as it finds them. So that none already placed moves, the map is held
  // from the walk's start: on Canvas by the spots it keeps anyway, elsewhere by `hold`. Focus shows
  // one neighbourhood and is never held.
  const walking = Boolean(busy?.stop);
  const pinned = !hold || arrangement === "brain" ? null : arrangement === "canvas" ? positions : hold;
  const layout = useMemo(() => pinned ? arrangePinned(state, arrangement, pinned, { focusId, positions }) : arrange(state, arrangement, { focusId, positions }),
    [state, arrangement, focusId, positions, pinned]);
  // A topic placed while the map is held is pinned where it was put, so the next ones cannot move it.
  useEffect(() => {
    if (!pinned) return;
    const fresh = [...layout.boxes].filter(([id]) => !pinned[id]);
    if (!fresh.length) return;
    if (arrangement === "canvas") setPositions((current) => ({ ...Object.fromEntries(fresh.map(([id, box]) => [id, { x: Math.round(box.x), y: Math.round(box.y) }])), ...current }));
    else setHold((current) => current ? { ...pinsOf(fresh), ...current } : current);
  }, [layout, pinned, arrangement]);
  const { childrenOf } = useMemo(() => childrenIndex(state), [state]);
  const empty = Object.keys(state.items).length === 0;
  // A new arrangement, or a new topic in the middle of Focus, shows the whole picture again.
  useEffect(() => { fitted.current = false; }, [arrangement, arrangement === "brain" ? focusId : null, landscape]);
  // The landscape: topics grouped by their links, in levels. Its groups depend on every link, so a
  // new topic can regroup all of it. While a walk runs it therefore keeps drawing the map as the
  // walk found it (less anything removed since), and regroups once, when the walk ends.
  const landscapeState = useMemo(() => {
    if (!walkBase) return state;
    const base = walkBase.state;
    const gone = Object.keys(base.items).some((id) => !state.items[id]);
    return gone ? { ...base, items: Object.fromEntries(Object.entries(base.items).filter(([id]) => state.items[id])) } : base;
  }, [state, walkBase]);
  const liveLinks = useMemo(() => liveExplorerLinks(landscapeState, links), [landscapeState, links]);
  const walkLibrary = useMemo(() => landscape ? buildWalkLibrary(landscapeState, liveLinks, findCommunities) : null, [landscape, landscapeState, liveLinks]);
  const landscapeLines = useMemo(() => landscape ? walkLines(landscapeState, liveLinks) : [], [landscape, landscapeState, liveLinks]);
  const landscapeNearness = useMemo(() => landscape === "space" ? walkSimilarity(landscapeState, liveLinks) : undefined, [landscape, landscapeState, liveLinks]);
  const topicTitle = useMemo(() => (id: string) => state.items[id]?.label ?? "Untitled", [state]);
  const topicPreview = useMemo(() => (id: string) => {
    const detail = state.items[id]?.detail ?? "", note = nearShown[id];
    return note ? `Near your note “${note.title || "Untitled"}”. ${detail}`.trim() : detail;
  }, [state, nearShown]);


  useEffect(() => {
    if (!size.width || !size.height) return;
    if (!revealIds) {
      if (!fitted.current && layout.boxes.size) { fitted.current = true; showFitted(overview(), null); }
      return;
    }
    const bounds = boundsOf(revealIds.ids.flatMap((id) => layout.boxes.get(id) ?? []));
    if (!bounds) return;
    const current = latest.current.view;
    const left = bounds.x * current.scale + current.x, top = bounds.y * current.scale + current.y;
    const inside = left >= 16 && top >= 16 && left + bounds.width * current.scale <= size.width - 16 && top + bounds.height * current.scale <= size.height - 16;
    if (!inside) showFitted(fitView(bounds, size.width, size.height), revealIds.ids);
    setRevealIds(null);
  }, [revealIds, layout, size, empty]);

  function showFitted(next: ExplorerView, ids: string[] | null) {
    autoFit.current = { view: next, ids };
    setView(next);
  }
  // The map's area changed, as when a note opens beside it or the divider moves: a map nobody has moved is
  // fitted again, and one the person panned or zoomed keeps the same spot in the middle.
  useLayoutEffect(() => {
    if (!size.width || !size.height) return;
    const before = fittedSize.current;
    fittedSize.current = size;
    if (!before.width || (before.width === size.width && before.height === size.height) || !fitted.current || revealIds) return;
    const fit = autoFit.current;
    if (fit && latest.current.view === fit.view) {
      const bounds = fit.ids ? boundsOf(fit.ids.flatMap((id) => layout.boxes.get(id) ?? [])) : null;
      showFitted(bounds ? fitView(bounds, size.width, size.height) : overview(), bounds ? fit.ids : null);
    } else setView((current) => ({ ...current, x: current.x + (size.width - before.width) / 2, y: current.y + (size.height - before.height) / 2 }));
  }, [size]);

  function chooseView(value: string) {
    if (isLandscape(value)) { setLandscape(value); return; }
    if (!isArrangement(value)) return;
    setLandscape(null);
    chooseArrangement(value);
  }

  function chooseArrangement(next: ExplorerArrangement) {
    // Canvas starts from whatever was on screen, so switching to it never jumbles the map.
    if (next === "canvas") setPositions((current) => {
      const seeded = { ...current };
      for (const [id, box] of layout.boxes) seeded[id] ??= { x: Math.round(box.x), y: Math.round(box.y) };
      return seeded;
    });
    if (next === "brain") setFocusId((current) => current && state.items[current] ? current : selectedId);
    // Picking an arrangement lays the map out tidily, which is also how a held map is tidied. During
    // a walk the new arrangement is held from this moment, so the topics still to come move nothing.
    setHold(!busyRef.current?.stop || next === "brain" ? null : next === "canvas" ? {} : pinsOf(arrange(state, next, { focusId, positions }).boxes));
    setArrangement(next);
  }

  /** Lays a held map out again in its arrangement, and shows all of it. */
  function tidy() {
    fitted.current = false;
    setHold(null);
  }

  /** Dragging a card on Canvas moves it; a press without moving still opens its menu. */
  const dragRef = useRef<{ id: string; pointer: number; startX: number; startY: number; origin: { x: number; y: number }; moved: boolean } | null>(null);
  function onNodePointerDown(event: ReactPointerEvent<HTMLButtonElement>, id: string) {
    if (arrangement !== "canvas" || event.button !== 0) return;
    const box = layout.boxes.get(id);
    if (!box) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = { id, pointer: event.pointerId, startX: event.clientX, startY: event.clientY, origin: { x: box.x, y: box.y }, moved: false };
  }
  function onNodePointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    const dx = (event.clientX - drag.startX) / view.scale, dy = (event.clientY - drag.startY) / view.scale;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4 / view.scale) return;
    if (!drag.moved) { drag.moved = true; setDragging(drag.id); }
    setPositions((current) => ({ ...current, [drag.id]: { x: Math.round(drag.origin.x + dx), y: Math.round(drag.origin.y + dy) } }));
  }
  function onNodePointerUp(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    dragRef.current = null;
    if (drag.moved) { setDragging(null); suppressClick.current = true; window.setTimeout(() => { suppressClick.current = false; }, 0); }
  }
  const suppressClick = useRef(false);

  /**
   * The whole map when it stays readable; otherwise, as on a phone with a big
   * map, the chosen topic (or the first one) at a readable size.
   */
  function overview(): ExplorerView {
    const bounds = boundsOf(layout.boxes.values());
    if (!bounds) return latest.current.view;
    const whole = fitView(bounds, size.width, size.height);
    if (whole.scale >= 0.45) return whole;
    const anchor = layout.boxes.get(selectedId ?? "") ?? layout.boxes.get(focusId ?? "") ?? layout.boxes.get(childrenIndex(state).roots[0] ?? "") ?? bounds;
    // Beside a document the map only just stops fitting, so it keeps the smallest readable size and loses little off its edges.
    const scale = size.width > 480 ? 0.45 : 0.7;
    return { scale, x: size.width / 2 - (anchor.x + anchor.width / 2) * scale, y: size.height / 2 - (anchor.y + anchor.height / 2) * scale };
  }

  function reveal(ids: string[]) { setRevealIds({ ids, request: ++counter.current }); }
  function fitAll() { const bounds = boundsOf(layout.boxes.values()); if (bounds && size.width) showFitted(fitView(bounds, size.width, size.height), [...layout.boxes.keys()]); }
  function zoomBy(factor: number, at = { x: size.width / 2, y: size.height / 2 }) {
    setView((current) => {
      const scale = clampScale(current.scale * factor);
      return { scale, x: at.x - (at.x - current.x) * (scale / current.scale), y: at.y - (at.y - current.y) * (scale / current.scale) };
    });
  }

  function newBatch(title: string): ExploredBatch {
    return { id: `explore-${Date.now().toString(36)}-${(++counter.current).toString(36)}`, title: title.slice(0, 200), createdAt: new Date().toISOString() };
  }

  /** One lookup at a time, with its progress and a Cancel. */
  async function run(id: string | null, label: string, task: (signal: AbortSignal, progress: (text: string) => void) => Promise<void>, options: { stop?: boolean } = {}) {
    busyRef.current?.controller.abort();
    const entry = { id, label, progress: "", controller: new AbortController(), ...(options.stop ? { stop: true } : {}) };
    busyRef.current = entry;
    setBusy(entry); setMessage(null);
    try {
      await task(entry.controller.signal, (progress) => { if (busyRef.current === entry) setBusy({ ...entry, progress }); });
    } catch (error) {
      if (entry.controller.signal.aborted) return;
      if (error instanceof ApiError && error.statusCode === 401) account?.onAuthExpired?.();
      setMessage({ text: errorMessage(error, "That could not be explored. Try again."), error: true });
    } finally {
      if (busyRef.current === entry) { busyRef.current = null; setBusy(null); }
    }
  }

  function startFrom(topic: PublicTopic) {
    const id = `topic:${topic.id}`;
    const next = addRoot(latest.current.state, topic, newBatch(topic.label));
    // Read at once by whatever is asked about the topic next, before the map is drawn again.
    latest.current.state = next;
    setState(next); setLearning(false);
    setSelectedId(id); setFocusId(id);
    reveal([id]);
  }

  function startFromTitle(title: string) {
    void run(null, `Finding “${title}” on Wikipedia…`, async (signal) => {
      const topic = (await resolveWikipediaTitles([title], signal)).get(title) ?? (await searchWikipediaTopics(title, signal))[0];
      signal.throwIfAborted();
      if (!topic) throw new Error(`Wikipedia has no article for “${title}”. Try other words.`);
      startFrom(topic);
    });
  }

  /** A topic picked in the app's full search or in History: put on this map, and with `ai` split into sub-topics. */
  async function startRequested(topic: PublicTopic, ai: boolean) {
    setRepoUrl(null);
    if (!ai) { startFrom(topic); return; }
    let found = topic;
    if (!hasWikipediaArticle(topic)) await run(null, `Finding “${topic.label}” on Wikipedia…`, async (signal) => {
      // Only an article with that very name; anything else keeps the person's own words for AI.
      const article = await resolveWikipediaTitles([topic.label], signal).then((articles) => articles.get(topic.label), () => undefined);
      signal.throwIfAborted();
      if (article) found = article;
    });
    startFrom(found);
    expand(`topic:${found.id}`, "ai");
  }

  /* ---------- What other people shared ---------- */

  /** What others shared about the picked topic; `topic` is null when nobody shared it. */
  const [shared, setShared] = useState<{ id: string; topic: PublicGraphTopic | null } | null>(null);
  const sharedCache = useRef(new Map<string, PublicGraphTopic | null>());
  const canShare = Boolean(sharing);
  const wantedShared = canShare && selectedId ? selectedId : null;
  useEffect(() => {
    const lookup = wantedShared ? sharedLookup(latest.current.state.items[wantedShared]) : null;
    if (!wantedShared || !lookup) { setShared(null); return; }
    const known = sharedCache.current.get(wantedShared);
    setShared(known === undefined ? null : { id: wantedShared, topic: known });
    if (known !== undefined) return;
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      findPublicGraphTopic(lookup, abort.signal).then((topic) => {
        sharedCache.current.set(wantedShared, topic);
        if (!abort.signal.aborted) setShared({ id: wantedShared, topic });
      }, () => undefined); // The button stays off; the rest of the menu works without it.
    }, 200);
    return () => { window.clearTimeout(timer); abort.abort(); };
  }, [wantedShared]);

  function addShared(id: string, topic: PublicGraphTopic) {
    const item = latest.current.state.items[id];
    if (!item) return;
    const batch = latest.current.state.batches[item.batchId] ?? newBatch(item.label);
    const children = sharedChildren(latest.current.state, id, topic, batch, new Date().toISOString());
    if (!children.length) { setMessage({ text: `Every shared branch of ${item.label} is already on this map.`, error: false }); return; }
    const next = addExplored(latest.current.state, batch, children);
    latest.current.state = next;
    setState(next);
    reveal([id, ...children.map((child) => child.id)]);
    void sharing?.trail.record({ node: topic.node, action: "expand", source: topic.expanded[0] ?? null }).catch(() => undefined);
  }

  /** The one way a topic goes from this private map to everyone: asked for, and confirmed. */
  async function shareBranches(id: string) {
    const item = latest.current.state.items[id];
    if (item?.source.kind !== "topic" || !hasWikipediaArticle(item.source.topic)) return;
    const wikidataId = item.source.topic.id;
    const ai = Boolean(sharing?.signedIn && account?.canAsk);
    if (!await askConfirm({ title: `Share branches of ${item.label}?`, confirmLabel: "Share",
      message: `Nobody has shared any yet. This adds ${item.label} and ${ai ? "sub-topics from AI (uses AI credit)" : "its linked topics from Wikipedia"} for everyone using Explore, without your name. The rest of your map stays private.` })) return;
    await run(id, `Sharing branches of ${item.label}…`, async (signal, progress) => {
      try {
        const opened = await openPublicGraphTopic(wikidataId, signal);
        const topic = opened.children.length ? opened : await expandPublicGraphTopic(opened.node.id, ai ? "ai" : "wikipedia", { signal, onProgress: progress });
        sharedCache.current.set(id, topic);
        setShared((current) => current?.id === id ? { id, topic } : current);
        if (topic.children.length) addShared(id, topic);
        else setMessage({ text: `Wikipedia has no linked topics to share for ${item.label}.`, error: false });
      } finally { if (ai) account?.onBillingRefresh?.(); }
    });
  }

  async function hideShared(id: string, node: PublicGraphNode) {
    if (!await askConfirm({ title: `Hide ${node.label} for everyone?`, message: "It leaves everyone's shared branches and search. Your own map keeps it.", confirmLabel: "Hide", danger: true })) return;
    await run(id, `Hiding ${node.label}…`, async () => {
      await hidePublicGraphTopic(node.id);
      sharedCache.current.set(id, null);
      setShared((current) => current?.id === id ? { id, topic: null } : current);
      setMessage({ text: `${node.label} is hidden for everyone.`, error: false });
    });
  }

  /** Shared roadmaps, shown over the map while open. */
  const [learning, setLearning] = useState(false);
  const [activeRoadmap, setActiveRoadmapState] = useState<string | null>(readActivePublicRoadmap);
  const [roadmapsChanged, setRoadmapsChanged] = useState(0);
  const setActiveRoadmap = (id: string | null) => { setActiveRoadmapState(id); rememberActivePublicRoadmap(id); };
  function openLearning() { setToolsOpen(false); setSelectedId(null); setPicking(null); setLearning(true); }
  /** Topics picked in order for a roadmap everyone can take. */
  const [picking, setPicking] = useState<string[] | null>(null);
  function startPicking() {
    setLearning(false); setSelectedId(null); setLandscape(null);
    if (Object.values(latest.current.state.items).filter((item) => item.source.kind === "topic" && hasWikipediaArticle(item.source.topic)).length < 2) {
      setMessage({ text: "A roadmap needs at least two topics. Explore a few first, then pick them in order.", error: false });
      return;
    }
    setMessage(null); setPicking([]);
  }
  function togglePick(id: string) {
    const item = latest.current.state.items[id];
    if (item?.source.kind !== "topic" || !hasWikipediaArticle(item.source.topic)) {
      setMessage({ text: `${item?.label ?? "That topic"} has no Wikipedia article, so it can't be a step in a shared roadmap.`, error: true });
      return;
    }
    setMessage(null);
    setPicking((current) => current ? current.includes(id) ? current.filter((other) => other !== id) : [...current, id].slice(0, 40) : current);
  }
  function shareRoadmap(title: string) {
    const steps = (picking ?? []).flatMap((id) => { const item = latest.current.state.items[id]; return item?.source.kind === "topic" ? [{ label: item.label, wikidataId: item.source.topic.id }] : []; });
    if (steps.length < 2) return;
    void run(null, "Sharing the roadmap…", async (signal) => {
      const ids: string[] = [];
      for (const step of steps) ids.push((await openPublicGraphTopic(step.wikidataId, signal)).node.id);
      const made = await createPublicRoadmap(title || `${steps[0].label} to ${steps.at(-1)!.label}`.slice(0, 120), ids);
      setPicking(null); setActiveRoadmap(made.roadmap.id); setRoadmapsChanged((count) => count + 1); setLearning(true);
    });
  }
  // A picked topic that leaves the map leaves the roadmap too.
  useEffect(() => { setPicking((current) => current?.some((id) => !state.items[id]) ? current.filter((id) => state.items[id]) : current); }, [state.items]);

  /** Topics people shared lately, offered on the empty page. */
  const [recentShared, setRecentShared] = useState<PublicGraphNode[]>([]);
  const wantsRecent = canShare && !Object.keys(state.items).length;
  useEffect(() => {
    if (!wantsRecent) return;
    const abort = new AbortController();
    recentPublicGraphTopics(abort.signal).then((nodes) => { if (!abort.signal.aborted) setRecentShared(nodes.slice(0, 6)); }, () => undefined);
    return () => abort.abort();
  }, [wantsRecent]);

  const started = useRef(false);
  useEffect(() => {
    if (started.current || !startTitle) return;
    started.current = true;
    startFromTitle(startTitle);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startTitle]);

  function expand(id: string, source: ExplorerSource, focus = "") {
    const item = latest.current.state.items[id];
    if (item?.source.kind !== "topic") return;
    const topic = item.source.topic;
    const batch = latest.current.state.batches[item.batchId] ?? newBatch(topic.label);
    if (source === "wikipedia") {
      void run(id, `Reading Wikipedia links for ${topic.label}…`, async (signal) => {
        let offset = latest.current.state.expansions[expansionKey("wikipedia", id)]?.nextOffset ?? 0;
        // Pages of links can be all broader topics or ones already here, so read on until something is new.
        for (let page = 0; page < 3; page += 1) {
          const expansion = await expandWikipediaTopic(topic, offset, signal);
          signal.throwIfAborted();
          offset = expansion.nextOffset;
          const children = wikipediaChildren(latest.current.state, id, expansion, batch, new Date().toISOString());
          const next = setExpansion(addExplored(latest.current.state, batch, children), { kind: "item", id }, { nextOffset: expansion.nextOffset, hasMore: expansion.hasMore });
          latest.current.state = next;
          setState(next);
          if (children.length) { reveal([id, ...children.map((child) => child.id)]); return; }
          if (!expansion.hasMore) break;
        }
        setMessage({ text: `Every Wikipedia link of ${topic.label} is already on this map.`, error: false });
      });
      return;
    }
    if (!account?.canAsk) return;
    void run(id, `Asking AI how ${topic.label} is organized…`, async (signal, progress) => {
      try {
        const existing = childrenOf(id).map((child) => latest.current.state.items[child]?.label).filter(Boolean) as string[];
        const branches = await requestSubtopics({ userId: account.userId, topic: { label: topic.label, description: topic.description },
          path: explorePath(latest.current.state, id).slice(0, -1), already: existing, focus, options: account.aiOptions, signal });
        signal.throwIfAborted();
        progress(`Looking up ${topic.label}'s sub-topics on Wikipedia…`);
        // Wikipedia is extra: when it can't be read, the AI topics still go on the map.
        const articles = await resolveWikipediaTitles(subtopicNames(branches), signal).catch(() => {
          signal.throwIfAborted();
          return new Map<string, PublicTopic>();
        });
        signal.throwIfAborted();
        const children = aiTreeItems(latest.current.state, id, branches, articles, batch, new Date().toISOString());
        const key = expansionKey("ai", id);
        const asked = latest.current.state.expansions[key]?.nextOffset ?? 0;
        const next = { ...addExplored(latest.current.state, batch, children) };
        next.expansions = { ...next.expansions, [key]: { nextOffset: asked + 1, hasMore: true } };
        latest.current.state = next;
        setState(next);
        if (children.length) reveal([id, ...children.map((child) => child.id)]);
        else setMessage({ text: `AI named no new sub-topics of ${topic.label}.`, error: false });
      } finally { account.onBillingRefresh?.(); }
    });
  }

  /**
   * A walk: follows Wikipedia links from a topic for a few steps. Topics go on the map as the walk
   * finds them, a few at a time, each beside the topic that led to it. Nothing already placed
   * moves: the map is held from the moment the walk starts until the person tidies it.
   */
  function walk(id: string, settings: WalkSettings, options: WalkOptions) {
    const item = latest.current.state.items[id];
    if (item?.source.kind !== "topic") return;
    const topic = item.source.topic;
    try { browserStorage()?.setItem(WALK_SETTINGS_KEY, JSON.stringify({ ...settings, ai: options.ai, useMap: options.useMap })); } catch { /* The form still opens on the defaults. */ }
    // AI only chooses among the links Wikipedia's article offers; without it the walk is free.
    // With "use my map" on it is also told the names of the map's topic groups, and nothing else from the vault.
    const useMap = options.ai && options.useMap && Boolean(account?.canAsk);
    const ai = options.ai && account?.canAsk ? aiWalkPicker({ userId: account.userId, focus: options.focus, interests: useMap ? topicGroups : [], onAuthExpired: account.onAuthExpired }) : null;
    // Hold every topic where it is on screen now. Canvas keeps spots of its own, so there they are filled in.
    if (arrangement === "canvas") {
      setPositions((current) => {
        const seeded = { ...current };
        for (const [boxId, box] of layout.boxes) seeded[boxId] ??= { x: Math.round(box.x), y: Math.round(box.y) };
        return seeded;
      });
      setHold({});
    } else if (arrangement !== "brain") setHold(pinsOf(layout.boxes));
    const wasHeld = hold !== null;
    const base = latest.current.state;
    const batch = base.batches[item.batchId] ?? newBatch(topic.label);
    const added: string[] = [];
    const newest: string[] = [];
    const frozen = { state: base };
    walkToken.current = frozen;
    void run(id, `Walking from ${topic.label}…`, async (signal, progress) => {
      setWalkBase(frozen);
      try {
        const startTitle = await wikipediaTitleForTopic(topic, signal);
        const result = await runWalk({ start: topic, startTitle, known: walkKnown(latest.current.state), settings,
          sources: { outline: wikipediaArticleOutline, resolve: resolveWikipediaTitles, ...(ai ? { pick: ai.pick } : {}) },
          signal,
          // A landscape holds still until the walk ends, so there the notice names the newest topics.
          onProgress: (step) => progress(walkProgressText(topic.label, step, latest.current.landscape ? newestLine(newest) : "")),
          onFound: (articles) => {
            const items = addFound(id, batch, articles);
            // The view moves once, to the first topics, and after that only when the person moves it.
            if (items.length && !added.length) reveal([id, ...items.filter((child) => child.parent?.kind === "item" && child.parent.id === id).map((child) => child.id)]);
            for (const child of items) { added.push(child.id); newest.push(child.label); }
          },
          // A branch the person removed while the walk ran is not walked any further.
          keep: (topicId) => Boolean(latest.current.state.items[`topic:${topicId}`]) });
        finishWalk(id, topic.label, result, added, ai ? walkPickSummary(ai.tally) : "", Boolean(ai?.tally.requests));
        // A walk that was stopped is left as it is; marking can be done by walking on from any topic.
        if (useMap && added.length && !signal.aborted) await markNear([id, ...added], signal, progress);
      } finally {
        setWalkBase((current) => current === frozen ? null : current);
        // A walk that found nothing leaves no hold behind, so there is nothing to tidy.
        if (!added.length && !wasHeld && walkToken.current === frozen) setHold(null);
        if (ai?.tally.requests) account?.onBillingRefresh?.();
      }
    }, { stop: true });
  }

  /**
   * Puts one group of a running walk's articles on the map, and writes the map to this device at
   * once, so a stop, a failure or a closed tab loses nothing that was shown.
   */
  function addFound(id: string, batch: ExploredBatch, articles: WalkArticle[]): ExploredItem[] {
    const current = latest.current.state;
    // The starting topic was removed while the walk ran, so its branches have nowhere to hang.
    if (!current.items[id]) return [];
    const items = foundItems(current, articles, batch, new Date().toISOString());
    if (!items.length) return [];
    const next = addExplored(current, batch, items);
    latest.current.state = next;
    setState(next);
    try { browserStorage()?.setItem(explorerStorageKey(workspaceKey), JSON.stringify(next)); } catch { /* It is still on the map for this visit. */ }
    return items.filter((child) => next.items[child.id]);
  }

  /** A walk has ended or was stopped: its topics are on the map already, so this adds the links between them, says how it went and saves it. */
  function finishWalk(id: string, label: string, result: WalkResult, addedIds: string[], aiNote = "", usedAi = false) {
    const current = latest.current.state;
    const added = new Set(addedIds.filter((itemId) => current.items[itemId]));
    if (added.size) {
      const nextLinks = addExplorerLinks(liveExplorerLinks(current, linksRef.current), walkLinkPairs(result.links));
      linksRef.current = nextLinks;
      setLinks(nextLinks);
      try { browserStorage()?.setItem(explorerLinksKey(workspaceKey), JSON.stringify(nextLinks)); } catch { /* Links between topics are optional. */ }
    }
    const summary = walkSummary(label, { ...result, articles: result.articles.filter((article) => added.has(`topic:${article.topic.id}`)) });
    const shown = latest.current;
    // A big walk reads best grouped, so the first thing it says is where to find that.
    const hint = added.size >= 20 && !shown.landscape ? " To see it grouped, pick Tiles, Clusters or 3D in the arrangement menu." : "";
    // The map is still held as the walk left it; laying it out again is the person's to choose.
    const held = added.size > 0 && !shown.landscape && shown.arrangement !== "brain" && shown.arrangement !== "canvas";
    const still = held ? " Topics are where they appeared. Tidy lays the map out again." : "";
    setMessage({ text: `${aiNote ? `${summary} ${aiNote}` : summary}${still}${hint}`, error: result.end === "failed", ...(held ? { tidy: true } : {}) });
    const root = rootOf(current, id);
    if (added.size && root) void saveTree(root, { ai: usedAi, announce: true });
  }

  /**
   * Marks the topics that sit near one of the person's notes. Only the topics' names and
   * Wikipedia's one line about each are sent; the vault is read on the server and never written.
   * The marks are kept on this device, and the map does not move.
   */
  async function markNear(ids: string[], signal: AbortSignal, progress: (text: string) => void) {
    if (!account?.userId) return;
    const topics: NearNoteTopic[] = ids.flatMap((itemId) => {
      const item = latest.current.state.items[itemId];
      return item?.source.kind === "topic" && !nearRef.current[itemId] ? [{ id: itemId, label: item.label, description: item.detail ?? "" }] : [];
    });
    if (!topics.length) return;
    progress("Checking which articles are near your notes…");
    const found = await findNearNotes({ userId: account.userId, topics, signal, onAuthExpired: account.onAuthExpired });
    const fresh = Object.entries(found.marks).filter(([itemId, note]) => latest.current.state.items[itemId] && (!isOpenNote || isOpenNote(note.id)));
    if (fresh.length) {
      const next = { ...nearRef.current, ...Object.fromEntries(fresh) };
      nearRef.current = next;
      setNear(next);
      try { browserStorage()?.setItem(nearNotesKey(explorerStorageKey(workspaceKey)), JSON.stringify(next)); } catch { /* The marks still show for this visit. */ }
    }
    const note = found.failed ? `Your notes were not compared: ${found.failed}` : nearNotesLine(fresh.length);
    if (note) setMessage((current) => current && !current.error ? { ...current, text: `${current.text} ${note}` } : current);
  }

  function rememberSavedWalks(change: (current: SavedWalkIds) => SavedWalkIds) {
    const next = change(savedWalksRef.current);
    savedWalksRef.current = next;
    setSavedWalks(next);
    try { browserStorage()?.setItem(walksKey(workspaceKey), JSON.stringify(next)); } catch { /* The walk is saved again from scratch next time. */ }
  }

  /**
   * Saves a starting topic's tree to the account's walks: over the saved walk this tree belongs
   * to, or as a new one. Signed out, a walk stays on this device as before.
   */
  async function saveTree(rootId: string, options: { ai?: boolean; announce?: boolean } = {}) {
    if (!account?.userId || savingWalks.current.has(rootId)) return;
    const current = latest.current.state;
    const root = current.items[rootId];
    if (!root || root.source.kind !== "topic") return;
    const tree = walkTree(current, rootId);
    const count = Object.keys(tree.items).length;
    // A starting topic with nothing under it is not a walk yet.
    if (count < 2) return;
    const treeLinks = liveExplorerLinks(tree, linksRef.current);
    const signature = walkTreeSignature(tree, treeLinks);
    const known = savedWalksRef.current[rootId];
    const ai = Boolean(options.ai || known?.ai);
    const input = { title: root.label, summary: { startId: rootId, startLabel: root.label, steps: treeDepth(tree, rootId), articles: count, ai }, exploration: tree, links: treeLinks };
    savingWalks.current.add(rootId);
    try {
      let saved: SavedWalkMeta;
      try { saved = await saveWalk(account.userId, input, known?.id); }
      catch (error) {
        // The saved walk was deleted on another device: this tree becomes a new one.
        if (!known || !(error instanceof ApiError) || error.statusCode !== 404) throw error;
        saved = await saveWalk(account.userId, input);
      }
      rememberSavedWalks((ids) => ({ ...ids, [rootId]: { id: saved.id, signature, ...(ai ? { ai: true } : {}) } }));
      saveRefused.current = false;
      setWalksChanged((count) => count + 1);
      if (options.announce) setMessage((shown) => shown && !shown.error ? { ...shown, text: `${shown.text} Saved to your walks.` } : shown);
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 401) account.onAuthExpired?.();
      // Said once, not after every change, until a save works again.
      if (!saveRefused.current || options.announce) {
        const reason = errorMessage(error, "The walk could not be saved to your account.");
        const onDevice = error instanceof ApiError && error.statusCode === 409 ? "" : " It is still on this device.";
        setMessage((shown) => ({ text: `${shown && !shown.error ? `${shown.text} ` : ""}${reason}${onDevice}`, error: true }));
      }
      saveRefused.current = true;
    } finally { savingWalks.current.delete(rootId); }
  }

  // A tree that belongs to a saved walk is saved again a moment after it changes, by a walk or by hand.
  // Not while a walk is adding to the map: that walk saves its tree itself when it ends, and until
  // then every topic it shows is already written to this device.
  useEffect(() => {
    if (!account?.userId || !Object.keys(savedWalks).length || walking) return;
    const timer = window.setTimeout(() => {
      const current = latest.current.state;
      const gone: string[] = [];
      for (const [rootId, saved] of Object.entries(savedWalksRef.current)) {
        // Removed from this map, or now a branch of another topic: the saved walk stays on the account as it was.
        if (rootOf(current, rootId) !== rootId) { gone.push(rootId); continue; }
        const tree = walkTree(current, rootId);
        if (walkTreeSignature(tree, liveExplorerLinks(tree, linksRef.current)) !== saved.signature) void saveTree(rootId);
      }
      if (gone.length) rememberSavedWalks((ids) => Object.fromEntries(Object.entries(ids).filter(([rootId]) => !gone.includes(rootId))));
    }, 2500);
    return () => window.clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, links, savedWalks, account?.userId, walking]);

  /** Puts a saved walk on this map. Topics already here stay where they are; nothing is removed. */
  function openSavedWalk(walk: SavedWalkMeta) {
    if (!account?.userId) return;
    const userId = account.userId;
    void run(null, `Opening ${walk.title}…`, async (signal) => {
      const saved = await readSavedWalk(userId, walk.id, signal);
      signal.throwIfAborted();
      const { state: next, added } = addSavedWalk(latest.current.state, saved.exploration);
      const pairs = saved.links.filter(([a, b]) => next.items[a] && next.items[b]);
      const nextLinks = addExplorerLinks(liveExplorerLinks(next, linksRef.current), pairs);
      if (added) {
        latest.current.state = next;
        setState(next);
        try { browserStorage()?.setItem(explorerStorageKey(workspaceKey), JSON.stringify(next)); } catch { /* It is still on the map for this visit. */ }
      }
      if (nextLinks !== linksRef.current) {
        linksRef.current = nextLinks;
        setLinks(nextLinks);
        try { browserStorage()?.setItem(explorerLinksKey(workspaceKey), JSON.stringify(nextLinks)); } catch { /* Links between topics are optional. */ }
      }
      const rootId = next.items[saved.summary.startId] ? saved.summary.startId : Object.values(saved.exploration.items).find((item) => item.parent === null)?.id;
      if (rootId && next.items[rootId]) {
        // Further changes to this tree go to the walk it was opened from.
        if (rootOf(next, rootId) === rootId && !savedWalksRef.current[rootId]) {
          const tree = walkTree(next, rootId);
          rememberSavedWalks((ids) => ({ ...ids, [rootId]: { id: saved.id, signature: walkTreeSignature(tree, liveExplorerLinks(tree, nextLinks)), ...(saved.summary.ai ? { ai: true } : {}) } }));
        }
        setSelectedId(null); setFocusId(rootId);
        reveal([rootId, ...childrenIndex(next).childrenOf(rootId)]);
      }
      setMessage({ text: added ? `Opened ${saved.title}: ${added} ${added === 1 ? "topic" : "topics"} added to this map. Nothing was added to your vault.`
        : `Everything in ${saved.title} is already on this map.`, error: false });
    });
  }

  function forgetSavedWalk(id: string) {
    rememberSavedWalks((ids) => Object.fromEntries(Object.entries(ids).filter(([, saved]) => saved.id !== id)));
  }

  /* ---------- The sidebar's Explore tab: this map's topics as a list ---------- */

  /** The topic last picked in the sidebar, so a landscape can open the group it is in. */
  const [shownTopic, setShownTopic] = useState<{ id: string; request: number } | null>(null);
  /** A topic picked inside a saved walk that is still being put on the map. */
  const pendingTopic = useRef<string | null>(null);
  /** A topic picked in the sidebar: chosen, with its options, and brought into view only if it was out of sight. */
  function showTopic(id: string) {
    pendingTopic.current = null;
    sidebar?.onPicked?.();
    if (!latest.current.state.items[id]) return;
    setRepoUrl(null); setLearning(false); setSelectedId(id);
    if (arrangement === "brain") setFocusId(id);
    setShownTopic({ id, request: ++counter.current });
    reveal([id]);
  }
  /** A saved walk picked in the sidebar: put on this map, then the topic picked inside it is shown. */
  function showWalk(walk: SavedWalkMeta, topicId?: string) {
    setRepoUrl(null); setLearning(false);
    pendingTopic.current = topicId ?? null;
    sidebar?.onPicked?.();
    openSavedWalk(walk);
  }
  useEffect(() => {
    const id = pendingTopic.current;
    if (!id || busy) return;
    pendingTopic.current = null;
    if (state.items[id]) showTopic(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, busy]);
  useEffect(() => {
    if (!showRequest) return;
    if (showRequest.walk) showWalk(showRequest.walk, showRequest.topicId);
    else if (showRequest.topicId) showTopic(showRequest.topicId);
    else if (showRequest.start) void startRequested(showRequest.start, showRequest.ai === true);
    else if (showRequest.title) { setRepoUrl(null); startFromTitle(showRequest.title); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showRequest?.request]);
  const sidebarActions = useRef({ showTopic, showWalk, onAuthExpired: account?.onAuthExpired });
  sidebarActions.current = { showTopic, showWalk, onAuthExpired: account?.onAuthExpired };
  const sidebarContainer = sidebar?.container ?? null;
  // Drawn again only when the map or the choice changes, not on every pan of the map.
  const sidebarList = useMemo(() => sidebarContainer ? createPortal(<ExploreSidebar state={state} selectedId={selectedId} savedRoots={savedWalks}
    userId={account?.userId} walksChanged={walksChanged} onAuthExpired={() => sidebarActions.current.onAuthExpired?.()}
    onPickTopic={(id) => sidebarActions.current.showTopic(id)} onOpenWalk={(walk, topicId) => sidebarActions.current.showWalk(walk, topicId)} />, sidebarContainer) : null,
  [sidebarContainer, state, selectedId, savedWalks, account?.userId, walksChanged]);

  /** The explore node an article belongs to: the topic it was opened from, or one with its title. */
  function articleNode(article: string): string | null {
    const wanted = article.replace(/_/g, " ").toLowerCase();
    const found = Object.values(latest.current.state.items).find((item) => item.source.kind === "topic"
      && ((wikipediaTitle(item.source.topic.wikipediaUrl) ?? "").replace(/_/g, " ").toLowerCase() === wanted || item.label.toLowerCase() === wanted));
    return found?.id ?? null;
  }

  /** The node for an article, added as a starting topic when the pane wandered to one not on the map. */
  async function ensureArticleNode(article: string, signal: AbortSignal): Promise<string | null> {
    const existing = articleNode(article);
    if (existing) return existing;
    const topic = (await resolveWikipediaTitles([article], signal)).get(article);
    signal.throwIfAborted();
    if (!topic) return null;
    const next = addRoot(latest.current.state, topic, newBatch(topic.label));
    latest.current.state = next;
    setState(next);
    return `topic:${topic.id}`;
  }

  function openArticle(title: string) {
    setArticleTitle(title);
    setSelectedId(null);
  }

  /** A document made from an article passage, under the article's note when that is saved, and opened beside. */
  function createDocument(title: string, content: string, article: string) {
    if (!onCreateDocument) return false;
    const node = articleNode(article);
    const item = node ? latest.current.state.items[node] : undefined;
    const parentId = item?.source.kind === "topic" ? savedTopics[item.source.topic.id] : undefined;
    const id = onCreateDocument({ title, content, ...(parentId ? { parentId } : {}) });
    if (!id) { setMessage({ text: "That document could not be made. Try again.", error: true }); return false; }
    onOpenDocument(id);
    setMessage({ text: `“${title}” is now a document in your map${parentId ? `, under ${item!.label}` : ""}.`, error: false });
    return true;
  }

  /** Selected article text as a topic on the map, under the article's node. */
  function exploreText(text: string, article: string) {
    void run(null, `Finding “${text.slice(0, 60)}” on Wikipedia…`, async (signal) => {
      const name = text.slice(0, 200);
      const topic = (await resolveWikipediaTitles([name], signal)).get(name) ?? (await searchWikipediaTopics(name, signal))[0];
      signal.throwIfAborted();
      if (!topic) throw new Error(`Wikipedia has no article for “${text.slice(0, 60)}”. Try selecting fewer words.`);
      const parent = await ensureArticleNode(article, signal);
      const id = `topic:${topic.id}`;
      if (latest.current.state.items[id]) { setSelectedId(id); reveal([id]); return; }
      const batch = newBatch(topic.label);
      const item = parent && parent !== id
        ? topicItem(topic, { parent: { kind: "item", id: parent }, batchId: batch.id, exploredAt: batch.createdAt }, { via: `Wikipedia · from ${latest.current.state.items[parent]?.label ?? article}`, connection: { kind: "related", label: "mentioned in" } })
        : topicItem(topic, { parent: null, batchId: batch.id, exploredAt: batch.createdAt });
      const next = addExplored(latest.current.state, batch, [item]);
      latest.current.state = next;
      setState(next);
      setSelectedId(id);
      reveal(parent ? [parent, id] : [id]);
    });
  }

  /** The topics an answer about a passage names, under the article's node. */
  function addAnswerTopics(answer: PrivateAnswer, article: string) {
    void run(null, "Adding the answer's topics…", async (signal) => {
      const parent = await ensureArticleNode(article, signal);
      if (!parent) throw new Error("This article is not on the explore map yet. Add it from the search first.");
      const parentItem = latest.current.state.items[parent];
      const batch = latest.current.state.batches[parentItem.batchId] ?? newBatch(parentItem.label);
      const children = aiChildren(latest.current.state, parent, answer, batch, new Date().toISOString());
      const next = addExplored(latest.current.state, batch, children);
      latest.current.state = next;
      setState(next);
      if (children.length) reveal([parent, ...children.map((child) => child.id)]);
      else setMessage({ text: "Those topics are already on the map.", error: false });
    });
  }

  function save(ids: string[]) {
    const kept = onKeep(latest.current.state, ids);
    if (!Object.keys(kept).length) setMessage({ text: "That is already in your map.", error: false });
  }

  function remove(id: string) {
    if (busy?.id && descendants(state, id).includes(busy.id)) busy.controller.abort();
    // A running walk reads this at once, so it adds nothing under a branch that was just removed.
    latest.current.state = removeBranch(latest.current.state, id);
    setState((current) => removeBranch(current, id));
    setSelectedId(null);
  }

  /** Empties this map. Saved notes and saved walks stay, and Undo puts every topic back where it was. */
  function clearMap() {
    busyRef.current?.controller.abort();
    cleared.current = { state: latest.current.state, positions, links: linksRef.current, near: nearRef.current, passageNotes, focusId, savedWalks: savedWalksRef.current };
    setPositions({}); setHold(null); setFocusId(null); setPassageNotes([]); setArticleTitle(null); setLinks([]); setNear({});
    try { browserStorage()?.removeItem(nearNotesKey(explorerStorageKey(workspaceKey))); } catch { /* Nothing was stored. */ }
    latest.current.state = { ...latest.current.state, items: {}, batches: {}, expansions: {} };
    setState((current) => ({ ...current, items: {}, batches: {}, expansions: {} }));
    setSelectedId(null); setToolsOpen(false);
    setMessage({ text: "Map cleared. Saved notes and saved walks stay.", error: false, undo: true });
    fitted.current = false;
  }
  function undoClear() {
    const before = cleared.current;
    cleared.current = null;
    setMessage(null);
    // Only an empty map is put back: a topic explored since the clear is kept, and the clear stands.
    if (!before || Object.keys(latest.current.state.items).length) return;
    latest.current.state = before.state;
    setState(before.state); setPositions(before.positions); setLinks(before.links); setPassageNotes(before.passageNotes); setFocusId(before.focusId);
    setNear(before.near);
    try { browserStorage()?.setItem(nearNotesKey(explorerStorageKey(workspaceKey)), JSON.stringify(before.near)); } catch { /* The marks still show for this visit. */ }
    // A tree that belonged to a saved walk belongs to it again.
    rememberSavedWalks((ids) => ({ ...before.savedWalks, ...ids }));
    fitted.current = false;
  }

  // Pan by dragging empty space, pinch or Ctrl+wheel to zoom, wheel to pan.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: boolean; distance: number } | null>(null);
  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button, a, input, form, .topic-explorer-menu")) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = [...pointers.current.values()];
    gesture.current = { moved: false, distance: points.length === 2 ? Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) : 0 };
  }
  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const previous = pointers.current.get(event.pointerId);
    if (!previous || !gesture.current) return;
    const point = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, point);
    const points = [...pointers.current.values()];
    if (points.length === 2) {
      const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
      const rect = event.currentTarget.getBoundingClientRect();
      if (gesture.current.distance) zoomBy(distance / gesture.current.distance, { x: (points[0].x + points[1].x) / 2 - rect.left, y: (points[0].y + points[1].y) / 2 - rect.top });
      gesture.current = { moved: true, distance };
      return;
    }
    const dx = point.x - previous.x, dy = point.y - previous.y;
    if (!gesture.current.moved && Math.abs(dx) + Math.abs(dy) < 3) { pointers.current.set(event.pointerId, previous); return; }
    gesture.current.moved = true;
    setView((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
  }
  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const tapped = pointers.current.size === 1 && gesture.current && !gesture.current.moved;
    pointers.current.delete(event.pointerId);
    if (tapped) setSelectedId(null);
    if (!pointers.current.size) gesture.current = null;
  }
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      // A landscape scrolls and zooms itself.
      if (landscape && !empty) return;
      if ((event.target as HTMLElement).closest(".topic-explorer-menu")) return;
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      if (event.ctrlKey || event.metaKey) zoomBy(Math.exp(-event.deltaY * 0.01), { x: event.clientX - rect.left, y: event.clientY - rect.top });
      else setView((current) => ({ ...current, x: current.x - event.deltaX, y: current.y - event.deltaY }));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  });

  function onKeyDown(event: KeyboardEvent) {
    // Keys pressed in the sidebar's list reach here through React, though the list is not inside this view.
    if (!event.currentTarget.contains(event.target as Node)) return;
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.stopPropagation();
    if (selectedId) setSelectedId(null);
    else if (picking) setPicking(null);
    else if (learning) setLearning(false);
    else if (toolsOpen) setToolsOpen(false);
    // As one of the map's tabs, Explore is left by picking another tab, not by Escape.
    else if (!leading) onClose();
  }

  const selected = selectedId ? state.items[selectedId] : undefined;
  const selectedBox = selectedId ? layout.boxes.get(selectedId) : undefined;
  const toScreen = (box: { x: number; y: number; width: number; height: number }) => ({
    x: box.x * view.scale + view.x, y: box.y * view.scale + view.y, width: box.width * view.scale, height: box.height * view.scale });

  const edgePaths = layout.edges.flatMap((edge) => {
    const from = layout.boxes.get(edge.from), to = layout.boxes.get(edge.to);
    if (!from || !to) return [];
    // A grid would be a tangle of lines, so it only shows the chosen topic's.
    if (arrangement === "grid" && edge.from !== selectedId && edge.to !== selectedId) return [];
    if (!edge.side) {
      const item = state.items[edge.to];
      return [{ id: edge.to, ai: item?.via.startsWith("AI"), path: `M${from.x + from.width / 2} ${from.y + from.height / 2}L${to.x + to.width / 2} ${to.y + to.height / 2}` }];
    }
    const right = edge.side === "right";
    const x1 = right ? from.x + from.width : from.x, y1 = from.y + from.height / 2;
    const x2 = right ? to.x : to.x + to.width, y2 = to.y + to.height / 2;
    const bend = Math.max(18, Math.abs(x2 - x1) / 2) * (right ? 1 : -1);
    const item = state.items[edge.to];
    return [{ id: edge.to, ai: item?.via.startsWith("AI"), path: `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}` }];
  });

  /** The options of a picked topic, beside its card on the map or along the bottom of a landscape. */
  const nodeMenu = (selected: ExploredItem, box: { x: number; y: number; width: number; height: number }) => <NodeMenu key={selected.id} box={box} canvas={size}
          label={selected.label} detail={selected.detail} url={selected.source.kind === "topic" && hasWikipediaArticle(selected.source.topic) ? selected.source.topic.wikipediaUrl : undefined}
          savedAs={selected.source.kind === "topic" ? savedTopics[selected.source.topic.id] : undefined}
          branchCount={descendants(state, selected.id).length - 1}
          wikipedia={state.expansions[expansionKey("wikipedia", selected.id)]}
          aiAsked={state.expansions[expansionKey("ai", selected.id)]?.nextOffset ?? 0}
          canAsk={Boolean(account?.canAsk)} busy={busy?.id === selected.id} groupCount={topicGroups.length} nearNote={nearShown[selected.id]}
          onExpand={(source, focus) => expand(selected.id, source, focus)}
          shared={!sharedLookup(selected) || !canShare ? undefined : shared?.id !== selected.id ? "looking"
            : { count: shared.topic ? countSharedBranches(state, shared.topic) : 0, any: Boolean(shared.topic?.children.length) }}
          onShared={() => { const topic = shared?.id === selected.id ? shared.topic : null; if (topic?.children.length) addShared(selected.id, topic); else void shareBranches(selected.id); }}
          onHide={sharing?.canHide && shared?.id === selected.id && shared.topic ? () => void hideShared(selected.id, shared.topic!.node) : undefined}
          onWalk={(settings, options) => walk(selected.id, settings, options)} walked={childrenOf(selected.id).length > 0}
          article={selected.source.kind === "topic" && hasWikipediaArticle(selected.source.topic)}
          onRead={selected.source.kind === "topic" && hasWikipediaArticle(selected.source.topic) ? () => openArticle((wikipediaTitle(selected.source.kind === "topic" ? selected.source.topic.wikipediaUrl : undefined) ?? selected.label).replace(/_/g, " ")) : undefined}
          onSave={(withBranches) => save(withBranches ? descendants(state, selected.id) : [selected.id])}
          onOpen={(id) => { onOpenDocument(id); setSelectedId(null); }}
          openLabel="Open the note beside"
          onRemove={() => remove(selected.id)}
          onClose={() => setSelectedId(null)} />;

  const roadmaps = sharing?.roadmaps;
  const hasTools = !learning && (!empty || Boolean(account?.userId) || Boolean(roadmaps));

  if (repoUrl !== null) return <>{sidebarList}<Suspense fallback={<section className="topic-explorer" aria-busy="true" />}>
    <RepoExplorer initialUrl={repoUrl} account={account} onBack={() => setRepoUrl(null)} onClose={onClose} tabbed={Boolean(leading)}
      onSaveNote={onCreateDocument ? (note) => Boolean(onCreateDocument(note)) : undefined} />
  </Suspense></>;

  return <section className="topic-explorer" aria-label="Explore any topic" onKeyDown={onKeyDown}>
    <header className={`topic-explorer-bar${leading ? " has-tabs" : ""}`}>
      {leading ?? <button type="button" className="topic-explorer-back" onClick={onClose} aria-label="Back to my map" title="Back to my map">
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6" /></svg><span>My map</span>
      </button>}
      {learning ? <button type="button" className="topic-explorer-back" onClick={() => setLearning(false)} title="Back to your topics">
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6" /></svg><span>Your topics</span>
      </button> : empty ? (leading ? null : <strong className="topic-explorer-title">Explore</strong>) : <TopicSearch compact account={account} onPick={startFrom} onPickTitle={startFromTitle} onPickRepo={setRepoUrl} mapTitles={mapTitles} />}
      {/* The bar's tools. Layout sits in the bar, with Saved walks and Clear this map under More. When Explore is
          narrow, on a phone or beside a document, the bar keeps the tabs, search and More, and Layout joins More's list. */}
      {hasTools ? <div ref={toolsRef} className={`topic-explorer-tools${toolsOpen ? " is-open" : ""}`}>
        <button type="button" className="topic-explorer-more" aria-expanded={toolsOpen} aria-haspopup="true" title="More for this map" onClick={() => setToolsOpen(!toolsOpen)}>More</button>
        <div className="topic-explorer-tools-panel">
          <div className="topic-explorer-tools-inline">
            {!empty ? <label className="topic-explorer-arrangement" title={landscape ? LANDSCAPES.find((item) => item.id === landscape)?.hint : ARRANGEMENTS.find((item) => item.id === arrangement)?.hint}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>
              <span className="topic-explorer-tools-word" aria-hidden="true">Layout</span>
              <select aria-label="Arrange topics as" value={landscape ?? arrangement} onChange={(event) => { chooseView(event.target.value); setToolsOpen(false); }}>
                <optgroup label="Map">{ARRANGEMENTS.map((item) => <option key={item.id} value={item.id} title={item.hint}>{item.label}</option>)}</optgroup>
                <optgroup label="Landscape: grouped by links">{LANDSCAPES.map((item) => <option key={item.id} value={item.id} title={item.hint}>{item.label}</option>)}</optgroup>
              </select>
            </label> : null}
          </div>
          <div className="topic-explorer-tools-menu">
            {account?.userId ? <WalksMenu account={account} changed={walksChanged} onOpen={(walk) => { setToolsOpen(false); openSavedWalk(walk); }} onDeleted={forgetSavedWalk} /> : null}
            {roadmaps ? <button type="button" className="topic-explorer-clear" title="Roadmaps people shared, as courses you can follow" onClick={openLearning}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="6" cy="18" r="2" /><circle cx="18" cy="6" r="2" /><path d="M8 18h6a3.5 3.5 0 0 0 0-7h-4a3.5 3.5 0 0 1 0-7h6" /></svg><span>Shared roadmaps</span>
            </button> : null}
            {!empty ? <button type="button" className="topic-explorer-clear" title="Empties this map. Saved notes and saved walks stay, and Undo puts it back." onClick={clearMap}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" /></svg><span>Clear this map</span>
            </button> : null}
          </div>
        </div>
      </div> : null}
    </header>
    {busy || message ? <div className="topic-explorer-status" aria-live="polite">
      {busy ? <div className="map-workspace-notice" role="status"><span className="map-explore-spinner" aria-hidden="true" /><span>{busy.progress || busy.label}</span>
        <button type="button" title={busy.stop ? "Stop the walk and keep what it found" : undefined} onClick={() => busy.controller.abort()}>{busy.stop ? "Stop" : "Cancel"}</button></div> : null}
      {message ? <div className={`map-workspace-notice${message.error ? " is-error" : ""}`} role={message.error ? "alert" : "status"}><span>{message.text}</span>
        {message.tidy && hold && !landscape ? <button type="button" title="Lay the topics out again in this arrangement" onClick={tidy}>Tidy</button> : null}
        {message.undo ? <button type="button" title="Put every topic back where it was" onClick={undoClear}>Undo</button> : null}
        <button type="button" onClick={() => setMessage(null)}>Dismiss</button></div> : null}
    </div> : null}
    <div className={`topic-explorer-body${articleTitle ? " has-panes" : ""}`}>
    {articleTitle ? <WikipediaPane title={articleTitle} account={account} notes={passageNotes} onNotesChange={setPassageNotes}
      onNavigate={openArticle} onClose={() => setArticleTitle(null)}
      onCreateDocument={createDocument} onExplore={exploreText} onAddTopics={addAnswerTopics} /> : null}
    <div className={`topic-explorer-stage${learning ? " is-covered" : ""}`}>
    {learning && roadmaps ? <div className="public-graph topic-explorer-learn"><Suspense fallback={null}>
      <PublicLearn activeId={activeRoadmap} onActive={setActiveRoadmap} refreshKey={roadmapsChanged} onPick={startPicking}
        canUseAI={Boolean(account?.canAsk)} signedIn={Boolean(sharing?.signedIn)} canHide={Boolean(sharing?.canHide)} startTopic={null}
        onAddToVault={roadmaps.onAddRoadmap} onAddTopic={roadmaps.onAddTopic} onOpenNote={onOpenDocument} onRead={openArticle}
        onExplore={(node) => startFrom(topicFromSharedNode(node))} />
    </Suspense></div> : null}
    {picking && !learning ? <MapPathPickBanner topics minimum={2} busy={Boolean(busy)} count={picking.length} onCancel={() => setPicking(null)} onDone={shareRoadmap} /> : null}
    <div ref={canvasRef} className={`topic-explorer-canvas${landscape && !empty ? " is-landscape" : ""}`}
      {...(landscape && !empty ? {} : { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp })}>
      {empty ? <div className="topic-explorer-start">
        <h2>Explore any topic</h2>
        <p>A private scratch map that stays out of your workspace. Click a topic to grow it from Wikipedia or AI, and save only what you want.</p>
        <TopicSearch autoFocus account={account} onPick={startFrom} onPickTitle={startFromTitle} onPickRepo={setRepoUrl} mapTitles={mapTitles} showSuggestions />
        {recentShared.length || roadmaps ? <div className="topic-explorer-suggestions" role="group" aria-label="Shared by others">
          <h3>Shared by others</h3>
          <div>{recentShared.map((node) => <button type="button" key={node.id} title={node.description || undefined} onClick={() => startFrom(topicFromSharedNode(node))}>{node.label}</button>)}
            {roadmaps ? <button type="button" onClick={openLearning}>Shared roadmaps ›</button> : null}</div>
        </div> : null}
        <form className="topic-explorer-repo" onSubmit={(event) => { event.preventDefault(); if (repoDraft.trim()) setRepoUrl(repoDraft.trim()); }}>
          <h3>Or explore a codebase</h3>
          <div>
            <input type="text" inputMode="url" value={repoDraft} onChange={(event) => setRepoDraft(event.target.value)} placeholder="github.com/owner/repo" aria-label="GitHub repository to explore" />
            <button type="submit">Map repo</button>
          </div>
          {hasRecentRepos ? <button type="button" className="topic-explorer-repo-recent" onClick={() => setRepoUrl("")}>Recent repositories</button> : null}
        </form>
      </div> : landscape && walkLibrary ? <>
        <div className="topic-explorer-landscape">
          <ExploreLibrary root={walkLibrary} layout={landscape} titleOf={topicTitle} previewOf={topicPreview} noun="topic" links={landscapeLines} similarity={landscapeNearness}
            selectedId={selectedId} showNote={shownTopic && shownTopic.id === selectedId ? shownTopic : null} onOpenNote={(id) => setSelectedId(selectedId === id ? null : id)} />
        </div>
        {/* A topic picked in a landscape gets the same options as on the map, in a bar along the bottom. */}
        {selected ? nodeMenu(selected, { x: size.width / 2 - 1, y: size.height - 62, width: 2, height: 2 }) : null}
      </> : <>
        <div className={`topic-explorer-world${dragging ? " is-dragging" : ""}`} data-arrangement={arrangement} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
          <svg className="topic-explorer-edges" aria-hidden="true">
            {edgePaths.map((edge) => <path key={edge.id} d={edge.path} className={edge.ai ? "is-ai" : undefined} />)}
          </svg>
          {[...layout.boxes].map(([id, box]) => {
            const item = state.items[id];
            const topicId = item.source.kind === "topic" ? item.source.topic.id : "";
            const saved = Boolean(savedTopics[topicId]);
            const nearNote = saved ? undefined : nearShown[id];
            const root = item.parent === null;
            return <button key={id} type="button" className={`topic-explorer-node${(picking ? picking.includes(id) : selectedId === id) ? " is-selected" : ""}${saved ? " is-saved" : ""}${nearNote ? " is-near" : ""}${root ? " is-root" : ""}${busy?.id === id ? " is-loading" : ""}${item.via.startsWith("AI") ? " is-ai" : ""}`}
              style={{ transform: `translate(${box.x}px, ${box.y}px)`, width: box.width, height: box.height }}
              aria-pressed={selectedId === id} aria-label={`${item.label}${saved ? ", in your map" : nearNote ? `, near your note ${nearNote.title || "Untitled"}` : ""}. Options`}
              title={nearNote ? `Near your note “${nearNote.title || "Untitled"}”${item.detail ? `. ${item.detail}` : ""}` : item.detail || item.label}
              onPointerDown={(event) => onNodePointerDown(event, id)} onPointerMove={onNodePointerMove} onPointerUp={onNodePointerUp} onPointerCancel={onNodePointerUp}
              onClick={(event) => {
                event.stopPropagation();
                if (suppressClick.current) return;
                if (picking) { togglePick(id); return; }
                if (arrangement === "brain") { setFocusId(id); setSelectedId(id); return; }
                setSelectedId(selectedId === id ? null : id);
              }}>
              <strong>{item.label}</strong>
              <span>{saved ? "✓ In your map" : nearNote ? "≈ Near your notes" : root ? item.detail || "Wikipedia" : item.via}</span>
              {picking ? (picking.includes(id) ? <em className="is-step" aria-label={`Step ${picking.indexOf(id) + 1}`}>{picking.indexOf(id) + 1}</em> : null) : childrenOf(id).length && (selectedId !== id || arrangement === "brain") ? <em aria-hidden="true">{childrenOf(id).length}</em> : null}
            </button>;
          })}
        </div>
        {selected && selectedBox ? nodeMenu(selected, toScreen(selectedBox)) : null}
        {hold && !walking && arrangement !== "brain" && arrangement !== "canvas"
          ? <button type="button" className="topic-explorer-tidy" title="Topics are where the walk put them. Lay them out again in this arrangement." onClick={tidy}>Tidy</button> : null}
        <div className="topic-explorer-zoom" role="group" aria-label="Zoom">
          <button type="button" onClick={() => zoomBy(1.25)} aria-label="Zoom in" title="Zoom in">+</button>
          <button type="button" onClick={() => zoomBy(0.8)} aria-label="Zoom out" title="Zoom out">−</button>
          <button type="button" onClick={fitAll} aria-label="Show everything" title="Show everything">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
          </button>
        </div>
      </>}
    </div>
    </div>
    </div>
    {sidebarList}
  </section>;
}

/** One line beside a clicked node: its name and a row of icons, each with its own tooltip. */
function NodeMenu({ box, canvas, label, detail, url, article, savedAs, branchCount, wikipedia, aiAsked, canAsk, busy, walked, groupCount, nearNote, openLabel, shared, onShared, onHide, onExpand, onWalk, onRead, onSave, onOpen, onRemove, onClose }: {
  box: { x: number; y: number; width: number; height: number };
  canvas: { width: number; height: number };
  label: string; detail: string; url?: string; savedAs?: string; branchCount: number;
  /** The topic has a Wikipedia article, so its links can be read and a walk can start from it. AI-only topics have none. */
  article: boolean;
  wikipedia?: { nextOffset: number; hasMore: boolean }; aiAsked: number; canAsk: boolean; busy: boolean; openLabel: string;
  /** The topic already has branches, so a walk from it goes further. */
  walked: boolean;
  /** How many of the map's topic group names a walk's AI may be told. */
  groupCount: number;
  /** The person's note this topic sits near, when a walk found one. */
  nearNote?: NearNote;
  /** What others shared about this topic: how many branches this map lacks, and whether there are any at all. */
  shared?: "looking" | { count: number; any: boolean };
  /** Adds those branches, or offers to share some when nobody has. */
  onShared(): void;
  /** An admin's way to take a shared topic away from everyone. */
  onHide?: () => void;
  onExpand(source: ExplorerSource, focus?: string): void; onWalk(settings: WalkSettings, options: WalkOptions): void; onRead?: () => void; onSave(withBranches: boolean): void; onOpen(id: string): void; onRemove(): void; onClose(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  /** The AI subgraph's optional prompt: what the person wants this branch to cover. */
  const [prompting, setPrompting] = useState(false);
  const [focus, setFocus] = useState("");
  /** The walk form: how many steps and how many articles at most. */
  const [walking, setWalking] = useState(false);
  const [walkSize, setWalkSize] = useState<WalkSettings>(() => walkSettings(readJson(WALK_SETTINGS_KEY, isWalkSettings, {})));
  // AI picks are on for members until they turn them off; the choice is remembered on this device.
  const [walkAi, setWalkAi] = useState(() => readJson<WalkFormMemory>(WALK_SETTINGS_KEY, isWalkSettings, {}).ai !== false);
  const [walkFocus, setWalkFocus] = useState("");
  // The vault steers a walk, read only, until that is turned off; the choice is remembered on this device.
  const [walkUseMap, setWalkUseMap] = useState(() => readJson<WalkFormMemory>(WALK_SETTINGS_KEY, isWalkSettings, {}).useMap !== false);
  const walkEstimate = estimateWalk(walkSize);
  const aiWalk = walkAi && canAsk;
  const useMap = aiWalk && walkUseMap;
  const [measured, setMeasured] = useState({ width: MENU_WIDTH, height: 44 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (element && (element.offsetWidth !== measured.width || element.offsetHeight !== measured.height)) setMeasured({ width: element.offsetWidth, height: element.offsetHeight });
  });
  // The menu itself takes focus, so Escape closes it and Tab reaches the icons, without a tooltip showing before anything is pointed at.
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  const { width, height } = measured;
  const left = Math.min(Math.max(8, box.x + box.width / 2 - width / 2), canvas.width - width - 8);
  const below = box.y + box.height + 8;
  const top = below + height <= canvas.height - 8 || box.y - height - 8 < 8 ? Math.max(8, Math.min(below, canvas.height - height - 8)) : box.y - height - 8;
  const wikipediaDone = Boolean(wikipedia && !wikipedia.hasMore);
  const branches = `${branchCount} ${branchCount === 1 ? "branch" : "branches"}`;
  /** An icon button; a choice that can't be used now still shows its tooltip saying why. */
  /** On a phone the icons are a list, where each shows `name` (or its tooltip) and a line under it. A phone has no hover, so a tooltip never shows there. */
  const words = (name: string, hint?: string) => <span className="topic-explorer-menu-word" aria-hidden="true">{name}{hint ? <small>{hint}</small> : null}</span>;
  const icon = (tip: string, path: ReactElement, onClick: () => void, options: { off?: boolean; className?: string; expanded?: boolean; name?: string; hint?: string } = {}) =>
    <button type="button" role="menuitem" className={`topic-explorer-menu-icon${options.className ? ` ${options.className}` : ""}`} data-tip={tip} aria-label={tip}
      aria-disabled={options.off || undefined} aria-expanded={options.expanded} onClick={() => { if (!options.off) onClick(); }}>
      <svg aria-hidden="true" viewBox="0 0 24 24">{path}</svg>{words(options.name ?? tip, options.hint)}
    </button>;
  return <div ref={ref} tabIndex={-1} className="topic-explorer-menu is-bar" role="menu" aria-label={`${label} options`} style={{ left, top, maxWidth: canvas.width - 16 }}
    onKeyDown={(event) => {
      if (event.key === "Escape") { event.stopPropagation(); onClose(); return; }
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>(".topic-explorer-menu-row button") ?? [])];
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      if (at < 0) return;
      event.preventDefault();
      items[(at + (event.key === "ArrowRight" ? 1 : items.length - 1)) % items.length]?.focus();
    }}>
    <div className="topic-explorer-menu-row">
      <strong title={detail ? `${label}: ${detail}` : label}>{label}</strong>
      {/* Without AI, the article's own links are the way to branch out. With AI, sub-topics replace them, so AI comes first. */}
      {!canAsk ? icon(!article ? "This topic has no Wikipedia article" : wikipediaDone ? "Every Wikipedia link is shown" : wikipedia ? "More topics from Wikipedia" : "Add linked topics from Wikipedia",
        <path d="M3 5l4.5 14L12 8l4.5 11L21 5" />, () => onExpand("wikipedia"), { off: busy || wikipediaDone || !article,
          ...(wikipediaDone || !article ? {} : { name: wikipedia ? "More linked topics" : "Add linked topics", hint: "From this article on Wikipedia" }) }) : null}
      {icon(!canAsk ? "AI sub-topics need a membership with AI turned on" : aiAsked ? `More sub-topics of ${label} from AI (uses AI credit)` : `Sub-topics: how ${label} is organized, from AI, with Wikipedia articles where they exist (uses AI credit)`,
        <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3ZM18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z" />,
        () => { setPrompting(!prompting); setWalking(false); }, { off: busy || !canAsk, className: "is-ai", expanded: canAsk ? prompting : undefined,
          name: !canAsk ? "Sub-topics from AI" : aiAsked ? "More sub-topics" : "Sub-topics", hint: canAsk ? "How it's organized · uses AI credit" : "Needs a membership with AI turned on" })}
      {icon(!article ? "A walk follows Wikipedia links, and this topic has no article" : walked ? "Walk further from here: follow Wikipedia links for a few steps" : "Walk from here: follow Wikipedia links for a few steps",
        WALK_ICON, () => { setWalking(!walking); setPrompting(false); }, { off: busy || !article, expanded: walking,
          name: walked ? "Walk further from here" : "Walk from here", hint: "Follows Wikipedia links for a few steps" })}
      {shared ? icon(shared === "looking" ? "Looking for branches others shared…" : shared.count ? `Add ${shared.count} ${shared.count === 1 ? "branch" : "branches"} others shared`
        : shared.any ? "Every branch others shared is on this map" : article ? "No shared branches yet. Share some with everyone…" : "No shared branches yet",
        <path d="M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3.5 19a5.5 5.5 0 0 1 11 0M16 5.3a3 3 0 0 1 0 5.4M17.5 14a5.5 5.5 0 0 1 3 5" />, onShared,
        { off: busy || shared === "looking" || (!shared.count && (shared.any || !article)), className: shared !== "looking" && shared.count ? "has-shared" : undefined,
          name: shared !== "looking" && !shared.count && !shared.any ? "Share branches" : "Branches others shared",
          hint: shared === "looking" ? "Looking…" : shared.count ? `${shared.count} to add` : shared.any ? "All on this map" : article ? "None yet. Share some with everyone" : "None yet" }) : null}
      <span className="topic-explorer-menu-gap" aria-hidden="true" />
      {savedAs ? icon(openLabel, <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />, () => onOpen(savedAs))
        : icon("Save to my map", <path d="M6 4h12v16l-6-4-6 4V4ZM12 8v5M9.5 10.5h5" />, () => onSave(false), { hint: "Adds a note to your vault" })}
      {branchCount ? icon(`Save with its ${branches}`, <path d="M5 5h6v6H5zM13 13h6v6h-6zM8 11v5h5" />, () => onSave(true)) : null}
      {onRead ? icon("Read on Wikipedia", <path d="M4 5.5C6.5 4.5 9.5 4.5 12 6c2.5-1.5 5.5-1.5 8-.5V19c-2.5-1-5.5-1-8 .5-2.5-1.5-5.5-1.5-8-.5V5.5ZM12 6v13.5" />, onRead)
        : url ? <a role="menuitem" className="topic-explorer-menu-icon" href={url} target="_blank" rel="noreferrer noopener" data-tip="Read on Wikipedia" aria-label="Read on Wikipedia">
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 5.5C6.5 4.5 9.5 4.5 12 6c2.5-1.5 5.5-1.5 8-.5V19c-2.5-1-5.5-1-8 .5-2.5-1.5-5.5-1.5-8-.5V5.5ZM12 6v13.5" /></svg>{words("Read on Wikipedia")}</a> : null}
      {onHide ? icon("Hide this topic for everyone (admin)", <path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6ZM4 4l16 16" />, onHide, { className: "is-quiet" }) : null}
      {icon(branchCount ? `Remove with its ${branches}` : "Remove from this map", <path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" />, onRemove, { className: "is-quiet" })}
      <button type="button" className="topic-explorer-menu-icon topic-explorer-menu-close" data-tip="Close (Esc)" aria-label="Close" onClick={onClose}>×</button>
    </div>
    {nearNote && !savedAs ? <button type="button" className="topic-explorer-menu-near" title={openLabel} onClick={() => onOpen(nearNote.id)}>
      <span aria-hidden="true">≈</span> Near your note <strong>{nearNote.title || "Untitled"}</strong>
    </button> : null}
    {prompting && canAsk ? <form className="topic-explorer-menu-prompt" onSubmit={(event) => {
      event.preventDefault(); onExpand("ai", focus); setPrompting(false); setFocus("");
      // The prompt goes away, so focus stays in the menu and Escape still closes it.
      window.setTimeout(() => ref.current?.focus({ preventScroll: true }), 0);
    }}>
      <textarea autoFocus rows={2} value={focus} maxLength={200} aria-label="What the AI sub-topics should focus on"
        placeholder={`Optional: what about ${label} should it cover?`} onChange={(event) => setFocus(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); }
          if (event.key === "Escape") { event.stopPropagation(); setPrompting(false); }
        }} />
      <div><small>Uses the path that led here and its branches as context.</small><button type="submit" disabled={busy}>Generate</button></div>
    </form> : null}
    {walking ? <form className="topic-explorer-menu-prompt topic-explorer-menu-walk" onSubmit={(event) => {
      event.preventDefault(); onWalk(walkSize, { ai: aiWalk, focus: aiWalk ? walkFocus : "", useMap }); setWalking(false);
      window.setTimeout(() => ref.current?.focus({ preventScroll: true }), 0);
    }} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setWalking(false); } }}>
      <div className="topic-explorer-menu-walk-size">
        <label>Steps
          <select autoFocus value={walkSize.steps} onChange={(event) => setWalkSize(walkSettings({ ...walkSize, steps: Number(event.target.value) }))}>
            {Array.from({ length: WALK_LIMITS.maxSteps - WALK_LIMITS.minSteps + 1 }, (_, index) => WALK_LIMITS.minSteps + index).map((steps) => <option key={steps} value={steps}>{steps}</option>)}
          </select>
        </label>
        <label>Articles, at most
          <select value={walkSize.maxArticles} onChange={(event) => setWalkSize(walkSettings({ ...walkSize, maxArticles: Number(event.target.value) }))}>
            {[...new Set([...WALK_ARTICLE_CHOICES, walkSize.maxArticles])].sort((a, b) => a - b).map((count) => <option key={count} value={count}>{count}</option>)}
          </select>
        </label>
      </div>
      <label className="topic-explorer-menu-walk-check" title={canAsk ? undefined : "AI link picks need a membership with AI turned on. The walk itself is free."}>
        <input type="checkbox" checked={aiWalk} disabled={!canAsk} onChange={(event) => setWalkAi(event.target.checked)} />
        <span>Let AI pick the links{canAsk ? "" : " (needs a membership with AI)"}</span>
      </label>
      {aiWalk ? <input type="text" className="topic-explorer-menu-walk-focus" value={walkFocus} maxLength={200} aria-label="What the walk should lean toward"
        placeholder="Optional: lean toward…" onChange={(event) => setWalkFocus(event.target.value)} /> : null}
      {aiWalk ? <label className="topic-explorer-menu-walk-check"
        title="Read only. AI is told the names of your map's topic groups, never what your notes say, and none that holds a note hidden from AI. Articles close to a note get a mark. Nothing is written to your vault.">
        <input type="checkbox" checked={walkUseMap} onChange={(event) => setWalkUseMap(event.target.checked)} />
        <span>Use my map to steer{groupCount ? ` (${groupCount} topic group ${groupCount === 1 ? "name" : "names"}, no note text)` : " (marks articles near my notes)"}</span>
      </label> : null}
      <div><small>Reads about {walkEstimate.reads} {walkEstimate.reads === 1 ? "article" : "articles"} on Wikipedia{aiWalk
        ? `. AI chooses which of each article's links to follow: ${formatWalkEstimate(estimateWalkPickCost(walkSize, useMap ? groupCount : 0))} of AI credit, as an estimate.`
        : " and follows the best links of each. Free."} Topics appear as they are found, the ones already placed stay where they are, and nothing is added to your vault.</small>
        <button type="submit" disabled={busy}>Walk</button></div>
    </form> : null}
  </div>;
}

/** The account's saved walks: open one on this map, or delete it. */
function WalksMenu({ account, changed, onOpen, onDeleted }: { account: PublicMapAccount; changed: number; onOpen(walk: SavedWalkMeta): void; onDeleted(id: string): void }) {
  const [open, setOpen] = useState(false);
  const [walks, setWalks] = useState<SavedWalkMeta[] | null>(null);
  const [limit, setLimit] = useState(50);
  const [error, setError] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setError("");
    listSavedWalks(account.userId, controller.signal)
      .then((found) => { if (!controller.signal.aborted) { setWalks(found.walks); setLimit(found.limit); } })
      .catch((reason) => {
        if (controller.signal.aborted) return;
        if (reason instanceof ApiError && reason.statusCode === 401) account.onAuthExpired?.();
        setError(errorMessage(reason, "Your walks could not be loaded."));
      });
    return () => controller.abort();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, changed, account.userId]);
  async function remove(walk: SavedWalkMeta) {
    if (!await askConfirm({ title: `Delete the walk “${walk.title}”?`, message: "It is removed from your walks on every device. Topics on this map and the notes in your vault stay as they are.", confirmLabel: "Delete walk", danger: true })) return;
    try {
      await deleteSavedWalk(account.userId, walk.id);
      setWalks((current) => current?.filter((item) => item.id !== walk.id) ?? null);
      onDeleted(walk.id);
    } catch (reason) { setError(errorMessage(reason, "That walk could not be deleted.")); }
  }
  return <div className="topic-explorer-documents topic-explorer-walks" ref={ref} onKeyDown={(event) => { if (event.key === "Escape" && open) { event.stopPropagation(); setOpen(false); } }}>
    <button type="button" aria-expanded={open} aria-haspopup="dialog" title="Walks you made, saved on your account" onClick={() => setOpen(!open)}>
      <svg aria-hidden="true" viewBox="0 0 24 24">{WALK_ICON}</svg><span>Saved walks</span>
    </button>
    {open ? <div className="topic-explorer-documents-list" role="dialog" aria-label="Your walks">
      {error ? <p role="alert">{error}</p> : null}
      {walks === null && !error ? <p>Loading your walks…</p> : null}
      {walks && !walks.length ? <p>Walks you make are saved here, on your account, so they open on every device. They are never part of your vault.</p> : null}
      {walks?.length ? <ul className="topic-explorer-walks-list">
        {walks.map((walk) => <li key={walk.id}>
          <button type="button" title="Put this walk on the map. Topics already here stay where they are." onClick={() => { onOpen(walk); setOpen(false); }}>
            <strong>{walk.title}</strong><small>{savedWalkLine(walk)}</small>
          </button>
          <button type="button" className="topic-explorer-walks-delete" aria-label={`Delete the walk ${walk.title}`} title="Delete this walk" onClick={() => void remove(walk)}>
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" /></svg>
          </button>
        </li>)}
      </ul> : null}
      {walks && walks.length >= limit ? <p>You have {walks.length} saved walks, the most an account keeps. Delete one to save another.</p> : null}
    </div> : null}
  </div>;
}

const aiSearchCache = new Map<string, PublicTopic[]>();
const AI_SEARCH_DELAY = 900;

/**
 * The topic search: AI's best matches first (for members), Wikipedia's
 * articles underneath, and starting suggestions before anything is typed.
 */
function TopicSearch({ compact = false, autoFocus = false, showSuggestions = false, mapTitles, account, onPick, onPickTitle, onPickRepo }: {
  compact?: boolean; autoFocus?: boolean; showSuggestions?: boolean; mapTitles: string[]; account?: PublicMapAccount;
  onPick(topic: PublicTopic): void; onPickTitle(title: string): void;
  /** A pasted GitHub repository address opens the code explorer. */
  onPickRepo?(url: string): void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PublicTopic[]>([]);
  const [open, setOpen] = useState(false);
  /**
   * On a phone the bar's search is one button, and tapping it opens the search over the whole map, so there is
   * room to see what is typed (Jon 12-28). Wider screens keep the field in the bar and never use this.
   */
  const [expanded, setExpanded] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // In the same tap that opened it, so a phone brings up its keyboard.
  useLayoutEffect(() => { if (expanded) inputRef.current?.focus(); }, [expanded]);
  const [error, setError] = useState("");
  const [searching, setSearching] = useState(false);
  const [ai, setAi] = useState<{ query: string; topics: PublicTopic[]; asking: boolean; error: string }>({ query: "", topics: [], asking: false, error: "" });
  const formRef = useRef<HTMLFormElement>(null);
  const canAsk = Boolean(account?.canAsk);
  const accountRef = useRef(account);
  accountRef.current = account;

  useEffect(() => {
    const search = query.trim();
    if (search.length < 2) { setResults([]); setError(""); setSearching(false); return; }
    const controller = new AbortController();
    setSearching(true);
    const timer = window.setTimeout(() => {
      searchWikipediaTopics(search, controller.signal)
        .then((found) => { if (!controller.signal.aborted) { setResults(found.slice(0, 8)); setError(found.length ? "" : `No Wikipedia article matches “${search}”.`); } })
        .catch((reason) => { if (!controller.signal.aborted) setError(errorMessage(reason, "Wikipedia could not be searched.")); })
        .finally(() => { if (!controller.signal.aborted) setSearching(false); });
    }, 250);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [query]);

  // AI is asked once typing pauses, and each search is remembered so it is not paid for twice.
  useEffect(() => {
    const search = query.trim();
    const key = search.toLowerCase().replace(/\s+/g, " ");
    const account = accountRef.current;
    // A pasted repository address opens the code explorer, so it is never sent to AI as a topic.
    if (!canAsk || !account || search.length < 3 || (onPickRepo && githubRepoFromText(search))) { setAi({ query: "", topics: [], asking: false, error: "" }); return; }
    const cached = aiSearchCache.get(key);
    if (cached) { setAi({ query: search, topics: cached, asking: false, error: "" }); return; }
    const controller = new AbortController();
    setAi({ query: search, topics: [], asking: true, error: "" });
    const timer = window.setTimeout(() => {
      askAboutNote({ userId: account.userId, topic: { label: search.slice(0, 200), description: "" }, noteContent: "", question: aiSearchQuestion(search), options: account.aiOptions, signal: controller.signal })
        .then((answer) => {
          if (controller.signal.aborted) return;
          const exploredAt = new Date().toISOString();
          const topics = answer.related.map((topic) => publicTopicFromAnswer(topic, exploredAt));
          aiSearchCache.set(key, topics);
          while (aiSearchCache.size > 40) aiSearchCache.delete(aiSearchCache.keys().next().value!);
          setAi({ query: search, topics, asking: false, error: topics.length ? "" : "AI found no matching topics." });
        })
        .catch((reason) => {
          if (controller.signal.aborted) return;
          if (reason instanceof ApiError && reason.statusCode === 401) account.onAuthExpired?.();
          setAi({ query: search, topics: [], asking: false, error: errorMessage(reason, "AI could not be asked.") });
        })
        .finally(() => { if (!controller.signal.aborted) account.onBillingRefresh?.(); });
    }, AI_SEARCH_DELAY);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [query, canAsk]);

  useEffect(() => {
    if (!open || !compact || expanded) return;
    const onDown = (event: PointerEvent) => { if (!formRef.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, compact, expanded]);

  function pick(topic: PublicTopic) { onPick(topic); setQuery(""); setResults([]); setOpen(false); setExpanded(false); }
  function pickTitle(title: string) { onPickTitle(title); setQuery(""); setResults([]); setOpen(false); setExpanded(false); }
  function cancel() { setQuery(""); setResults([]); setOpen(false); setExpanded(false); }
  function submit(event: FormEvent) {
    event.preventDefault();
    const repo = githubRepoFromText(query);
    if (repo && onPickRepo) { onPickRepo(repo); setQuery(""); setOpen(false); setExpanded(false); return; }
    const first = (ai.query === query.trim() ? ai.topics[0] : undefined) ?? results[0];
    if (first) pick(first);
    else if (query.trim().length >= 2) pickTitle(query.trim());
  }

  const listed = !compact || open;
  const suggestions = <div className="topic-explorer-suggestions">
    <h3>Suggested topics</h3>
    <div>{SUGGESTED_TOPICS.map((title) => <button type="button" key={title} onClick={() => pickTitle(title)}>{title}</button>)}</div>
    {mapTitles.length ? <><h3>From your map</h3><div>{mapTitles.map((title) => <button type="button" key={title} onClick={() => pickTitle(title)}>{title}</button>)}</div></> : null}
  </div>;
  const showAi = canAsk && query.trim().length >= 3;
  // An article AI already suggested is shown once, in AI's list.
  const aiTopics = new Set(ai.topics.flatMap((topic) => [topic.id, topic.label.toLowerCase()]));
  const wikipedia = showAi ? results.filter((topic) => !aiTopics.has(topic.id) && !aiTopics.has(topic.label.toLowerCase())) : results;

  const searchLabel = canAsk ? "Ask AI or search Wikipedia for a topic to explore" : "Search Wikipedia for a topic to explore";
  return <>
    {compact ? <button type="button" className="topic-explorer-search-open" aria-label={searchLabel} title={searchLabel} aria-expanded={expanded}
      onClick={() => { setExpanded(true); setOpen(true); }}>
      <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></svg>
    </button> : null}
    <form ref={formRef} className={`topic-explorer-search${compact ? " is-compact can-expand" : ""}${expanded ? " is-expanded" : ""}`} role="search" onSubmit={submit}
    onKeyDown={(event) => {
      if (event.key !== "Escape" || !(open || expanded)) return;
      event.stopPropagation();
      if (expanded) cancel(); else setOpen(false);
    }}>
    <div className="topic-explorer-search-field">
    <label>
      <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></svg>
      <input ref={inputRef} type="search" value={query} autoFocus={autoFocus} placeholder={compact ? "Explore another topic…" : canAsk ? "Ask AI or search Wikipedia for any topic…" : "Search Wikipedia for any topic…"}
        aria-label={searchLabel}
        onFocus={() => setOpen(true)} onChange={(event) => { setQuery(event.target.value); setOpen(true); }} />
    </label>
    {compact ? <button type="button" className="topic-explorer-search-cancel" onClick={cancel}>Cancel</button> : null}
    </div>
    {listed && (query.trim().length >= 2 || (compact && open)) ? <div className="topic-explorer-results">
      {query.trim().length >= 2 ? <>
        {onPickRepo && githubRepoFromText(query) ? <button type="button" onClick={() => { onPickRepo(githubRepoFromText(query)!); setQuery(""); setOpen(false); setExpanded(false); }}>
          <strong>Map this GitHub repository</strong><span>{githubRepoFromText(query)!.replace(/^https:\/\//u, "")}</span>
        </button> : null}
        {showAi ? <section className="topic-explorer-results-group is-ai" aria-label="AI suggestions">
          <h3>AI</h3>
          {ai.topics.map((topic) => <button type="button" key={topic.id} onClick={() => pick(topic)}><strong>{topic.label}</strong>{topic.description ? <span>{topic.description}</span> : null}</button>)}
          {ai.asking ? <p><span className="map-explore-spinner" aria-hidden="true" />Asking AI…</p> : null}
          {ai.error && !ai.asking ? <p role="alert">{ai.error}</p> : null}
        </section> : null}
        <section className="topic-explorer-results-group" aria-label="Wikipedia articles">
          {showAi ? <h3>Wikipedia</h3> : null}
          {wikipedia.map((topic) => <button type="button" key={topic.id} onClick={() => pick(topic)}><strong>{topic.label}</strong>{topic.description ? <span>{topic.description}</span> : null}</button>)}
          {searching && !results.length ? <p>Searching Wikipedia…</p> : null}
          {error && !searching ? <p role="alert">{error}</p> : null}
        </section>
      </> : suggestions}
    </div> : null}
    {showSuggestions && query.trim().length < 2 ? suggestions : null}
  </form>
  </>;
}
