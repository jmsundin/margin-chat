import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  addPieceBefore, addStepAfter, allSteps, countSteps, currentStep, removeStep, renameStep, samePath, setStepDone, stepAt, stepTrail,
  type NextSteps, type StepAsk, type StepNode, type StepPath,
} from "../lib/nextSteps";
import "./NextStepsPanel.css";

interface Props {
  /** Which document this is, so suggestions already fetched survive closing and reopening it. */
  documentId: string;
  plan: NextSteps;
  onChange: (plan: NextSteps) => void;
  /** Asks the AI for steps; rejects with an Error whose message can be shown. */
  onAsk: (ask: StepAsk, plan: NextSteps, path: StepPath, stopping?: string) => Promise<string[]>;
  readOnly?: boolean;
}

interface Suggestions { ask: StepAsk; items: string[]; /** The first one the AI gave, which is tagged as the one to start with. */ lead?: string }

/** Suggestions per document and step (by the step's words from the goal down), kept while the app is open. */
const suggestionCache = new Map<string, Record<string, Suggestions>>();
const keyOf = (plan: NextSteps, path: StepPath) => stepTrail(plan, path).join("\u0001");

const TAGS: Record<StepAsk, [string, string]> = {
  next: ["Smallest next step", "Or"],
  smaller: ["Smaller · do first", "Then"],
  other: ["Another way", "Or"],
  stuck: ["Around what's stopping you", "Or"],
};

/** A text box that saves when you leave it or press Enter. */
function Field({ value, onCommit, label, placeholder, clearOnCommit = false, className = "ns-input" }: {
  value: string; onCommit: (value: string) => void; label: string; placeholder?: string; clearOnCommit?: boolean; className?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const next = draft.replace(/\s+/gu, " ").trim();
    if (next && next !== value.trim()) onCommit(next);
    if (clearOnCommit) setDraft("");
  };
  return <input className={className} aria-label={label} placeholder={placeholder} value={draft} onChange={(event) => setDraft(event.target.value)}
    onBlur={() => { if (!clearOnCommit) commit(); }}
    onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); commit(); }
      if (event.key === "Escape") { setDraft(value); event.currentTarget.blur(); }
    }} />;
}

function Check({ done, onToggle, disabled, label }: { done: boolean; onToggle: () => void; disabled?: boolean; label: string }) {
  return <button type="button" className={`ns-check${done ? " is-done" : ""}`} aria-pressed={done} aria-label={label} disabled={disabled} onClick={onToggle}>
    {done ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg> : null}
  </button>;
}

const Sparkle = () => <svg className="ns-sparkle" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /></svg>;

/**
 * Next steps (lib/nextSteps.ts): the goal's steps drawn as a map that grows to the right, with the AI's
 * suggestions as dashed steps after the selected one, or "Just the next step" for when it's time to act.
 */
