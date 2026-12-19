import { type ReactNode, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Message } from "../types";
import { renderObsidianMarkdownToHtml } from "../lib/markdown";
import { renderMermaidBlocksIn } from "../lib/mermaidDiagrams";
import { PLAY_STARTERS, splitTryNext, TRY_NEXT_HEADING } from "../lib/noteChat";
import { loadTextDraft, saveTextDraft } from "../lib/textDrafts";
import { SideDocumentIcon } from "./DocumentNewButtons";
import { useKeyboardSafeSheet } from "../lib/useKeyboardSafeSheet";
import "./NoteChatPanel.css";

const STARTERS = ["What is the main claim here, in one line?", "Where is the evidence thinnest?", "What should I find out next?"];

export interface NoteChatPanelProps {
  open: boolean;
  title: string;
  messages: Message[];
  pending: boolean;
  onAsk: (question: string) => void;
  onStop?: () => void;
  onClose: () => void;
  /** Where an unsent question is kept on this device, so a reload doesn't lose it. */
  draftKey?: string;
  /** How the AI works in this note (Tell the AI, how it joins in), under the title. */
  settings?: ReactNode;
  /** Play: asking about a game or exercise on screen, so the panel offers a tutor's questions and the AI sees the screen. */
  play?: boolean;
  /** Summarize the whole page into a new side document beside it. Absent where AI can't write one. */
  onSummarize?: () => void;
  /** Keep one answer as a side document of the page; returns the new document's id. */
  onSaveAnswer?: (question: string, answer: string, messageId: string) => string | null;
  /** Puts one answer into the page, at the cursor or at the end; returns where it went, or null when it couldn't. */
  onInsertAnswer?: (answer: string, where: "cursor" | "end") => AskAnswerInsertion | null;
  /** Takes an inserted answer back out of the page. */
  onUndoInsert?: (blockId: string) => void;
  /** Turns one answer into a small network on the Map. */
  onGraphAnswer?: (messageId: string, question: string, answer: string) => void;
  /** The side document an answer was already saved as, if it still exists, so reopening Ask doesn't offer to save it twice. */
  savedFor?: (messageId: string, question: string, answer: string) => string | undefined;
  /** Opens a side document an answer was saved as. */
  onOpenSaved?: (documentId: string) => void;
  /** Switch to asking the whole vault instead, under the title. */
  scopeSwitch?: ReactNode;
  /** On a computer, the pane beside the page Ask docks into; absent, Ask is a sheet over the page (phones). */
  container?: HTMLElement | null;
}

/** Where Insert at cursor or Add to end put an answer: its block, so Undo can take it back out. */
export interface AskAnswerInsertion { blockId: string; at: "cursor" | "end" }

interface AnswerActions {
  onSave?: () => void;
  savedId?: string;
  onOpenSaved?: (id: string) => void;
  onInsert?: (where: "cursor" | "end") => void;
  inserted?: AskAnswerInsertion;
  onUndoInsert?: () => void;
  onGraph?: () => void;
}

const icon = (path: ReactNode) => <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{path}</svg>;
const INSERT_ICON = icon(<><path d="M4 6h16M4 18h16" /><path d="M12 9v6M9 12h6" /></>);
const END_ICON = icon(<><path d="M4 5h16M4 10h16" /><path d="M12 14v6M9 17h6" /></>);
const GRAPH_ICON = icon(<><circle cx="6" cy="12" r="2.2" /><circle cx="18" cy="6" r="2.2" /><circle cx="18" cy="18" r="2.2" /><path d="m8 11 8-4M8 13l8 4" /></>);
const COPY_ICON = icon(<><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>);

