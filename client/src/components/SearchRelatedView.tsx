import { useEffect, useMemo, useState, type KeyboardEvent, type MutableRefObject } from "react";
import type { AppState, Conversation } from "@margin-chat/workspace-contracts";
import { alreadyConnected } from "../lib/relatedBeside";
import { markNotRelated, relatedReason, type RelatedDocument } from "../lib/relatedDocuments";
import { useRelatedDocuments, type RelatedCloud } from "../lib/useRelatedDocuments";
import type { PublicTopic } from "../lib/publicKnowledge";
import "./SearchRelatedView.css";

export type SearchRelatedMode = "related" | "map";
export type SearchOpenMode = "here" | "beside";

export interface SearchRelatedActions {
  conversation: Conversation;
  state: Pick<AppState, "conversations">;
  relatedCloud?: RelatedCloud;
  onOpen: (id: string, mode: SearchOpenMode) => void;
  /** Connects the open document and this one on the map. */
  onLink: (id: string) => void;
  onKeepArticle: (topic: PublicTopic) => void;
}

export type Item =
  | { kind: "near"; key: string; entry: RelatedDocument }
  | { kind: "wiki"; key: string; topic: PublicTopic }
  | { kind: "linked"; key: string; id: string; title: string };

const RELATED_IN_SEARCH = 8;
const LINKED_ON_MAP = 8;
const matches = (title: string, filter: string) => !filter || title.toLocaleLowerCase().includes(filter);

/**
 * Where a node sits on the small map, in percent of its box. Linked documents ring the middle;
 * suggestions sit farther out, closer when they match better; Wikipedia at the edge. Kinds take
 * turns around the circle so their labels don't land on each other.
 */
export function placeNodes(items: Item[]) {
  const linked = items.filter((item) => item.kind === "linked");
  const outer = items.filter((item) => item.kind !== "linked");
  const order: Item[] = [];
  for (let at = 0; at < Math.max(linked.length, outer.length); at++) {
    if (outer[at]) order.push(outer[at]);
    if (linked[at]) order.push(linked[at]);
  }
  const near = outer.filter((item): item is Extract<Item, { kind: "near" }> => item.kind === "near");
  const top = Math.max(...near.map((item) => item.entry.similarity), 0.0001);
  const bottom = Math.min(...near.map((item) => item.entry.similarity), top);
  const placed = new Map<string, { x: number; y: number }>();
  order.forEach((item, index) => {
    const angle = -Math.PI / 2 + (index / Math.max(1, order.length)) * Math.PI * 2;
    // 0 = the closest suggestion, 1 = the farthest.
    const far = item.kind === "near" ? (top === bottom ? 0.3 : (top - item.entry.similarity) / (top - bottom)) : 1;
    const radius = item.kind === "linked" ? 0.45 : item.kind === "near" ? 0.62 + far * 0.25 : 0.95;
    const x = 50 + Math.cos(angle) * radius * 34;
    const y = 46 + Math.sin(angle) * radius * 34;
    placed.set(item.key, { x: Math.min(84, Math.max(16, x)), y: Math.min(80, Math.max(8, y)) });
  });
  return placed;
}

