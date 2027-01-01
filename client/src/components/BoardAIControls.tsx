import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { formatCost } from "@margin-chat/workspace-contracts/modelPrices";
import { boardLinkedDocument, type BoardActions, type BoardTurn, type Box } from "../lib/boardAI";
import {
  BOARD_KINDS, BOARD_LOOKS, BOARD_READS, BOARD_ROLES, BOARD_SIZES, BOARD_WHENS, boardCompareModels, boardModelChoices, boardMonth, sameModel,
  type BoardAISettings, type BoardKind, type BoardModel, type BoardSpend,
} from "../lib/boardAISettings";
import { getBackendServiceModelLabel } from "../lib/services";
import ServicePickerModal from "./ServicePickerModal";
import "./BoardAI.css";

const modelName = (model: BoardModel) => model.serviceId === "backend-services" ? "Auto" : getBackendServiceModelLabel(model.serviceId, model.modelId);
const Caret = () => <svg className="board-ai-caret" aria-hidden="true" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="m6 9 6 6 6-6" /></svg>;

/** Closes a menu on Escape or a press outside it. Presses on `opener` are left to the button itself. */
function useDismiss(ref: RefObject<HTMLElement | null>, onClose: () => void, opener?: string) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const press = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target || ref.current?.contains(target) || (opener && target.closest(opener)) || target.closest("[role=dialog][aria-modal=true]")) return;
      close.current();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector("[role=dialog][aria-modal=true]")) return;
      event.stopPropagation();
      close.current();
    };
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("pointerdown", press, true); document.removeEventListener("keydown", key, true); };
  }, [ref, opener]);
}

function Chips<T extends string>({ label, choices, value, onPick }: { label: string; choices: ReadonlyArray<{ id: T; label: string; hint?: string }>; value: T; onPick: (id: T) => void }) {
  const id = useId();
  return <section className="board-ai-group"><h3 id={id}>{label}</h3>
    <div className="board-ai-chips" role="group" aria-labelledby={id}>{choices.map((choice) => <button key={choice.id} type="button" title={choice.hint}
      aria-pressed={choice.id === value} onClick={() => onPick(choice.id)}>{choice.label}</button>)}</div></section>;
}

/** The short list of models, the document's own first; "More models…" opens the app's full picker. */
function ModelList({ current, documentModel, recent, allowDocument = true, onPick }: {
  current: BoardModel | null; documentModel: BoardModel; recent: BoardModel[]; allowDocument?: boolean; onPick: (model: BoardModel | null) => void;
}) {
  const [all, setAll] = useState(false);
  const choices = boardModelChoices();
  const extra = current && !choices.some((choice) => sameModel(choice, current)) ? current : null;
  return <div className="board-ai-models" role="group" aria-label="Models">
    {allowDocument ? <button type="button" aria-pressed={current === null} onClick={() => onPick(null)}><span>Same as this document</span><small>{modelName(documentModel)}</small></button> : null}
    {extra ? <button type="button" aria-pressed="true" onClick={() => onPick(extra)}><span>{modelName(extra)}</span></button> : null}
    {choices.map((choice) => <button key={`${choice.serviceId}:${choice.modelId}`} type="button" aria-pressed={sameModel(choice, current)}
      onClick={() => onPick({ serviceId: choice.serviceId, modelId: choice.modelId })}><span>{choice.label}</span><small>{choice.note}</small></button>)}
    <button type="button" onClick={() => setAll(true)}><span>More models…</span></button>
    {all ? <ServicePickerModal isOpen currentModelId={(current ?? documentModel).modelId} currentServiceId={(current ?? documentModel).serviceId} recentSelections={recent}
      onClose={() => setAll(false)} onSelectModel={(serviceId, modelId) => { setAll(false); onPick({ serviceId, modelId }); }} /> : null}
  </div>;
}