function Answer({ content, latest, actions }: { content: string; latest: boolean; actions: AnswerActions }) {
  const { body } = useMemo(() => splitTryNext(content), [content]);
  const html = useMemo(() => renderObsidianMarkdownToHtml(body), [body]);
  const ref = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  useLayoutEffect(() => { if (ref.current) void renderMermaidBlocksIn(ref.current); }, [html]);
  useEffect(() => { if (!copied) return; const timer = window.setTimeout(() => setCopied(false), 1600); return () => window.clearTimeout(timer); }, [copied]);
  const { onSave, savedId, onOpenSaved, onInsert, inserted, onUndoInsert, onGraph } = actions;
  const shown = Boolean(onSave || onInsert || onGraph) && body.trim();
  return <div className={`note-chat-answer-wrap${latest ? " is-latest" : ""}`}>
    <div ref={ref} className="note-chat-answer message-content is-markdown" dangerouslySetInnerHTML={{ __html: html }} />
    {shown ? <div className="note-chat-answer-actions" role="group" aria-label="Use this answer">
      {onInsert ? inserted
        ? <button type="button" className="note-chat-answer-action is-saved" onClick={onUndoInsert} title="Take this answer back out of the page">
          {inserted.at === "cursor" ? INSERT_ICON : END_ICON}<span>{inserted.at === "cursor" ? "Inserted" : "Added to end"} · Undo</span></button>
        : <>
          <button type="button" className="note-chat-answer-action" onClick={() => onInsert("cursor")} title="Put this answer in the page under the line your cursor was last on">
            {INSERT_ICON}<span>Insert at cursor</span></button>
          <button type="button" className="note-chat-answer-action" onClick={() => onInsert("end")} title="Put this answer at the end of the page">
            {END_ICON}<span>Add to end</span></button>
        </> : null}
      {onSave ? savedId
        ? <button type="button" className="note-chat-answer-action is-saved" onClick={() => onOpenSaved?.(savedId)} title="Open the side document this answer was saved as">
          <SideDocumentIcon size={14} /><span>Saved as side doc · Open</span></button>
        : <button type="button" className="note-chat-answer-action" onClick={onSave} title="Keep this answer as a side document beside the page">
          <SideDocumentIcon size={14} /><span>Save as side doc</span></button> : null}
      {onGraph ? <button type="button" className="note-chat-answer-action" onClick={onGraph} title="Turn this answer into a small network on the Map: one node for the answer, one for each of its main points">
        {GRAPH_ICON}<span>Graph</span></button> : null}
      <button type="button" className="note-chat-answer-action" onClick={() => { void navigator.clipboard?.writeText(body.trim()).then(() => setCopied(true)).catch(() => undefined); }}
        title="Copy this answer as Markdown">{COPY_ICON}<span>{copied ? "Copied" : "Copy"}</span></button>
    </div> : null}
  </div>;
}

function TryNext({ items, onPick, label = TRY_NEXT_HEADING, lead }: { items: string[]; onPick: (item: string) => void; label?: string; lead?: ReactNode }) {
  if (!items.length) return null;
  return <section className="note-chat-try-next" aria-label={label}>
    <h3>{label}</h3>
    <ul>{lead ? <li>{lead}</li> : null}{items.map((item) => <li key={item}><button type="button" onClick={() => onPick(item)} title="Put this in the question box">{item}</button></li>)}</ul>
  </section>;
}

/**
 * Ask: a quiet panel at the right of the page. Answers use the whole note, quote
 * the passages they lean on, and end with a short "Try next" list; picking one puts it in the box.
 */
