import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import {
  expandPublicGraphTopic, hidePublicGraphTopic, openPublicGraphTopic, readPublicGraphTopic, recentPublicGraphTopics, searchPublicGraph,
  type PublicGraphNode, type PublicGraphSearchResult, type PublicGraphSource, type PublicGraphTopic, type PublicGraphTrail, type PublicGraphTrailStep,
} from "../lib/publicGraphApi";
import { closeChildren, dropTopic, emptyScene, isOpen, layoutScene, onScreen, openChildren, pathTo, sceneEdges, startScene, treeChildren, type PublicTopicScene } from "../lib/publicTopicGraph";
import "./PublicGraph.css";

const ROOT_KEY = "margin-chat:public-graph-root";
const readRoot = () => { try { return window.localStorage.getItem(ROOT_KEY); } catch { return null; } };
const writeRoot = (id: string) => { try { window.localStorage.setItem(ROOT_KEY, id); } catch { /* Only a convenience. */ } };

export interface PublicGraphOpenRequest { wikidataId?: string; id?: string; query?: string; requestId: number }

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

/** A phone keeps the Public header to one row, so the search box is short. */
const narrowScreen = () => typeof window !== "undefined" && Boolean(window.matchMedia?.("(max-width: 640px)").matches);

const SOURCE_NAMES: Record<PublicGraphSource, string> = { wikipedia: "Wikipedia", wikidata: "Wikidata", ai: "AI" };
type Camera = { x: number; y: number; k: number };

/**
 * The Public space: one graph of public topics that every visitor grows. Tap a topic for one row
 * of actions: add it to your vault, expand it from Wikipedia, Wikidata or AI into the topics
 * around it, or read it. Nothing here is drawn on your own map.
 */