export interface BoardMenuProps {
  settings: BoardAISettings; onChange: (change: Partial<BoardAISettings>) => void; spend: BoardSpend | null;
  actions: Pick<BoardActions, "documentModel" | "recentModels" | "instruction" | "onInstruction">; onClose: () => void;
}

/** The menu under "AI diagrams on": when the AI answers, its model, what it draws and how big. More options… opens the rest. */
export function BoardAIMenu({ settings, onChange, spend, actions, onClose }: BoardMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState<"short" | "more">("short");
  const [modelsOpen, setModelsOpen] = useState(false);
  const [slot, setSlot] = useState<number | null>(null);
  const [instruction, setInstruction] = useState(actions.instruction);
  const instructionId = useId();
  const saved = useRef(actions.instruction);
  const latest = useRef({ instruction, save: actions.onInstruction });
  latest.current = { instruction, save: actions.onInstruction };
  const saveInstruction = useRef(() => {
    const text = latest.current.instruction.trim();
    if (text === saved.current.trim()) return;
    saved.current = text;
    latest.current.save(text);
  });
  // Closing the menu by a press outside it never fires the box's blur first on every browser.
  useEffect(() => { const save = saveInstruction.current; return () => save(); }, []);
  useDismiss(ref, onClose, ".board-ai-toggle");
  useEffect(() => { ref.current?.focus({ preventScroll: true }); if (ref.current) ref.current.scrollTop = 0; }, [page]);
  const compared = boardCompareModels(settings, actions.documentModel);
  const toggleRole = (id: BoardAISettings["roles"][number]) => {
    const roles = settings.roles.includes(id) ? settings.roles.filter((role) => role !== id) : BOARD_ROLES.map((role) => role.id).filter((role) => role === id || settings.roles.includes(role));
    // The AI always does something: to stop it, turn it off.
    if (roles.length) onChange({ roles });
  };
  return <div ref={ref} className={`board-ai-menu${page === "more" ? " is-more" : ""}`} role="dialog" aria-label="Board AI options" tabIndex={-1}>
    {page === "short" ? <>
      <Chips label="Answer" choices={BOARD_WHENS} value={settings.when} onPick={(when) => onChange({ when })} />
      <section className="board-ai-group"><h3>Model</h3>
        <button type="button" className="board-ai-model" aria-expanded={modelsOpen} onClick={() => setModelsOpen(!modelsOpen)}>
          <span>{settings.model ? modelName(settings.model) : "Same as this document"}{settings.model ? null : <small> · {modelName(actions.documentModel)}</small>}</span><Caret /></button>
        {modelsOpen ? <ModelList current={settings.model} documentModel={actions.documentModel} recent={actions.recentModels} onPick={(model) => { onChange({ model }); setModelsOpen(false); }} /> : null}
      </section>
      <Chips label="Draw as" choices={BOARD_KINDS} value={settings.kind} onPick={(kind) => onChange({ kind })} />
      <Chips label="Size" choices={BOARD_SIZES} value={settings.size} onPick={(size) => onChange({ size })} />
      <footer><button type="button" className="board-ai-link" onClick={() => setPage("more")}>More options…</button><span>Saved for this board</span></footer>
    </> : <>
      <header><h2>Board AI</h2><button type="button" className="board-ai-icon" aria-label="Close" onClick={onClose}>×</button></header>
      <section className="board-ai-group"><h3>When I write a note, the AI…</h3>
        <div className="board-ai-roles">{BOARD_ROLES.map((role) => <button key={role.id} type="button" aria-pressed={settings.roles.includes(role.id)} onClick={() => toggleRole(role.id)}>
          {role.label}<small>{role.hint}</small></button>)}</div></section>
      <Chips label="It reads" choices={BOARD_READS} value={settings.reads} onPick={(reads) => onChange({ reads })} />
      <section className="board-ai-group"><h3><label htmlFor={instructionId}>Tell the AI about this board</label></h3>
        <textarea id={instructionId} rows={2} maxLength={2000} value={instruction} placeholder="For example: I'm a beginner. Plain words, no jargon."
          onChange={(event) => setInstruction(event.target.value)} onBlur={() => saveInstruction.current()} /></section>
      <div className="board-ai-pair">
        <Chips label="Look" choices={BOARD_LOOKS} value={settings.look} onPick={(look) => onChange({ look })} />
        <Chips label="Compare models" choices={[{ id: "off", label: "Off" }, { id: "on", label: "Draw with 3", hint: "Three models draw each diagram, dashed; you keep one. Costs three answers." }]}
          value={settings.compare ? "on" : "off"} onPick={(value) => onChange(value === "on" ? { compare: true, compareModels: compared } : { compare: false })} />
      </div>
      {settings.compare ? <section className="board-ai-group"><h3>Draw with</h3>
        <div className="board-ai-chips">{compared.map((model, index) => <button key={index} type="button" aria-expanded={slot === index} onClick={() => setSlot(slot === index ? null : index)}>{modelName(model)}<Caret /></button>)}</div>
        {slot !== null ? <ModelList current={compared[slot]} documentModel={actions.documentModel} recent={actions.recentModels} allowDocument={false}
          onPick={(model) => { if (model && !compared.some((item, index) => index !== slot && sameModel(item, model))) onChange({ compareModels: compared.map((item, index) => index === slot ? model : item) }); setSlot(null); }} /> : null}
        {settings.roles.includes("map") ? null : <p className="board-ai-note">Comparing works with “Maps it out”.</p>}
      </section> : null}
      <footer><span title="What the AI's answers on this board cost at the providers' list prices">{spend && spend.month === boardMonth() ? `This board this month: ${formatCost(spend.micros)}` : "Nothing spent on this board this month"}</span>
        <button type="button" className="board-ai-link" onClick={() => setPage("short")}>Back to the short menu</button></footer>
    </>}
  </div>;
}

