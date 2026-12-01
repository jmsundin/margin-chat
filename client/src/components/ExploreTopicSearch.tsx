import { useEffect, useRef, useState } from "react";
import type { PublicTopic } from "../lib/publicKnowledge";
import { searchWikipediaTopics } from "../lib/wikipedia";

/** Where a topic came from: a Wikipedia article, or a topic AI opens up. */
export type TopicVia = "wikipedia" | "ai";

/** A topic typed in for AI to open up; it has no Wikipedia article until one is found. */
export function aiTopic(label: string): PublicTopic {
  const name = label.replace(/\s+/gu, " ").trim().slice(0, 200);
  return { id: `ai:${name.toLocaleLowerCase()}`, aliases: [], label: name, description: "", wikidataUrl: "", retrievedAt: new Date().toISOString() };
}

/**
 * "Explore any topic…": one box, two clearly different ways in. AI opens the words you typed into
 * sub-topics (uses AI credit, so it waits for a tap); Wikipedia lists matching articles (free).
 */
export default function ExploreTopicSearch({ canAsk, onPick, onAskAI }: {
  canAsk: boolean;
  onPick(topic: PublicTopic, via: TopicVia): void;
  /** The ✦ AI button right of the box: opens Ask AI (search's ask), carrying what was typed. */
  onAskAI?: (query: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<{ query: string; topics: PublicTopic[] } | null>(null);
  const [searching, setSearching] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const search = query.trim();
    if (search.length < 2) { setResults(null); return; }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearching(true);
      searchWikipediaTopics(search, controller.signal).then((topics) => { if (!controller.signal.aborted) setResults({ query: search, topics: topics.slice(0, 6) }); },
        () => { if (!controller.signal.aborted) setResults({ query: search, topics: [] }); })
        .finally(() => { if (!controller.signal.aborted) setSearching(false); });
    }, 250);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [query]);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open]);
  const pick = (topic: PublicTopic, via: TopicVia) => { onPick(topic, via); setQuery(""); setResults(null); setOpen(false); };
  const typed = query.trim();
  const askAi = () => { if (canAsk && typed.length >= 2) pick(aiTopic(typed), "ai"); };

  return <div ref={ref} className={`explore-topic-search${onAskAI ? " has-ai" : ""}`} data-graph-ui="true">
    <input type="search" value={query} placeholder="Explore any topic…" aria-label="Explore any topic with AI or Wikipedia" enterKeyHint="search"
      onFocus={() => setOpen(true)} onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
      onKeyDown={(event) => {
        if (event.key === "Escape") { event.stopPropagation(); if (query) setQuery(""); else setOpen(false); }
        if (event.key === "Enter") { event.preventDefault(); if (results?.topics[0]) pick(results.topics[0], "wikipedia"); else askAi(); }
      }} />
    {onAskAI ? <button type="button" className="explore-topic-ai" aria-label="Ask AI" title="Ask AI"
      onClick={() => { const question = typed; setQuery(""); setResults(null); setOpen(false); onAskAI(question); }}>
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3ZM18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z" /></svg>
      <span>AI</span>
    </button> : null}
    {open && typed.length >= 2 ? <div className="explore-topic-results" role="listbox" aria-label="Ways to explore this topic">
      <section className="is-ai" aria-label="AI">
        <h3><span className="explore-topic-badge is-ai" aria-hidden="true">✦</span>AI</h3>
        <button type="button" role="option" aria-selected={false} disabled={!canAsk} onClick={askAi}
          title={canAsk ? "AI splits this topic into sub-topics you can open further. Uses AI credit." : "Exploring with AI needs a membership with AI turned on."}>
          <strong>Explore “{typed}” with AI</strong>
          <small>{canAsk ? "Sub-topics from AI, each one opens further. Uses AI credit." : "Needs a membership with AI turned on."}</small>
        </button>
      </section>
      <section className="is-wikipedia" aria-label="Wikipedia">
        <h3><span className="explore-topic-badge is-wikipedia" aria-hidden="true">W</span>Wikipedia</h3>
        {results?.topics.map((item) => <button type="button" role="option" aria-selected={false} key={item.id} onClick={() => pick(item, "wikipedia")}>
          <strong>{item.label}</strong>{item.description ? <small>{item.description}</small> : null}</button>)}
        {searching && !results?.topics.length ? <p role="status">Searching Wikipedia…</p> : null}
        {!searching && results && results.query === typed && !results.topics.length ? <p role="status">No Wikipedia article matches.</p> : null}
      </section>
    </div> : null}
  </div>;
}
