import { useEffect, useRef } from "react";
import { findCountLabel } from "../lib/documentFind";

export interface DocumentFindBarProps {
  query: string;
  current: number;
  total: number;
  /** Bumped each time ⌘F is pressed, so a second press goes back to the field and selects what's in it. */
  focusKey: number;
  onQuery: (query: string) => void;
  onStep: (direction: 1 | -1) => void;
  onClose: () => void;
}

/** The small bar ⌘F opens over a document: what to find, how many there are, and the way between them. */
export default function DocumentFindBar(props: DocumentFindBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    input.select();
  }, [props.focusKey]);
  const label = findCountLabel(props.current, props.total, props.query);
  return <div className="document-find" role="search" aria-label="Find in document">
    <div className="document-find-box">
      <input ref={inputRef} type="text" className="document-find-input" value={props.query} placeholder="Find in document"
        aria-label="Find in document" spellCheck={false} autoComplete="off" enterKeyHint="search"
        onChange={(event) => props.onQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") { event.preventDefault(); props.onStep(event.shiftKey ? -1 : 1); }
          else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); props.onClose(); }
        }} />
      <span className={`document-find-count${props.query && !props.total ? " is-empty" : ""}`} aria-live="polite">{label}</span>
      <button type="button" className="document-find-button" aria-label="Previous match" title="Previous match (Shift+Enter)" disabled={!props.total}
        onMouseDown={(event) => event.preventDefault()} onClick={() => props.onStep(-1)}>
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 10l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
      </button>
      <button type="button" className="document-find-button" aria-label="Next match" title="Next match (Enter)" disabled={!props.total}
        onMouseDown={(event) => event.preventDefault()} onClick={() => props.onStep(1)}>
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
      </button>
      <button type="button" className="document-find-button" aria-label="Close find" title="Close (Esc)"
        onMouseDown={(event) => event.preventDefault()} onClick={props.onClose}>×</button>
    </div>
  </div>;
}