/** Cmd+K's Related and Map tabs: what is near the open document, linked or not yet. */
export default function SearchRelatedView({ mode, filter, actions, keyHandler }: {
  mode: SearchRelatedMode;
  /** What is typed in the search box narrows the list by title. */
  filter: string;
  actions: SearchRelatedActions;
  keyHandler: MutableRefObject<((event: KeyboardEvent<HTMLElement>) => boolean) | null>;
}) {
  const { conversation, state } = actions;
  const [revision, setRevision] = useState(0);
  const found = useRelatedDocuments({ conversation, state, relatedCloud: actions.relatedCloud, wikipedia: true, limit: RELATED_IN_SEARCH, revision });
  const linkedIds = useMemo(() => [...alreadyConnected(conversation, state)].filter((id) => id !== conversation.id && state.conversations[id]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [conversation, revision]);
  const needle = filter.trim().toLocaleLowerCase();
  const near: Item[] = found.vault.filter((entry) => matches(entry.title, needle)).map((entry) => ({ kind: "near", key: `near:${entry.id}`, entry }));
  const wiki: Item[] = (found.wikipedia ?? []).filter((topic) => matches(topic.label, needle)).map((topic) => ({ kind: "wiki", key: `wiki:${topic.id}`, topic }));
  const linked: Item[] = linkedIds.map((id) => ({ kind: "linked" as const, key: `linked:${id}`, id, title: state.conversations[id]?.title.trim() || "Untitled" }))
    .filter((item) => matches(item.title, needle));
  const items = mode === "map" ? [...near, ...wiki, ...linked.slice(0, LINKED_ON_MAP)] : [...near, ...wiki, ...linked];
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selected = items.find((item) => item.key === selectedKey) ?? items[0] ?? null;
  useEffect(() => { setSelectedKey(null); }, [mode, needle]);

  function open(item: Item, how: SearchOpenMode) {
    if (item.kind === "wiki") { if (item.topic.wikipediaUrl) window.open(item.topic.wikipediaUrl, "_blank", "noopener"); return; }
    actions.onOpen(item.kind === "near" ? item.entry.id : item.id, how);
  }
  function link(id: string) { actions.onLink(id); setRevision((value) => value + 1); }
  function notRelated(id: string) { markNotRelated(conversation.id, id); setRevision((value) => value + 1); }

  keyHandler.current = (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!items.length) return true;
      event.preventDefault();
      const at = selected ? items.indexOf(selected) : -1;
      setSelectedKey(items[event.key === "ArrowDown" ? Math.min(at + 1, items.length - 1) : Math.max(at - 1, 0)].key);
      return true;
    }
    if (event.key === "Enter" && selected) {
      event.preventDefault();
      open(selected, event.metaKey || event.ctrlKey ? "beside" : "here");
      return true;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "l" && selected?.kind === "near") {
      event.preventDefault();
      link(selected.entry.id);
      return true;
    }
    return false;
  };

  const row = (item: Item, title: string, detail: string, badge?: string) => <li key={item.key} role="option" aria-selected={item === selected}
    className={`search-related-row is-${item.kind}${item === selected ? " is-selected" : ""}`} data-search-key={item.key}
    onMouseEnter={() => setSelectedKey(item.key)} onClick={() => open(item, "here")}>
    <span className={`search-related-dot is-${item.kind}`} aria-hidden="true">{badge}</span>
    <span className="search-related-text"><span className="search-related-title">{title}</span>{detail ? <span className="search-related-detail">{detail}</span> : null}</span>
  </li>;

  const loadingWords = !found.vault.length && found.wikipedia === null;
  const list = <div className="search-related-list">
    <ul role="listbox" aria-label={`Near ${conversation.title || "this document"}`}>
      <li className="vault-search-section" role="presentation"><span>Close but not linked</span><span>{near.length || ""}</span></li>
      {near.map((item) => item.kind === "near" ? row(item, item.entry.title, relatedReason(item.entry)) : null)}
      {!near.length ? <li className="search-related-empty" role="presentation">{loadingWords ? "Looking through your vault…" : needle ? "No close notes match that." : "No notes close to this one yet. Write a little more, or try Find."}</li> : null}
      <li className="vault-search-section" role="presentation"><span>From Wikipedia</span><span>{wiki.length || ""}</span></li>
      {wiki.map((item) => item.kind === "wiki" ? row(item, item.topic.label, item.topic.description, "W") : null)}
      {found.wikipedia === null ? <li className="search-related-empty" role="presentation">Looking on Wikipedia…</li>
        : !wiki.length ? <li className="search-related-empty" role="presentation">{found.wikipediaError ? "Wikipedia couldn't be reached just now." : "No Wikipedia article fits."}</li> : null}
      {linked.length ? <li className="vault-search-section" role="presentation"><span>Already linked</span><span>{linked.length}</span></li> : null}
      {linked.map((item) => item.kind === "linked" ? row(item, item.title, "") : null)}
    </ul>
  </div>;

  const placed = mode === "map" ? placeNodes(items) : null;
  const map = placed ? <div className="search-related-map" role="group" aria-label={`Map of what is near ${conversation.title || "this document"}`}>
    <svg className="search-related-edges" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {items.map((item) => {
        const at = placed.get(item.key)!;
        const bend = (at.y - 46) * 0.25;
        return <path key={item.key} d={`M 50 46 Q ${(50 + at.x) / 2 - bend} ${(46 + at.y) / 2 + (at.x - 50) * 0.25} ${at.x} ${at.y}`}
          className={`search-related-edge is-${item.kind}`} vectorEffect="non-scaling-stroke"/>;
      })}
    </svg>
    <span className="search-related-center" style={{ left: "50%", top: "46%" }}>{conversation.title.trim() || "This document"}</span>
    {items.map((item) => {
      const at = placed.get(item.key)!;
      const label = item.kind === "near" ? item.entry.title : item.kind === "wiki" ? item.topic.label : item.title;
      return <button key={item.key} type="button" className={`search-related-node is-${item.kind}${item === selected ? " is-selected" : ""}`}
        style={{ left: `${at.x}%`, top: `${at.y}%` }} onClick={() => setSelectedKey(item.key)} onDoubleClick={() => open(item, "here")}
        aria-pressed={item === selected} title={item.kind === "near" ? relatedReason(item.entry) : label}>
        {item.kind === "wiki" ? <span className="search-related-w" aria-hidden="true">W</span> : null}{label}
      </button>;
    })}
    <div className="search-related-legend" aria-hidden="true">
      <span><i className="is-linked"/>Linked</span><span><i className="is-near"/>Close, not linked (closer = stronger)</span><span><i className="is-wiki"/>Wikipedia</span>
    </div>
  </div> : null;

  const preview = selected ? <aside className="search-related-preview" aria-label="Why it is near">
    {selected.kind === "near" ? <>
      <p className="search-related-kicker">Not linked yet · {selected.entry.basis === "meaning" ? "close in meaning" : "shares words"}</p>
      <h3>{selected.entry.title}</h3>
      {selected.entry.basis === "meaning" && selected.entry.mine?.snippet && selected.entry.theirs?.snippet ? <div className="search-related-pair">
        <figure><figcaption>This page{selected.entry.mine.heading ? ` · ${selected.entry.mine.heading}` : ""}</figcaption><blockquote>{selected.entry.mine.snippet}</blockquote></figure>
        <figure><figcaption>{selected.entry.title}{selected.entry.theirs.heading ? ` · ${selected.entry.theirs.heading}` : ""}</figcaption><blockquote>{selected.entry.theirs.snippet}</blockquote></figure>
      </div> : <p className="search-related-why">{relatedReason(selected.entry)}</p>}
      <div className="vault-search-actions">
        <button className="vault-search-primary" type="button" onClick={() => link(selected.entry.id)} title={`${typeof navigator !== "undefined" && /Mac/.test(navigator.platform) ? "⌘" : "Ctrl+"}L`}>Link these</button>
        <button type="button" onClick={() => open(selected, "here")}>Open here <kbd>↵</kbd></button>
        <button type="button" onClick={() => open(selected, "beside")}>Open beside</button>
        <button type="button" className="search-related-quiet" onClick={() => notRelated(selected.entry.id)}>Not related</button>
      </div>
    </> : selected.kind === "wiki" ? <>
      <p className="search-related-kicker">Wikipedia</p>
      <h3>{selected.topic.label}</h3>
      {selected.topic.description ? <p className="search-related-why">{selected.topic.description}</p> : null}
      <div className="vault-search-actions">
        <button className="vault-search-primary" type="button" onClick={() => actions.onKeepArticle(selected.topic)}>Keep in vault</button>
        <a className="search-related-link" href={selected.topic.wikipediaUrl} target="_blank" rel="noreferrer">Read on Wikipedia</a>
      </div>
    </> : <>
      <p className="search-related-kicker">Already linked</p>
      <h3>{selected.title}</h3>
      <div className="vault-search-actions">
        <button className="vault-search-primary" type="button" onClick={() => open(selected, "here")}>Open here <kbd>↵</kbd></button>
        <button type="button" onClick={() => open(selected, "beside")}>Open beside</button>
      </div>
    </>}
  </aside> : <aside className="search-related-preview" aria-label="Why it is near"><p className="search-related-why">Nothing near this document yet.</p></aside>;

  return <div className={`search-related is-${mode}`}>{mode === "map" ? map : list}{preview}</div>;
}
