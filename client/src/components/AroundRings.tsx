import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AROUND_PUBLIC_LIMIT, ringPoints, sameTopicName, topicQuery, wikipediaTitlesIn, type AroundNeighbour } from "../lib/aroundRings";
import type { BrowseNode } from "../lib/exploreSources";
import type { PublicTopic } from "../lib/publicKnowledge";
import { expandWikipediaTopic, findWikipediaTopic, resolveWikipediaTitles, wikipediaTitle } from "../lib/wikipedia";
import { useCirclesCamera, useSize } from "./exploreCamera";
import type { ExplorePublicActions } from "./ExplorePublic";
import ExploreTopicSearch, { type TopicVia } from "./ExploreTopicSearch";
import "./ExploreLibrary.css";

/** Topics found around a note or a topic, kept for this visit so moving back and forth doesn't ask again. */
const wikiCache = new Map<string, PublicTopic[]>();
const aiCache = new Map<string, PublicTopic[]>();
function remember(cache: Map<string, PublicTopic[]>, key: string, topics: PublicTopic[]) {
  cache.set(key, topics);
  while (cache.size > 80) cache.delete(cache.keys().next().value!);
}

/** Wikipedia topics around a note: the article it links to, or the one its title names, and that article's main links. */
async function publicTopicsFor(title: string, text: string, signal: AbortSignal): Promise<PublicTopic[]> {
  const linked = wikipediaTitlesIn(text);
  let base: PublicTopic | null = null;
  if (linked.length) base = (await resolveWikipediaTitles([linked[0]], signal)).get(linked[0]) ?? null;
  const query = topicQuery(title);
  // Only an article the title really names: a search hit for "Second note" is the Second Boer War, not this note.
  if (!base && query.length >= 2) base = await findWikipediaTopic(query, signal).then((topic) => topic && sameTopicName(topic.label, query) ? topic : null);
  if (!base) return [];
  const expansion = await expandWikipediaTopic(base, 0, signal);
  return [expansion.topic, ...expansion.topics];
}

/** The topics a topic's Wikipedia article links to, the topic itself first; nothing when it has no article. */
async function topicsAround(topic: PublicTopic, via: TopicVia, signal: AbortSignal): Promise<PublicTopic[]> {
  let base: PublicTopic | null = topic;
  // A topic AI named may have no article: look for one that has its exact name.
  if (via === "ai" || !topic.wikipediaUrl) base = await findWikipediaTopic(topic.label, signal).then((found) => found && sameTopicName(found.label, topic.label) ? found : null).catch(() => null);
  if (!base) return [];
  const expansion = await expandWikipediaTopic(base, 0, signal);
  return [expansion.topic, ...expansion.topics];
}

function articleOf(topic: PublicTopic) {
  return wikipediaTitle(topic.wikipediaUrl)?.replaceAll("_", " ") ?? topic.label;
}
function nodeOf(topic: PublicTopic, article?: string): BrowseNode {
  return { id: `around:${topic.id}`, label: topic.label, kind: "article", weight: 1, ...(article ? { article } : {}), ...(topic.description ? { summary: topic.description } : {}) };
}

const ICON: Record<string, ReactNode> = {
  back: <path d="M15 6l-6 6 6 6" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  read: <path d="M4 5.5C6.5 4.5 9.5 4.5 12 6c2.5-1.5 5.5-1.5 8-.5V19c-2.5-1-5.5-1-8 .5-2.5-1.5-5.5-1.5-8-.5V5.5ZM12 6v13.5" />,
  keep: <path d="M6 4h12v16l-6-4-6 4V4ZM12 8v5M9.5 10.5h5" />,
  open: <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />,
  note: <path d="M6 3h8l4 4v14H6V3ZM14 3v4h4M9 13h6M12 10v6" />,
  roadmap: <path d="M5 19c3 0 3-5 7-5s4-5 7-5M5 19h.01M19 9h.01M5 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM19 7a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z" />,
  ai: <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3ZM18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z" />,
  details: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v6M12 7.5v.01" />,
};
const icon = (name: string) => <svg aria-hidden="true" viewBox="0 0 24 24">{ICON[name]}</svg>;