export default function PublicGraph({ leading, request, reader, canExpandWithAI, signedIn, canHide = false, noteFor, onAddToVault, onOpenNote, onRead, trail }: {
  leading?: ReactNode;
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
  /** Where this person's own trail through the graph is kept: their account, or this browser. */
  trail?: PublicGraphTrail;
}) {
  const [scene, setScene] = useState<PublicTopicScene>(emptyScene);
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
  const [trailOpen, setTrailOpen] = useState(false);
  const [trailCount, setTrailCount] = useState(0);
  const trailRef = useRef(trail);
  trailRef.current = trail;
  // Steps are saved quietly; a failed save never interrupts exploring.
  const stepRef = useRef((step: PublicGraphStep) => {
    setTrailCount((count) => count + 1);
    void trailRef.current?.record({ node: step.node, action: step.action, source: step.source ?? null }).catch(() => undefined);
  });
  useEffect(() => {
    const abort = new AbortController();
    trail?.read(abort.signal).then((steps) => setTrailCount(steps.length), () => undefined);
    return () => abort.abort();
  }, [trail]);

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

  const openRequest = useCallback((wanted: { wikidataId?: string; id?: string; query?: string }) => {
    void run(wanted.id ?? wanted.wikidataId ?? "", wanted.query ? `Finding “${wanted.query}”…` : "Opening the topic…", async (signal) => {
      if (wanted.query && !wanted.id && !wanted.wikidataId) {
        // Words from elsewhere (a map search, an AI topic): open the best public match.
        const found = await searchPublicGraph(wanted.query.slice(0, 120), signal);
        const best = found.shared[0] ? { id: found.shared[0].id } : found.wikipedia[0] ? { wikidataId: found.wikipedia[0].wikidataId } : null;
        if (!best) throw new Error(`No public topic matches “${wanted.query}”.`);
        wanted = best;
      }
      const topic = wanted.id ? await readPublicGraphTopic(wanted.id, signal) : await openPublicGraphTopic(wanted.wikidataId!, signal);
      startFrom(topic);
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
    setSelected(id); setActionsOpen(true); setNotice(null);
    // Bring it to the middle so its row of actions has room above it.
    if (positions[id]) centerOn(positions[id]);
    if (details[id]) return;
    const abort = new AbortController();
    readPublicGraphTopic(id, abort.signal).then(remember, () => undefined);
  }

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
    const minX = Math.min(...points.map((p) => p.x)) - 70, maxX = Math.max(...points.map((p) => p.x)) + 70;
    const minY = Math.min(...points.map((p) => p.y)) - 40, maxY = Math.max(...points.map((p) => p.y)) + 50;
    const k = box ? Math.max(0.55, Math.min(1, (box.width - 24) / (maxX - minX), (box.height - 24) / (maxY - minY))) : 1;
    centerOn({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 }, k);
  }, [selected, positions, scene, busy, centerOn]);

  const selectedNode = selected && onScreen(scene, selected) ? scene.nodes[selected] : null;
  const selectedPoint = selectedNode ? positions[selectedNode.id] : null;
  const path = selected ? pathTo(scene, selected) : [];

  return <section className={`public-graph${reader ? " has-reader" : ""}`} aria-label="Public topics">
    <div className="public-graph-main">
      <header className="public-graph-header">
        {leading}
        <PublicGraphSearch onPick={(wanted) => openRequest(wanted)} />
      </header>
      {path.length > 1 ? <nav className="public-graph-path" aria-label="Path">
        {path.map((id, index) => <span key={id}>{index ? <span aria-hidden="true">›</span> : null}
          {index === path.length - 1 ? <span aria-current="page">{scene.nodes[id]?.label}</span>
            : <button type="button" onClick={() => { select(id); centerOn(positions[id]); }}>{scene.nodes[id]?.label}</button>}
        </span>)}
      </nav> : null}
      {scene.rootId ? <div ref={stageRef} className={`public-graph-stage${dragging ? " is-dragging" : ""}`}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onKeyDown={(event) => { if (event.key === "Escape") setActionsOpen(false); }}>
        <div className="public-graph-world" style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.k})` }}>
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
      {busy || notice ? <div className="public-graph-status" aria-live="polite">
        {busy ? <div className="public-graph-notice" role="status"><span className="public-graph-spinner" aria-hidden="true" />{busy.message}
          <button type="button" onClick={() => controller.current?.abort()}>Cancel</button></div> : null}
        {notice ? <div className={`public-graph-notice${notice.error ? " is-error" : ""}`} role={notice.error ? "alert" : "status"}>{notice.text}
          {notice.noteId ? <button type="button" onClick={() => onOpenNote(notice.noteId!)}>Open</button> : null}
          {notice.hideId ? <button type="button" className="is-danger" onClick={() => void hideTopic(notice.hideId!)}>Hide</button> : null}
          <button type="button" aria-label="Dismiss" title="Dismiss" onClick={() => setNotice(null)}>×</button></div> : null}
      </div> : null}
      {trail ? <button type="button" className="public-graph-trail-button" aria-expanded={trailOpen} onClick={() => setTrailOpen((open) => !open)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="18" r="2" /><circle cx="19" cy="6" r="2" /><path d="M7 17c6-1 4-9 10-10" /></svg>
        Your trail{trailCount ? ` · ${Math.min(trailCount, 999)}` : ""}
      </button> : null}
      {trail && trailOpen ? <PublicGraphTrailSheet trail={trail} signedIn={signedIn} onClose={() => setTrailOpen(false)} onCleared={() => setTrailCount(0)}
        onOpen={(node) => {
          setTrailOpen(false);
          if (onScreen(scene, node.id)) select(node.id); else openRequest({ id: node.id });
        }} /> : null}
      {scene.rootId ? <button type="button" className="public-graph-center" aria-label="Center the graph" title="Center the graph"
        onClick={() => centerOn(selectedPoint ?? { x: 0, y: 0 }, 1)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></svg>
      </button> : null}
    </div>
    {reader}
  </section>;
}

const clamp = (k: number) => Math.min(2.5, Math.max(0.3, k));

function PublicGraphStart({ recent, busy, onOpen }: { recent: PublicGraphNode[] | null; busy: boolean; onOpen(id: string): void }) {
  return <div className="public-graph-start">
    <h2>Explore any public topic</h2>
    <p>Search above, then tap a topic to grow it from Wikipedia, Wikidata or AI. What you open is shared with everyone exploring here, and nothing lands in your vault unless you add it.</p>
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

function PublicGraphSearch({ onPick }: { onPick(wanted: { id?: string; wikidataId?: string }): void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PublicGraphSearchResult | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) { setResults(null); setError(""); return; }
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      searchPublicGraph(text, abort.signal).then((found) => { setResults(found); setError(""); },
        (failure) => { if (!abort.signal.aborted) setError(failure instanceof Error ? failure.message : "Search failed."); });
    }, 250);
    return () => { window.clearTimeout(timer); abort.abort(); };
  }, [query]);
  const pick = (wanted: { id?: string; wikidataId?: string }) => { onPick(wanted); setOpen(false); setQuery(""); setResults(null); };
  const first = results?.shared[0] ? { id: results.shared[0].id } : results?.wikipedia[0] ? { wikidataId: results.wikipedia[0].wikidataId } : null;
  return <form className="public-graph-search" role="search" onSubmit={(event) => { event.preventDefault(); if (first) pick(first); }}>
    <input type="search" value={query} placeholder={narrowScreen() ? "Explore topics…" : "Explore any public topic…"} aria-label="Explore any public topic" maxLength={120}
      onChange={(event) => { setQuery(event.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
      onKeyDown={(event) => { if (event.key === "Escape") { setOpen(false); event.currentTarget.blur(); } }} />
    {open && (results || error) ? <div className="public-graph-results">
      {error ? <p role="alert">{error}</p> : null}
      {results?.shared.length ? <><h3>In the public graph</h3>{results.shared.map((node) => <button type="button" key={node.id} onClick={() => pick({ id: node.id })}>
        <span className={`public-graph-dot is-${node.source}`} aria-hidden="true" /><span>{node.label}<small>{node.description}</small></span></button>)}</> : null}
      {results?.wikipedia.length ? <><h3>Wikipedia</h3>{results.wikipedia.map((item) => <button type="button" key={item.wikidataId} onClick={() => pick({ wikidataId: item.wikidataId })}>
        <span className="public-graph-dot is-wikipedia" aria-hidden="true" /><span>{item.label}<small>{item.description}</small></span></button>)}</> : null}
      {results && !results.shared.length && !results.wikipedia.length ? <p>No public topics match.</p> : null}
    </div> : null}
  </form>;
}

const ACTION_WORDS: Record<PublicGraphTrailStep["action"], string> = { open: "opened", expand: "expanded", save: "added to vault" };

function dayName(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Earlier";
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(date); day.setHours(0, 0, 0, 0);
  const days = Math.round((today.getTime() - day.getTime()) / 86_400_000);
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: date.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}

/** Your own path through the public graph, newest first, private to you. Tap a step to go back to it. */
function PublicGraphTrailSheet({ trail, signedIn, onOpen, onClose, onCleared }: {
  trail: PublicGraphTrail; signedIn: boolean; onOpen(node: PublicGraphNode): void; onClose(): void; onCleared(): void;
}) {
  const [steps, setSteps] = useState<PublicGraphTrailStep[] | null>(null);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    trail.read(abort.signal).then(setSteps, (failure) => { if (!abort.signal.aborted) setError(failure instanceof Error ? failure.message : "Your trail could not be loaded."); });
    return () => abort.abort();
  }, [trail]);
  // Repeated opens of the same topic in a row read as one step.
  const shown = (steps ?? []).filter((step, index, list) => !(index > 0 && list[index - 1].node.id === step.node.id && list[index - 1].action === step.action && step.action === "open"));
  const groups: { day: string; steps: PublicGraphTrailStep[] }[] = [];
  for (const step of shown) {
    const day = dayName(step.visitedAt);
    if (groups.at(-1)?.day === day) groups.at(-1)!.steps.push(step); else groups.push({ day, steps: [step] });
  }
  return <section className="public-graph-trail" aria-label="Your trail" onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
    <header>
      <h2>Your trail</h2>
      <button type="button" aria-label="Close your trail" title="Close" onClick={onClose}>×</button>
    </header>
    <p className="public-graph-trail-note">Only you can see this. {signedIn ? "It's kept with your account." : "It's kept on this device."}</p>
    {error ? <p role="alert">{error}</p> : steps === null ? <p role="status">Loading your trail…</p> : !shown.length ? <p>Nothing yet. Topics you open, expand or add to your vault show up here.</p> : null}
    <div className="public-graph-trail-list">
      {groups.map((group) => <div key={group.day}>
        <h3>{group.day}</h3>
        {group.steps.map((step, index) => <button type="button" key={`${step.visitedAt}-${index}`} onClick={() => onOpen(step.node)}>
          <span className={`public-graph-dot is-${step.node.source}`} aria-hidden="true" />
          <span className="public-graph-trail-label">{step.node.label}</span>
          <small>{new Date(step.visitedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })} · {ACTION_WORDS[step.action]}{step.action === "expand" && step.source ? ` from ${SOURCE_NAMES[step.source]}` : ""}</small>
        </button>)}
      </div>)}
    </div>
    {shown.length ? <footer>
      {confirming ? <>
        <span>Clear your whole trail?</span>
        <button type="button" className="is-danger" onClick={() => { void trail.clear().then(() => { setSteps([]); setConfirming(false); onCleared(); }, (failure) => setError(failure instanceof Error ? failure.message : "Your trail could not be cleared.")); }}>Clear</button>
        <button type="button" onClick={() => setConfirming(false)}>Keep it</button>
      </> : <button type="button" onClick={() => setConfirming(true)}>Clear my trail…</button>}
    </footer> : null}
  </section>;
}
