import { useState } from "react";
import type { AppState, Conversation } from "@margin-chat/workspace-contracts";
import type { RelatedDocument } from "../lib/relatedDocuments";
import { markNotRelated, relatedReason } from "../lib/relatedDocuments";
import type { PublicTopic } from "../lib/publicKnowledge";
import { useKeepReadingWikipedia, useRelatedDocuments, type RelatedCloud } from "../lib/useRelatedDocuments";
import "./RelatedReading.css";

/**
 * The end of Keep reading: notes in the vault close to this one but not connected to it yet, each
 * with why, and (one tap away, then remembered) a few Wikipedia articles about it. Notes making
 * the same point in other words come first, with the passage that matched; notes that only share
 * the topic's words follow, smaller.
 */
export default function RelatedReading({ idea, topic, wikipedia, wikipediaOn, wikipediaError, onShowWikipedia, onOpen, onOpenBeside, onLink, onNotRelated, onKeepArticle }: {
  /** Close in meaning: the same idea, said elsewhere. */
  idea: RelatedDocument[];
  /** Shares the topic's words and phrases. */
  topic: RelatedDocument[];
  wikipedia: PublicTopic[] | null;
  wikipediaOn: boolean;
  wikipediaError?: boolean;
  onShowWikipedia: (on: boolean) => void;
  onOpen: (id: string) => void;
  onOpenBeside: (id: string) => void;
  onLink: (id: string) => void;
  onNotRelated: (id: string) => void;
  onKeepArticle: (topic: PublicTopic) => void;
}) {
  if (!idea.length && !topic.length && !wikipediaOn) {
    return <section className="related-reading" aria-label="Related reading">
      <button type="button" className="related-reading-more" onClick={() => onShowWikipedia(true)}>Show related Wikipedia articles</button>
    </section>;
  }
  const row = (entry: RelatedDocument) => <li key={entry.id} className={`related-reading-row is-${entry.basis}`}>
    <button type="button" className="related-reading-open" onClick={() => onOpen(entry.id)}
      title={entry.mine?.snippet ? `Matches this page: “${entry.mine.snippet}”` : undefined}>
      <strong>{entry.title}</strong>
      <span>{relatedReason(entry)}</span>
    </button>
    <div className="related-reading-actions">
      <button type="button" onClick={() => onOpenBeside(entry.id)}>Open beside</button>
      <button type="button" className="is-primary" onClick={() => onLink(entry.id)} title="Connect the two on your map">Link</button>
      <button type="button" className="related-reading-dismiss" aria-label={`Not related: ${entry.title}`} title="Not related" onClick={() => onNotRelated(entry.id)}>×</button>
    </div>
  </li>;
  return <section className="related-reading" aria-label="Related reading">
    {idea.length ? <>
      <div className="related-reading-heading">
        <span>Same idea in your vault</span>
        <span className="related-reading-hint">close in meaning, not linked yet</span>
      </div>
      <ul className="related-reading-list">{idea.map(row)}</ul>
    </> : null}
    {topic.length ? <>
      <div className={`related-reading-heading${idea.length ? " is-secondary" : ""}`}>
        <span>{idea.length ? "Also on this topic" : "Related in your vault"}</span>
        <span className="related-reading-hint">shares words, not linked yet</span>
      </div>
      <ul className={`related-reading-list${idea.length ? " is-secondary" : ""}`}>{topic.map(row)}</ul>
    </> : null}
    {wikipediaOn ? <>
      <div className="related-reading-heading">
        <span>From Wikipedia</span>
        <button type="button" className="related-reading-hide" onClick={() => onShowWikipedia(false)}>Hide</button>
      </div>
      {wikipedia === null ? <p className="related-reading-status">Looking on Wikipedia…</p>
        : !wikipedia.length ? <p className="related-reading-status">{wikipediaError ? "Wikipedia couldn't be reached just now." : "Wikipedia has no article that fits this page."}</p>
        : <ul className="related-reading-articles">
          {wikipedia.map((topic) => <li key={topic.id} className="related-reading-article">
            <a href={topic.wikipediaUrl} target="_blank" rel="noreferrer"><span className="related-reading-w" aria-hidden="true">W</span>{topic.label}</a>
            {topic.description ? <span>{topic.description}</span> : null}
            <button type="button" onClick={() => onKeepArticle(topic)} title="Add it to your vault, connected to this page">Keep in vault</button>
          </li>)}
        </ul>}
    </> : <button type="button" className="related-reading-more" onClick={() => onShowWikipedia(true)}>Show Wikipedia too</button>}
  </section>;
}

/** Related reading for the open document, found as it opens. */
export function DocumentRelatedReading({ conversation, state, relatedCloud, onOpen, onOpenBeside, onLink, onKeepArticle }: {
  conversation: Conversation;
  state: Pick<AppState, "conversations">;
  relatedCloud?: RelatedCloud;
  onOpen: (id: string) => void;
  onOpenBeside: (id: string) => void;
  onLink: (id: string) => void;
  onKeepArticle: (topic: PublicTopic) => void;
}) {
  const [wikipediaOn, setWikipediaOn] = useKeepReadingWikipedia();
  const [revision, setRevision] = useState(0);
  const found = useRelatedDocuments({ conversation, state, relatedCloud, wikipedia: wikipediaOn, revision });
  return <RelatedReading idea={found.idea} topic={found.topic} wikipedia={found.wikipedia} wikipediaOn={wikipediaOn} wikipediaError={found.wikipediaError}
    onShowWikipedia={setWikipediaOn} onOpen={onOpen} onOpenBeside={onOpenBeside}
    onLink={(id) => { onLink(id); setRevision((value) => value + 1); }}
    onNotRelated={(id) => { markNotRelated(conversation.id, id); setRevision((value) => value + 1); }}
    onKeepArticle={onKeepArticle} />;
}
