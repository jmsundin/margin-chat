import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  addDays, checkBackDue, isoDay, nextStep, optionScore, readableDay, workSteps,
  type AssumeStatus, type CauseStatus, type Outcome, type WorkAsk, type WorkDecision, type WorkItOut, type WorkOption, type WorkStep,
} from "../lib/workItOut";
import "./WorkItOutPanel.css";

type Ask = Exclude<WorkAsk, "read">;

interface Props {
  work: WorkItOut;
  onChange: (work: WorkItOut) => void;
  /** Ask the AI for one step; the answer is folded into the work by the app. */
  onAsk: (ask: Ask, work: WorkItOut) => void;
  /** Which ask is running, if one is. */
  busy: Ask | null;
  error?: string | null;
  /** "Just give me your read": a plain Thinks with you answer instead, and this offer goes away. */
  onDecline: () => void;
  /** Write the decision into the page under its line (or update it there). */
  onWriteDecision: (work: WorkItOut) => void;
  readOnly?: boolean;
}

/** A text box that saves when you leave it or press Enter, so typing isn't a save per letter. */
function Field({ value, onCommit, label, placeholder, multiline = false, autoFocus = false, clearOnCommit = false, readOnly = false }: {
  value: string; onCommit: (value: string) => void; label: string; placeholder?: string; multiline?: boolean; autoFocus?: boolean; clearOnCommit?: boolean; readOnly?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const next = draft.replace(/\s+/gu, " ").trim();
    if (next !== value.trim()) onCommit(next);
    if (clearOnCommit) setDraft("");
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); commit(); }
    if (event.key === "Escape") { setDraft(value); (event.target as HTMLElement).blur(); }
  };
  const common = { "aria-label": label, placeholder, value: draft, readOnly, autoFocus,
    onChange: (event: { target: { value: string } }) => setDraft(event.target.value), onBlur: commit, onKeyDown };
  return multiline ? <textarea className="work-field" rows={2} {...common} /> : <input className="work-field" {...common} />;
}

function Weight({ value, onChange, readOnly }: { value: 1 | 2 | 3; onChange: (value: 1 | 2 | 3) => void; readOnly?: boolean }) {
  return <button type="button" className="work-weight" disabled={readOnly} aria-label={`Matters: ${value} of 3. Change`}
    title="How much this matters to you (click to change)" onClick={() => onChange(value === 3 ? 1 : (value + 1) as 2 | 3)}>
    {[1, 2, 3].map((dot) => <span key={dot} className={dot <= value ? "is-on" : ""} />)}
  </button>;
}

function AINote({ children }: { children: ReactNode }) {
  return <div className="work-ai"><span className="work-dot is-ai" aria-hidden="true" /><div>{children}</div></div>;
}