export default function NoteChatPanel({ open, title, messages, pending, onAsk, onStop, onClose, draftKey, settings, play = false, scopeSwitch, onSummarize, onSaveAnswer, onOpenSaved, savedFor, onInsertAnswer, onUndoInsert, onGraphAnswer, container }: NoteChatPanelProps) {
  // Answers already kept as side documents, by message id, so the button says where it went.
  const [saved, setSaved] = useState<Record<string, string>>({});
  // Answers put into the page this time Ask is open, by message id, so their button offers Undo.
  const [inserted, setInserted] = useState<Record<string, AskAnswerInsertion>>({});
  const [draft, setDraftText] = useState(() => draftKey ? loadTextDraft(draftKey) : "");
  const setDraft = (text: string) => {
    setDraftText(text);
    if (draftKey) saveTextDraft(draftKey, text);
  };
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const turns = messages.filter((message) => message.role === "user" || message.role === "assistant");
  const last = turns.at(-1);
  const waiting = pending && last?.role === "user";
  const lastAnswer = last?.role === "assistant" && !pending ? splitTryNext(last.content).tryNext : [];
  const sheetStyle = useKeyboardSafeSheet(open);

  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [turns.length, last?.content, open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target instanceof Node ? event.target : null;
      if (target && !document.querySelector(".note-chat")?.contains(target) && target !== document.body) return;
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  function pick(item: string) {
    setDraft(item);
    requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(item.length, item.length);
    });
  }

  function submit() {
    const question = draft.trim();
    if (!question || pending) return;
    onAsk(question);
    setDraft("");
  }

  return createPortal(<aside className={`note-chat${container ? " is-docked" : ""}`} style={container ? undefined : sheetStyle} role="complementary" aria-labelledby={titleId}>
    <header className="note-chat-head">
      <div>
        <h2 id={titleId}>Ask</h2>
        <p className="note-chat-subtitle">{title}</p>
        {scopeSwitch}
      </div>
      <button type="button" className="note-chat-close" aria-label="Close Ask" onClick={onClose}>×</button>
    </header>
    {settings ? <div className="note-chat-settings">{settings}</div> : null}
    <div ref={logRef} className="note-chat-log" aria-live="polite">
      {turns.length ? turns.map((message, index) => {
        if (message.role === "user") return <p key={message.id} className="note-chat-question">{message.content}</p>;
        const streaming = pending && message === last;
        const question = turns[index - 1]?.role === "user" ? turns[index - 1].content : "";
        const settled = !streaming;
        return <Answer key={message.id} content={message.content} latest={message === last} actions={{
          savedId: saved[message.id] ?? (settled ? savedFor?.(message.id, question, message.content) : undefined), onOpenSaved,
          onSave: onSaveAnswer && settled ? () => {
            const id = onSaveAnswer(question, message.content, message.id);
            if (id) setSaved((current) => ({ ...current, [message.id]: id }));
          } : undefined,
          onInsert: onInsertAnswer && settled ? (where) => {
            const placed = onInsertAnswer(message.content, where);
            if (placed) setInserted((current) => ({ ...current, [message.id]: placed }));
          } : undefined,
          inserted: inserted[message.id],
          onUndoInsert: () => {
            const placed = inserted[message.id];
            if (placed) onUndoInsert?.(placed.blockId);
            setInserted(({ [message.id]: _gone, ...rest }) => rest);
          },
          onGraph: onGraphAnswer && settled ? () => onGraphAnswer(message.id, question, message.content) : undefined,
        }} />;
      }) : <>
        {play ? <>
          <p className="note-chat-intro">Ask about what's on screen. The AI sees the page as it looks now, what you typed into it and your notes on it.</p>
          {/* A tutor's questions are asked straight away: a hint is wanted now, not edited first. */}
          <TryNext items={PLAY_STARTERS} onPick={(item) => { if (!pending) onAsk(item); }} label="Start with" />
        </> : <>
          <p className="note-chat-intro">Ask anything about this note. Answers use the whole note and quote the passages they lean on.</p>
          <TryNext items={STARTERS} onPick={pick} label="Start with" lead={onSummarize ? <button type="button" className="note-chat-summarize"
            onClick={onSummarize} disabled={pending} title="Write a summary of this page into a new side document beside it">
            <SideDocumentIcon size={15} /><span>Summarize into a side doc</span></button> : undefined} />
        </>}
      </>}
      {waiting ? <p className="note-chat-thinking" role="status">{play ? "Looking at the screen…" : "Reading the note…"}</p> : null}
      <TryNext items={lastAnswer} onPick={pick} />
    </div>
    <form className="note-chat-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <textarea ref={inputRef} rows={2} value={draft} placeholder={play ? "Ask about what's on screen…" : "Ask about this note…"} aria-label={play ? "Ask about what's on screen" : "Ask about this note"}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); }
        }} />
      {pending && onStop
        ? <button type="button" className="note-chat-send" onClick={onStop}>Stop</button>
        : <button type="submit" className="note-chat-send" disabled={!draft.trim()}>Ask</button>}
    </form>
  </aside>, container ?? document.body);
}
