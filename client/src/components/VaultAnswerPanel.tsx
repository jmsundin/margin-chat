import { useEffect, useId, useLayoutEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import type { AIRetrievalPassage, AIRetrievalRecord } from "../types";
import { renderObsidianMarkdownToHtml } from "../lib/markdown";
import { renderMermaidBlocksIn } from "../lib/mermaidDiagrams";
import { citationLabels, vaultAnswerSources, vaultAnswerWebSources } from "../lib/vaultAnswer";
import { spotlightFromAnswer } from "../lib/mapSpotlight";
import "./NoteChatPanel.css";
import "./VaultAnswerPanel.css";

export interface VaultAnswerState {
  question: string;
  status: "answering" | "done" | "failed" | "stopped";
  answer: string;
  retrieval: AIRetrievalRecord | null;
  error?: string;
  /** The document it was saved as. */
  savedId?: string;
  /** An earlier saved answer to the same question, offered for updating instead of a second copy. */
  existing?: { id: string; title: string };
}

export interface VaultAnswerPanelProps {
  answer: VaultAnswerState;
  onOpenSource: (passage: AIRetrievalPassage) => void;
  onSave: (mode: "new" | "update") => void;
  onOpenSaved: (id: string) => void;
  onStop: () => void;
  onRetry: () => void;
  onClose: () => void;
  /** Lights the sources on the Map: cited ones bright, the rest faint. */
  onShowOnMap?: (scores: Record<string, number>) => void;
}

/** [Vault 2] and [Wiki 1] in the streamed answer as [2] and [W1], matching the marks in the Sources lists. */
export function citationsAsMarks(answer: string) {
  return answer.replace(/\[((?:Vault|Wiki) \d+(?:\s*,\s*(?:(?:Vault|Wiki) )?\d+)*)\]/gu, (_match, inside: string) =>
    `[${citationLabels(inside).map(sourceMark).join(",")}]`);
}

/** "Vault 2" → "2", "Wiki 1" → "W1". */
const sourceMark = (label: string | undefined) => label?.replace(/^Vault /u, "").replace(/^Wiki /u, "W") ?? "";
const sourceNumber = (passage: AIRetrievalPassage) => sourceMark(passage.label);

/**
 * Answer from my vault: the answer to a search, from the user's own passages
 * first, then Wikipedia and general knowledge, each part labelled, with the
 * sources it cites. Nothing is saved until the user saves it.
 */
export default function VaultAnswerPanel({ answer, onOpenSource, onSave, onOpenSaved, onStop, onRetry, onClose, onShowOnMap }: VaultAnswerPanelProps) {
  const titleId = useId();
  const bodyRef = useRef<HTMLDivElement>(null);
  const html = useMemo(() => renderObsidianMarkdownToHtml(citationsAsMarks(answer.answer)), [answer.answer]);
  const sources = vaultAnswerSources(answer.retrieval);
  const web = vaultAnswerWebSources(answer.retrieval);
  const notFound = answer.status === "done" && answer.retrieval && answer.retrieval.status !== "used" && !answer.answer.trim();
  useLayoutEffect(() => { if (bodyRef.current) void renderMermaidBlocksIn(bodyRef.current); }, [html]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target instanceof Node ? event.target : null;
      if (target && !document.querySelector(".vault-answer")?.contains(target) && target !== document.body) return;
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(<aside className="note-chat vault-answer" role="complementary" aria-labelledby={titleId}>
    <header className="note-chat-head">
      <div>
        <h2 id={titleId}>Answer from my vault</h2>
        <p className="note-chat-subtitle" title={answer.question}>{answer.question}</p>
      </div>
      <button type="button" className="note-chat-close" aria-label="Close the answer" onClick={onClose}>×</button>
    </header>
    <div className="note-chat-log" aria-live="polite" aria-busy={answer.status === "answering"}>
      {answer.answer ? <div ref={bodyRef} className="note-chat-answer message-content is-markdown" dangerouslySetInnerHTML={{ __html: html }} /> : null}
      {answer.status === "answering" && !answer.answer ? <p className="note-chat-thinking" role="status">Reading your vault and Wikipedia…</p> : null}
      {answer.status === "failed" ? <p className="vault-answer-error" role="alert">{answer.error ?? "The answer couldn't be written. Try again."}</p> : null}
      {answer.status === "stopped" ? <p className="note-chat-thinking">Stopped.</p> : null}
      {notFound ? <p className="note-chat-intro">{answer.retrieval?.note ?? "Nothing in your vault matched this question well enough to answer from it."}</p> : null}
      {answer.existing && !answer.savedId ? <p className="vault-answer-existing">You saved an answer to this before: <button type="button" onClick={() => onOpenSaved(answer.existing!.id)}>{answer.existing.title}</button></p> : null}
      {sources.length ? <section className="vault-answer-sources" aria-label="Sources">
        <div className="vault-answer-sources-head"><h3>From your vault</h3>
          {onShowOnMap && answer.status !== "answering" ? <button type="button" className="vault-answer-secondary" onClick={() => onShowOnMap(spotlightFromAnswer(answer.retrieval))}>Show on Map</button> : null}</div>
        <ol>{sources.map((passage) => <li key={`${passage.label ?? ""}:${passage.id}`} className={passage.cited ? "is-cited" : undefined}>
          <button type="button" onClick={() => onOpenSource(passage)} title={passage.excerpt ?? passage.title}>
            {sourceNumber(passage) ? <span className="vault-answer-number">{sourceNumber(passage)}</span> : null}
            <span className="vault-answer-source-title">{passage.title}</span>
            {passage.heading ? <span className="vault-answer-source-meta">{passage.heading}</span> : null}
            {!passage.cited && answer.status === "done" ? <span className="vault-answer-source-meta">Read, not cited</span> : null}
          </button>
        </li>)}</ol>
      </section> : null}
      {web.length && answer.status !== "answering" ? <section className="vault-answer-sources" aria-label="From Wikipedia">
        <div className="vault-answer-sources-head"><h3>From Wikipedia</h3></div>
        <ol>{web.map((article) => <li key={article.url} className={article.cited ? "is-cited" : undefined}>
          <a href={article.url} target="_blank" rel="noopener noreferrer" title={article.excerpt ?? article.title}>
            {article.label ? <span className="vault-answer-number">{sourceMark(article.label)}</span> : null}
            <span className="vault-answer-source-title">{article.title}</span>
            {!article.cited && answer.status === "done" ? <span className="vault-answer-source-meta">Read, not cited</span> : null}
          </a>
        </li>)}</ol>
      </section> : null}
    </div>
    <footer className="note-chat-form vault-answer-actions">
      {answer.status === "answering" ? <button type="button" className="note-chat-send" onClick={onStop}>Stop</button>
        : answer.savedId ? <button type="button" className="note-chat-send" onClick={() => onOpenSaved(answer.savedId!)}>Open saved document</button>
        : answer.status === "done" && answer.answer.trim() && answer.existing ? <>
          <button type="button" className="note-chat-send" onClick={() => onSave("update")}>Update saved answer</button>
          <button type="button" className="vault-answer-secondary" onClick={() => onSave("new")}>Save as new</button>
        </>
        : answer.status === "done" && answer.answer.trim() ? <button type="button" className="note-chat-send" onClick={() => onSave("new")}>Save as document</button>
        : <button type="button" className="note-chat-send" onClick={onRetry}>Try again</button>}
      <span className="vault-answer-hint">{answer.savedId ? "Saved, linked to its sources." : "Your vault first, then Wikipedia and general knowledge, each labelled. Nothing is saved until you save it."}</span>
    </footer>
  </aside>, document.body);
}
