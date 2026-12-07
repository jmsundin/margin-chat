import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type CSSProperties } from "react";
import {
  expandPublicGraphTopic, hidePublicGraphTopic, openPublicGraphTopic, readPublicGraphTopic, recentPublicGraphTopics, searchPublicGraph,
  type PublicGraphNode, type PublicGraphSearchResult, type PublicGraphSource, type PublicGraphTopic, type PublicGraphTrail,
} from "../lib/publicGraphApi";
import { closeChildren, dropTopic, emptyScene, isOpen, layoutScene, onScreen, openChildren, pathTo, sceneEdges, startScene, treeChildren, type PublicTopicScene } from "../lib/publicTopicGraph";
import { MapModeSwitch } from "./MapRoadmapCourse";
import { MapPathPickBanner } from "./MapPaths";
import PublicLearn from "./PublicLearn";
import { createPublicRoadmap, readActivePublicRoadmap, readPublicMapMode, rememberActivePublicRoadmap, rememberPublicMapMode, type PublicRoadmapView } from "../lib/publicRoadmapsApi";
import type { RoadmapStatus } from "../types";
import "./ExploreLibrary.css";
import "./PublicGraph.css";

const ROOT_KEY = "margin-chat:public-graph-root";
const readRoot = () => { try { return window.localStorage.getItem(ROOT_KEY); } catch { return null; } };
const writeRoot = (id: string) => { try { window.localStorage.setItem(ROOT_KEY, id); } catch { /* Only a convenience. */ } };

export interface PublicGraphOpenRequest { wikidataId?: string; id?: string; query?: string; expand?: PublicGraphSource; requestId: number }

const SPACE_KEY = "margin-chat:map-space";
export function readMapSpace(): boolean { try { return window.localStorage.getItem(SPACE_KEY) === "public"; } catch { return false; } }
export function writeMapSpace(space: "notes" | "public") { try { window.localStorage.setItem(SPACE_KEY, space); } catch { /* Only a convenience. */ } }

/** My notes or Public: your own map, or the shared graph of public topics. */
export function MapSpaceSwitch({ space, onChange }: { space: "notes" | "public"; onChange(space: "notes" | "public"): void }) {
  return <div className="map-mode-switch map-space-switch" role="group" aria-label="Map">
    <button type="button" aria-pressed={space === "notes"} title="My notes: your own documents on the map" onClick={() => onChange("notes")}>My notes</button>
    <button type="button" aria-pressed={space === "public"} title="Public: topics from Wikipedia, Wikidata and AI that everyone explores together" onClick={() => onChange("public")}>Public</button>
  </div>;
}
export type PublicGraphStep = { node: PublicGraphNode; action: "open" | "expand" | "save"; source?: PublicGraphSource };

const SOURCE_NAMES: Record<PublicGraphSource, string> = { wikipedia: "Wikipedia", wikidata: "Wikidata", ai: "AI" };
type Camera = { x: number; y: number; k: number };

/**
 * The Public space: one graph of public topics that every visitor grows. Tap a topic for one row
 * of actions: add it to your vault, expand it from Wikipedia, Wikidata or AI into the topics
 * around it, or read it. Nothing here is drawn on your own map.
 */
