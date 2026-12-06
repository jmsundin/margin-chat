import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MapRoadmapCourse } from "./MapRoadmapCourse";
import { MapPathsMenu } from "./MapPaths";
import type { MapPathSummary } from "../lib/mapPaths";
import type { PublicGraphNode } from "../lib/publicGraphApi";
import {
  draftPublicRoadmap, hidePublicRoadmap, listPublicRoadmaps, publicRoadmapPath, readPublicLesson, readPublicRoadmap, readPublicRoadmapProgress,
  writePublicLesson, writePublicRoadmapProgress, type PublicLesson, type PublicRoadmapSummary, type PublicRoadmapView,
} from "../lib/publicRoadmapsApi";
import type { RoadmapStatus } from "../types";
import "./PublicLearn.css";

/**
 * Learn in the Public space (thread "Make Public map work like My notes"): roadmaps people made in
 * Public, drawn as the same course My notes uses. A lesson opens beside the course with a short
 * summary, and AI can write the full lesson, once, for everyone. Your progress stays on this device;
 * "Add to my vault" copies the roadmap and its lessons into your own notes.
 */
export default function PublicLearn({ activeId, onActive, onPick, canUseAI, signedIn, canHide, startTopic, onAddToVault, onAddTopic, onOpenNote, onRead, onExplore, refreshKey }: {
  activeId: string | null;
  onActive(id: string | null): void;
  /** Start picking topics in order in Explore. */
  onPick(): void;
  canUseAI: boolean;
  signedIn: boolean;
  canHide: boolean;
  /** The topic last open in Explore: an AI draft starts from it. */
  startTopic: PublicGraphNode | null;
  /** Adds the roadmap and its lessons to the vault; null when this account has no vault roadmaps. */
  onAddToVault: ((view: PublicRoadmapView, progress: Record<string, RoadmapStatus>) => { id: string } | { error: string }) | null;
  onAddTopic(node: PublicGraphNode): { id: string; existed: boolean } | { error: string };
  onOpenNote(id: string): void;
  onRead(title: string): void;
  /** Open this topic in Explore's graph. */
  onExplore(node: PublicGraphNode): void;
  /** Changes when a roadmap was just made elsewhere (picked in Explore), so the list reloads. */
  refreshKey?: number;
}) {
  const [roadmaps, setRoadmaps] = useState<PublicRoadmapSummary[] | null>(null);
  const [view, setView] = useState<PublicRoadmapView | null>(null);
  const [progress, setProgress] = useState(readPublicRoadmapProgress);
  const [lessonId, setLessonId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean; noteId?: string; confirmHide?: boolean } | null>(null);
  const controller = useRef<AbortController | null>(null);

  const reload = useCallback(() => {
    const abort = new AbortController();
    listPublicRoadmaps(abort.signal).then(setRoadmaps, () => { if (!abort.signal.aborted) setRoadmaps((current) => current ?? []); });
    return () => abort.abort();
  }, []);
  useEffect(reload, [reload, refreshKey]);

  useEffect(() => {
    setLessonId(null);
    if (!activeId) { setView(null); return; }
    if (view?.roadmap.id === activeId) return;
    const abort = new AbortController();
    setBusy("Opening the roadmap…");
    readPublicRoadmap(activeId, abort.signal).then((loaded) => { setView(loaded); setBusy(null); }, (error) => {
      if (abort.signal.aborted) return;
      setBusy(null); onActive(null);
      setNotice({ text: error instanceof Error ? error.message : "That roadmap could not be opened.", error: true });
    });
    return () => abort.abort();
    // Only a new roadmap reloads; the view it loaded is kept while it stays on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  const mine = view ? progress[view.roadmap.id] ?? {} : {};
  const path = useMemo(() => view ? publicRoadmapPath(view, mine) : null, [view, mine]);
  const summaries: MapPathSummary[] = (roadmaps ?? []).map((item) => ({ id: item.id, name: item.title, total: item.stepCount,
    finished: Object.values(progress[item.id] ?? {}).filter((status) => status === "done" || status === "skipped").length }));
  if (view && !summaries.some((item) => item.id === view.roadmap.id)) summaries.unshift({ id: view.roadmap.id, name: view.roadmap.title, total: path?.total ?? 0, finished: path?.finished ?? 0 });

  function draft(goal: string): string | null {
    if (!signedIn) return "Sign in to draft a roadmap with AI. You can still tap topics in order on the Canvas.";
    if (!canUseAI) return "Drafting with AI is part of the paid plan. You can still tap topics in order on the Canvas.";
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setBusy("Asking AI for a roadmap…"); setNotice(null);
    draftPublicRoadmap(goal.trim(), startTopic?.id ?? null, { signal: abort.signal, onProgress: setBusy }).then((made) => {
      setView(made); onActive(made.roadmap.id); reload();
    }, (error) => {
      if (!abort.signal.aborted) setNotice({ text: error instanceof Error ? error.message : "The roadmap could not be drafted. Try again.", error: true });
    }).finally(() => { if (controller.current === abort) { controller.current = null; setBusy(null); } });
    return null;
  }

  function setStatus(nodeId: string, status: RoadmapStatus) {
    if (view) setProgress(writePublicRoadmapProgress(view.roadmap.id, nodeId, status));
  }

  function addRoadmap() {
    if (!view || !onAddToVault) return;
    const made = onAddToVault(view, mine);
    setNotice("error" in made ? { text: made.error, error: true } : { text: `Added “${view.roadmap.title}” and its lessons to your vault.`, noteId: made.id });
  }

  async function hide() {
    if (!view) return;
    try {
      await hidePublicRoadmap(view.roadmap.id);
      setNotice({ text: `“${view.roadmap.title}” is hidden for everyone.` });
      onActive(null); reload();
    } catch (error) { setNotice({ text: error instanceof Error ? error.message : "That roadmap could not be hidden.", error: true }); }
  }

  const statusBar = busy || notice ? <div className="public-graph-status public-learn-status" aria-live="polite">
    {busy ? <div className="public-graph-notice" role="status"><span className="public-graph-spinner" aria-hidden="true" />{busy}
      {controller.current ? <button type="button" onClick={() => controller.current?.abort()}>Cancel</button> : null}</div> : null}
    {notice ? <div className={`public-graph-notice${notice.error ? " is-error" : ""}`} role={notice.error ? "alert" : "status"}>{notice.text}
      {notice.noteId ? <button type="button" onClick={() => onOpenNote(notice.noteId!)}>Open</button> : null}
      {notice.confirmHide ? <button type="button" className="is-danger" onClick={() => void hide()}>Hide</button> : null}
      <button type="button" aria-label="Dismiss" title="Dismiss" onClick={() => setNotice(null)}>×</button></div> : null}
  </div> : null;

  const lessonNode = lessonId && view ? view.nodes.find((node) => node.id === lessonId) ?? null : null;
  const lessonStep = path?.steps.find((step) => step.docId === lessonId) ?? null;
  const nextStep = lessonStep && path ? path.steps[path.steps.indexOf(lessonStep) + 1] ?? null : null;

  return <div className={`public-learn${lessonNode ? " has-lesson" : ""}`}>
    <div className="public-learn-course">
      {path && view ? <MapRoadmapCourse path={path} trail={[]} conversations={{}} currentDocId={lessonId} legend={false}
        onOpen={(id) => setLessonId(id)}
        onOpenStage={(stageId) => setLessonId(path.steps.find((step) => step.stageId === stageId)?.docId ?? null)}
        onGoIn={() => undefined} onGoTo={() => undefined}
        onClose={() => onActive(null)}
        titleMenu={<MapPathsMenu publicTopics paths={summaries} activeId={view.roadmap.id} onPick={(id) => onActive(id)} onNew={onPick} onDraft={draft} />}
        headActions={<>
          {onAddToVault ? <button type="button" className="public-learn-add" title="Add this roadmap and its lessons to your vault, with your progress" onClick={addRoadmap}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l4 4v14H6z" /><path d="M12 10v7M8.5 13.5h7" /></svg><span>Add to my vault</span>
          </button> : null}
          {canHide ? <button type="button" className="public-learn-add is-danger" title="Hide this roadmap for everyone…" onClick={() => setNotice({ text: `Hide “${view.roadmap.title}” for everyone? It leaves Learn's list for all visitors.`, confirmHide: true })}>Hide…</button> : null}
        </>} />
        : activeId ? <div className="map-course is-empty"><p className="map-course-empty">Opening the roadmap…</p></div>
        : <PublicLearnStart roadmaps={roadmaps} progress={progress} startTopic={startTopic} busy={Boolean(busy)} onDraft={draft} onPick={onPick} onOpen={onActive} />}
      {statusBar}
    </div>
    {lessonNode && lessonStep ? <PublicLessonPane key={lessonNode.id} node={lessonNode} status={lessonStep.status} canUseAI={canUseAI} signedIn={signedIn}
      next={nextStep ? { title: nextStep.title, onOpen: () => setLessonId(nextStep.docId) } : null}
      onStatus={(status) => setStatus(lessonNode.id, status)}
      onAddTopic={() => {
        const made = onAddTopic(lessonNode);
        setNotice("error" in made ? { text: made.error, error: true } : { text: made.existed ? `${lessonNode.label} is already in your vault.` : `Added ${lessonNode.label} to your vault.`, noteId: made.id });
      }}
      onRead={() => onRead(lessonNode.label)} onExplore={() => onExplore(lessonNode)} onClose={() => setLessonId(null)} /> : null}
  </div>;
}

/** Learn with no roadmap on: start one, or open one somebody made. */
function PublicLearnStart({ roadmaps, progress, startTopic, busy, onDraft, onPick, onOpen }: {
  roadmaps: PublicRoadmapSummary[] | null;
  progress: Record<string, Record<string, RoadmapStatus>>;
  startTopic: PublicGraphNode | null;
  busy: boolean;
  onDraft(goal: string): string | null;
  onPick(): void;
  onOpen(id: string): void;
}) {
  const [goal, setGoal] = useState("");
  const [error, setError] = useState<string | null>(null);
  return <div className="map-course is-empty public-learn-start" data-graph-ui="true">
    <form className="map-course-start-form" onSubmit={(event) => { event.preventDefault(); const reason = onDraft(goal); setError(reason); if (!reason) setGoal(""); }}>
      <h2>Learn a public topic in order</h2>
      <p>A roadmap is a course through public topics: stages to take one after another, and lessons in each. Roadmaps made here are shared with everyone exploring Public.</p>
      <label htmlFor="public-learn-goal">What do you want to learn?{startTopic ? ` AI starts from ${startTopic.label}.` : ""}</label>
      <input id="public-learn-goal" value={goal} maxLength={300} onChange={(event) => setGoal(event.target.value)} placeholder={startTopic ? `The basics of ${startTopic.label}` : "How vaccines train the immune system"} />
      {error ? <p role="alert">{error}</p> : null}
      <div><button type="submit" className="is-primary" disabled={!goal.trim() || busy}>✦ Draft a roadmap with AI</button>
        <button type="button" onClick={onPick}>Pick topics in order</button></div>
    </form>
    <section className="public-learn-list" aria-label="Roadmaps made in Public">
      <h3>Roadmaps made in Public</h3>
      {roadmaps === null ? <p>Loading…</p> : roadmaps.length ? <ul>
        {roadmaps.map((item) => {
          const done = Object.values(progress[item.id] ?? {}).filter((status) => status === "done" || status === "skipped").length;
          return <li key={item.id}><button type="button" onClick={() => onOpen(item.id)}>
            <strong>{item.title}</strong>
            <span>{item.stepCount} lesson{item.stepCount === 1 ? "" : "s"}{done ? ` · ${done} done` : ""}{item.madeBy === "ai" ? " · ✦ AI" : ""}</span>
          </button></li>;
        })}
      </ul> : <p>None yet. Draft one with AI, or pick topics in order on the Canvas.</p>}
    </section>
  </div>;
}

const STATUSES: { value: RoadmapStatus; label: string }[] = [
  { value: "not-started", label: "Not started" }, { value: "learning", label: "Learning" }, { value: "done", label: "Done" },
];

/** A lesson beside the course: a short summary, and the full lesson once AI wrote it. */
function PublicLessonPane({ node, status, canUseAI, signedIn, next, onStatus, onAddTopic, onRead, onExplore, onClose }: {
  node: PublicGraphNode;
  status: RoadmapStatus;
  canUseAI: boolean;
  signedIn: boolean;
  next: { title: string; onOpen(): void } | null;
  onStatus(status: RoadmapStatus): void;
  onAddTopic(): void;
  onRead(): void;
  onExplore(): void;
  onClose(): void;
}) {
  const [lesson, setLesson] = useState<PublicLesson | null>(null);
  const [writing, setWriting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    readPublicLesson(node.id, abort.signal).then(setLesson, (failure) => {
      if (!abort.signal.aborted) { setLesson({ node, summary: node.description, lesson: null }); setError(failure instanceof Error ? failure.message : null); }
    });
    return () => { abort.abort(); controller.current?.abort(); };
  }, [node]);

  function write() {
    if (!signedIn) { setError("Sign in to write lessons with AI."); return; }
    if (!canUseAI) { setError("Writing lessons with AI is part of the paid plan."); return; }
    const abort = new AbortController();
    controller.current = abort;
    setWriting("AI is writing the lesson…"); setError(null);
    writePublicLesson(node.id, { signal: abort.signal, onProgress: setWriting }).then(setLesson, (failure) => {
      if (!abort.signal.aborted) setError(failure instanceof Error ? failure.message : "The lesson could not be written. Try again.");
    }).finally(() => setWriting(null));
  }

  return <aside className="topic-explorer-pane public-lesson-pane" aria-label={`Lesson: ${node.label}`}>
    <div className="topic-explorer-pane-header">
      <strong title={node.label}>{node.label}</strong>
      {node.source === "wikipedia" ? <button type="button" aria-label="Read on Wikipedia" title="Read on Wikipedia" onClick={onRead}><span className="public-graph-w" aria-hidden="true">W</span></button> : null}
      <button type="button" aria-label="Close the lesson" title="Close the lesson" onClick={onClose}>×</button>
    </div>
    <div className="topic-explorer-pane-scroll public-lesson-body">
      <div className="public-lesson-status" role="group" aria-label="Your progress">
        {STATUSES.map((item) => <button key={item.value} type="button" aria-pressed={status === item.value} onClick={() => onStatus(item.value)}>{item.label}</button>)}
      </div>
      {lesson ? <>
        {lesson.summary ? <p className="public-lesson-summary">{lesson.summary}</p> : <p className="public-lesson-summary is-empty">No summary yet for this topic.</p>}
        {lesson.lesson ? <LessonText text={lesson.lesson} /> : <div className="public-lesson-write">
          <button type="button" className="is-primary" disabled={Boolean(writing)} onClick={write}>✦ Write this lesson with AI</button>
          <small>AI writes it once and everyone exploring Public can read it.</small>
        </div>}
      </> : <p className="topic-explorer-pane-message" role="status">Loading the lesson…</p>}
      {writing ? <p className="public-lesson-writing" role="status"><span className="public-graph-spinner" aria-hidden="true" />{writing}</p> : null}
      {error ? <p className="public-lesson-error" role="alert">{error}</p> : null}
      <div className="public-lesson-actions">
        <button type="button" onClick={onAddTopic}>Add to my vault</button>
        <button type="button" onClick={onExplore}>Show on the Canvas</button>
        {next ? <button type="button" className="is-next" onClick={() => { if (status !== "done") onStatus("done"); next.onOpen(); }}>Done · Next: {next.title} ›</button> : null}
      </div>
    </div>
  </aside>;
}

/** The Markdown an AI lesson is kept to: ## headings, paragraphs, lists and **bold**. Drawn as text, never as HTML. */
export function LessonText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let paragraph: string[] = [];
  const flushParagraph = () => { if (paragraph.length) blocks.push(<p key={blocks.length}>{inline(paragraph.join(" "))}</p>); paragraph = []; };
  const flushList = () => {
    if (!list) return;
    const items = list.items.map((item, index) => <li key={index}>{inline(item)}</li>);
    blocks.push(list.ordered ? <ol key={blocks.length}>{items}</ol> : <ul key={blocks.length}>{items}</ul>);
    list = null;
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const heading = /^#{1,6}\s+(.*)$/u.exec(line);
    const bullet = /^[-*•]\s+(.*)$/u.exec(line);
    const numbered = /^\d+[.)]\s+(.*)$/u.exec(line);
    if (!line) { flushParagraph(); flushList(); continue; }
    if (heading) { flushParagraph(); flushList(); blocks.push(<h4 key={blocks.length}>{inline(heading[1])}</h4>); continue; }
    if (bullet || numbered) {
      flushParagraph();
      const ordered = Boolean(numbered);
      if (list && list.ordered !== ordered) flushList();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? numbered)![1]);
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  flushParagraph(); flushList();
  return <div className="public-lesson-text">{blocks}</div>;
}

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/u).map((part, index) => part.startsWith("**") && part.endsWith("**") && part.length > 4
    ? <strong key={index}>{part.slice(2, -2)}</strong> : part.replace(/\*/gu, ""));
}
