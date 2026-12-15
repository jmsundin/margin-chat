import type { Conversation, MessageAnchorLink } from "../types";
import { pdfPageFromSourceId } from "../lib/vaultFileDocuments";
import VaultFileViewer, { pdfPageSpan } from "./VaultFileViewer";
import { useState } from "react";

export interface BookPagesProps {
  /** The PDF the step reads. */
  pdf: Conversation;
  first: number;
  lastLabel?: string;
  /** Notes and links anchored in the PDF. */
  anchors: MessageAnchorLink[];
  /** Opens the whole PDF at this step's first page. */
  onOpenPdf: () => void;
  onOpenBranch: (id: string) => void;
}

/**
 * The pages of a book a roadmap step covers, shown in the step itself, with the notes made on
 * those pages listed under them: the step, the book and what was written about it in one place.
 */
export default function BookPages(props: BookPagesProps) {
  // Until the PDF has opened (and its page labels are known), the span is a guess from the numbers alone.
  const [shown, setShown] = useState<{ first: number; last: number } | null>(null);
  const span = shown ?? pdfPageSpan({ first: props.first, lastLabel: props.lastLabel }, null, props.first + 39);
  const notes = props.anchors.filter((link) => {
    const page = pdfPageFromSourceId(link.anchor.sourceMessageId);
    return page !== null && page >= span.first && page <= span.last;
  });
  const range = span.last > span.first ? `PDF pages ${span.first}–${span.last}` : `PDF page ${span.first}`;
  return <section className="book-pages" aria-label={`From ${props.pdf.title}`}>
    <header className="book-pages-head">
      <span><strong>From the book</strong> · {range}</span>
      <button type="button" onClick={props.onOpenPdf} title={`Open ${props.pdf.title} at this page`}>Open in PDF</button>
    </header>
    <div className="book-pages-frame">
      {props.pdf.vaultFile ? <VaultFileViewer conversation={props.pdf} file={props.pdf.vaultFile} anchors={props.anchors}
        pages={{ first: props.first, lastLabel: props.lastLabel, onShown: setShown }} onSelection={() => undefined} onOpenBranch={props.onOpenBranch} /> : null}
    </div>
    <div className="book-pages-notes">
      <strong>Your notes on these pages</strong>
      {notes.length ? <ul>
        {notes.map((link) => <li key={`${link.branchConversationId}:${link.anchor.sourceMessageId}:${link.anchor.startOffset}`}>
          <button type="button" onClick={() => props.onOpenBranch(link.branchConversationId)}>
            <span className="book-pages-note-title">{link.title || "Note"}</span>
            {link.anchor.quote ? <span className="book-pages-note-quote">“{link.anchor.quote.slice(0, 140)}”</span> : null}
            {link.preview?.content ? <span className="book-pages-note-preview">{link.preview.content.slice(0, 200)}</span> : null}
          </button>
        </li>)}
      </ul> : <p>None yet. Open the PDF and select a passage to add one.</p>}
    </div>
  </section>;
}