const AROUND_ZOOM = { min: 0.35, max: 2.5 };
const HOME = { x: 0, y: 0, k: 1 };
/** A curved line from the middle out to a node: it leaves sideways and arrives sideways. */
function edgePath(x1: number, y1: number, x2: number, y2: number) {
  const bend = (x2 - x1) / 2;
  return `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`;
}

interface Step { topic: PublicTopic; via: TopicVia }
interface Ringed { topic: PublicTopic; via: TopicVia }

/**
 * Explore around one note, or around any topic: the middle, your notes on the inner ring (linked to
 * the note, or about the topic), and topics on the outer ring: linked Wikipedia articles (W) and
 * sub-topics from AI (✦), marked apart. Tapping a topic walks there; the trail walks back.
 * Without a note (`center`), it starts at `start` and the first step back closes it.
 */
export default function AroundRings({ center, start, neighbours = [], titleOf, textOf, notesAbout, leading, actions, reader, onSelect, onExit, onAskAI, search = true }: {
  center?: { id: string; title: string };
  /** A topic to start from, when exploring from search rather than around a note. */
  start?: { topic: PublicTopic; via: TopicVia; requestId: number };
  neighbours?: AroundNeighbour[];
  titleOf: (id: string) => string;
  /** The note's text, to find the Wikipedia articles it links to. */
  textOf: (id: string) => string;
  /** Your notes about a topic, best first. */
  notesAbout?: (label: string) => string[];
  leading?: ReactNode;
  actions: ExplorePublicActions;
  reader?: ReactNode;
  /** Moves the middle to a note (or opens it beside the page, where the map sits beside one). */
  onSelect: (id: string) => void;
  /** Closes topic exploring that has no note to go back to. */
  onExit?: () => void;
  /** The ✦ AI button beside "Explore any topic…". */
  onAskAI?: (query: string) => void;
  /** Its own "Explore any topic…" box; off where the Map's magnifier opens the full search instead. */
  search?: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [ref, size, element] = useSize<HTMLDivElement>();
  // Pannable like Canvas: drag, or scroll with two fingers; pinch or Ctrl/⌘+scroll zooms.
  const { camera, setCamera, fly, handlers, dragged } = useCirclesCamera(element, AROUND_ZOOM, { wheelPans: true });
  /** Topics walked to, in order; the last one is in the middle. */
  const [trail, setTrail] = useState<Step[]>(() => start ? [{ topic: start.topic, via: start.via }] : []);
  useEffect(() => { setTrail(start ? [{ topic: start.topic, via: start.via }] : []); }, [center?.id, start?.requestId]);
  const step = trail.at(-1) ?? null;
  const topic = step?.topic ?? null;
  const key = topic ? `topic\n${topic.id}\n${step!.via}` : center ? `${center.id}\n${center.title}` : "";
  // A new middle starts centered again.
  useEffect(() => { setCamera((current) => current.x || current.y || current.k !== 1 ? HOME : current); }, [key, setCamera]);

  // Wikipedia around the middle: the note's article, or the topic's.
  const [found, setFound] = useState<{ key: string; topics: PublicTopic[] } | { key: string; error: true } | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!key) return;
    const cached = wikiCache.get(key);
    if (cached) { setFound({ key, topics: cached }); return; }
    const controller = new AbortController();
    setFound(null);
    (topic ? topicsAround(topic, step!.via, controller.signal) : publicTopicsFor(center!.title, textOf(center!.id), controller.signal)).then((topics) => {
      remember(wikiCache, key, topics);
      if (!controller.signal.aborted) setFound({ key, topics });
    }, () => { if (!controller.signal.aborted) setFound({ key, error: true }); });
    return () => controller.abort();
  }, [key, retry]);
  const loading = !found || found.key !== key;
  const failed = !loading && found && "error" in found;
  const wikiTopics = !loading && found && "topics" in found ? found.topics : [];
  /** The middle's Wikipedia article, once found: the topic as Wikipedia describes it. */
  const article = topic ? wikiTopics[0] ?? null : null;
  const here = topic ? { ...topic, description: topic.description || article?.description || "" } : null;

  // AI sub-topics of the middle: asked for on a tap, or straight away for a topic reached through AI.
  const [ai, setAi] = useState<{ key: string; topics: PublicTopic[] } | { key: string; asking: true } | { key: string; error: string } | null>(null);
  const aiKey = here ? `${here.label.toLocaleLowerCase()}` : center ? `note\n${center.title.toLocaleLowerCase()}` : "";
  const aiLabel = here?.label ?? center?.title ?? "";
  const askController = useRef<AbortController | null>(null);
  function askAi() {
    if (!actions.ask || !aiKey) return;
    const cached = aiCache.get(aiKey);
    if (cached) { setAi({ key: aiKey, topics: cached }); return; }
    askController.current?.abort();
    const controller = new AbortController();
    askController.current = controller;
    setAi({ key: aiKey, asking: true });
    const existing = [...trail.map((item) => item.topic.label), ...wikiTopics.slice(1, 9).map((item) => item.label)];
    actions.ask(aiLabel, existing, controller.signal).then((topics) => {
      remember(aiCache, aiKey, topics);
      if (!controller.signal.aborted) setAi({ key: aiKey, topics });
    }, (reason) => { if (!controller.signal.aborted) setAi({ key: aiKey, error: reason instanceof Error ? reason.message : "AI could not be asked." }); });
  }
  useEffect(() => {
    askController.current?.abort();
    const cached = aiCache.get(aiKey);
    setAi(cached ? { key: aiKey, topics: cached } : null);
    if (!cached && step?.via === "ai" && actions.ask) askAi();
  }, [aiKey, step?.via]);
  useEffect(() => () => askController.current?.abort(), []);
  const aiShown = ai && ai.key === aiKey ? ai : null;
  const aiTopics = aiShown && "topics" in aiShown ? aiShown.topics : [];

  const inner = useMemo<AroundNeighbour[]>(() => topic
    ? (notesAbout?.(topic.label) ?? []).slice(0, 8).map((id) => ({ id, kind: "linked" as const }))
    : neighbours, [topic, neighbours, notesAbout]);
  const outer = useMemo<Ringed[]>(() => {
    const walked = new Set(trail.map((item) => item.topic.label.toLocaleLowerCase()));
    const mine = new Set([center?.title ?? "", ...inner.map((item) => titleOf(item.id))].map((title) => title.trim().toLocaleLowerCase()));
    const seen = new Set<string>();
    const keep = (item: PublicTopic) => {
      const name = item.label.toLocaleLowerCase();
      if (walked.has(name) || mine.has(name) || seen.has(name) || (!topic && actions.noteFor(item.label, item))) return false;
      seen.add(name); return true;
    };
    // AI's sub-topics first when asked for, then Wikipedia's links, sharing the ring.
    const fromAi = aiTopics.filter(keep).slice(0, AROUND_PUBLIC_LIMIT).map((item) => ({ topic: item, via: "ai" as const }));
    // Around a note, the first Wikipedia topic is the note's own article; around a topic, it is the middle itself.
    const fromWiki = wikiTopics.slice(topic ? 1 : 0).filter(keep).slice(0, Math.max(4, AROUND_PUBLIC_LIMIT + 2 - fromAi.length)).map((item) => ({ topic: item, via: "wikipedia" as const }));
    return [...fromAi, ...fromWiki];
  }, [aiTopics, wikiTopics, topic, trail, center?.title, inner, titleOf, actions]);

  const walk = (next: Ringed) => setTrail((current) => [...current, next]);
  const backTo = (length: number) => { if (!length && !center) { onExit?.(); return; } setTrail((current) => current.slice(0, length)); };
  const pickSearch = (picked: PublicTopic, via: TopicVia) => setTrail(center ? [{ topic: picked, via }] : [{ topic: picked, via }]);

  // The middle's own actions, one line of icons that each say what they do.
  const [kept, setKept] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => { setNotice(null); }, [key]);
  const keptNote = here ? kept[here.id] ?? actions.noteFor(here.label, article ?? here) : null;
  const act = (reason: string | null) => setNotice(reason);
  const articleName = article ? articleOf(article) : undefined;
  const aiButton = actions.ask
    ? <button type="button" className={`is-ai${aiShown ? " is-on" : ""}`} data-tip={aiShown && "asking" in aiShown ? "AI is finding sub-topics…" : "Sub-topics from AI (uses AI credit)"}
      aria-label="Sub-topics from AI" aria-pressed={Boolean(aiShown && !("error" in aiShown))} disabled={Boolean(aiShown && "asking" in aiShown)} onClick={askAi}>{icon("ai")}</button>
    : <button type="button" className="is-ai" data-tip="Sub-topics from AI need a membership with AI turned on" aria-label="Sub-topics from AI (needs AI)" aria-disabled="true">{icon("ai")}</button>;
  const centerActions = here ? <div className="explore-around-actions" role="toolbar" aria-label={`${here.label} actions`}>
    {aiButton}
    {articleName ? <button type="button" className="is-wikipedia" data-tip="Read the Wikipedia page" aria-label="Read the Wikipedia page" onClick={() => actions.onRead(articleName)}><span aria-hidden="true">W</span></button>
      : <button type="button" className="is-wikipedia" data-tip={loading ? "Looking for a Wikipedia page…" : "No Wikipedia page for this topic"} aria-label="No Wikipedia page" aria-disabled="true"><span aria-hidden="true">W</span></button>}
    {keptNote ? <button type="button" data-tip="Open your note" aria-label="Open your note" onClick={() => actions.onOpenNote(keptNote)}>{icon("open")}</button>
      : <button type="button" data-tip="Keep as a note in your vault" aria-label="Keep as a note in your vault" onClick={() => {
        if (!article) { act(actions.onNewNote(nodeOf(here))); return; }
        void actions.onKeep(nodeOf(article, articleName)).then((made) => { if ("id" in made) { setKept((current) => ({ ...current, [here.id]: made.id })); } else act(made.error); });
      }}>{icon("keep")}</button>}
    <button type="button" data-tip="Write a new note about it" aria-label="Write a new note about it" onClick={() => act(actions.onNewNote(nodeOf(here, articleName)))}>{icon("note")}</button>
    {actions.ask ? <button type="button" data-tip="Read a write-up from AI" aria-label="Read a write-up from AI" onClick={() => actions.onDetails(nodeOf(here, articleName))}>{icon("details")}</button> : null}
    {actions.onRoadmap ? <button type="button" data-tip="Make a roadmap to learn it" aria-label="Make a roadmap to learn it" onClick={() => act(actions.onRoadmap!(nodeOf(here, articleName)))}>{icon("roadmap")}</button> : null}
  </div> : center ? <div className="explore-around-actions" role="toolbar" aria-label={`${center.title} actions`}>{aiButton}</div> : null;

  const narrow = size.width > 0 && size.width < 560;
  const moved = Math.abs(camera.x) > 2 || Math.abs(camera.y) > 2 || Math.abs(camera.k - 1) > 0.01;
  const { width, height } = size;
  const cx = width / 2, cy = height / 2;
  const innerY = height * 0.25, innerX = Math.min(width * 0.25, innerY * 1.7);
  const outerY = height * 0.41, outerX = Math.min(width * 0.43, outerY * 1.9);
  const innerPoints = ringPoints(inner.length, cx, cy, innerX, innerY);
  const outerPoints = ringPoints(outer.length, cx, cy, outerX, outerY, outer.length ? 0.5 / outer.length : 0);
  const place = (point: { x: number; y: number }): CSSProperties => ({ left: Math.max(70, Math.min(width - 70, point.x)), top: Math.max(14, Math.min(height - 64, point.y)) });
  const aiStatus = aiShown && "asking" in aiShown ? "AI is finding sub-topics…" : aiShown && "error" in aiShown ? aiShown.error : null;
  const status = aiStatus ?? (loading ? "Finding topics…" : failed ? "Wikipedia could not be reached." : !outer.length
    ? topic ? actions.ask ? "No linked Wikipedia topics. Tap ✦ for sub-topics from AI." : "No linked topics here." : search ? "No public topics found for this note. Search any topic above." : "No public topics found for this note. Search to explore any topic." : null);
  const centerTitle = here?.label ?? center?.title ?? "";
  const innerHeading = topic ? "Your notes about it" : "Linked to this note";
  const innerEmpty = topic ? "None of your notes mention it yet." : "No notes link here yet.";
  const outerHeading = topic ? "Topics to open next" : "Public topics, not in your vault yet";
  const badge = (via: TopicVia) => <span className={`explore-topic-badge is-${via === "ai" ? "ai" : "wikipedia"}`} title={via === "ai" ? "From AI" : "From Wikipedia"}>{via === "ai" ? "✦" : "W"}</span>;

  return <div ref={rootRef} className={`explore-library is-public is-around${reader ? " has-reader" : ""}`} data-graph-ui="true">
    <div className="explore-public-main">
      <nav className={`explore-library-crumbs explore-around-bar${search ? "" : " is-docked-only"}`} aria-label="Where you are in Explore">
        {leading}
        {search ? <ExploreTopicSearch canAsk={Boolean(actions.ask)} onPick={pickSearch} onAskAI={onAskAI} /> : null}
      </nav>
      <nav className="explore-around-trail" aria-label="Your path">
        {(center ? trail.length > 0 : trail.length > 1) ? <button type="button" className="explore-around-back" aria-label="Back" title="Back"
          onClick={() => backTo(trail.length - 1)}>{icon("back")}</button> : null}
        {center ? trail.length ? <button type="button" onClick={() => backTo(0)} title={center.title}>{center.title}</button> : <span className="is-here" title={center.title}>{center.title}</span> : null}
        {trail.map((item, index) => <span key={`${item.topic.id}-${index}`} className="explore-around-trail-step">{center || index ? <span aria-hidden="true">›</span> : null}
          {badge(item.via)}
          {index === trail.length - 1 ? <span className="is-here" title={item.topic.label}>{item.topic.label}</span> : <button type="button" onClick={() => backTo(index + 1)} title={item.topic.label}>{item.topic.label}</button>}
        </span>)}
        {narrow ? null : <span className="explore-around-legend" aria-hidden="true"><i className="is-mine" />Your notes<i className="is-public" />Wikipedia<i className="is-ai" />AI</span>}
        {!center && onExit ? <button type="button" className="explore-around-close" aria-label="Close topic exploring" title="Close" onClick={onExit}>{icon("close")}</button> : null}
      </nav>
      <div className="explore-around-here">
        {here?.description ? <p title={here.description}>{here.description}</p> : <p />}
        {centerActions}
      </div>
      {notice ? <p className="explore-around-notice" role="status">{notice}<button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}>×</button></p> : null}
      {narrow ? <div className="explore-around-list" ref={ref}>
        <h3>{innerHeading}</h3>
        {inner.length ? inner.map((item) => <button type="button" key={item.id} className="explore-around-list-mine" onClick={() => onSelect(item.id)}>
          <strong>{titleOf(item.id)}</strong><small>{topic ? "Your note" : item.kind === "linked" ? "Linked" : "Similar"}</small></button>)
          : <p className="explore-around-note">{innerEmpty}</p>}
        <h3>{outerHeading}</h3>
        {outer.map((item) => <button type="button" key={`${item.via}:${item.topic.id}`} className={`explore-around-list-public is-${item.via}`} onClick={() => walk(item)}>
          <strong>{badge(item.via)}{item.topic.label}</strong>{item.topic.description ? <small>{item.topic.description}</small> : null}</button>)}
        {status ? <p className="explore-around-note" role="status">{status}{failed ? <> <button type="button" className="explore-around-retry" onClick={() => setRetry(retry + 1)}>Try again</button></> : null}</p> : null}
      </div> : <div className={`explore-around${moved ? " is-moved" : ""}`} ref={ref} {...handlers}
        onClickCapture={(event) => { if (dragged.current) { event.stopPropagation(); event.preventDefault(); dragged.current = false; } }}>
        {width ? <div className="explore-around-stage" style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.k})` }}>
          <svg className="explore-around-lines" width={width} height={height} aria-hidden="true">
            <ellipse cx={cx} cy={cy} rx={innerX} ry={innerY} className="explore-around-ring" />
            <ellipse cx={cx} cy={cy} rx={outerX} ry={outerY} className="explore-around-ring" />
            {innerPoints.map((point, index) => <path key={inner[index].id} d={edgePath(cx, cy, point.x, point.y)} className={`explore-around-edge is-${inner[index].kind}`} />)}
            {outerPoints.map((point, index) => <path key={`${outer[index].via}:${outer[index].topic.id}`} d={edgePath(cx, cy, point.x, point.y)} className={`explore-around-edge is-public is-${outer[index].via}`} />)}
          </svg>
          {inner.map((item, index) => <button type="button" key={item.id} className={`explore-around-node is-mine is-${item.kind}`} style={place(innerPoints[index])}
            title={`${titleOf(item.id)}: ${topic ? "your note about it" : item.kind === "linked" ? "linked to this note" : "close in meaning"}`} onClick={() => onSelect(item.id)}>
            <i aria-hidden="true" /><strong>{titleOf(item.id)}</strong><small>{topic ? "your note" : item.kind === "linked" ? "linked" : "similar"}</small>
          </button>)}
          {outer.map((item, index) => <button type="button" key={`${item.via}:${item.topic.id}`} className={`explore-around-node is-public is-${item.via}`} style={place(outerPoints[index])}
            title={`${item.topic.label}${item.topic.description ? `: ${item.topic.description}` : ""} (${item.via === "ai" ? "from AI" : "from Wikipedia"}). Tap to open it.`} onClick={() => walk(item)}>
            <i aria-hidden="true">{item.via === "ai" ? "✦" : null}</i><strong>{item.topic.label}</strong>{item.topic.description ? <small>{item.topic.description}</small> : null}
          </button>)}
          <button type="button" className={`explore-around-center${topic ? ` is-public is-${step!.via}` : ""}`} style={{ left: cx, top: cy }} title={centerTitle}
            onClick={() => { if (!topic && center) onSelect(center.id); else if (articleName) actions.onRead(articleName); }}>
            <strong>{centerTitle}</strong>
          </button>
          {!inner.length ? <p className="explore-around-note is-floating" style={{ left: cx, top: cy + innerY + 10 }}>{topic ? innerEmpty : "No notes link here yet. Link one with [[ in the note."}</p> : null}
          {status ? <p className="explore-around-note is-floating" style={{ left: cx, top: Math.max(20, cy - outerY - 4) }} role="status">{status}</p> : null}
        </div> : null}
        {moved ? <button type="button" className="explore-around-recenter" data-graph-ui="true" title="Back to the middle" aria-label="Back to the middle"
          onPointerDown={(event) => event.stopPropagation()} onClick={() => fly(HOME)}>Center</button> : null}
      </div>}
    </div>
    {reader}
  </div>;
}
