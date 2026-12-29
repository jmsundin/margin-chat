import { useFeature } from "../lib/features";
import DismissibleDetails from "./DismissibleDetails";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import ConversationGraphView, { type ConversationGraphViewProps } from "./ConversationGraphView";
import { requestUrlMap, type UrlMapAIOptions } from "../lib/urlMap";
import type { PublicExpansion, PublicTopic } from "../lib/publicKnowledge";
import type { PublicMapAccount } from "./PublicTopicInsights";
import { MapTopicSourcesPanel } from "./TopicSources";
import { fallbackQuestion } from "./MapSearchFallbacks";
import { askAboutNote, type PrivateAnswer } from "../lib/publicMapApi";
import { expandWikipediaTopic } from "../lib/wikipedia";
import { ApiError } from "../lib/apiError";
import {
  addExplored, answerItems, expansionItems, forgetExplored, isFullWebAddress, pageItemId, pageItems, parentKey, publicTopicFromAnswer,
  setExpansion, setOnMap, settleExplored, topicItem, webAddress,
  type ExploredBatch, type ExploredItem, type ExploredParent, type MapExploration,
} from "../lib/mapExploration";
import { useMapExploration } from "../lib/useMapExploration";
import { MapExploredHistory, MapPreviewDetails, MapPreviewLayer, MapSearchLookFurther, looksLikeQuestion } from "./MapPreviews";
import { getStandaloneNote } from "../lib/standaloneNotes";
import TopicExplorer from "./TopicExplorer";
import { createPortal } from "react-dom";
import { StoredExploreSidebar } from "./ExploreSidebar";
import type { SavedWalkMeta } from "../lib/exploreWalksApi";
import { sameNames, topicGroupNames, type MapTopicGroup } from "../lib/walkSteering";
import { type TopicVia } from "./ExploreTopicSearch";
import MapSearchButton from "./MapSearchButton";
import type { Conversation } from "../types";
import { MapCourseEmpty, MapRoadmapCourse } from "./MapRoadmapCourse";
import { draftingLabel, MapPathBar, MapPathLayer, MapPathStepStrip, MapPathPickBanner, MapPathPicker, MapPathsMenu, MapRoadmapFlags, type MapPathActions } from "./MapPaths";
import { getRoadmap } from "../lib/roadmap";
import { isPageStep, isStandInDocument, pageStepId, readPageStepId, readStageDocumentId } from "../lib/roadmapPage";
import { buildMapPath, isPathDocument, withDraftPreview, listMapPaths, readActivePath, readPathLayout, rememberActivePath, rememberPathLayout } from "../lib/mapPaths";
import type { MapSpotlight } from "../lib/mapSpotlight";
import { PUBLIC_LAYOUTS, readExploreLayout, readPublicLayout, writeExploreLayout, writePublicLayout, type ExploreLayout } from "../lib/exploreLibrary";
import { getCurrentDocumentText } from "../lib/documentSources";
import { bestResultPerDocument, searchGraphSources } from "../lib/graphExploration";
import AroundRings from "./AroundRings";
import ExploreReaderResize from "./ExploreReaderResize";
import { readExploreSource, writeExploreSource, type BrowseNode, type ExploreSource } from "../lib/exploreSources";
import ExploreSourceMenu from "./ExploreSourceMenu";
import ExploreLayoutMenu from "./ExploreLayoutMenu";
import ExplorePublic from "./ExplorePublic";
import { readPublicMapMode, rememberPublicMapMode } from "../lib/publicRoadmapsApi";
import PublicGraph, { MapSpaceSwitch, readMapSpace, writeMapSpace, type MapSpace, type PublicGraphOpenRequest } from "./PublicGraph";
import { publicGraphNoteContent } from "../lib/publicGraphApi";
import { usePublicGraphTrail } from "../lib/usePublicGraphTrail";
import WikipediaPane from "./WikipediaPane";
import TopicDetailsPane, { topicDetailsQuestion } from "./TopicDetailsPane";
import { isPassageNote, type PassageNote } from "../lib/wikipediaReader";
import { explorerStorageKey, addRoot, aiSubtopicQuestion } from "../lib/topicExplorer";
import { emptyExploration, topicItemId } from "../lib/mapExploration";
import { resolveWikipediaTitles, wikipediaArticleUrl } from "../lib/wikipedia";
import "./KnowledgeGraphWorkspace.css";

interface Props extends ConversationGraphViewProps {
  /** The Public space came on screen: on an upright phone the document sheet makes room for the graph. */
  onShowPublicSpace?: () => void;
  /** Open this topic in the Public graph, such as one picked in Settings → History. */
  publicTopicRequest?: { id: string; requestId: number } | null;
  /** Opens Settings → Features; offered at the end of the map's ⋯ menu. */
  onMoreFeatures?: () => void;
  onToggleSidebar?: () => void;
  sidebarOpen?: boolean;
  urlMapAIOptions?: UrlMapAIOptions;
  onSavePublicTopic: (topic: PublicTopic) => void;
  publicMapAccount?: PublicMapAccount;
  onCreateMapNote: (args: { linkedTo?: string; url?: string; position?: { x: number; y: number } }) => void;
  onSetMapConnection: (sourceId: string, targetId: string, connected: boolean) => void;
  onRemoveMapNote: (id: string) => void;
  onUndoMapEdit: () => void;
  /** Put the map's last-edit notice away (its Undo goes with it). */
  onDismissMapEdit?: () => void;
  mapEditMessage?: string;
  canUndoMapEdit?: boolean;
  onAddChildNote?: (conversationId: string) => void;
  onExpandTopicWithAI?: (conversationId: string) => void;
  onCancelTopicExpansion?: () => void;
  expandingTopicId?: string | null;
  topicExpansionProgress?: string;
  topicExpansionError?: { conversationId: string; message: string } | null;
  onDismissTopicExpansionError?: () => void;
  /** Adds a page of Wikipedia connections to a note; returns how many were new. */
  onAddTopicConnections?: (conversationId: string, expansion: PublicExpansion) => number;
  /** Saves a private AI answer as a note under the given note, or on its own when there is none. */
  onSavePrivateAnswer?: (conversationId: string | null, answer: PrivateAnswer) => void;
  /** Turns previews into notes; returns the note each one became. */
  onKeepExplored?: (exploration: MapExploration, ids: string[], detached?: string[]) => Record<string, string>;
  /** Makes a document with this text, under `parentId` when given; returns its id. Used by Explore. */
  onCreateExploreDocument?: (args: { title: string; content: string; parentId?: string }) => string | null;
  /** The ✦ AI button beside "Explore any topic…": opens Ask AI with what was typed. */
  onOpenAskAI?: (query: string) => void;
  /** Opens the app's full search (the sidebar's), from the Map's magnifier. */
  onOpenSearch?: () => void;
  /** A public topic picked in the full search: the Public space opens on it. */
  topicRequest?: { topic: { id: string; label: string }; via: TopicVia; requestId: number } | null;
  /** Paths (roadmaps drawn on the map): making, changing and drafting them. */
  paths?: MapPathActions;
  /** On a phone with the document docked below, the bar between them: the roadmap step's controls go there. */
  phoneStepSlot?: HTMLElement | null;
  /** Turn this roadmap on (a new requestId asks again). */
  /** Turns a roadmap on; `learn` opens it as a course instead of on the map. */
  pathRequest?: { id: string; requestId: number; learn?: boolean } | null;
  /** Every roadmap as tiles: Tile view's Roadmaps tab. */
  onShowAllRoadmaps?: () => void;
  /** Document, Tile and Map, shown beside the sidebar's button while the sidebar is closed. */
  viewToggle?: ReactNode;
}

const errorMessage = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;
const hostname = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };
const editable = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || Boolean(target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])")));