export function NextStepsPanel({ documentId, plan, onChange, onAsk, readOnly = false }: Props) {
  const [mode, setMode] = useState<"map" | "focus">("map");
  const [selected, setSelected] = useState<number[]>(() => currentStep(plan) ?? []);
  const [suggestions, setSuggestionsState] = useState<Record<string, Suggestions>>(() => suggestionCache.get(documentId) ?? {});
  const [busy, setBusy] = useState<{ key: string; ask: StepAsk } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopping, setStopping] = useState("");
  const [stuckOpen, setStuckOpen] = useState(false);
  const planRef = useRef(plan);
  planRef.current = plan;
  // Asked once by itself per step; after that the person asks.
  const autoAsked = useRef(new Set<string>());

  const setSuggestions = (change: (current: Record<string, Suggestions>) => Record<string, Suggestions>) => {
    setSuggestionsState((current) => {
      const next = change(current);
      suggestionCache.set(documentId, next);
      return next;
    });
  };

  // A selection left pointing past the plan (a step removed elsewhere) falls back to the goal.
  const selectedNode = stepAt(plan, selected);
  useEffect(() => { if (!selectedNode) setSelected([]); }, [selectedNode]);
  const path = selectedNode ? selected : [];
  const node = selectedNode ?? stepAt(plan, [])!;
  const current = currentStep(plan);
  const focusPath = mode === "focus" ? current : path;

  async function ask(kind: StepAsk, at: StepPath, stoppingText?: string) {
    if (readOnly) return;
    const snapshot = planRef.current;
    const key = keyOf(snapshot, at);
    setBusy({ key, ask: kind });
    setError(null);
    try {
      const items = await onAsk(kind, snapshot, at, stoppingText);
      if (!items.length) { setError("The AI didn't suggest anything this time. Try again, or add your own step."); return; }
      setSuggestions((currentSuggestions) => ({ ...currentSuggestions, [key]: { ask: kind, items, lead: items[0] } }));
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : "The AI couldn't answer just now. Try again, or add your own step.");
    } finally {
      setBusy(null);
    }
  }

  // Make a step, and the AI comes up with what could come after it.
  useEffect(() => {
    if (readOnly || busy || mode !== "map" || !selectedNode || selectedNode.done || selectedNode.children.length) return;
    const key = keyOf(plan, path);
    if (suggestions[key] || autoAsked.current.has(key)) return;
    autoAsked.current.add(key);
    void ask("next", path);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, selectedNode, busy, readOnly]);

  function keep(at: StepPath, text: string) {
    const key = keyOf(plan, at);
    const shown = suggestions[key];
    if (!shown) return;
    const rest = shown.items.filter((item) => item !== text);
    setStuckOpen(false);
    setStopping("");
    if (shown.ask === "smaller" || shown.ask === "stuck") {
      // A piece goes in front of the step; the step keeps the pieces still to choose from.
      const result = addPieceBefore(plan, at, text);
      const movedKey = keyOf(result.plan, result.step);
      setSuggestions((currentSuggestions) => {
        const { [key]: _old, ...others } = currentSuggestions;
        return rest.length ? { ...others, [movedKey]: { ...shown, items: rest } } : others;
      });
      onChange(result.plan);
      if (mode === "map") setSelected(result.step);
      return;
    }
    const result = addStepAfter(plan, at, text);
    setSuggestions((currentSuggestions) => ({ ...currentSuggestions, [key]: { ...shown, items: rest } }));
    onChange(result.plan);
    if (mode === "map") setSelected(result.path);
  }
  function hide(at: StepPath, text: string) {
    const key = keyOf(plan, at);
    setSuggestions((currentSuggestions) => {
      const shown = currentSuggestions[key];
      return shown ? { ...currentSuggestions, [key]: { ...shown, items: shown.items.filter((item) => item !== text) } } : currentSuggestions;
    });
  }
  function toggleDone(at: StepPath) {
    const target = stepAt(plan, at);
    if (!target || !at.length) return;
    onChange(setStepDone(plan, at, !target.done));
  }

  function renderSuggestions(at: StepPath, variant: "map" | "list") {
    const key = keyOf(plan, at);
    const shown = suggestions[key];
    const thinking = busy?.key === key;
    if (!shown?.items.length && !thinking) return null;
    return <>
      {shown?.items.map((text, index) => <div key={text} className={`ns-ghost${variant === "list" ? " is-list" : ""}`}>
        <div className="ns-ghost-text">
          <span className="ns-tag">{TAGS[shown.ask][(shown.lead ? text === shown.lead : index === 0) ? 0 : 1]}</span>
          <span>{text}</span>
        </div>
        {readOnly ? null : <div className="ns-ghost-actions">
          <button type="button" className="ns-keep" aria-label={`Keep: ${text}`} title="Keep this step" onClick={() => keep(at, text)}>+</button>
          <button type="button" className="ns-hide" aria-label={`Hide: ${text}`} title="Hide" onClick={() => hide(at, text)}>×</button>
        </div>}
      </div>)}
      {thinking ? <p className="ns-thinking"><span className="ns-dot" />{busy?.ask === "smaller" ? "Breaking it into smaller pieces…" : busy?.ask === "stuck" ? "Finding a way around it…" : "Thinking of next steps…"}</p> : null}
    </>;
  }

  function renderCard(target: StepNode, at: number[]) {
    const isGoal = !at.length;
    const isSelected = samePath(at, path);
    const isCurrent = samePath(at, current);
    return <div className={`ns-card${isGoal ? " is-goal" : ""}${isSelected ? " is-selected" : ""}${target.done ? " is-done" : ""}`}>
      {isGoal ? null : <Check done={target.done} disabled={readOnly} label={target.done ? `Mark not done: ${target.text}` : `Mark done: ${target.text}`} onToggle={() => toggleDone(at)} />}
      <button type="button" className="ns-card-text" aria-pressed={isSelected} onClick={() => { setSelected(at); setStuckOpen(false); }}>
        {isCurrent && !isGoal ? <span className="ns-now">Now</span> : null}
        {target.text}
      </button>
    </div>;
  }

  function renderBranch(target: StepNode, at: number[]) {
    const ghosts = samePath(at, path) && !target.done ? renderSuggestions(at, "map") : null;
    const hasChildren = target.children.length > 0 || ghosts;
    return <div className="ns-branch">
      {renderCard(target, at)}
      {hasChildren ? <div className="ns-children">
        {target.children.map((child, index) => <div className="ns-child" key={`${index}-${child.text}`}>{renderBranch(child, [...at, index])}</div>)}
        {ghosts ? <div className="ns-child is-ghost"><div className="ns-ghosts">{ghosts}</div></div> : null}
      </div> : null}
    </div>;
  }

  const counts = countSteps(plan);
  const goalNode = stepAt(plan, [])!;

  function renderTools() {
    const isGoal = !path.length;
    const key = keyOf(plan, path);
    const thinking = busy?.key === key;
    return <aside className="ns-tools" aria-label="Selected step">
      <div className="ns-tools-head">
        <span className="ns-label">{isGoal ? "Goal" : "Selected step"}</span>
        {readOnly ? <strong className="ns-tools-title">{node.text}</strong>
          : <Field key={key} className="ns-input ns-tools-title" label={isGoal ? "Goal" : "Step"} value={node.text} onCommit={(text) => { onChange(renameStep(plan, path, text)); }} />}
        {!isGoal ? <label className="ns-done-line"><input type="checkbox" checked={node.done} disabled={readOnly} onChange={() => toggleDone(path)} /> Done</label> : null}
      </div>
      {readOnly ? null : <>
        <button type="button" className="ns-action is-ai" disabled={Boolean(busy)} onClick={() => void ask("next", path)}>
          <Sparkle /><span><strong>{node.children.length ? "More next steps" : "Suggest next steps"}</strong><small>What could come right after this</small></span>
        </button>
        <div className="ns-label">Feels too big?</div>
        <button type="button" className="ns-action is-ai" disabled={Boolean(busy)} onClick={() => void ask("smaller", path)}>
          <span><strong>Make it smaller</strong><small>Pieces so small they feel almost silly, done first</small></span>
        </button>
        <button type="button" className="ns-action" disabled={Boolean(busy)} onClick={() => void ask("other", path)}>
          <span><strong>Other ideas</strong><small>A different way forward from here</small></span>
        </button>
        {stuckOpen ? <form className="ns-stuck" onSubmit={(event) => { event.preventDefault(); if (stopping.trim()) void ask("stuck", path, stopping); }}>
          <label htmlFor={`ns-stuck-${documentId}`}>What's stopping me right now?</label>
          <textarea id={`ns-stuck-${documentId}`} value={stopping} onChange={(event) => setStopping(event.target.value)} placeholder="I don't know what to say first…" rows={2} />
          <button type="submit" className="ns-primary" disabled={Boolean(busy) || !stopping.trim()}>Help me past it</button>
        </form> : <button type="button" className="ns-action" disabled={Boolean(busy)} onClick={() => setStuckOpen(true)}>
          <span><strong>I'm stuck</strong><small>Say what's stopping you; the AI finds a way around it</small></span>
        </button>}
        <Field key={`own-${key}`} value="" label="Add my own next step" placeholder="+ Add my own next step" clearOnCommit onCommit={(text) => {
          const result = addStepAfter(plan, path, text);
          onChange(result.plan);
          setSelected(result.path);
        }} />
        {thinking ? null : error ? <p className="ns-error" role="alert">{error}</p> : null}
        {!isGoal ? <button type="button" className="ns-remove" onClick={() => { onChange(removeStep(plan, path)); setSelected(path.slice(0, -1)); }}>Remove this step</button> : null}
      </>}
      <p className="ns-hint">Dashed steps are only suggestions. Nothing joins your plan until you press +.</p>
    </aside>;
  }

  function renderFocus() {
    const at = focusPath;
    if (!at) {
      // Every step is done: the last one in the chain asks what comes after it.
      const steps = allSteps(plan);
      const last = steps.length ? steps[steps.length - 1].path : [];
      return <div className="ns-focus">
        <div className="ns-focus-card is-finished">
          <span className="ns-label">{counts.total ? "All done" : "No steps yet"}</span>
          <p className="ns-focus-text">{counts.total ? "Every step so far is done. Nice." : goalNode.text}</p>
        </div>
        {readOnly ? null : <button type="button" className="ns-primary ns-big" disabled={Boolean(busy)} onClick={() => void ask("next", last)}>What's next?</button>}
        <div className="ns-focus-list">{renderSuggestions(last, "list")}</div>
        {!readOnly && error ? <p className="ns-error" role="alert">{error}</p> : null}
      </div>;
    }
    const step = stepAt(plan, at)!;
    const trail = stepTrail(plan, at);
    const done = allSteps(plan).filter((item) => item.node.done).slice(-3);
    return <div className="ns-focus">
      <div className="ns-progress" aria-label={`${counts.done} of ${counts.total} steps done`}>
        {allSteps(plan).slice(0, 24).map((item) => <span key={item.path.join(".")} className={item.node.done ? "is-done" : samePath(item.path, at) ? "is-now" : ""} />)}
      </div>
      <p className="ns-hint">{counts.done ? `${counts.done} done. ` : ""}Only this one matters right now.</p>
      <div className="ns-focus-card">
        <span className="ns-label">Your next step</span>
        <p className="ns-focus-text">{step.text}</p>
        {trail.length > 2 ? <p className="ns-after">After: {trail[trail.length - 2]}</p> : null}
      </div>
      {readOnly ? null : <>
        <button type="button" className="ns-primary ns-big" onClick={() => { toggleDone(at); setStuckOpen(false); setStopping(""); setError(null); }}>Done</button>
        <div className="ns-focus-row">
          <button type="button" className="ns-soft is-ai" disabled={Boolean(busy)} onClick={() => void ask("smaller", at)}>Too big? Smaller</button>
          <button type="button" className="ns-soft" disabled={Boolean(busy)} onClick={() => setStuckOpen((open) => !open)} aria-expanded={stuckOpen}>I'm stuck</button>
        </div>
        {stuckOpen ? <form className="ns-stuck" onSubmit={(event) => { event.preventDefault(); if (stopping.trim()) void ask("stuck", at, stopping); }}>
          <label htmlFor={`ns-focus-stuck-${documentId}`}>What's stopping me right now?</label>
          <textarea id={`ns-focus-stuck-${documentId}`} value={stopping} onChange={(event) => setStopping(event.target.value)} placeholder="I don't know what to say first…" rows={2} />
          <button type="submit" className="ns-primary" disabled={Boolean(busy) || !stopping.trim()}>Help me past it</button>
        </form> : null}
        <div className="ns-focus-list">{renderSuggestions(at, "list")}</div>
        {error ? <p className="ns-error" role="alert">{error}</p> : null}
      </>}
      {done.length ? <div className="ns-done-so-far">
        <span className="ns-label">Done so far</span>
        {done.map((item) => <s key={item.path.join(".")}>{item.node.text}</s>)}
      </div> : null}
      <p className="ns-hint">A voicemail or a “no” still counts as done.</p>
    </div>;
  }

  return <section className="next-steps" aria-label="Next steps">
    <header className="ns-head">
      <div className="ns-head-text">
        <span className="ns-label"><Sparkle />Next steps</span>
        <span className="ns-count">{counts.total ? `${counts.done} of ${counts.total} done` : "Pick or add a first step"}</span>
      </div>
      <div className="ns-switch" role="group" aria-label="View">
        <button type="button" aria-pressed={mode === "map"} onClick={() => setMode("map")}>Map</button>
        <button type="button" aria-pressed={mode === "focus"} onClick={() => { setMode("focus"); setStuckOpen(false); }}>Just the next step</button>
      </div>
    </header>
    {mode === "focus" ? renderFocus() : <div className="ns-body">
      <div className="ns-map">{renderBranch(goalNode, [])}</div>
      {renderTools()}
    </div>}
  </section>;
}
