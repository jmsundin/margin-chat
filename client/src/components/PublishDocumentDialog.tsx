import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { readPublishState, setPublished, type PublishState } from "../lib/publishedDocuments";
import "./DocumentMenu.css";

/**
 * Publish to web, from a document's ⋯ menu: one switch that gives the page a
 * secret link. Anyone with the link can read the page and write on it, without
 * an account; their edits land in this document like any other change.
 */
export default function PublishDocumentDialog({ documentId, title, onClose, returnFocus }: {
  documentId: string;
  title: string;
  onClose: () => void;
  returnFocus?: HTMLElement | null;
}) {
  const [state, setState] = useState<PublishState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const link = useRef<HTMLInputElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    let live = true;
    readPublishState(documentId).then((next) => { if (live) setState(next); })
      .catch((reason: Error) => { if (live) { setState({ available: false, published: false }); setError(reason.message); } });
    return () => { live = false; };
  }, [documentId]);

  useEffect(() => {
    const element = returnFocus;
    function keydown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      closeRef.current();
    }
    document.addEventListener("keydown", keydown, true);
    dialog.current?.focus();
    return () => {
      document.removeEventListener("keydown", keydown, true);
      if (element?.isConnected) element.focus();
    };
  }, [returnFocus]);

  useEffect(() => { if (state?.url) link.current?.select(); }, [state?.url]);

  async function change(published: boolean) {
    setBusy(true); setError(null); setCopied(false);
    try {
      const next = await setPublished(documentId, published);
      setState(next);
      if (next.url) void copy(next.url);
    } catch (reason) {
      setError((reason as Error).message);
    } finally { setBusy(false); }
  }

  async function copy(url: string) {
    try { await navigator.clipboard.writeText(url); setCopied(true); } catch { link.current?.select(); }
  }

  return createPortal(<div className="document-rename-backdrop"
    onPointerDown={(event) => event.stopPropagation()}
    onKeyDown={(event) => event.stopPropagation()}
    onClick={(event) => { event.stopPropagation(); if (event.target === event.currentTarget) onClose(); }}>
    <div ref={dialog} tabIndex={-1} className="document-rename-dialog publish-dialog" role="dialog" aria-modal="true" aria-label="Publish to web">
      <h2>Publish to web</h2>
      {state === null ? <p className="publish-dialog-text">Checking “{title}”…</p>
        : state.published && state.url ? <>
          <p className="publish-dialog-text">Anyone with this link can read <strong>{title}</strong> and write on it, without signing in. Their edits show up here.</p>
          <div className="publish-dialog-link">
            <input ref={link} readOnly value={state.url} aria-label="Public link" onFocus={(event) => event.currentTarget.select()} />
            <button type="button" onClick={() => void copy(state.url!)}>{copied ? "Copied" : "Copy"}</button>
          </div>
          <p className="document-rename-hint">Share it only with people you trust to edit. Stop publishing to turn the link off; publishing again makes a new one.</p>
          <div className="document-rename-actions">
            <button type="button" className="publish-dialog-stop" disabled={busy} onClick={() => void change(false)}>Stop publishing</button>
            <a className="publish-dialog-open" href={state.url} target="_blank" rel="noreferrer">Open page</a>
            <button type="button" onClick={onClose}>Done</button>
          </div>
        </> : state.available ? <>
          <p className="publish-dialog-text">Make a public link to <strong>{title}</strong>. Anyone you share it with can read the page and write on it, without an account. Their edits are saved into this document, and Version history can undo them.</p>
          <div className="document-rename-actions">
            <button type="button" onClick={onClose}>Cancel</button>
            <button type="submit" disabled={busy} onClick={() => void change(true)}>{busy ? "Publishing…" : "Publish"}</button>
          </div>
        </> : <>
          <p className="publish-dialog-text">Publishing needs your documents in the Margin Chat cloud, which comes with a Cloud plan.</p>
          <div className="document-rename-actions"><button type="button" onClick={onClose}>Close</button></div>
        </>}
      {error ? <p className="publish-dialog-error" role="alert">{error}</p> : null}
    </div>
  </div>, document.body);
}