export default function KnowledgeGraphWorkspace({ isVisible = true, onToggleSidebar, sidebarOpen, urlMapAIOptions, onSavePublicTopic, publicMapAccount, onCreateMapNote, onSetMapConnection, onRemoveMapNote, onUndoMapEdit, onDismissMapEdit, mapEditMessage, canUndoMapEdit, onAddChildNote, onExpandTopicWithAI, onCancelTopicExpansion, expandingTopicId, topicExpansionProgress, topicExpansionError, onDismissTopicExpansionError, onAddTopicConnections, onSavePrivateAnswer, onKeepExplored, onCreateExploreDocument, onOpenAskAI, onOpenSearch, topicRequest, paths: pathActions, phoneStepSlot = null, pathRequest, onMoreFeatures, onShowAllRoadmaps, viewToggle, onShowPublicSpace, publicTopicRequest, ...personalProps }: Props) {
  const mapTools = useFeature("mapTools");
  const [sourcesFor, setSourcesFor] = useState<string | "add" | null>(null);
  const [addedTopicId, setAddedTopicId] = useState<string | null>(null);
  const [personalFocus, setPersonalFocus] = useState<Props["focusRequest"]>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [sourceFormOpen, setSourceFormOpen] = useState(false);
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceError, setSourceError] = useState("");
  const [exploration, updateExploration] = useMapExploration(personalProps.workspaceKey ?? "workspace", publicMapAccount?.userId);
  const [selectedPreview, setSelectedPreview] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  /** Explore mode: a scratch map of any topic in place of the person's own map. */
  const [exploring, setExploring] = useState(false);
  /** The Wikipedia article the topic graph starts from, when Canvas was picked on a public source. */
  const [exploringFrom, setExploringFrom] = useState<string | undefined>(undefined);
  /** A topic or a saved walk picked in the sidebar's Explore tab while Explore was closed: Explore opens on it. */
  const [exploreShow, setExploreShow] = useState<{ topicId?: string; walk?: SavedWalkMeta; request: number } | null>(null);
  const exploreShowCount = useRef(0);
  // Once Explore closes the pick is spent, so opening Explore again another way starts where it was left.
  useEffect(() => { if (!exploring) setExploreShow(null); }, [exploring]);
  /** A topic picked from "Explore any topic…" in a layout without its own search: walked over the map until closed. */
  const [topicWalk, setTopicWalk] = useState<{ topic: PublicTopic; via: TopicVia; requestId: number } | null>(null);
  const [busy, setBusy] = useState<{ label: string; progress: string; controller: AbortController } | null>(null);
  const [exploreMessage, setExploreMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [revealRequest, setRevealRequest] = useState<{ ids: string[]; requestId: number } | null>(null);
  const [searchRequest, setSearchRequest] = useState<{ query: string; requestId: number } | null>(null);
  const counter = useRef(0);
  // The Public space: one shared graph of public topics, kept apart from your own map.
  const [publicSpace, setPublicSpace] = useState(readMapSpace);
  const [publicRequest, setPublicRequest] = useState<PublicGraphOpenRequest | null>(null);
  // Your history in it (Settings → History): kept with your account, or on this device on /try and in local mode.
  const { trail: publicTrail, accountId: publicAccountId } = usePublicGraphTrail(publicMapAccount?.userId);
  useEffect(() => {
    if (!publicTopicRequest) return;
    openPublic({ id: publicTopicRequest.id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicTopicRequest]);
  useEffect(() => {
    if (topicRequest) openPublicTopic(topicRequest.topic, topicRequest.via);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topicRequest]);
  const showPublicRef = useRef(onShowPublicSpace);
  showPublicRef.current = onShowPublicSpace;
  useEffect(() => { if (isVisible && publicSpace) showPublicRef.current?.(); }, [isVisible, publicSpace]);
  function chooseSpace(space: MapSpace) {
    // Explore is a tab between My notes and Public: a scratch map shown in place of whichever of the two was open.
    // It is not remembered as the map's space, so the map opens on My notes or Public as before.
    if (space === "explore") { openExplore(); return; }
    setExploring(false); setExploringFrom(undefined);
    setPublicSpace(space === "public"); writeMapSpace(space);
    if (space === "public") { setTopicWalk(null); setSidePane(null); }
  }
  function openPublic(wanted: { wikidataId?: string; id?: string; query?: string; expand?: "ai" }) {
    chooseSpace("public"); choosePublicLayout("canvas"); choosePublicMode("explore");
    setPublicRequest({ ...wanted, requestId: ++counter.current });
  }
  const openPublicTopic = (topic: { id: string; label: string }, via?: "wikipedia" | "ai") => {
    const expand = via === "ai" ? "ai" as const : undefined;
    if (/^Q[1-9]\d*$/u.test(topic.id)) openPublic({ wikidataId: topic.id, expand }); else openPublic({ query: topic.label, expand });
  };
  const busyRef = useRef<typeof busy>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const pendingKept = useRef<Record<string, string>>({});
  // Lookup notices float just under the map header, which wraps to several rows on narrow screens.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const header = panel?.querySelector<HTMLElement>(".graph-map-navigation");
    if (!panel || !header) return;
    const place = () => panel.style.setProperty("--map-header-bottom", `${Math.max(0, header.getBoundingClientRect().bottom - panel.getBoundingClientRect().top)}px`);
    place();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(place);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);
  const conversations = personalProps.conversations;
  const savedTopics = useMemo(() => {
    const index: Record<string, string> = {};
    for (const conversation of Object.values(conversations)) {
      const topic = conversation.publicTopic;
      if (topic) for (const id of [topic.id, ...topic.aliases]) index[id] ??= conversation.id;
    }
    return index;
  }, [conversations]);
  // Recent documents, offered as starting topics in Explore mode.
  const mapTitles = useMemo(() => Object.values(conversations)
    .filter((conversation) => !conversation.parentId && !conversation.hiddenFromAI && conversation.title.trim() && !/^(untitled|new chat)\b/i.test(conversation.title.trim()))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6).map((conversation) => conversation.title.trim().slice(0, 80)), [conversations]);
  // The map's topic groups as it last showed them, for Explore's walk to lean toward. Names only,
  // and never a group holding a document hidden from AI (lib/walkSteering).
  const [mapTopicGroups, setMapTopicGroups] = useState<MapTopicGroup[]>([]);
  const topicGroups = useMemo(() => topicGroupNames(mapTopicGroups, (id) => conversations[id]?.hiddenFromAI === true), [mapTopicGroups, conversations]);
  const stableTopicGroups = useRef<string[]>([]);
  if (!sameNames(stableTopicGroups.current, topicGroups)) stableTopicGroups.current = topicGroups;
  /** Notes a mark on the explore map may point at: still in the vault and not hidden from AI. */
  const isOpenNote = useCallback((id: string) => Boolean(conversations[id]) && conversations[id].hiddenFromAI !== true, [conversations]);
  const documentList = useMemo(() => Object.values(conversations)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((conversation) => ({ id: conversation.id, title: conversation.title.trim() || "Untitled" })), [conversations]);
  const latest = useRef({ conversations, savedTopics, exploration });
  latest.current = { conversations, savedTopics, exploration };

  /** Explored items already in the workspace leave history; what hung off them hangs off the note. */
  const settle = useCallback((state: MapExploration) => {
    const { conversations: current, savedTopics: topics } = latest.current;
    return settleExplored(state, (item) => {
      const kept = pendingKept.current[item.id];
      if (kept && current[kept]) return kept;
      if (item.source.kind === "topic") return topics[item.source.topic.id] ?? null;
      if (item.source.kind === "page") { const id = `url-topic-${item.source.nodeId}`; return current[id] ? id : null; }
      return null;
    });
  }, []);
  useEffect(() => { updateExploration(settle); }, [conversations, savedTopics, settle, updateExploration]);

  // A topic added from Wikipedia opens its own sources, ready for its connections.
  useEffect(() => {
    const id = addedTopicId ? savedTopics[addedTopicId] : undefined;
    if (!id) return;
    setAddedTopicId(null);
    openSources(id);
    setPersonalFocus({ conversationId: id, requestId: -(++counter.current) });
  }, [addedTopicId, savedTopics]);

  useEffect(() => () => busyRef.current?.controller.abort(), []);

  // A link pasted or dropped on the map goes into the map search, which offers what to do with it.
  useEffect(() => {
    if (!isVisible) return;
    function onPaste(event: ClipboardEvent) {
      if (editable(event.target) || editable(document.activeElement)) return;
      const active = document.activeElement;
      if (active && active !== document.body && !sectionRef.current?.contains(active)) return;
      const url = webAddress(event.clipboardData?.getData("text/plain") ?? "");
      if (!url) return;
      event.preventDefault();
      setSearchRequest({ query: url, requestId: ++counter.current });
    }
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [isVisible]);

  function droppedLink(event: DragEvent) {
    if (!event.dataTransfer.types.includes("text/uri-list")) return null;
    return webAddress(event.dataTransfer.getData("text/uri-list").split("\n").find((line) => line && !line.startsWith("#")) ?? "");
  }

  function openSources(id: string | "add") { setSourcesFor(id); setSelectedPreview(null); setHistoryOpen(false); }
  function focusDocument(id: string) { setPersonalFocus({ conversationId: id, requestId: -(++counter.current) }); }

  // ---- Paths: a roadmap drawn over the map ----
  const pathsKey = personalProps.workspaceKey ?? "workspace";
  const [activePathId, setActivePathIdState] = useState<string | null>(() => readActivePath(pathsKey));
  /** Paths gone into from a step (Dive deeper), outermost first. */
  const [pathTrail, setPathTrail] = useState<string[]>([]);
  const [pathLayout, setPathLayoutState] = useState<"map" | "list">(readPathLayout);
  const [pathFrame, setPathFrame] = useState(1);
  const [mapSelection, setMapSelection] = useState<string | null>(null);
  const [picking, setPicking] = useState<string[] | null>(null);
  const [pathMessage, setPathMessage] = useState<string | null>(null);
  const hasPaths = Boolean(pathActions);
  const pathSummaries = useMemo(() => hasPaths ? listMapPaths(conversations) : [], [hasPaths, conversations]);
  const activePathNote = activePathId && isPathDocument(conversations[activePathId]) ? conversations[activePathId] : null;
  /** Where each roadmap starts on the map, so it can wear a flag there. */
  const roadmapStarts = useMemo(() => hasPaths ? pathSummaries.flatMap((summary) => {
    const note = conversations[summary.id];
    const first = note ? buildMapPath(note, conversations).steps[0] : undefined;
    return first ? [{ ...summary, docId: first.docId }] : [];
  }).slice(0, 12) : [], [hasPaths, pathSummaries, conversations]);
  const savedActivePath = useMemo(() => activePathNote && hasPaths ? buildMapPath(activePathNote, conversations) : null, [activePathNote, hasPaths, conversations]);
  // While AI drafts the roadmap, its lessons stream onto it as they are written; they are saved when the run ends.
  const streamingDraft = activePathId ? pathActions?.progress[activePathId]?.roadmapDraft : undefined;
  const activePathDrafting = Boolean(activePathId && pathActions?.writingIds[activePathId]);
  const activePath = savedActivePath;
  const coursePath = useMemo(() => savedActivePath && activePathDrafting ? withDraftPreview(savedActivePath, streamingDraft, conversations) : savedActivePath,
    [savedActivePath, activePathDrafting, streamingDraft, conversations]);
  /** The lesson whose step details were closed with ×; they come back when another lesson is picked. */
  const [stepHiddenFor, setStepHiddenFor] = useState<string | null>(null);
  useEffect(() => { setStepHiddenFor(null); }, [mapSelection]);
  // Turning a roadmap on shows the whole map, so every step is in view wherever it sits.
  const [scopeRequest, setScopeRequest] = useState<{ choice: "all"; requestId: number } | null>(null);
  function setActivePath(id: string | null, trail: string[] = []) {
    setActivePathIdState(id); setPathTrail(trail); setPathMessage(null); setPathFrame((frame) => frame + 1);
    if (id && id !== activePathId) setScopeRequest({ choice: "all", requestId: ++counter.current });
    // Turning a roadmap on opens it in Learn, as a course.
    if (id && id !== activePathId) { setPathLayout("list"); setLearnEmpty(false); }
    rememberActivePath(pathsKey, id);
  }
  function setPathLayout(layout: "map" | "list") { setPathLayoutState(layout); rememberPathLayout(layout); }
  // Learn shows a roadmap as a course ("list" is its stored name); Explore is the map itself.
  const [learnEmpty, setLearnEmpty] = useState(false);
  /** The roadmaps each note is a lesson in, newest roadmap first: the Roadmap layout shows the one of the note you're on. */
  const roadmapsOfDoc = useMemo(() => {
    const index = new Map<string, string[]>();
    for (const summary of pathSummaries) {
      const note = conversations[summary.id];
      if (!note) continue;
      for (const node of getRoadmap(note).nodes) {
        // A step kept in the roadmap's page goes by its own id on the map, not the page's.
        const key = isPageStep(node, note.id) ? pageStepId(note.id, node.id) : node.target.docId;
        const list = index.get(key) ?? [];
        if (!list.includes(summary.id)) { list.push(summary.id); index.set(key, list); }
      }
    }
    return index;
  }, [pathSummaries, conversations]);
  /** The roadmap a note belongs to: itself when it is one, else the roadmap it is a lesson in. */
  const roadmapOf = useCallback((docId: string | null | undefined) => {
    if (!docId) return null;
    if (isPathDocument(conversations[docId])) return docId;
    // A step or stage kept in a roadmap's page belongs to that roadmap.
    const inPage = isStandInDocument(conversations[docId]) ? readPageStepId(docId)?.roadmapId ?? readStageDocumentId(docId)?.roadmapId : undefined;
    if (inPage && isPathDocument(conversations[inPage])) return inPage;
    return roadmapsOfDoc.get(docId)?.[0] ?? null;
  }, [conversations, roadmapsOfDoc]);
  function chooseMapMode(next: "learn" | "explore") {
    if (next === "explore") { setLearnEmpty(false); setPathLayout("map"); return; }
    setPathLayout("list");
    // No roadmap menu: the roadmap is the one of the note you're on (thread "Unify Map controls and roadmap layout").
    const own = roadmapOf(personalProps.activeConversationId) ?? roadmapOf(mapSelection);
    if (own && own !== activePathId) { setPicking(null); setActivePath(own); return; }
    if (activePath) return;
    setLearnEmpty(true);
  }
  // Explore draws the same notes as Tiles, Clusters or the free Canvas; the choice follows the account.
  const [exploreLayout, setExploreLayoutState] = useState<ExploreLayout>(readExploreLayout);
  useEffect(() => {
    const changed = (event: StorageEvent) => { if (event.key === null || event.key === "margin-chat:explore-layout") setExploreLayoutState(readExploreLayout()); };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);
  // Public has the same Layout menu: Canvas is its shared graph, Tiles and Clusters walk Wikipedia or an AI topic.
  const [publicLayout, setPublicLayoutState] = useState<ExploreLayout>(readPublicLayout);
  useEffect(() => {
    const changed = (event: StorageEvent) => { if (event.key === null || event.key === "margin-chat:public-map-layout") setPublicLayoutState(readPublicLayout()); };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);
  function choosePublicLayout(layout: ExploreLayout) { setPublicLayoutState(layout); writePublicLayout(layout); }
  const [publicMode, setPublicMode] = useState<"learn" | "explore">(readPublicMapMode);
  function choosePublicMode(mode: "learn" | "explore") { setPublicMode(mode); rememberPublicMapMode(mode); }
  // Where Public's Tiles and Clusters start: Wikipedia, or a topic AI splits up. Follows the account too.
  // ("My notes" was a choice here before Wikipedia and AI moved under Public; it reads as Wikipedia now.)
  const [exploreSource, setExploreSourceState] = useState<ExploreSource>(readExploreSource);
  useEffect(() => {
    const changed = (event: StorageEvent) => { if (event.key === null || event.key === "margin-chat:explore-source") setExploreSourceState(readExploreSource()); };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);
  /** Walks Wikipedia or an AI topic: that is Public's Tiles or Clusters (its Canvas is the shared graph). */
  function chooseExploreSource(source: ExploreSource) {
    setExploreSourceState(source); writeExploreSource(source); setSidePane(null);
    if (source.kind === "notes") return;
    chooseSpace("public"); choosePublicMode("explore");
    if (publicLayout === "canvas") choosePublicLayout("tiles");
  }
  /** The article or topic Public's Tiles or Clusters is on, so its Canvas can open there. */
  const publicPlace = useRef<string | undefined>(undefined);
  function chooseExploreLayout(layout: ExploreLayout) { setExploreLayoutState(layout); writeExploreLayout(layout); }
  // Beside Tiles or Clusters: a Wikipedia article, Topic details, or a note you made from a topic.
  const [sidePane, setSidePane] = useState<{ kind: "wikipedia"; title: string } | { kind: "details"; node: BrowseNode } | { kind: "document"; id: string } | null>(null);
  const setReaderTitle = (title: string | null) => setSidePane(title ? { kind: "wikipedia", title } : null);
  const passagesKey = `${explorerStorageKey(personalProps.workspaceKey ?? "workspace")}:passages`;
  const [passageNotes, setPassageNotesState] = useState<PassageNote[]>(() => {
    try { const value = JSON.parse(window.localStorage.getItem(passagesKey) ?? "[]"); return Array.isArray(value) ? value.filter(isPassageNote) : []; }
    catch { return []; }
  });
  const setPassageNotes = (change: (notes: PassageNote[]) => PassageNote[]) => setPassageNotesState((current) => {
    const next = change(current);
    try { window.localStorage.setItem(passagesKey, JSON.stringify(next.slice(-300))); } catch { /* Passage notes stay for this visit. */ }
    return next;
  });
  // Notes in the vault by title, so a public topic you already have a note on says so.
  const notesByTitle = useMemo(() => {
    const index = new Map<string, string>();
    for (const conversation of Object.values(conversations)) {
      const title = conversation.title.trim().toLocaleLowerCase();
      if (title && !index.has(title)) index.set(title, conversation.id);
    }
    return index;
  }, [conversations]);
  const noteFor = useCallback((label: string, topic?: PublicTopic) => (topic ? savedTopics[topic.id] : undefined) ?? notesByTitle.get(label.trim().toLocaleLowerCase()) ?? null,
    [savedTopics, notesByTitle]);
  const askSubtopics = useMemo(() => publicMapAccount?.canAsk ? async (label: string, existing: string[], signal: AbortSignal) => {
    const answer = await askAboutNote({ userId: publicMapAccount.userId, topic: { label: label.slice(0, 200), description: "" }, noteContent: "",
      question: aiSubtopicQuestion(label, existing), options: publicMapAccount.aiOptions, signal });
    const exploredAt = new Date().toISOString();
    return answer.related.map((topic) => publicTopicFromAnswer(topic, exploredAt));
  } : undefined, [publicMapAccount]);
  async function keepPublic(node: BrowseNode): Promise<{ id: string } | { error: string }> {
    try {
      const topic = node.topic ?? (node.article ? (await resolveWikipediaTitles([node.article])).get(node.article) : undefined);
      if (!topic) return { error: "Wikipedia has no topic page for this, so it can't be kept as a note yet." };
      const createdAt = new Date().toISOString();
      const state = addRoot(emptyExploration(), topic, { id: `explore-${createdAt}`, title: topic.label, createdAt });
      const id = onKeepExplored?.(state, [topicItemId(topic)])?.[topicItemId(topic)];
      return id ? { id } : { error: "That note could not be made. Try again." };
    } catch (error) {
      return { error: error instanceof Error ? error.message : "That note could not be made. Try again." };
    }
  }
  const askDetails = useMemo(() => publicMapAccount?.canAsk ? async (label: string, signal: AbortSignal) => {
    const answer = await askAboutNote({ userId: publicMapAccount.userId, topic: { label: label.slice(0, 200), description: "" }, noteContent: "",
      question: topicDetailsQuestion(label), options: publicMapAccount.aiOptions, signal });
    return answer.answer;
  } : undefined, [publicMapAccount]);
  /** Makes a note in the vault and opens it beside Explore; returns why it could not. */
  function notePublic(title: string, content: string): string | null {
    if (!onCreateExploreDocument) return "Notes can't be made here.";
    const id = onCreateExploreDocument({ title: title.slice(0, 200), content });
    if (!id) return "That note could not be made. Try again.";
    // On a phone the new note already opens in the document sheet under the map; a second copy
    // beside Explore would cover the map with the same note.
    if (phoneScreen()) setSidePane(null); else setSidePane({ kind: "document", id });
    return null;
  }
  const newPublicNote = (node: BrowseNode) => notePublic(node.label,
    node.article ? `Source: [${node.article} on Wikipedia](${wikipediaArticleUrl(node.article)})\n\n` : "");
  const publicActions = { ask: askSubtopics, noteFor, onOpenNote: (id: string) => personalProps.onOpenConversation(id), onRead: setReaderTitle, onKeep: keepPublic,
    onDetails: (node: BrowseNode) => setSidePane({ kind: "details", node }), onNewNote: newPublicNote,
    ...(pathActions ? { onRoadmap: roadmapFor } : {}) };
  /** Your notes that mention a public topic, the best match first, for the ring around that topic. */
  const notesAbout = useCallback((label: string) => bestResultPerDocument(searchGraphSources(conversations, label))
    .map((result) => result.evidence.conversationId).filter((id) => Boolean(conversations[id])).slice(0, 8), [conversations]);
  function roadmapFor(node: BrowseNode): string | null {
    if (!pathActions) return "Roadmaps are off. Turn them on in Settings → Features.";
    const goal = node.article ? `Learn ${node.label}: ${wikipediaArticleUrl(node.article)}` : `Learn ${node.label}`;
    const made = pathActions.onDraftPath(goal);
    if ("error" in made) return made.error;
    setActivePath(made.id);
    return null;
  }
  // In Public, Tiles and Clusters start from Wikipedia or an AI topic; picking My notes goes back to your own map.
  const publicSource = exploreSource.kind === "notes" ? { kind: "wikipedia" as const } : exploreSource;
  const renderPublicSourceMenu = (onTop: () => void) => <ExploreSourceMenu value={publicSource} canAsk={Boolean(publicMapAccount?.canAsk)} onTop={onTop}
    onChange={chooseExploreSource} />;
  const mapMode: "learn" | "explore" = (activePath && pathLayout === "list") || (learnEmpty && !activePath) ? "learn" : "explore";
  // A lesson opened from the course stays a lesson, even when it has its own roadmap (↘ goes into that).
  const openedFromCourse = useRef<string | null>(null);
  useEffect(() => {
    if (!pathRequest) return;
    if (openedFromCourse.current === pathRequest.id) { openedFromCourse.current = null; return; }
    setPicking(null); setActivePath(pathRequest.id);
    if (pathRequest.learn) setPathLayout("list");
  }, [pathRequest?.requestId]);
  // In the Roadmap layout, opening a note from another roadmap shows that roadmap; lessons of this one keep it.
  useEffect(() => {
    if (mapMode !== "learn" || !activePath) return;
    const docId = personalProps.activeConversationId;
    if (!docId || docId === activePath.id || activePath.steps.some((step) => step.docId === docId)) return;
    const own = roadmapOf(docId);
    if (own && own !== activePath.id && !pathTrail.includes(own)) setActivePath(own);
  }, [personalProps.activeConversationId]);
  // A path that was deleted turns itself off.
  useEffect(() => { if (activePathId && conversations[activePathId] && !isPathDocument(conversations[activePathId])) setActivePath(null); }, [activePathId, conversations]);
  const pathSpotlight = useMemo<MapSpotlight | null>(() => activePath?.steps.length ? {
    label: activePath.name, path: true, requestId: -pathFrame,
    scores: Object.fromEntries(activePath.steps.map((step) => [step.docId, 1])),
  } : null, [activePath, pathFrame]);
  // Steps still only in the cloud come down, so the whole path draws.
  const requestedPathDocs = useRef(new Set<string>());
  useEffect(() => {
    if (!activePathNote || !pathActions?.onLoadDocuments) return;
    const missing = [...new Set((activePathNote.roadmap?.nodes ?? []).map((node) => node.target.docId))]
      .filter((id) => !conversations[id] && !requestedPathDocs.current.has(id));
    if (!missing.length) return;
    missing.forEach((id) => requestedPathDocs.current.add(id));
    pathActions.onLoadDocuments(missing);
  }, [activePathNote, conversations, pathActions]);
  function stepTo(docId: string) { setPersonalFocus({ conversationId: docId, requestId: -(++counter.current), keepViewMode: true }); }
  function startPicking() { setActivePath(null); setPicking([]); setSourcesFor(null); setHistoryOpen(false); setSelectedPreview(null); }
  // A new roadmap is picked from notes: steps kept in another roadmap's page are not documents to pick.
  const pickIds = useMemo(() => picking ? Object.keys(conversations).filter((id) => !isPathDocument(conversations[id]) && !isStandInDocument(conversations[id])) : [], [picking, conversations]);
  function selectPreview(id: string | null) {
    setSelectedPreview(id);
    if (!id) return;
    setSourcesFor(null); setConnectingId(null);
    if (latest.current.exploration.items[id]?.onMap) setRevealRequest({ ids: [id], requestId: ++counter.current });
  }

  function newBatch(title: string): ExploredBatch {
    return { id: `batch-${Date.now().toString(36)}-${(++counter.current).toString(36)}`, title: title.slice(0, 200), createdAt: new Date().toISOString() };
  }

  /** Puts new previews on the map and brings them into view. */
  function showPreviews(update: (current: MapExploration) => MapExploration, ids: string[]) {
    updateExploration((current) => settle(update(current)));
    if (ids.length) setRevealRequest({ ids, requestId: ++counter.current });
  }

  /** Runs one lookup at a time, with its progress and a Cancel in the notice bar. */
  async function run(label: string, task: (signal: AbortSignal, progress: (text: string) => void) => Promise<void>) {
    busyRef.current?.controller.abort();
    const entry = { label, progress: "", controller: new AbortController() };
    busyRef.current = entry;
    setBusy(entry); setExploreMessage(null);
    try {
      await task(entry.controller.signal, (progress) => { if (busyRef.current === entry) setBusy({ ...entry, progress }); });
    } catch (error) {
      if (entry.controller.signal.aborted) return;
      if (error instanceof ApiError && error.statusCode === 401) publicMapAccount?.onAuthExpired?.();
      setExploreMessage({ text: errorMessage(error, "That could not be explored. Try again."), error: true });
    } finally {
      if (busyRef.current === entry) { busyRef.current = null; setBusy(null); }
    }
  }

  /** Reads Wikipedia connections under a document or preview, skipping pages already in the map. */
  async function loadConnections(topic: PublicTopic, parent: ExploredParent, batch: ExploredBatch, title: string, signal: AbortSignal) {
    let offset = latest.current.exploration.expansions[parentKey(parent)]?.nextOffset ?? 0;
    for (let page = 0; page < 3; page += 1) {
      const expansion = await expandWikipediaTopic(topic, offset, signal);
      signal.throwIfAborted();
      offset = expansion.nextOffset;
      const items = expansionItems(expansion, { parent, batchId: batch.id, exploredAt: new Date().toISOString() })
        .filter((item) => item.source.kind !== "topic" || !latest.current.savedTopics[item.source.topic.id]);
      const fresh = items.filter((item) => !latest.current.exploration.items[item.id]?.onMap);
      showPreviews((current) => setExpansion(addExplored(current, batch, items), parent, { nextOffset: expansion.nextOffset, hasMore: expansion.hasMore }), items.map((item) => item.id));
      if (fresh.length || !expansion.hasMore) {
        if (!fresh.length) setExploreMessage({ text: `Every Wikipedia connection of ${title} is already in your map or on it.`, error: false });
        return;
      }
    }
  }

  /** The public topic a document is about, opened in the Public space (never drawn on your map). */
  function showAround(id: string) {
    const conversation = latest.current.conversations[id];
    if (!conversation) return;
    setConnectingId(null);
    const saved = conversation.publicTopic;
    if (saved && /^Q[1-9]\d*$/u.test(saved.id)) openPublic({ wikidataId: saved.id });
    else openPublic({ query: (saved?.label ?? conversation.title ?? "").slice(0, 120) });
  }

  function showMoreConnections(item: ExploredItem) {
    if (item.source.kind !== "topic") return;
    const topic = item.source.topic;
    const batch = latest.current.exploration.batches[item.batchId] ?? newBatch(topic.label);
    if (!item.onMap) showPreviews((current) => setOnMap(current, [item.id], true), [item.id]);
    void run(`Reading Wikipedia connections for ${topic.label}…`, (signal) => loadConnections(topic, { kind: "item", id: item.id }, batch, topic.label, signal));
  }

  function mapPage(url: string, parent: ExploredParent | null) {
    const account = publicMapAccount;
    if (!account?.canAsk) return;
    void run(`Reading ${hostname(url)}…`, async (signal, progress) => {
      try {
        const graph = await requestUrlMap({ ...urlMapAIOptions, url, expectedUserId: account.userId, signal, onProgress: progress });
        signal.throwIfAborted();
        const batch = newBatch(graph.source.title || hostname(url));
        const items = pageItems(graph, { parent, batchId: batch.id, exploredAt: new Date().toISOString() });
        showPreviews((current) => addExplored(current, batch, items, [graph]), items.map((item) => item.id));
        selectPreview(pageItemId(graph.rootId));
      } finally { account.onBillingRefresh?.(); }
    });
  }

  function askAI(question: string, parent: ExploredParent | null, context: { label: string; description?: string; noteContent?: string }) {
    const account = publicMapAccount;
    if (!account?.canAsk || question.trim().length < 3) return;
    void run("Asking AI…", async (signal, progress) => {
      try {
        const answer = await askAboutNote({ userId: account.userId, topic: { label: context.label.slice(0, 200) || "Map search", description: (context.description ?? "").slice(0, 2000) },
          noteContent: (context.noteContent ?? "").slice(0, 6000), question: question.slice(0, 500), options: account.aiOptions, signal, onProgress: progress });
        signal.throwIfAborted();
        const batch = newBatch(answer.question);
        const items = answerItems(answer, batch.id.slice(6), { parent, batchId: batch.id, exploredAt: batch.createdAt });
        showPreviews((current) => addExplored(current, batch, items), items.map((item) => item.id));
        selectPreview(items[0].id);
      } finally { account.onBillingRefresh?.(); }
    });
  }

  function keep(ids: string[], detached: string[] = []) {
    if (!onKeepExplored || !ids.length) return;
    const kept = onKeepExplored(latest.current.exploration, ids, detached);
    Object.assign(pendingKept.current, kept);
    if (selectedPreview && kept[selectedPreview]) setSelectedPreview(null);
  }

  /** What a search's previews sit beside: the best match, else a document whose title the search names. */
  function anchorFor(query: string, matchedIds: string[]): ExploredParent | null {
    if (matchedIds[0]) return { kind: "document", id: matchedIds[0] };
    const words = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    const text = ` ${words(query)} `;
    let best: { id: string; length: number } | null = null;
    for (const conversation of Object.values(latest.current.conversations)) {
      const title = words(conversation.title);
      if (title.length >= 3 && text.includes(` ${title} `) && (!best || title.length > best.length)) best = { id: conversation.id, length: title.length };
    }
    return best ? { kind: "document", id: best.id } : null;
  }

  function submitSearch(query: string, matchedIds: string[]) {
    const canAsk = Boolean(publicMapAccount?.canAsk);
    const url = webAddress(query);
    if (url && isFullWebAddress(query)) { if (!canAsk) return false; mapPage(url, anchorFor(query, matchedIds)); return true; }
    if (canAsk && looksLikeQuestion(query)) { askAI(fallbackQuestion(query), anchorFor(query, matchedIds), { label: query }); return true; }
    if (matchedIds.length || query.length < 2) return false;
    openPublic({ query });
    return true;
  }

  function renderActions(conversation: Conversation) {
    // A step or stage kept in a roadmap's page is not a note: it has no note actions of its own.
    if (isStandInDocument(conversation)) return null;
    const aroundLabel = `Show Wikipedia topics around ${conversation.title}`;
    return <>
      {conversation.publicTopic && onExpandTopicWithAI ? <button type="button" className="conversation-graph-node-action map-topic-action" disabled={Boolean(expandingTopicId)} aria-label={`Expand ${conversation.title} with AI`} title="Create an editable subgraph of AI-generated notes" onClick={(event) => { event.stopPropagation(); onExpandTopicWithAI(conversation.id); }}>
        {expandingTopicId === conversation.id ? "Expanding…" : "✧ Expand with AI"}
      </button> : null}
      {onAddTopicConnections && publicMapAccount ? <button type="button" className="conversation-graph-node-action" aria-label={`Wikipedia and AI for ${conversation.title}`} title="Wikipedia connections and AI" onClick={(event) => { event.stopPropagation(); setConnectingId(null); openSources(conversation.id); }}>
        <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 6 6M8 10.5h5M10.5 8v5" /></svg>
      </button> : null}
      {onAddChildNote ? <button type="button" className="conversation-graph-node-action" aria-label={`Add child note to ${conversation.title}`} title={`Add child note to ${conversation.title}`} onClick={(event) => { event.stopPropagation(); onAddChildNote(conversation.id); }}>
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M14 3H5v18h14V8l-5-5ZM14 3v5h5M8 14h8M12 10v8" /></svg>
      </button> : null}
      <button type="button" className="conversation-graph-node-action" aria-label={aroundLabel} title={`${aroundLabel}, as previews you can keep`} onClick={(event) => { event.stopPropagation(); showAround(conversation.id); }}>
        <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18Z" /></svg>
      </button>
    </>;
  }

  /** Explain and Dive deeper work on any note, in every layout, not only inside a roadmap. */
  function noteAI(conversation: Conversation, action: "explain" | "deeper") {
    if (!pathActions) return;
    const reason = pathActions.onStepAI(roadmapOf(conversation.id) ?? "", conversation.id, action);
    setExploreMessage(reason ? { text: reason, error: true }
      : { text: action === "explain" ? `AI is explaining ${conversation.title || "this note"} in the note.` : `AI is breaking ${conversation.title || "this note"} into a roadmap of its own, in the note.`, error: false });
  }
  function renderMenuActions(conversation: Conversation) {
    // A step or stage kept in a roadmap's page opens its heading there; a step can become a document of its own.
    if (isStandInDocument(conversation)) {
      const step = readPageStepId(conversation.id);
      return <>
        <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); personalProps.onOpenConversation(conversation.id); }}>Open in the roadmap's page</button>
        {step && pathActions?.onMakeDocument ? <button type="button" onClick={(event) => {
          event.currentTarget.closest("details")?.removeAttribute("open");
          const made = pathActions.onMakeDocument!(step.roadmapId, conversation.id);
          if ("error" in made) setExploreMessage({ text: made.error, error: true });
        }}>Make this a document</button> : null}
        {step && pathActions ? <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); noteAI(conversation, "explain"); }}>✦ Explain with AI</button> : null}
        {step && pathActions ? <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); noteAI(conversation, "deeper"); }}>↘ Dive deeper</button> : null}
      </>;
    }
    return <>
          {pathActions ? <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); noteAI(conversation, "explain"); }}>✦ Explain with AI</button> : null}
          {pathActions ? <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); noteAI(conversation, "deeper"); }}>↘ Dive deeper</button> : null}
          {onAddTopicConnections && publicMapAccount ? <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); setConnectingId(null); openSources(conversation.id); }}>Wikipedia and AI…</button> : null}
          <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); showAround(conversation.id); }}>Show what's around it</button>
          {onAddChildNote ? <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); onAddChildNote(conversation.id); }}>Add child note</button> : null}
          <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); onCreateMapNote({ linkedTo: conversation.id }); }}>New connected note</button>
          <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); setConnectingId(conversation.id); }}>Connect to another node</button>
          <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); personalProps.onOpenConversation(conversation.id); }}>Open and edit</button>
          {conversation.kind === "note" && !conversation.childIds.length ? <button type="button" onClick={() => onRemoveMapNote(conversation.id)}>Remove note from workspace</button> : null}
    </>;
  }

  const sourceConversation = sourcesFor && sourcesFor !== "add" ? conversations[sourcesFor] : undefined;
  const sourceNote = useMemo(() => sourceConversation ? {
    id: sourceConversation.id, title: sourceConversation.title,
    content: getStandaloneNote(sourceConversation)?.content ?? "",
    topic: sourceConversation.publicTopic,
    ...(sourceConversation.hiddenFromAI ? { hiddenFromAI: true } : {}),
  } : null, [sourceConversation]);
  const previewItem = selectedPreview ? exploration.items[selectedPreview] : undefined;
  // Public topics are never drawn on your own map (thread "Build a shared public topic graph").
  const ownPreviews = useMemo(() => ({ ...exploration, items: Object.fromEntries(Object.entries(exploration.items).filter(([, item]) => item.source.kind !== "topic")) }), [exploration]);
  const historyCount = Object.keys(exploration.items).length;
  const sidebarToggle = onToggleSidebar && !sidebarOpen ? <div className="knowledge-map-switcher is-inline">
    <button type="button" className="knowledge-map-sidebar-toggle" onClick={onToggleSidebar} aria-label="Open chat sidebar" aria-pressed={false}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></svg>
    </button>
  </div> : null;
  // Public's Roadmap is its Learn: roadmaps made in Public, shared with everyone.
  const publicLayoutMenu = <ExploreLayoutMenu value={pathActions && publicMode === "learn" ? "roadmap" : publicLayout} roadmap={Boolean(pathActions)} layouts={PUBLIC_LAYOUTS}
    canvasDescription="The shared graph of public topics that everyone grows"
    onChange={(layout) => {
      if (layout === "rings") return;
      setSidePane(null);
      if (layout === "roadmap") { choosePublicMode("learn"); return; }
      choosePublicMode("explore");
      // From an article or AI topic, the shared graph opens on it.
      if (layout === "canvas" && publicLayout !== "canvas" && publicPlace.current) setPublicRequest({ query: publicPlace.current, requestId: ++counter.current });
      choosePublicLayout(layout);
    }} />;
  // Explore is one of the tabs where More map tools is on, as its menu entry and its phone button were.
  const spaceSwitch = <MapSpaceSwitch space={exploring ? "explore" : publicSpace ? "public" : "notes"} explore={mapTools} onChange={chooseSpace} />;
  // The Roadmap layout keeps the same row: on a phone My notes | Public rides along before the Layout menu.
  // A roadmap is one more way to lay out the map: Roadmap sits in the Layout menu beside Tiles, Clusters and Canvas
  // (thread "Unify Map controls and roadmap layout"). Leaving it for Canvas keeps the roadmap lit on the map.
  const roadmapLayoutMenu = <ExploreLayoutMenu value="roadmap" roadmap onChange={(layout) => {
    if (layout === "roadmap" || layout === "rings") return;
    chooseMapMode("explore");
    if (layout !== "canvas") setActivePath(null);
    chooseExploreLayout(layout);
  }} />;
  // The Map's one search opens the app's full search, where Explore any topic and Ask AI live too (Jon 12-07).
  const searchButton = onOpenSearch ? <MapSearchButton onOpen={onOpenSearch} /> : null;
  const openExplore = () => { setExploringFrom(undefined); setExploring(true); setSelectedPreview(null); setHistoryOpen(false); setSourcesFor(null); setConnectingId(null); };
  // The sidebar's Explore tab lists Explore's topics while Explore is closed too; a pick there opens Explore on it.
  const showInExplore = (pick: { topicId?: string; walk?: SavedWalkMeta }) => {
    openExplore();
    setExploreShow({ ...pick, request: ++exploreShowCount.current });
    personalProps.onFocusCanvas?.();
  };
  const showInExploreRef = useRef(showInExplore);
  showInExploreRef.current = showInExplore;
  const pickExploredTopic = useCallback((topicId: string) => showInExploreRef.current({ topicId }), []);
  const pickSavedWalk = useCallback((walk: SavedWalkMeta, topicId?: string) => showInExploreRef.current({ walk, topicId }), []);
  const authExpiredRef = useRef(publicMapAccount?.onAuthExpired);
  authExpiredRef.current = publicMapAccount?.onAuthExpired;
  const exploreAuthExpired = useCallback(() => authExpiredRef.current?.(), []);
  // On a phone beside a document the map's bar is hidden, so the course's own row carries the same controls.
  const learnLeading = onOpenSearch ? <span className="explore-leading-docked">{spaceSwitch}{roadmapLayoutMenu}{searchButton}</span>
    : <><span className="explore-leading-docked">{spaceSwitch}</span>{roadmapLayoutMenu}</>;
  const addActions = <>
    <button type="button" className="knowledge-map-explore-button" title="Explore any topic in a scratch map that stays out of your workspace"
      onClick={openExplore}>
      <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" /></svg>
      <span>Explore</span>
    </button>
    <button type="button" className="knowledge-map-history-button" aria-pressed={historyOpen && !previewItem} aria-label={`Explored history${historyCount ? `, ${historyCount} items` : ""}`} title="Explored history: previews you have not kept"
      onClick={() => { setHistoryOpen(!(historyOpen && !previewItem)); setSelectedPreview(null); setSourcesFor(null); }}>
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3.5 12a8.5 8.5 0 1 0 2.5-6" /><path d="M3.5 4v4h4M12 7.5V12l3 2" /></svg>
      {historyCount ? <span>{historyCount > 99 ? "99+" : historyCount}</span> : null}
    </button>
    <DismissibleDetails className="knowledge-map-add" onKeyDown={(event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation(); event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus();
    }}>
      <summary aria-label="Add to map" title="Add to map"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg></summary>
      <div>
        <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); onCreateMapNote({}); }}>New note</button>
        {onAddTopicConnections && publicMapAccount ? <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); openSources("add"); }}>From Wikipedia</button> : null}
        <button type="button" aria-expanded={sourceFormOpen} onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); setSourceFormOpen(!sourceFormOpen); }}>Add web source</button>
      </div>
    </DismissibleDetails>
  </>;

  // The map's ⋯ menu holds these, so its bar keeps only search, the scope and Roadmaps.
  const closeMenu = (element: HTMLElement) => element.closest("details")?.removeAttribute("open");
  // Bringing in sources and exploring topics come with More map tools; a plain map just adds notes.
  const moreFeatures = onMoreFeatures ? <button type="button" className="graph-map-more-features" title="Turn on more tools in Settings → Features"
    onClick={(event) => { closeMenu(event.currentTarget); onMoreFeatures(); }}>More features…</button> : null;
  // Roadmaps left the bar: all of them are a tab of Tile view, and a new one by hand is picked here on the map.
  const roadmapActions = pathActions ? <>
    <span className="graph-map-menu-label">Roadmaps</span>
    <button type="button" onClick={(event) => { closeMenu(event.currentTarget); setActivePath(null); setLearnEmpty(true); setPathLayout("list"); }}>✦ New roadmap with AI…</button>
    <button type="button" onClick={(event) => { closeMenu(event.currentTarget); startPicking(); }}>New roadmap: click notes in order</button>
  </> : null;
  const menuActions = !mapTools ? <><button type="button" onClick={(event) => { closeMenu(event.currentTarget); onCreateMapNote({}); }}>New note</button>{roadmapActions}</> : <>
    <span className="graph-map-menu-label">Add and explore</span>
    <button type="button" onClick={(event) => { closeMenu(event.currentTarget); onCreateMapNote({}); }}>New note</button>
    {onAddTopicConnections && publicMapAccount ? <button type="button" onClick={(event) => { closeMenu(event.currentTarget); openSources("add"); }}>Add from Wikipedia</button> : null}
    <button type="button" onClick={(event) => { closeMenu(event.currentTarget); setSourceFormOpen(true); }}>Add a web source</button>
    <button type="button" title="Explored history: previews you have not kept" aria-label={`Explored history${historyCount ? `, ${historyCount} items` : ""}`}
      onClick={(event) => { closeMenu(event.currentTarget); setHistoryOpen(true); setSelectedPreview(null); setSourcesFor(null); }}>
      Explored history{historyCount ? <span className="graph-map-lens-badge">{historyCount > 99 ? "99+" : historyCount}</span> : null}</button>
    {roadmapActions}
  </>;
  void addActions;

  // Beside Explore: a Wikipedia article, Topic details, or a note you made from a topic.
  const readerContent = sidePane?.kind === "wikipedia" ? <WikipediaPane title={sidePane.title} account={publicMapAccount} notes={passageNotes} onNotesChange={setPassageNotes}
            onNavigate={setReaderTitle} onClose={() => setSidePane(null)}
            onCreateDocument={(title, content) => Boolean(onCreateExploreDocument?.({ title, content }))}
            onExplore={(text) => { if (publicMapAccount?.canAsk) chooseExploreSource({ kind: "ai", topic: text.replace(/\s+/gu, " ").trim().slice(0, 200) }); }}
            onAddTopics={(_answer, article) => { setExploringFrom(article); setExploring(true); }} />
            : sidePane?.kind === "details" ? <TopicDetailsPane node={sidePane.node} ask={askDetails} onSave={notePublic} onRead={setReaderTitle} onClose={() => setSidePane(null)} />
            : sidePane?.kind === "document" ? <aside className="topic-explorer-pane is-document" aria-label="Note beside Explore">
              {conversations[sidePane.id] && personalProps.renderDockedConversation ? <div className="conversation-graph-dock-body">
                {personalProps.renderDockedConversation(sidePane.id, undefined, { leading: null, pinned: false, onTogglePin: () => undefined,
                  onClose: () => setSidePane(null), onOpenDocument: (id) => setSidePane({ kind: "document", id }) })}
              </div> : <p className="topic-explorer-pane-message" role="status">Opening your note…</p>}
            </aside> : undefined;
  // Wider or narrower by its divider, like a document beside the map.
  const readerPane = readerContent ? <><ExploreReaderResize key="resize" />{readerContent}</> : undefined;
  return <section ref={sectionRef} className="knowledge-graph-workspace" aria-label="Knowledge maps"
    onDragOver={(event) => { if (!event.defaultPrevented && event.dataTransfer.types.includes("text/uri-list")) { event.preventDefault(); event.dataTransfer.dropEffect = "link"; } }}
    onDrop={(event) => { if (event.defaultPrevented) return; const url = droppedLink(event); if (!url) return; event.preventDefault(); setSearchRequest({ query: url, requestId: ++counter.current }); }}>
    {sourceFormOpen ? <form className="map-source-form" onSubmit={(event) => {
      event.preventDefault();
      try {
        const url = new URL(sourceUrl);
        if (!["http:", "https:"].includes(url.protocol)) throw new Error();
        onCreateMapNote({ url: url.href }); setSourceFormOpen(false); setSourceUrl(""); setSourceError("");
      } catch { setSourceError("Enter a complete http or https web address."); }
    }}>
      <label>Web address<input type="url" required value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} placeholder="https://…" /></label>
      <button type="submit">Save source note</button><button type="button" onClick={() => setSourceFormOpen(false)}>Cancel</button>
      <small>A linked source with room for your notes.</small>{sourceError ? <p role="alert">{sourceError}</p> : null}
    </form> : null}
    {connectingId ? <div className="map-workspace-notice" role="status">Choose a second node to connect with {conversations[connectingId]?.title}.<button type="button" onClick={() => setConnectingId(null)}>Cancel</button></div> : null}
    {mapEditMessage ? <div className="map-workspace-notice is-dismissible" role="status"><span>{mapEditMessage}</span>{canUndoMapEdit ? <button type="button" onClick={onUndoMapEdit}>Undo</button> : null}
      {onDismissMapEdit ? <button type="button" className="map-workspace-notice-close" aria-label="Dismiss" title="Dismiss" onClick={onDismissMapEdit}>×</button> : null}</div> : null}
    {expandingTopicId ? <div className="map-workspace-notice" role="status" aria-live="polite"><span>{topicExpansionProgress || "Building an AI subgraph…"} · {conversations[expandingTopicId]?.title}</span><button type="button" onClick={onCancelTopicExpansion}>Cancel expansion</button></div> : null}
    {topicExpansionError ? <div className="map-workspace-notice is-error" role="alert"><span>{topicExpansionError.message}</span>{conversations[topicExpansionError.conversationId] ? <button type="button" disabled={Boolean(expandingTopicId)} onClick={() => onExpandTopicWithAI?.(topicExpansionError.conversationId)}>Retry AI expansion</button> : null}<button type="button" onClick={onDismissTopicExpansionError}>Dismiss</button></div> : null}
    <div className={`knowledge-map-panel${exploring || publicSpace ? " is-exploring" : ""}`} ref={panelRef}>
      {publicSpace && !exploring ? <PublicGraph leading={<>{sidebarToggle}{sidebarToggle ? viewToggle : null}{spaceSwitch}</>} onAskAI={onOpenAskAI} request={publicRequest}
        trailing={onOpenSearch ? <><span className="public-graph-spacer" />{publicLayoutMenu}{searchButton}</> : undefined}
        layoutMenu={publicLayoutMenu} onShowGraph={() => choosePublicLayout("canvas")} mode={pathActions ? publicMode : "explore"} onModeChange={choosePublicMode}
        browse={publicLayout === "canvas" || publicLayout === "space" || publicLayout === "tree" ? undefined : <ExplorePublic source={publicSource} layout={publicLayout} sourceMenu={renderPublicSourceMenu}
          leading={onOpenSearch ? undefined : publicLayoutMenu}
          onPlace={(place) => { publicPlace.current = place; }}
          actions={publicActions} reader={readerPane} />}
        reader={publicLayout === "canvas" ? readerPane : undefined} canExpandWithAI={Boolean(publicAccountId && publicMapAccount?.canAsk)} signedIn={Boolean(publicAccountId)} canHide={Boolean(publicAccountId && publicMapAccount?.isAdmin)}
        noteFor={(label) => noteFor(label)}
        onAddToVault={(node) => {
          const id = onCreateExploreDocument?.({ title: node.label.slice(0, 200), content: publicGraphNoteContent(node) });
          return id ? { id } : { error: "That note could not be made. Try again." };
        }}
        trail={publicTrail}
        roadmaps={pathActions ? { onAddRoadmap: pathActions.onCreateCourse ? (view, progress) => {
          // One roadmap document: a lesson you already have a note for points at it, and every other lesson is a heading
          // in the roadmap's own page with what the public topic says under it.
          const nodes = new Map(view.nodes.map((node) => [node.id, node]));
          const seen = new Set<string>();
          const stages = view.roadmap.stages.map((stage) => ({ title: stage.title, lessons: stage.steps.flatMap((step) => {
            const node = nodes.get(step.nodeId);
            if (!node || seen.has(node.id)) return [];
            seen.add(node.id);
            const docId = noteFor(node.label) ?? undefined;
            return [{ ...(docId ? { docId } : {}), title: node.label.slice(0, 200), notes: publicGraphNoteContent(node), ...(step.optional ? { optional: true } : {}),
              ...(progress[step.nodeId] ? { status: progress[step.nodeId] } : {}) }];
          }) }));
          return pathActions.onCreateCourse!(view.roadmap.title, stages);
        } : null } : undefined}
        onOpenNote={(id) => personalProps.onOpenConversation(id)} onRead={setReaderTitle} /> : null}
      {exploring ? <TopicExplorer workspaceKey={personalProps.workspaceKey ?? "workspace"} account={publicMapAccount} savedTopics={savedTopics} mapTitles={mapTitles}
        startTitle={exploringFrom} topicGroups={stableTopicGroups.current} isOpenNote={isOpenNote}
        onKeep={(state, ids) => onKeepExplored?.(state, ids) ?? {}}
        documents={documentList} onCreateDocument={onCreateExploreDocument}
        renderDocument={personalProps.renderDockedConversation ? (id, dock) => personalProps.renderDockedConversation!(id, undefined, dock) : undefined}
        onOpenDocument={(id) => { setExploring(false); focusDocument(id); }}
        sidebar={{ container: personalProps.explorerContainer ?? null, onPicked: personalProps.onFocusCanvas }} showRequest={exploreShow}
        leading={spaceSwitch}
        onClose={() => { setExploring(false); setExploringFrom(undefined); }} /> : null}
      {!exploring && mapTools && personalProps.explorerContainer ? createPortal(<StoredExploreSidebar workspaceKey={personalProps.workspaceKey ?? "workspace"}
        userId={publicMapAccount?.userId} onAuthExpired={exploreAuthExpired} onPickTopic={pickExploredTopic} onOpenWalk={pickSavedWalk} />, personalProps.explorerContainer) : null}
      {!exploring && (busy || exploreMessage) ? <div className="map-explore-status" aria-live="polite">
        {busy ? <div className="map-workspace-notice" role="status"><span className="map-explore-spinner" aria-hidden="true" /><span>{busy.progress || busy.label}</span><button type="button" onClick={() => busy.controller.abort()}>Cancel</button></div> : null}
        {exploreMessage ? <div className={`map-workspace-notice${exploreMessage.error ? " is-error" : ""}`} role={exploreMessage.error ? "alert" : "status"}><span>{exploreMessage.text}</span><button type="button" onClick={() => setExploreMessage(null)}>Dismiss</button></div> : null}
      </div> : null}
      <ConversationGraphView {...personalProps} isVisible={isVisible && !exploring && !publicSpace} covered={mapMode === "learn"} renderNodeActions={renderActions} onCreateDocument={onCreateExploreDocument}
        onTopicGroups={setMapTopicGroups}
        spotlight={personalProps.spotlight ?? (picking ? null : pathSpotlight)} onSelectionChange={setMapSelection}
        searchPlaceholder={narrowScreen() ? "Search or ask…" : "Search, ask, or paste a link…"} searchRequest={searchRequest} onSearchSubmit={submitSearch}
        renderSearchFallback={(query, close, matchedIds) => <MapSearchLookFurther query={query} matchedCount={matchedIds.length} canAsk={Boolean(publicMapAccount?.canAsk)}
          onMapPage={(url) => { close(); mapPage(url, anchorFor(query, matchedIds)); }}
          onSaveSource={(url) => { close(); onCreateMapNote({ url }); }}
          onPreviewTopic={(topic) => { close(); openPublicTopic(topic); }}
          onAsk={(question) => { close(); askAI(question, anchorFor(query, matchedIds), { label: query }); }} />}
        renderMapOverlay={(context) => <>
          {/* Mapped pages and AI answers you asked for sit beside your notes until kept; public topics live in the Public space. */}
          <MapPreviewLayer context={context} exploration={ownPreviews} selectedId={selectedPreview} revealRequest={revealRequest} panelOpen={Boolean(previewItem || historyOpen || sourcesFor)}
            onSelect={selectPreview} onKeep={(id) => keep([id])} onHide={(id) => updateExploration((current) => setOnMap(current, [id], false))}
            onKeepMany={(ids) => keep(ids)} onHideMany={(ids) => updateExploration((current) => setOnMap(current, ids, false))} />
          {activePath && !picking && pathLayout === "map" ? <MapPathLayer context={context} path={activePath} currentDocId={mapSelection} /> : null}
          {!activePath && !picking && pathActions && roadmapStarts.length ? <MapRoadmapFlags context={context} starts={roadmapStarts}
            onPick={(id) => setActivePath(id)} /> : null}
          {picking ? <MapPathPicker context={context} ids={pickIds} picked={picking}
            onToggle={(id) => setPicking((current) => current ? current.includes(id) ? current.filter((item) => item !== id) : [...current, id] : current)} /> : null}
        </>}
        renderNodeMenuActions={renderMenuActions} connectingConversationId={connectingId}
        toolbarLeading={<>{sidebarToggle}{sidebarToggle ? viewToggle : null}{spaceSwitch}</>}
        exploreLeading={spaceSwitch}
        onRoadmapLayout={pathActions ? () => chooseMapMode("learn") : undefined}
        onOpenSearch={onOpenSearch} toolbarLayout={mapMode === "learn" && pathActions ? roadmapLayoutMenu : undefined}
        renderExploreOverlay={topicWalk ? (leading) => <AroundRings start={topicWalk} leading={leading} search={!onOpenSearch} onAskAI={onOpenAskAI} titleOf={(id) => conversations[id]?.title?.trim() || "Untitled"}
          textOf={(id) => conversations[id] ? getCurrentDocumentText(conversations[id]).slice(0, 20000) : ""}
          notesAbout={notesAbout} actions={publicActions} reader={readerPane}
          onSelect={(id) => { setSidePane(null); setTopicWalk(null); focusDocument(id); }} onExit={() => setTopicWalk(null)} /> : undefined}
        scopeHidden={mapMode === "learn"}
        // Picking notes for a roadmap, or a roadmap lit on the map, needs the map itself.
        // A roadmap lit on the map is the Canvas; another layout puts the roadmap away.
        exploreLayout={picking || activePath ? "canvas" : exploreLayout}
        onExploreLayoutChange={picking ? undefined : (layout) => { if (activePath && layout !== "canvas") setActivePath(null); if (layout !== "canvas" || !activePath) chooseExploreLayout(layout); }}
        // Around a note is the Canvas's Around (Layout → Canvas → Show Around); the Rings layout is gone (Jon 12-07).
        // Roadmaps are reached from Tile view's Roadmaps tab and Learn; Learn's header names the roadmap on screen, as a menu.
        menuItems={menuActions} menuFooter={moreFeatures} scopeRequest={scopeRequest}
        focusRequest={personalProps.focusRequest ?? personalFocus}
        onFocusRequestHandled={(id) => { if (personalProps.focusRequest?.requestId === id) personalProps.onFocusRequestHandled?.(id); else setPersonalFocus(null); }}
        onConnectConversation={(source, target) => { if (source !== target) { onSetMapConnection(source, target, true); setConnectingId(null); } }}
        onRemoveConnection={(source, target) => onSetMapConnection(source, target, false)}
        onCreateNoteAt={(position) => onCreateMapNote({ position })} />
      {!exploring && picking && pathActions ? <MapPathPickBanner count={picking.length} onCancel={() => setPicking(null)} onDone={(title) => {
        const made = pathActions.onCreatePath(title, picking);
        if ("error" in made) { setPathMessage(made.error); return; }
        setPicking(null); setActivePath(made.id);
      }} /> : null}
      {!publicSpace && !exploring && !picking && !activePath && learnEmpty && pathActions ? <MapCourseEmpty switcher={learnLeading} roadmaps={pathSummaries} onOpenRoadmap={(id) => setActivePath(id)} onNew={() => { setLearnEmpty(false); startPicking(); }}
        onDraft={(goal) => {
          const made = pathActions.onDraftPath(goal);
          if ("error" in made) return made.error;
          setLearnEmpty(false); setActivePath(made.id); return null;
        }} /> : null}
      {!publicSpace && !exploring && !picking && activePath && pathActions ? <>
        {pathLayout === "list" ? <MapRoadmapCourse switcher={learnLeading} path={coursePath ?? activePath} conversations={conversations} currentDocId={mapSelection}
          drafting={activePathDrafting ? { label: draftingLabel(pathActions.progress[activePath.id], coursePath ?? activePath), onStop: () => pathActions.onStopDraft(activePath.id) } : null}
          stepStrip={(() => {
            const step = activePath.steps.find((item) => item.docId === mapSelection && !item.drafting);
            return step ? <MapPathStepStrip inline path={activePath} step={step} conversations={conversations} actions={pathActions}
              onStep={stepTo} onOpenStep={(id) => personalProps.onOpenConversation(id)} onGoIn={(id) => setActivePath(id, [...pathTrail, activePath.id])}
              onMessage={setPathMessage} onHide={() => setStepHiddenFor(step.docId)} /> : null;
          })()}
          trail={pathTrail.flatMap((id) => pathSummaries.filter((item) => item.id === id))}
          onOpen={(id) => {
            if (conversations[id]?.nodeType === "roadmap") openedFromCourse.current = id;
            // A lesson kept in the roadmap's page opens that page, which is this same roadmap: the course stays as it is.
            else if (readPageStepId(id)?.roadmapId === activePath.id && personalProps.activeConversationId !== activePath.id) openedFromCourse.current = activePath.id;
            stepTo(id); personalProps.onOpenConversation(id);
          }}
          onOpenStage={(stageId) => {
            if (personalProps.activeConversationId !== activePath.id) openedFromCourse.current = activePath.id;
            pathActions.onOpenStage?.(activePath.id, stageId);
          }}
          headActions={<MapPathsMenu actionsOnly paths={pathSummaries} activeId={activePath ? activePathId : null}
          onPick={(id) => { setPicking(null); setActivePath(id); }} onNew={startPicking}
          onDraft={(goal) => {
            const made = pathActions.onDraftPath(goal);
            if ("error" in made) return made.error;
            setPicking(null); setActivePath(made.id); return null;
          }}
          onRevise={activePath && pathActions.onRevisePath ? (request) => pathActions.onRevisePath!(activePath.id, request) : undefined}
          onPlanFold={pathActions.onPlanFold && activePath.steps.some((step) => !step.inPage) ? () => pathActions.onPlanFold!(activePath.id) : undefined}
          onFold={pathActions.onFold ? () => pathActions.onFold!(activePath.id) : undefined} />}
          onGoIn={(id) => setActivePath(id, [...pathTrail, activePath.id])}
          onGoTo={(id) => { const index = pathTrail.indexOf(id); setActivePath(id, index >= 0 ? pathTrail.slice(0, index) : []); }}
          onClose={() => setActivePath(null)} /> : null}
        <MapPathBar path={activePath} conversations={conversations} currentDocId={mapSelection} actions={pathActions} message={pathMessage} inCourse={pathLayout === "list"}
          stepHidden={stepHiddenFor === mapSelection} onHideStep={() => setStepHiddenFor(mapSelection)}
          stepSlot={phoneStepSlot}
          trail={pathTrail.flatMap((id) => pathSummaries.filter((item) => item.id === id))}
          onStep={stepTo} onClose={() => setActivePath(null)} onMessage={setPathMessage}
          onOpenNote={() => personalProps.onOpenConversation(activePath.id)}
          onOpenStep={(id) => personalProps.onOpenConversation(id)}
          onGoIn={(id) => setActivePath(id, [...pathTrail, activePath.id])}
          onGoTo={(id) => { const index = pathTrail.indexOf(id); setActivePath(id, index >= 0 ? pathTrail.slice(0, index) : []); }} />
      </> : null}
      {exploring ? null : previewItem ? <MapPreviewDetails key={previewItem.id} item={previewItem} exploration={exploration} account={publicMapAccount}
        anchorTitle={previewItem.parent?.kind === "document" ? conversations[previewItem.parent.id]?.title ?? null : null}
        onClose={() => setSelectedPreview(null)}
        onKeep={() => keep([previewItem.id])}
        onKeepAlone={() => keep([previewItem.id], [previewItem.id])}
        onToggleMap={() => showPreviews((current) => setOnMap(current, [previewItem.id], !previewItem.onMap), previewItem.onMap ? [] : [previewItem.id])}
        onForget={() => { updateExploration((current) => forgetExplored(current, [previewItem.id])); setSelectedPreview(null); }}
        onShowConnections={() => showMoreConnections(previewItem)}
        onAsk={(question) => {
          const source = previewItem.source;
          const page = source.kind === "page" ? exploration.pages[source.url] : undefined;
          const node = source.kind === "page" ? page?.nodes.find((candidate) => candidate.id === source.nodeId) : undefined;
          askAI(question, { kind: "item", id: previewItem.id }, source.kind === "answer"
            ? { label: source.answer.question, noteContent: source.answer.answer }
            : { label: previewItem.label, description: previewItem.detail, noteContent: node && page ? `Source: ${page.source.url}\n\n${node.summary}\n\n> ${node.evidence.quote}` : previewItem.detail });
        }}
        onPreviewAnswer={(answer) => {
          const batch = exploration.batches[previewItem.batchId] ?? newBatch(previewItem.label);
          const items = answerItems(answer, answer.id, { parent: { kind: "item", id: previewItem.id }, batchId: batch.id, exploredAt: new Date().toISOString() });
          showPreviews((current) => addExplored(current, batch, items), items.map((item) => item.id));
        }}
        onPreviewTopic={(topic) => openPublicTopic(topic)} />
      : historyOpen ? <MapExploredHistory exploration={exploration} selectedId={selectedPreview} onClose={() => setHistoryOpen(false)}
        onSelect={selectPreview}
        onSetOnMap={(ids, onMap) => showPreviews((current) => setOnMap(current, ids, onMap), onMap ? ids : [])}
        onKeep={(ids) => keep(ids)}
        onForget={(ids) => updateExploration((current) => forgetExplored(current, ids))} />
      : sourcesFor && publicMapAccount && onAddTopicConnections && (sourcesFor === "add" || sourceNote) ? <MapTopicSourcesPanel
        note={sourcesFor === "add" ? null : sourceNote} account={publicMapAccount} onClose={() => setSourcesFor(null)}
        onAddTopic={(topic) => { onSavePublicTopic(topic); setAddedTopicId(topic.id); }}
        onAddConnections={onAddTopicConnections}
        onSaveAnswer={(id, answer) => onSavePrivateAnswer?.(id, answer)}
        onPreviewConnections={(noteId) => { setSourcesFor(null); showAround(noteId); }} /> : null}
    </div>
  </section>;
}

/** Phone-sized screens, where Explore sits above the document sheet. */
function phoneScreen() {
  return typeof window !== "undefined" && window.matchMedia?.("(max-width: 760px)").matches === true;
}

/** A phone-width search box cuts the long placeholder off mid-word. */
function narrowScreen() {
  return typeof window !== "undefined" && window.matchMedia?.("(max-width: 480px)").matches === true;
}