export default function PublicGraph({ leading, trailing, layoutMenu, browse, onShowGraph, mode: wantedMode, onModeChange, onAskAI, request, reader, canExpandWithAI, signedIn, canHide = false, noteFor, onAddToVault, onOpenNote, onRead, trail, roadmaps }: {
  /** The Map's Layout menu, beside the search as in My notes. On Canvas this graph is drawn. */
  layoutMenu?: ReactNode;
  /** Tiles or Clusters of public topics, drawn instead of this graph (with their own Layout menu and search). */
  browse?: ReactNode;
  /** Something here needs the graph itself (a roadmap being picked, a topic opened from Learn). */
  onShowGraph?: () => void;
  /** Roadmap (learn) or another layout (explore), when the host's Layout menu chooses it. */
  mode?: "learn" | "explore";
  onModeChange?: (mode: "learn" | "explore") => void;
  /**
   * Learn | Explore, as in My notes (shown when the Roadmaps feature is on). `onAddRoadmap` copies a public
   * roadmap and its lessons into the vault; null when it can't.
   */
  roadmaps?: { onAddRoadmap: ((view: PublicRoadmapView, progress: Record<string, RoadmapStatus>) => { id: string } | { error: string }) | null };
  leading?: ReactNode;
  /** Layout and the search magnifier, at the header's right end beside the space switch (Jon 12-07): no second row. */
  trailing?: ReactNode;
  /** The ✦ AI button beside the search: opens Ask AI with what was typed, as in Explore. */
  onAskAI?: (query: string) => void;
  request?: PublicGraphOpenRequest | null;
  /** A pane beside the graph, such as a Wikipedia article. */
  reader?: ReactNode;
  canExpandWithAI: boolean;
  signedIn: boolean;
  /** An admin can hide a bad topic from everyone. */
  canHide?: boolean;
  noteFor(label: string): string | null;
  onAddToVault(node: PublicGraphNode): { id: string } | { error: string };
  onOpenNote(id: string): void;
  onRead(title: string): void;
  /** Where this person's history in the graph is kept (shown in Settings → History): their account, or this device. */
  trail?: PublicGraphTrail;
}) {
  const [scene, setScene] = useState<PublicTopicScene>(emptyScene);
  // Learn shows roadmaps made in Public as courses; Explore is the graph. Picking topics in order makes a roadmap.
  const [ownMode, setModeState] = useState<"learn" | "explore">(() => roadmaps ? readPublicMapMode() : "explore");
  const mode = wantedMode ?? ownMode;
  const learning = Boolean(roadmaps) && mode === "learn";
  const [activeRoadmap, setActiveRoadmapState] = useState<string | null>(readActivePublicRoadmap);
  const [picking, setPicking] = useState<string[] | null>(null);
  const [pickBusy, setPickBusy] = useState(false);
  const [roadmapsChanged, setRoadmapsChanged] = useState(0);
  function setMode(next: "learn" | "explore") {
    if (onModeChange) onModeChange(next); else { setModeState(next); rememberPublicMapMode(next); }
    if (next === "learn") setPicking(null);
  }
  function setActiveRoadmap(id: string | null) { setActiveRoadmapState(id); rememberActivePublicRoadmap(id); }
  const [details, setDetails] = useState<Record<string, PublicGraphTopic>>({});
  const [selected, setSelected] = useState<string | null>(null);
  /** The row of actions over the selected topic; it folds away once a topic has grown, so its children show. */
  const [actionsOpen, setActionsOpen] = useState(false);
  const [busy, setBusy] = useState<{ id: string; source?: PublicGraphSource; message: string } | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean; noteId?: string; hideId?: string } | null>(null);
  const [recent, setRecent] = useState<PublicGraphNode[] | null>(null);
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, k: 1 });
  const [dragging, setDragging] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const controller = useRef<AbortController | null>(null);
  const positions = useMemo(() => layoutScene(scene), [scene]);
  const edges = useMemo(() => sceneEdges(scene), [scene]);
  const trailRef = useRef(trail);
  trailRef.current = trail;
  // Steps go to your history (Settings → History) quietly; a failed save never interrupts exploring.
  const stepRef = useRef((step: PublicGraphStep) => {
    void trailRef.current?.record({ node: step.node, action: step.action, source: step.source ?? null }).catch(() => undefined);
  });

  const remember = useCallback((topic: PublicGraphTopic) => setDetails((current) => ({ ...current, [topic.node.id]: topic })), []);

  const centerOn = useCallback((point: { x: number; y: number }, k?: number) => {
    setCamera((current) => ({ k: k ?? current.k, x: -point.x * (k ?? current.k), y: -point.y * (k ?? current.k) }));
  }, []);

  const run = useCallback(async (id: string, message: string, work: (signal: AbortSignal) => Promise<void>, source?: PublicGraphSource) => {
    controller.current?.abort();
    const next = new AbortController();
    controller.current = next;
    setBusy({ id, source, message }); setNotice(null);
    try { await work(next.signal); }
    catch (error) {
      if (next.signal.aborted) return;
      setNotice({ text: error instanceof Error ? error.message : "Something went wrong. Try again.", error: true });
    } finally { if (controller.current === next) { controller.current = null; setBusy(null); } }
  }, []);

  /** Starts the graph from one topic, opening what everyone already found around it. */
  const startFrom = useCallback((topic: PublicGraphTopic) => {
    let next = startScene(topic);
    // Show what is already known, so a topic someone explored opens as a sub-graph at once.
    const first = topic.expanded[0];
    if (first) next = openChildren(next, topic, first);
    setScene(next); remember(topic); setSelected(topic.node.id); setActionsOpen(!first); writeRoot(topic.node.id);
    setCamera({ x: 0, y: 0, k: 1 });
    stepRef.current?.({ node: topic.node, action: "open" });
  }, [remember]);

  /** A topic to expand once it is on screen, such as "Explore … with AI" from the search. */
  const [pendingExpand, setPendingExpand] = useState<{ id: string; source: PublicGraphSource } | null>(null);
  const openRequest = useCallback((wanted: { wikidataId?: string; id?: string; query?: string; expand?: PublicGraphSource }) => {
    void run(wanted.id ?? wanted.wikidataId ?? "", wanted.query ? `Finding “${wanted.query}”…` : "Opening the topic…", async (signal) => {
      if (wanted.query && !wanted.id && !wanted.wikidataId) {
        // Words from elsewhere (a map search, an AI topic): open the best public match.
        const found = await searchPublicGraph(wanted.query.slice(0, 120), signal);
        const best = found.shared[0] ? { id: found.shared[0].id } : found.wikipedia[0] ? { wikidataId: found.wikipedia[0].wikidataId } : null;
        if (!best) throw new Error(`No public topic matches “${wanted.query}”.`);
        wanted = { ...best, expand: wanted.expand };
      }
      const topic = wanted.id ? await readPublicGraphTopic(wanted.id, signal) : await openPublicGraphTopic(wanted.wikidataId!, signal);
      startFrom(topic);
      if (wanted.expand) setPendingExpand({ id: topic.node.id, source: wanted.expand });
    });
  }, [run, startFrom]);

  // A topic picked elsewhere (the search box, a Wikipedia link) opens here.
  const handled = useRef<number | null>(null);
  useEffect(() => {
    if (!request || handled.current === request.requestId) return;
    handled.current = request.requestId;
    openRequest(request);
  }, [request, openRequest]);

  // Otherwise come back to the last topic, or show what people explored lately.
  useEffect(() => {
    if (request) return;
    const last = readRoot();
    if (last) openRequest({ id: last });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (scene.rootId || recent) return;
    const abort = new AbortController();
    recentPublicGraphTopics(abort.signal).then(setRecent, () => setRecent([]));
    return () => abort.abort();
  }, [scene.rootId, recent]);

  useEffect(() => () => controller.current?.abort(), []);

  function select(id: string) {
    // Picking a roadmap: each tap adds the topic as the next lesson, or takes it out again.
    // The graph stays still and no row of actions opens, so the next topic is where it was (on a phone,
    // centering pushed the other topics under the banner).
    if (picking) {
      setPicking((current) => current ? current.includes(id) ? current.filter((item) => item !== id) : [...current, id].slice(0, 40) : current);
      setSelected(id); setActionsOpen(false); setNotice(null);
    } else {
      setSelected(id); setActionsOpen(true); setNotice(null);
      // Bring it to the middle so its row of actions has room above it.
      if (positions[id]) centerOn(positions[id]);
    }
    if (details[id]) return;
    const abort = new AbortController();
    readPublicGraphTopic(id, abort.signal).then(remember, () => undefined);
  }

  useEffect(() => {
    if (!pendingExpand || busy || scene.rootId !== pendingExpand.id || !details[pendingExpand.id]) return;
    setPendingExpand(null);
    if (!isOpen(scene, pendingExpand.id, pendingExpand.source)) toggleSource(pendingExpand.id, pendingExpand.source);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingExpand, busy, scene, details]);

  function toggleSource(id: string, source: PublicGraphSource) {
    if (isOpen(scene, id, source)) { setScene((current) => closeChildren(current, id, source)); return; }
    if (source === "ai" && !canExpandWithAI) {
      setNotice({ text: signedIn ? "Expanding with AI is part of the paid plan. Wikipedia and Wikidata are free." : "Sign in to expand with AI. Wikipedia and Wikidata work without an account.", error: true });
      return;
    }
    const known = details[id];
    if (known?.expanded.includes(source)) {
      setScene((current) => openChildren(current, known, source)); setActionsOpen(false);
      stepRef.current?.({ node: known.node, action: "expand", source });
      return;
    }
    void run(id, `Expanding from ${SOURCE_NAMES[source]}…`, async (signal) => {
      const topic = await expandPublicGraphTopic(id, source, { signal, onProgress: (message) => setBusy({ id, source, message }) });
      remember(topic);
      setScene((current) => openChildren(current, topic, source)); setActionsOpen(false);
      stepRef.current?.({ node: topic.node, action: "expand", source });
      if (!topic.children.some((child) => child.via === source)) setNotice({ text: `${SOURCE_NAMES[source]} has no topics around ${topic.node.label}.` });
    }, source);
  }

  async function hideTopic(id: string) {
    const label = scene.nodes[id]?.label ?? "That topic";
    try {
      await hidePublicGraphTopic(id);
      setScene((current) => dropTopic(current, id));
      setDetails((current) => { const next = { ...current }; delete next[id]; return next; });
      setRecent((current) => current?.filter((node) => node.id !== id) ?? current);
      setSelected((current) => current === id ? null : current);
      setNotice({ text: `${label} is hidden for everyone.` });
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : "That topic could not be hidden. Try again.", error: true });
    }
  }

  function addToVault(node: PublicGraphNode) {
    const existing = noteFor(node.label);
    if (existing) { setNotice({ text: `${node.label} is already in your vault.`, noteId: existing }); return; }
    const made = onAddToVault(node);
    if ("error" in made) { setNotice({ text: made.error, error: true }); return; }
    setNotice({ text: `Added ${node.label} to your vault.`, noteId: made.id });
    stepRef.current?.({ node, action: "save" });
  }

  async function makeRoadmap(title: string) {
    if (!picking || picking.length < 2) return;
    const labels = picking.map((id) => scene.nodes[id]?.label ?? details[id]?.node.label).filter(Boolean);
    const name = title || `${labels[0]} to ${labels.at(-1)}`.slice(0, 120);
    setPickBusy(true);
    try {
      const made = await createPublicRoadmap(name, picking);
      setPicking(null); setActiveRoadmap(made.roadmap.id); setRoadmapsChanged((count) => count + 1); setMode("learn");
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : "That roadmap could not be made. Try again.", error: true });
    } finally { setPickBusy(false); }
  }

  /** A lesson's "Add to my vault": the note made from the topic, or the one already there. */
  function addTopicNote(node: PublicGraphNode): { id: string; existed: boolean } | { error: string } {
    const existing = noteFor(node.label);
    if (existing) return { id: existing, existed: true };
    const made = onAddToVault(node);
    if ("error" in made) return made;
    stepRef.current?.({ node, action: "save" });
    return { id: made.id, existed: false };
  }

  // Panning with a finger or the mouse, pinching or the wheel to zoom.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ start: Camera; x: number; y: number; distance?: number } | null>(null);
  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button, input, a")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = [...pointers.current.values()];
    gesture.current = { start: camera, x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
      distance: points.length > 1 ? Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) : undefined };
    setDragging(true);
  }
  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId) || !gesture.current) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = [...pointers.current.values()];
    const x = points.reduce((sum, p) => sum + p.x, 0) / points.length, y = points.reduce((sum, p) => sum + p.y, 0) / points.length;
    const { start, distance } = gesture.current;
    const k = distance && points.length > 1 ? clamp(start.k * Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) / distance) : start.k;
    setCamera({ k, x: start.x * (k / start.k) + (x - gesture.current.x), y: start.y * (k / start.k) + (y - gesture.current.y) });
  }
  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const moved = gesture.current && Math.hypot(camera.x - gesture.current.start.x, camera.y - gesture.current.start.y) > 4;
    pointers.current.delete(event.pointerId);
    if (!pointers.current.size) { gesture.current = null; setDragging(false); if (!moved && !(event.target as HTMLElement).closest("button")) setActionsOpen(false); }
    else {
      const points = [...pointers.current.values()];
      gesture.current = { start: camera, x: points[0].x, y: points[0].y };
    }
  }
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const box = stage.getBoundingClientRect();
      const px = event.clientX - box.left - box.width / 2, py = event.clientY - box.top - box.height / 2;
      setCamera((current) => {
        if (!event.ctrlKey && Math.abs(event.deltaX) + Math.abs(event.deltaY) > 0 && event.deltaMode === 0 && !Number.isInteger(event.deltaY)) {
          return { ...current, x: current.x - event.deltaX, y: current.y - event.deltaY };
        }
        const k = clamp(current.k * Math.exp(-event.deltaY * 0.0015));
        return { k, x: px - (px - current.x) * (k / current.k), y: py - (py - current.y) * (k / current.k) };
      });
    };
    stage.addEventListener("wheel", wheel, { passive: false });
    return () => stage.removeEventListener("wheel", wheel);
  }, [scene.rootId]);

  // After an expansion, bring the topic that grew into the middle.
  const lastGrown = useRef<string | null>(null);
  useEffect(() => {
    if (!selected || !positions[selected] || busy) return;
    const open = scene.open[selected]?.length ?? 0;
    const key = `${selected}:${open}`;
    if (lastGrown.current === key) return;
    lastGrown.current = key;
    if (!open) return;
    // Fit the topic that grew and its children on screen, zooming out on a phone if needed.
    const ids = [selected, ...treeChildren(scene, selected)];
    const points = ids.map((id) => positions[id]).filter(Boolean);
    const box = stageRef.current?.getBoundingClientRect();
    const minX = Math.min(...points.map((p) => p.x)), maxX = Math.max(...points.map((p) => p.x));
    const minY = Math.min(...points.map((p) => p.y)), maxY = Math.max(...points.map((p) => p.y));
    // Labels keep a readable size on screen however far this zooms out (PublicGraph.css), so the
    // room they need is in screen pixels: about 60 to each side of a dot, 30 above, 50 below.
    const k = box ? Math.max(0.35, Math.min(1, (box.width - 120) / Math.max(1, maxX - minX), (box.height - 80) / Math.max(1, maxY - minY))) : 1;
    centerOn({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 + 10 / k }, k);
  }, [selected, positions, scene, busy, centerOn]);

  const selectedNode = selected && onScreen(scene, selected) ? scene.nodes[selected] : null;
  const selectedPoint = selectedNode ? positions[selectedNode.id] : null;
  const path = selected ? pathTo(scene, selected) : [];

  return <section className={`public-graph${reader ? " has-reader" : ""}`} aria-label="Public topics">
    <div className="public-graph-main">
      <header className="public-graph-header">
        {leading}
        {roadmaps && !layoutMenu ? <MapModeSwitch mode={learning ? "learn" : "explore"} onChange={setMode} /> : null}
        {trailing}
        {learning || layoutMenu || trailing ? null : <PublicGraphSearch onPick={(wanted) => openRequest(wanted)} canExpandWithAI={canExpandWithAI} signedIn={signedIn} onAskAI={onAskAI} />}
      </header>
      {/* The same second row as My notes: Layout, then the topic search and AI. */}
      {layoutMenu && !trailing && (learning || !browse) ? <div className="public-graph-bar">{layoutMenu}
        {learning ? null : <PublicGraphSearch onPick={(wanted) => openRequest(wanted)} canExpandWithAI={canExpandWithAI} signedIn={signedIn} onAskAI={onAskAI} />}</div> : null}
      {learning ? <PublicLearn activeId={activeRoadmap} onActive={setActiveRoadmap} refreshKey={roadmapsChanged}
        onPick={() => { setMode("explore"); setPicking([]); setActionsOpen(false); setNotice(null); onShowGraph?.(); }}
        canUseAI={canExpandWithAI} signedIn={signedIn} canHide={canHide}
        startTopic={selected ? scene.nodes[selected] ?? details[selected]?.node ?? null : scene.rootId ? scene.nodes[scene.rootId] ?? null : null}
        onAddToVault={roadmaps?.onAddRoadmap ?? null} onAddTopic={addTopicNote} onOpenNote={onOpenNote} onRead={onRead}
        onExplore={(node) => { setMode("explore"); openRequest({ id: node.id }); onShowGraph?.(); }} /> : browse ? <div className="public-graph-browse">{browse}</div> : <>
      {path.length > 1 ? <nav className="public-graph-path" aria-label="Path">
        {path.map((id, index) => <span key={id}>{index ? <span aria-hidden="true">›</span> : null}
          {index === path.length - 1 ? <span aria-current="page">{scene.nodes[id]?.label}</span>
            : <button type="button" onClick={() => { select(id); centerOn(positions[id]); }}>{scene.nodes[id]?.label}</button>}
        </span>)}
      </nav> : null}
      {scene.rootId ? <div ref={stageRef} className={`public-graph-stage${dragging ? " is-dragging" : ""}`}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onKeyDown={(event) => { if (event.key === "Escape") setActionsOpen(false); }}>
        <div className="public-graph-world" style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.k})`, "--pg-k": camera.k } as CSSProperties}>
          <svg className="public-graph-edges" aria-hidden="true" overflow="visible" width="1" height="1">
            {edges.map((edge) => {
              const a = positions[edge.from], b = positions[edge.to];
              if (!a || !b) return null;
              const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
              return <path key={`${edge.from}-${edge.to}`} className={`is-${edge.source}${edge.cross ? " is-cross" : ""}`}
                d={`M${a.x} ${a.y} Q${mx + (a.y - b.y) * 0.12} ${my + (b.x - a.x) * 0.12} ${b.x} ${b.y}`} />;
            })}
          </svg>
          {Object.entries(positions).map(([id, point]) => {
            const node = scene.nodes[id];
            if (!node) return null;
            const known = details[id];
            const hasMore = Boolean(known && known.expanded.some((source) => !isOpen(scene, id, source)));
            return <button key={id} type="button" className={`public-graph-node is-${node.source}${id === scene.rootId ? " is-root" : ""}${id === selected ? " is-selected" : ""}${scene.open[id]?.length ? " is-open" : ""}${hasMore ? " has-more" : ""}${busy?.id === id ? " is-busy" : ""}`}
              style={{ left: point.x, top: point.y }}
              aria-pressed={id === selected} title={[node.description, scene.relationOf[id]].filter(Boolean).join(" · ") || undefined}
              onClick={() => select(id)}>
              <span className="public-graph-dot" aria-hidden="true" />
              {picking?.includes(id) ? <span className="public-graph-pick" aria-label={`Lesson ${picking.indexOf(id) + 1}`}>{picking.indexOf(id) + 1}</span> : null}
              <span className="public-graph-label">{node.label}</span>
            </button>;
          })}
          {selectedNode && selectedPoint && actionsOpen ? <div className="public-graph-actions-anchor" style={{ left: selectedPoint.x, top: selectedPoint.y, transform: `scale(${1 / camera.k})` }}>
          <div className="public-graph-actions" role="toolbar" aria-label={`${selectedNode.label} actions`}>
            <button type="button" aria-label="Add to my vault" title="Add to my vault" onClick={() => addToVault(selectedNode)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l4 4v14H6z" /><path d="M12 10v7M8.5 13.5h7" /></svg>
            </button>
            {(["wikipedia", "wikidata", "ai"] as const).map((source) => {
              const unavailable = (source === "wikidata" && !selectedNode.wikidataId) || (source === "wikipedia" && selectedNode.source === "ai");
              if (unavailable) return null;
              const open = isOpen(scene, selectedNode.id, source);
              const ready = details[selectedNode.id]?.expanded.includes(source);
              const label = open ? `Hide ${SOURCE_NAMES[source]} topics` : source === "ai" ? "Expand with AI" : `Expand from ${SOURCE_NAMES[source]}`;
              return <button key={source} type="button" className={`is-${source}${ready ? " is-ready" : ""}`} aria-label={label} title={ready && !open ? `${label} (already explored)` : label}
                aria-pressed={open} disabled={busy?.id === selectedNode.id && busy.source === source} onClick={() => toggleSource(selectedNode.id, source)}>
                {source === "wikipedia" ? <span className="public-graph-w" aria-hidden="true">W</span>
                  : source === "wikidata" ? <svg viewBox="0 0 22 16" aria-hidden="true" className="public-graph-wd"><rect x="0" y="0" width="2" height="16" /><rect x="4" y="0" width="4" height="16" /><rect x="10" y="0" width="4" height="16" /><rect x="16" y="0" width="2" height="16" /><rect x="20" y="0" width="2" height="16" /></svg>
                  : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /></svg>}
              </button>;
            })}
            {selectedNode.source === "wikipedia" ? <button type="button" aria-label="Read on Wikipedia" title="Read on Wikipedia" onClick={() => onRead(selectedNode.label)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h7a2 2 0 012 2v13a2 2 0 00-2-2H3zM21 5h-7a2 2 0 00-2 2v13a2 2 0 012-2h7z" /></svg>
            </button> : null}
            {canHide ? <button type="button" className="is-hide" aria-label="Hide for everyone…" title="Hide for everyone…" onClick={() => setNotice({ text: `Hide ${selectedNode.label} for everyone? It stops showing in search, recent topics and expansions.`, hideId: selectedNode.id })}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z" /><circle cx="12" cy="12" r="2.5" /><path d="M4 20L20 4" /></svg>
            </button> : null}
          </div></div> : null}
        </div>
      </div> : <PublicGraphStart recent={recent} busy={Boolean(busy)} onOpen={(id) => openRequest({ id })} />}
      {busy || notice || picking ? <div className="public-graph-status" aria-live="polite">
        {picking ? <MapPathPickBanner topics minimum={2} busy={pickBusy} count={picking.length} onCancel={() => setPicking(null)} onDone={(title) => void makeRoadmap(title)} /> : null}
        {busy ? <div className="public-graph-notice" role="status"><span className="public-graph-spinner" aria-hidden="true" />{busy.message}
          <button type="button" onClick={() => controller.current?.abort()}>Cancel</button></div> : null}
        {notice ? <div className={`public-graph-notice${notice.error ? " is-error" : ""}`} role={notice.error ? "alert" : "status"}>{notice.text}
          {notice.noteId ? <button type="button" onClick={() => onOpenNote(notice.noteId!)}>Open</button> : null}
          {notice.hideId ? <button type="button" className="is-danger" onClick={() => void hideTopic(notice.hideId!)}>Hide</button> : null}
          <button type="button" aria-label="Dismiss" title="Dismiss" onClick={() => setNotice(null)}>×</button></div> : null}
      </div> : null}
      {scene.rootId ? <button type="button" className="public-graph-center" aria-label="Center the graph" title="Center the graph"
        onClick={() => centerOn(selectedPoint ?? { x: 0, y: 0 }, 1)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></svg>
      </button> : null}
      </>}
    </div>
    {reader}
  </section>;
}

const clamp = (k: number) => Math.min(2.5, Math.max(0.3, k));

function PublicGraphStart({ recent, busy, onOpen }: { recent: PublicGraphNode[] | null; busy: boolean; onOpen(id: string): void }) {
  return <div className="public-graph-start">
    <h2>Explore any public topic</h2>
    <p>Search (the magnifier at the top), then pick a topic to grow it from Wikipedia, Wikidata or AI. What you open is shared with everyone exploring here, and nothing lands in your vault unless you add it.</p>
    {recent?.length ? <>
      <h3>Explored lately</h3>
      <div className="public-graph-recent">
        {recent.map((node) => <button key={node.id} type="button" disabled={busy} onClick={() => onOpen(node.id)}>
          <span className={`public-graph-dot is-${node.source}`} aria-hidden="true" />{node.label}
        </button>)}
      </div>
    </> : null}
  </div>;
}

/**
 * "Explore any public topic…", laid out like Explore's search in My notes: one box with ✦ AI beside it, and
 * below it AI (open the closest topic and have AI expand it), topics already in the shared graph, and Wikipedia.
 */
function PublicGraphSearch({ onPick, canExpandWithAI, signedIn, onAskAI }: {
  onPick(wanted: { id?: string; wikidataId?: string; query?: string; expand?: PublicGraphSource }): void;
  canExpandWithAI: boolean;
  signedIn: boolean;
  onAskAI?: (query: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<(PublicGraphSearchResult & { query: string }) | null>(null);
  const [error, setError] = useState("");
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) { setResults(null); setError(""); return; }
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      setSearching(true);
      searchPublicGraph(text, abort.signal).then((found) => { setResults({ ...found, query: text }); setError(""); },
        (failure) => { if (!abort.signal.aborted) setError(failure instanceof Error ? failure.message : "Search failed."); })
        .finally(() => { if (!abort.signal.aborted) setSearching(false); });
    }, 250);
    return () => { window.clearTimeout(timer); abort.abort(); };
  }, [query]);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open]);
  const pick = (wanted: { id?: string; wikidataId?: string; query?: string; expand?: PublicGraphSource }) => { onPick(wanted); setOpen(false); setQuery(""); setResults(null); };
  const typed = query.trim();
  const first = results?.shared[0] ? { id: results.shared[0].id } : results?.wikipedia[0] ? { wikidataId: results.wikipedia[0].wikidataId } : null;
  const askAi = () => { if (canExpandWithAI && typed.length >= 2) pick({ ...(first ?? { query: typed }), expand: "ai" }); };
  return <form ref={ref} className={`explore-topic-search public-graph-search${onAskAI ? " has-ai" : ""}`} role="search" onSubmit={(event) => { event.preventDefault(); if (first) pick(first); }}>
    <input type="search" value={query} placeholder="Explore any public topic…" aria-label="Explore any public topic" maxLength={120} enterKeyHint="search"
      onChange={(event) => { setQuery(event.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
      onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); if (query) setQuery(""); else { setOpen(false); event.currentTarget.blur(); } } }} />
    {onAskAI ? <button type="button" className="explore-topic-ai" aria-label="Ask AI" title="Ask AI"
      onClick={() => { const question = typed; setQuery(""); setResults(null); setOpen(false); onAskAI(question); }}>
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3ZM18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z" /></svg>
      <span>AI</span>
    </button> : null}
    {open && typed.length >= 2 ? <div className="explore-topic-results public-graph-results" role="listbox" aria-label="Public topics">
      <section className="is-ai" aria-label="AI">
        <h3><span className="explore-topic-badge is-ai" aria-hidden="true">✦</span>AI</h3>
        <button type="button" role="option" aria-selected={false} disabled={!canExpandWithAI} onClick={askAi}
          title={canExpandWithAI ? "Opens the closest topic and asks AI for its sub-topics. Uses AI credit." : undefined}>
          <strong>Explore “{typed}” with AI</strong>
          <small>{canExpandWithAI ? "Sub-topics from AI, each one opens further. Uses AI credit." : signedIn ? "Needs a membership with AI turned on." : "Sign in to explore with AI."}</small>
        </button>
      </section>
      {results?.shared.length ? <section className="is-shared" aria-label="In the public graph">
        <h3><span className="explore-topic-badge is-shared" aria-hidden="true">●</span>In the public graph</h3>
        {results.shared.map((node) => <button type="button" role="option" aria-selected={false} key={node.id} onClick={() => pick({ id: node.id })}>
          <strong>{node.label}</strong>{node.description ? <small>{node.description}</small> : null}</button>)}
      </section> : null}
      <section className="is-wikipedia" aria-label="Wikipedia">
        <h3><span className="explore-topic-badge is-wikipedia" aria-hidden="true">W</span>Wikipedia</h3>
        {results?.wikipedia.map((item) => <button type="button" role="option" aria-selected={false} key={item.wikidataId} onClick={() => pick({ wikidataId: item.wikidataId })}>
          <strong>{item.label}</strong>{item.description ? <small>{item.description}</small> : null}</button>)}
        {error ? <p role="alert">{error}</p> : null}
        {!error && (searching || !results || results.query !== typed) && !results?.wikipedia.length ? <p role="status">Searching…</p> : null}
        {!error && !searching && results?.query === typed && !results.wikipedia.length && !results.shared.length ? <p role="status">No public topic matches.</p> : null}
      </section>
    </div> : null}
  </form>;
}
