import { useState } from "react";
import type { PendingAsk } from "../lib/pendingAsks";
import "./UnansweredAsks.css";

export interface UnansweredAsksProps {
  asks: PendingAsk[];
  /** Whether the document a question was asked in still exists, and what it is called now. */
  documentTitle: (ask: PendingAsk) => string | null;
  /** Asks it again where it was asked. False when that place is gone; the question is then kept here to copy. */
  onAskAgain: (ask: PendingAsk) => boolean;
  onOpen: (ask: PendingAsk) => void;
  onDismiss: (ask: PendingAsk) => void;
}

/**
 * Questions that were sent to the AI just before Margin Chat closed or reloaded, and never got an answer.
 * They stay here until the person asks again or dismisses them, so a crash never costs the words they typed.
 */
export default function UnansweredAsks({ asks, documentTitle, onAskAgain, onOpen, onDismiss }: UnansweredAsksProps) {
  const [copied, setCopied] = useState<string | null>(null);
  const [moved, setMoved] = useState<Record<string, boolean>>({});
  if (!asks.length) return null;

  async function copy(ask: PendingAsk) {
    try {
      await navigator.clipboard.writeText(ask.prompt);
      setCopied(ask.id);
    } catch {
      setCopied(null);
    }
  }

  return <section className="unanswered-asks" role="region" aria-label="Questions that weren't answered" data-testid="unanswered-asks">
    <header>
      <strong>{asks.length === 1 ? "Your question wasn't answered" : `${asks.length} questions weren't answered`}</strong>
      <span>Margin Chat closed before the AI replied. {asks.length === 1 ? "It was" : "They were"} kept on this device.</span>
    </header>
    <ul>
      {asks.map((ask) => {
        const title = documentTitle(ask);
        return <li key={ask.id}>
          <p className="unanswered-ask-text">{ask.prompt}</p>
          {ask.quote ? <p className="unanswered-ask-quote">About: “{ask.quote.length > 140 ? `${ask.quote.slice(0, 140)}…` : ask.quote}”</p> : null}
          <p className="unanswered-ask-where">
            {title !== null ? <>Asked in <button type="button" className="unanswered-ask-link" onClick={() => onOpen(ask)}>{title || "Untitled"}</button></>
              : <>Asked in {ask.documentTitle ? `“${ask.documentTitle}”` : "a document"}, which wasn't saved before the app closed.</>}
          </p>
          {moved[ask.id] ? <p className="unanswered-ask-note" role="status">The place it was asked from isn't there any more. Copy the question and ask it where you want the answer.</p> : null}
          <div className="unanswered-ask-actions">
            {title !== null && !moved[ask.id] ? <button type="button" className="is-primary" onClick={() => { if (!onAskAgain(ask)) setMoved((current) => ({ ...current, [ask.id]: true })); }}>Ask again</button> : null}
            <button type="button" className={title === null || moved[ask.id] ? "is-primary" : ""} onClick={() => void copy(ask)}>{copied === ask.id ? "Copied" : "Copy"}</button>
            <button type="button" onClick={() => onDismiss(ask)}>Dismiss</button>
          </div>
        </li>;
      })}
    </ul>
  </section>;
}