/** Keeps a floating bar inside the board: centred on nothing, left edge on the diagram's, never under Excalidraw's toolbar. */
function usePlaced(ref: RefObject<HTMLDivElement | null>, target: { left: number; top: number; above?: boolean; center?: boolean }, board: { width: number; height: number }, watch: unknown): CSSProperties {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const next = { width: element.offsetWidth, height: element.offsetHeight };
    setSize((current) => current.width === next.width && current.height === next.height ? current : next);
  }, [ref, watch, board.width]);
  const top = target.above ? target.top - size.height : target.top;
  return {
    left: Math.max(8, Math.min(target.center ? target.left - size.width / 2 : target.left, board.width - size.width - 8)),
    top: Math.max(68, Math.min(top, board.height - size.height - 64)),
    visibility: size.width ? undefined : "hidden",
  };
}

export type BarAction = { type: "redraw"; change: "another" | "simpler" | "detail"; model?: BoardModel | null; kind?: BoardKind } | { type: "keep" } | { type: "remove" };

/** The bar on one AI answer: draw it again another way, keep it or take it away. */
export function BoardTurnBar({ turn, rect, board, busy, actions, onAction }: {
  turn: BoardTurn; rect: Box; board: { width: number; height: number }; busy: boolean;
  actions: Pick<BoardActions, "documentModel" | "recentModels">; onAction: (action: BarAction) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<"model" | "kind" | null>(null);
  const style = usePlaced(ref, { left: rect.x, top: rect.y - 14, above: true }, board, turn.id);
  useDismiss(ref, () => setOpen(null));
  const info = turn.info;
  const diagram = info?.task === "map";
  const again = Boolean(info?.model);
  const kind = info?.kind ?? "auto";
  return <div ref={ref} className="board-ai-bar" role="toolbar" aria-label="AI answer" style={style}>
    {again ? <button type="button" disabled={busy} onClick={() => onAction({ type: "redraw", change: "another" })}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" /></svg>Another</button> : null}
    {again ? <button type="button" disabled={busy} aria-expanded={open === "model"} title="Draw this one again with another model" onClick={() => setOpen(open === "model" ? null : "model")}>{info?.modelLabel ?? "Model"}<Caret /></button> : null}
    {diagram ? <>
      <button type="button" disabled={busy} aria-expanded={open === "kind"} title="Draw this one again as another kind of diagram" onClick={() => setOpen(open === "kind" ? null : "kind")}>{kind === "auto" ? "Kind" : BOARD_KINDS.find((item) => item.id === kind)?.label}<Caret /></button>
      <button type="button" disabled={busy} onClick={() => onAction({ type: "redraw", change: "simpler" })}>Simpler</button>
      <button type="button" disabled={busy} onClick={() => onAction({ type: "redraw", change: "detail" })}>More detail</button>
    </> : null}
    {info?.kept ? null : <button type="button" className="is-keep" onClick={() => onAction({ type: "keep" })}>Keep</button>}
    <button type="button" aria-label="Remove this answer" title="Remove" onClick={() => onAction({ type: "remove" })}>×</button>
    {open === "model" ? <div className="board-ai-drop"><ModelList current={info?.model ?? null} documentModel={actions.documentModel} recent={actions.recentModels} allowDocument={false}
      onPick={(model) => { setOpen(null); onAction({ type: "redraw", change: "another", model }); }} /></div> : null}
    {open === "kind" ? <div className="board-ai-drop"><div className="board-ai-models" role="group" aria-label="Kinds of diagram">{BOARD_KINDS.map((item) => <button key={item.id} type="button" aria-pressed={item.id === kind}
      onClick={() => { setOpen(null); onAction({ type: "redraw", change: "another", kind: item.id }); }}><span>{item.label}</span></button>)}</div></div> : null}
  </div>;
}

/** Who drew an answer, under it. */
export function turnCaption(turn: BoardTurn): string {
  const info = turn.info;
  if (!info) return "";
  const kind = info.task === "map" && info.kind && info.kind !== "auto" ? BOARD_KINDS.find((item) => item.id === info.kind)?.label : undefined;
  return [info.modelLabel, kind, info.task === "map" ? `${turn.boxes} ${turn.boxes === 1 ? "box" : "boxes"}` : undefined, info.costMicros ? formatCost(info.costMicros) : undefined].filter(Boolean).join(" · ");
}

export type BoxAction = "open" | "expand" | "why" | "step" | "notes" | "ask" | "mine";
const BOX_ACTIONS: Array<{ id: BoxAction; label: string; hint: string }> = [
  { id: "expand", label: "Expand", hint: "Break it into the parts under it" },
  { id: "why", label: "Why?", hint: "Add the reason beside it" },
  { id: "step", label: "Next smallest step", hint: "One thing to do today, dashed until you keep it" },
  { id: "notes", label: "Find my notes on this", hint: "Links to documents in your vault" },
  { id: "ask", label: "Ask about this box", hint: "Opens Ask with the box and its diagram" },
  { id: "mine", label: "Make it mine", hint: "Your ink, so the AI treats it as your own" },
];

/** What you can do with the one AI box you clicked, opened from a small button at its corner. */
export function BoardBoxMenu({ rect, gap, board, link, check, onAction, onCheck }: {
  rect: Box; /** Space left between the box and its button. */ gap: number; board: { width: number; height: number }; link?: string | null; check?: { question: string; answer: string };
  onAction: (action: BoxAction) => void; onCheck: (reply: string) => Promise<string>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<"menu" | "check" | null>(null);
  const style = usePlaced(ref, { left: rect.x + rect.width / 2, center: true, ...(rect.y + rect.height + gap + 34 > board.height - 64 ? { top: rect.y - 20, above: true } : { top: rect.y + rect.height + gap }) }, board, open);
  useDismiss(ref, () => setOpen(null));
  return <div ref={ref} className={`board-ai-box${open ? " is-open" : ""}`} style={style}>
    {check && open !== "menu" ? <button type="button" className="board-ai-pill" aria-expanded={open === "check"} onClick={() => setOpen(open === "check" ? null : "check")}>Check me</button> : null}
    {open !== "check" ? <button type="button" className="board-ai-pill" aria-expanded={open === "menu"} aria-haspopup="true" onClick={() => setOpen(open === "menu" ? null : "menu")}>Ask AI<Caret /></button> : null}
    {open === "menu" ? <div className="board-ai-drop is-box">
      {link ? <button type="button" onClick={() => onAction("open")}>Open<small>{boardLinkedDocument(link) ? "The document this links to" : "The page this links to"}</small></button> : null}
      {BOX_ACTIONS.map((action) => <button key={action.id} type="button" className={action.id === "mine" ? "is-last" : undefined} onClick={() => { setOpen(null); onAction(action.id); }}>{action.label}<small>{action.hint}</small></button>)}
    </div> : null}
    {open === "check" && check ? <CheckMe check={check} onCheck={onCheck} /> : null}
  </div>;
}

function CheckMe({ check, onCheck }: { check: { question: string; answer: string }; onCheck: (reply: string) => Promise<string> }) {
  const [reply, setReply] = useState("");
  const [state, setState] = useState<{ kind: "idle" | "busy" } | { kind: "told" | "error"; text: string }>({ kind: "idle" });
  const [shown, setShown] = useState(false);
  async function submit() {
    if (!reply.trim() || state.kind === "busy") return;
    setState({ kind: "busy" });
    try { setState({ kind: "told", text: await onCheck(reply.trim()) }); }
    catch (error) { setState({ kind: "error", text: error instanceof Error ? error.message : "The AI couldn't check that. Try again." }); }
  }
  return <form className="board-ai-drop is-check" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
    <label>{check.question}<textarea autoFocus rows={3} maxLength={2000} value={reply} onChange={(event) => setReply(event.target.value)} placeholder="Answer in your own words" /></label>
    <div><button type="submit" className="is-keep" disabled={!reply.trim() || state.kind === "busy"}>{state.kind === "busy" ? "Checking…" : "Check"}</button>
      <button type="button" onClick={() => setShown(!shown)}>{shown ? "Hide answer" : "Show answer"}</button></div>
    {state.kind === "told" || state.kind === "error" ? <p role={state.kind === "error" ? "alert" : "status"}>{state.text}</p> : null}
    {shown ? <p><strong>Answer:</strong> {check.answer}</p> : null}
  </form>;
}

/** The name over a dashed choice and its Keep button: under a diagram, or beside a small step. */
export function BoardChoice({ turn, rect, small, onKeep, onRemove }: { turn: BoardTurn; rect: Box; small: boolean; onKeep: () => void; onRemove: () => void }) {
  const buttons: ReactNode = <><button type="button" className="is-keep" aria-label={`Keep ${small ? `“${turn.words[0] ?? "this step"}”` : `${turn.info?.modelLabel ?? "this"}'s diagram`}`} onClick={onKeep}>{small ? "Keep" : "Keep this"}</button>
    <button type="button" aria-label="Remove this one" onClick={onRemove}>×</button></>;
  return small ? <div className="board-ai-choice" style={{ left: rect.x + rect.width + 8, top: rect.y + rect.height / 2, transform: "translateY(-50%)" }}>{buttons}</div> : <>
    <div className="board-ai-choice-name" style={{ left: rect.x, top: rect.y - 30, maxWidth: Math.max(120, rect.width) }}>{turnCaption(turn)}</div>
    <div className="board-ai-choice" style={{ left: rect.x, top: rect.y + rect.height + 12 }}>{buttons}</div>
  </>;
}