export function WorkItOutPanel({ work, onChange, onAsk, busy, error, onDecline, onWriteDecision, readOnly = false }: Props) {
  const steps = workSteps(work.kind);
  const problem = work.kind === "problem";
  const set = (patch: Partial<WorkItOut>) => onChange({ ...work, ...patch });
  const setOption = (index: number, patch: Partial<WorkOption>) => set({ options: work.options.map((option, at) => at === index ? { ...option, ...patch } : option) });
  /** Move on, and ask the AI for what the next step needs (only when it has nothing yet). */
  const go = (step: WorkStep, base: WorkItOut = work) => {
    const next = { ...base, step };
    onChange(next);
    if (step === "options" && problem && !next.options.length) onAsk("fixes", next);
    else if (step === "options" && !problem && !next.options.length) onAsk("options", next);
    else if (step === "causes" && !next.causes.length) onAsk("causes", next);
    else if (step === "weigh" && next.options.some((option) => !option.points.length)) onAsk("weigh", next);
  };
  const stepIndex = steps.findIndex((item) => item.step === work.step);
  const due = checkBackDue(work);

  const rail = work.step === "offer" ? null : <nav className="work-rail" aria-label="Steps">
    {steps.map((item, index) => {
      const current = item.step === work.step || (work.step === "decided" && item.step === "decide");
      const reachable = !readOnly && (index < stepIndex || work.step === "decided") && !current;
      return <button key={item.step} type="button" className={current ? "is-current" : ""} aria-current={current ? "step" : undefined}
        disabled={!reachable} onClick={() => set({ step: item.step })}>{item.label}</button>;
    })}
  </nav>;

  const thinking = busy ? <p className="work-thinking" role="status"><span className="work-dot is-ai" aria-hidden="true" />Thinking…</p> : null;
  const failed = error ? <p className="work-error" role="alert">{error}</p> : null;

  let body: ReactNode = null;
  if (work.step === "offer") {
    body = <>
      <AINote>{problem
        ? "This sounds like a problem to solve. Want to work it out step by step: what happens, what could cause it, and the cheapest way to check?"
        : "This is a choice. Want to work it out step by step? Your goal, the options, what each one gives up, then a decision."}</AINote>
      <div className="work-actions">
        <button type="button" className="work-primary" disabled={readOnly} onClick={() => go("goal")}>Work it out</button>
        <button type="button" disabled={readOnly} onClick={onDecline}>Just give me your read</button>
      </div>
    </>;
  } else if (work.step === "goal") {
    body = <>
      <AINote>{problem ? "What exactly happens, and since when?" : "What are you trying to get out of this?"}</AINote>
      <Field label={problem ? "What happens" : "Your goal"} value={work.goal} onCommit={(goal) => set({ goal })} multiline autoFocus={!work.goal} readOnly={readOnly}
        placeholder={problem ? "Write what you see…" : "Write your goal…"} />
      <div className="work-actions">
        <button type="button" className="work-primary" disabled={readOnly || Boolean(busy)} onClick={() => go(nextStep(work.kind, "goal"))}>
          {problem ? "Find causes" : "Options"}</button>
      </div>
    </>;
  } else if (work.step === "causes") {
    const statuses: CauseStatus[] = ["untested", "holds", "ruled out"];
    body = <>
      {work.causes.length ? <AINote>What could cause it, cheapest to check first. Mark each once you've checked.</AINote> : null}
      <ul className="work-causes">
        {work.causes.map((cause, index) => <li key={`${index}:${cause.name}`} className={`work-card${cause.ai ? " is-ai" : ""} is-${cause.status.replace(" ", "-")}`}>
          <Field label="Cause" value={cause.name} readOnly={readOnly}
            onCommit={(name) => set({ causes: name ? work.causes.map((item, at) => at === index ? { ...item, name } : item) : work.causes.filter((_, at) => at !== index) })} />
          <div className="work-check"><span>Check:</span><Field label="How to check" value={cause.check} readOnly={readOnly}
            onCommit={(check) => set({ causes: work.causes.map((item, at) => at === index ? { ...item, check } : item) })} /></div>
          <div className="work-status" role="group" aria-label="Checked?">
            {statuses.map((status) => <button key={status} type="button" disabled={readOnly} aria-pressed={cause.status === status}
              onClick={() => set({ causes: work.causes.map((item, at) => at === index ? { ...item, status } : item) })}>
              {status === "untested" ? "Not checked" : status === "holds" ? "It's this" : "Ruled out"}</button>)}
          </div>
        </li>)}
      </ul>
      {!readOnly ? <Field label="Another cause" value="" placeholder="+ Another cause" clearOnCommit
        onCommit={(name) => name && set({ causes: [...work.causes, { name, check: "", status: "untested" }] })} /> : null}
      <div className="work-actions">
        <button type="button" className="work-primary" disabled={readOnly || Boolean(busy) || !work.causes.length} onClick={() => go("options")}>Find fixes</button>
        {!busy && !readOnly ? <button type="button" onClick={() => onAsk("causes", work)}>More causes</button> : null}
      </div>
    </>;
  } else if (work.step === "options") {
    body = <>
      <ul className="work-options">
        {work.options.map((option, index) => <li key={`${index}:${option.name}`} className={option.ai ? "is-ai" : ""}>
          <span className={`work-swatch is-${index % 4}`} aria-hidden="true" />
          <Field label="Option" value={option.name} readOnly={readOnly}
            onCommit={(name) => set({ options: name ? work.options.map((item, at) => at === index ? { ...item, name } : item) : work.options.filter((_, at) => at !== index) })} />
          {!readOnly ? <button type="button" className="work-x" aria-label={`Drop ${option.name}`} onClick={() => set({ options: work.options.filter((_, at) => at !== index) })}>×</button> : null}
        </li>)}
      </ul>
      {work.suggestions.map((suggestion) => <div key={suggestion} className="work-suggestion">
        <AINote>Another way? {suggestion}</AINote>
        <div className="work-actions">
          <button type="button" disabled={readOnly} onClick={() => set({ suggestions: work.suggestions.filter((item) => item !== suggestion),
            options: [...work.options, { name: suggestion, points: [], givesUp: "", assumes: "", assumeStatus: "untested", ai: true }] })}>Add as an option</button>
          <button type="button" disabled={readOnly} onClick={() => set({ suggestions: work.suggestions.filter((item) => item !== suggestion) })}>Not this</button>
        </div>
      </div>)}
      {!readOnly ? <Field label={problem ? "Another fix" : "Another option"} value="" placeholder={problem ? "+ Another fix" : "+ Another option"} clearOnCommit
        onCommit={(name) => name && set({ options: [...work.options, { name, points: [], givesUp: "", assumes: "", assumeStatus: "untested" }] })} /> : null}
      <div className="work-actions">
        <button type="button" className="work-primary" disabled={readOnly || Boolean(busy) || work.options.length < 1} onClick={() => go("weigh")}>Weigh them</button>
      </div>
    </>;
  } else if (work.step === "weigh") {
    const assumeStatuses: AssumeStatus[] = ["untested", "holds", "wrong"];
    body = <>
      <div className="work-columns">
        {work.options.map((option, index) => {
          const score = optionScore(option), total = score.for + score.against;
          const points = [...option.points.map((point, at) => ({ point, at }))].sort((a, b) => (a.point.sign === b.point.sign ? 0 : a.point.sign === "+" ? -1 : 1));
          return <section key={`${index}:${option.name}`} className="work-column" aria-label={option.name}>
            <h4><span className={`work-swatch is-${index % 4}`} aria-hidden="true" />{option.name}</h4>
            <div className={`work-bar is-${index % 4}`} aria-hidden="true"><span style={{ width: `${total ? Math.round(100 * score.for / total) : 0}%` }} /></div>
            <p className="work-score">{score.for} for · {score.against} against, by your weights</p>
            <ul className="work-points">
              {points.map(({ point, at }) => <li key={`${at}:${point.text}`} className={point.ai ? "is-ai" : ""}>
                <button type="button" className="work-sign" disabled={readOnly} aria-label={point.sign === "+" ? "For. Change to against" : "Against. Change to for"}
                  onClick={() => setOption(index, { points: option.points.map((item, i) => i === at ? { ...item, sign: item.sign === "+" ? "-" : "+" } : item) })}>{point.sign === "+" ? "+" : "−"}</button>
                <span className="work-point-text">{point.text}{point.ai ? <small> AI</small> : null}</span>
                <Weight value={point.weight} readOnly={readOnly} onChange={(weight) => setOption(index, { points: option.points.map((item, i) => i === at ? { ...item, weight } : item) })} />
                {!readOnly ? <button type="button" className="work-x" aria-label={`Drop: ${point.text}`} onClick={() => setOption(index, { points: option.points.filter((_, i) => i !== at) })}>×</button> : null}
              </li>)}
            </ul>
            {!readOnly ? <div className="work-add">
              <Field label={`For ${option.name}`} value="" placeholder="+ For" clearOnCommit onCommit={(text) => text && setOption(index, { points: [...option.points, { sign: "+", text, weight: 2 }] })} />
              <Field label={`Against ${option.name}`} value="" placeholder="− Against" clearOnCommit onCommit={(text) => text && setOption(index, { points: [...option.points, { sign: "-", text, weight: 2 }] })} />
            </div> : null}
            <div className="work-gives-up"><span className="work-label">Gives up</span>
              <Field label={`What ${option.name} gives up`} value={option.givesUp} placeholder="What you can't do instead" readOnly={readOnly} multiline onCommit={(givesUp) => setOption(index, { givesUp })} /></div>
            <div className="work-assumes"><span className="work-label">Assumes</span>
              <Field label={`What ${option.name} assumes`} value={option.assumes} placeholder="What has to be true" readOnly={readOnly} multiline onCommit={(assumes) => setOption(index, { assumes })} />
              <div className="work-status" role="group" aria-label="Is it true?">
                {assumeStatuses.map((status) => <button key={status} type="button" disabled={readOnly} aria-pressed={option.assumeStatus === status} onClick={() => setOption(index, { assumeStatus: status })}>
                  {status === "untested" ? "Untested" : status === "holds" ? "Checked, holds" : "Checked, wrong"}</button>)}
              </div>
            </div>
            <button type="button" className="work-lean" disabled={readOnly || Boolean(busy)} onClick={() => {
              const today = isoDay(new Date());
              const next: WorkItOut = { ...work, leaning: option.name, step: "decide",
                decision: work.decision && work.decision.chose === option.name ? work.decision
                  : { decided: today, chose: option.name, because: "", givesUp: "", test: "", changeIt: "", checkBack: addDays(today, 30) } };
              onChange(next);
              if (!next.decision?.because && !next.decision?.test) onAsk("decide", next);
            }}>Leaning {option.name}</button>
          </section>;
        })}
      </div>
      {work.turnsOn ? <div className="work-turns-on"><AINote>It turns on this: {work.turnsOn}</AINote></div> : null}
      {!busy && !readOnly && work.options.some((option) => !option.points.length) ? <div className="work-actions"><button type="button" onClick={() => onAsk("weigh", work)}>Weigh the rest with AI</button></div> : null}
    </>;
  } else if (work.step === "decide" || work.step === "decided") {
    const decision: WorkDecision = work.decision ?? { decided: isoDay(new Date()), chose: work.leaning, because: "", givesUp: "", test: "", changeIt: "", checkBack: addDays(isoDay(new Date()), 30) };
    const setDecision = (patch: Partial<WorkDecision>) => set({ decision: { ...decision, ...patch } });
    const written = work.step === "decided";
    const outcomes: Outcome[] = ["better", "as expected", "worse"];
    body = <>
      {due ? <div className="work-check-back">
        <AINote>On {readableDay(decision.decided)} you chose {decision.chose}{decision.test ? `, planning to test it by: ${decision.test.replace(/[.!\s]+$/u, "")}` : ""}. How did it go?</AINote>
        <div className="work-actions">{outcomes.map((outcome) => <button key={outcome} type="button" disabled={readOnly}
          onClick={() => { const next = { ...work, decision: { ...decision, outcome } }; onChange(next); onWriteDecision(next); }}>
          {outcome === "better" ? "Better than expected" : outcome === "as expected" ? "About right" : "Worse"}</button>)}</div>
      </div> : null}
      {written && decision.outcome ? <AINote>You said it went {decision.outcome === "as expected" ? "about as expected" : decision.outcome === "better" ? "better than expected" : "worse than expected"}. Add a line on what happened?</AINote> : null}
      {written && decision.outcome ? <Field label="How it went" value={decision.howItWent ?? ""} placeholder="What happened…" multiline readOnly={readOnly}
        onCommit={(howItWent) => { const next = { ...work, decision: { ...decision, howItWent } }; onChange(next); onWriteDecision(next); }} /> : null}
      {!written ? <AINote>{decision.because || decision.test ? "Here's a draft of your decision. Change anything, then write it into your page." : "Write down your decision."}</AINote> : null}
      <dl className="work-decision">
        <dt>Chose</dt><dd>
          {written ? decision.chose : <select aria-label="Chose" value={decision.chose} disabled={readOnly} onChange={(event) => setDecision({ chose: event.target.value })}>
            {[...new Set([decision.chose, ...work.options.map((option) => option.name)].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
          </select>}
        </dd>
        <dt>Because</dt><dd><Field label="Because" value={decision.because} readOnly={readOnly} multiline onCommit={(because) => setDecision({ because })} /></dd>
        <dt>Gives up</dt><dd><Field label="Gives up" value={decision.givesUp} readOnly={readOnly} multiline onCommit={(givesUp) => setDecision({ givesUp })} /></dd>
        <dt>Cheapest test</dt><dd><Field label="Cheapest test" value={decision.test} readOnly={readOnly} multiline onCommit={(test) => setDecision({ test })} /></dd>
        <dt>Would change it</dt><dd><Field label="Would change my mind" value={decision.changeIt} readOnly={readOnly} multiline onCommit={(changeIt) => setDecision({ changeIt })} /></dd>
        <dt>Check back</dt><dd><input className="work-field" type="date" aria-label="Check back on" value={decision.checkBack} readOnly={readOnly}
          onChange={(event) => setDecision({ checkBack: event.target.value })} /></dd>
      </dl>
      <div className="work-actions">
        <button type="button" className="work-primary" disabled={readOnly || Boolean(busy) || !decision.chose}
          onClick={() => { const next: WorkItOut = { ...work, step: "decided", decision: { ...decision, decided: decision.decided || isoDay(new Date()) } }; onChange(next); onWriteDecision(next); }}>
          {written ? "Update it in the page" : "Write it into the page"}</button>
      </div>
      {written && !decision.outcome ? <p className="work-hint">It's in your page as plain text. On {readableDay(decision.checkBack)} this note asks how it went.</p> : null}
    </>;
  }

  return <div className={`work-it-out is-${work.step}`} data-work-kind={work.kind}>
    <div className="work-head"><span className="work-title">Work it out</span>{rail}</div>
    {work.question && work.step !== "offer" ? <p className="work-question">{work.question}</p> : null}
    {work.goal && work.step !== "offer" && work.step !== "goal" ? <p className="work-goal"><span>{problem ? "What happens" : "Goal"}</span> {work.goal}</p> : null}
    {body}
    {thinking}
    {failed}
  </div>;
}
