import { Fragment, useDeferredValue, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { getCurrentDocumentText } from "../lib/documentSources";
import { isPlainVaultQuery, vaultQueryHighlightWords, vaultQueryTextRanges, vaultQueryTitleRanges } from "@margin-chat/workspace-contracts/vaultQuery";
import {
  DEFAULT_VAULT_SEARCH_SORT, VAULT_SEARCH_SORTS, readVaultQuery, type VaultFoundHit, type VaultSearchDocumentHit, type VaultSearchFileHit,
  type VaultSearchPassageHit, type VaultSearchProvider, type VaultSearchResults, type VaultSearchScope, type VaultSearchSort,
} from "../lib/vaultSearch";
import { useVaultSearchResults } from "../lib/useVaultSearchResults";
import { spotlightFromSearch } from "../lib/mapSpotlight";
import { prepareSearchSources } from "../lib/searchExploration";
import type { Conversation } from "../types";
import MarkdownLivePreview from "./MarkdownLivePreview";
import { matchFeatures, setFeature, useFeatures, type FeatureInfo } from "../lib/features";
import type { PublicTopic } from "../lib/publicKnowledge";
import { searchWikipediaTopics } from "../lib/wikipedia";
import { aiTopic, type TopicVia } from "./ExploreTopicSearch";
import SearchRelatedView, { type SearchRelatedActions, type SearchRelatedMode } from "./SearchRelatedView";
import "./VaultSearchPalette.css";

const PHONE_QUERY = "(max-width: 720px)";
function useNarrowScreen() {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && Boolean(window.matchMedia?.(PHONE_QUERY).matches));
  useEffect(() => {
    const media = window.matchMedia?.(PHONE_QUERY);
    if (!media) return;
    const update = () => setNarrow(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return narrow;
}

export type VaultSearchOpenMode = "here" | "beside";
type Entry = { kind: "document"; hit: VaultSearchDocumentHit } | { kind: "passage"; hit: VaultSearchPassageHit } | { kind: "answer"; hit: { key: string } }
  | { kind: "feature"; hit: { key: string; feature: FeatureInfo } } | { kind: "create"; hit: { key: string; title: string } }
  | { kind: "ask"; hit: { key: string } } | { kind: "topic"; hit: { key: string; topic: PublicTopic; via: TopicVia } };
const ANSWER_ENTRY: Entry = { kind: "answer", hit: { key: "answer:vault" } };
const ASK_ENTRY: Entry = { kind: "ask", hit: { key: "ask:document" } };

const PASSAGE_PAGE = 30;
/** Cmd+K shows this many title matches up top, so what else it found stays in view. */
const TITLE_FIND_LIMIT = 5;
const TYPING_PAUSE_MS = 120;
const SCOPES: Array<{ id: VaultSearchScope; label: string }> = [
  { id: "all", label: "Anywhere" },
  { id: "family", label: "This family" },
  { id: "documents", label: "Documents" },
  { id: "notes", label: "Notes" },
  { id: "recent", label: "Last 12 months" },
  { id: "roadmaps", label: "Roadmaps" },
];

function SearchIcon() { return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>; }

/** Marks what the query looks for: in a name with `title`, otherwise in text. Reads the query the way search does. */
export function highlight(text: string, query: string, { title = false, matchCase = false }: { title?: boolean; matchCase?: boolean } = {}): ReactNode {
  if (!text || !query.trim()) return text;
  const parsed = readVaultQuery(query, matchCase);
  const ranges = title ? vaultQueryTitleRanges(parsed, text) : vaultQueryTextRanges(parsed, text, 60);
  if (!ranges.length) return text;
  const parts: ReactNode[] = [];
  let at = 0;
  ranges.forEach((range, index) => {
    if (range.start > at) parts.push(text.slice(at, range.start));
    parts.push(<mark key={index}>{text.slice(range.start, range.end)}</mark>);
    at = range.end;
  });
  if (at < text.length) parts.push(text.slice(at));
  // One span, so a title row's flex gap doesn't open up inside the word ("Autoph agy").
  return <span className="vault-search-highlighted">{parts}</span>;
}

const SORT_KEY = "margin-chat:vault-search-sort";
function savedSort(): VaultSearchSort {
  try {
    const value = window.localStorage.getItem(SORT_KEY);
    return VAULT_SEARCH_SORTS.some((option) => option.id === value) ? value as VaultSearchSort : DEFAULT_VAULT_SEARCH_SORT;
  } catch { return DEFAULT_VAULT_SEARCH_SORT; }
}
function saveSort(sort: VaultSearchSort) {
  try { window.localStorage.setItem(SORT_KEY, sort); } catch { /* the order is only a convenience */ }
}

function dateLabel(value?: string) {
  // A plain Markdown file with no dates in its header reads as 1 Jan 1970: show no date rather than that one.
  if (!value || !Number.isFinite(Date.parse(value)) || Date.parse(value) < 86_400_000) return "";
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function meta(hit: { kindLabel: string; familyTitle?: string; updatedAt?: string }) {
  return [hit.kindLabel, hit.familyTitle, dateLabel(hit.updatedAt)].filter(Boolean).join(" · ");
}

function documentPreview(conversation: Conversation | undefined) {
  if (!conversation) return "";
  const text = conversation.document ? getCurrentDocumentText(conversation) : conversation.messages.at(-1)?.content ?? "";
  return text.trim() ? text : "";
}

const entryKey = (entry: Entry) => entry.hit.key;
/** Where a result still in the cloud downloads from before it opens. */
export const cloudPathOf = (entry: Entry) => entry.kind === "document"
  ? entry.hit.target.kind === "cloud" ? entry.hit.target.path : null
  : entry.kind === "passage" ? entry.hit.cloudPath ?? null : null;
/** The title a new document gets from what was typed in the switcher. */
export const newDocumentTitle = (query: string) => query.replace(/\s+/gu, " ").trim().slice(0, 200);
const sameTitle = (a: string, b: string) => newDocumentTitle(a).toLocaleLowerCase() === newDocumentTitle(b).toLocaleLowerCase();
/**
 * Titles for a quick find: the exact title first, then titles that start with what was typed, then titles
 * holding every typed word, then the rest (matched only by the family path); the search's order within each.
 */
export function rankTitles(hits: VaultSearchDocumentHit[], query: string) {
  const typed = newDocumentTitle(query).toLocaleLowerCase();
  if (!typed) return hits;
  const words = typed.split(" ");
  const rank = (title: string) => {
    const folded = newDocumentTitle(title).toLocaleLowerCase();
    return folded === typed ? 0 : folded.startsWith(typed) ? 1 : words.every((word) => folded.includes(word)) ? 2 : 3;
  };
  return hits.map((hit, index) => ({ hit, index, rank: rank(hit.title) })).sort((a, b) => a.rank - b.rank || a.index - b.index).map(({ hit }) => hit);
}
const targetOf = (hit: VaultSearchDocumentHit) => hit.target.kind === "cloud" ? `cloud:${hit.target.path}` : `id:${hit.target.conversationId}`;
/**
 * Leaves out what "Found it" already shows: a title row for a document found above, and
 * a passage that is only the document's own title heading, so one document is listed once.
 */
export function withoutRepeats(found: VaultFoundHit[], documents: VaultSearchDocumentHit[], passages: VaultSearchPassageHit[]) {
  const shown = new Set(found.flatMap((entry) => entry.kind === "document" ? [targetOf(entry.hit)] : []));
  const titleOnly = (hit: VaultSearchPassageHit) => sameTitle(hit.passage.replace(/^\s*#{1,6}\s+/u, ""), hit.title);
  return {
    documents: shown.size ? documents.filter((hit) => !shown.has(targetOf(hit))) : documents,
    passages: passages.filter((hit) => !titleOnly(hit)),
  };
}
/** "2 titles, 1 best match and 5 passages": best matches only when there are some, and after "Found it" any count of nothing. */
function countsLine(afterFound: boolean, counts: [number, string, string][]) {
  const parts = counts.filter(([count, one]) => count > 0 || (!afterFound && one !== "best match"))
    .map(([count, one, many]) => `${count} ${count === 1 ? one : many}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] ?? "";
}
/** How long Enter waits for titles still coming from the cloud before it creates a document. */
const CREATE_WAIT_MS = 1500;
const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * Cmd+K: one box over the whole vault. Titles first, then passages; Enter opens here, Cmd+Enter beside.
 * Cmd+O (variant "switcher"): titles only, like a quick switcher. When no title matches, Enter creates
 * a document with the typed title; Shift+Enter always does.
 */
export default function VaultSearchPalette({ isOpen, variant = "search", onClose: closePalette, query: savedQuery, onQueryChange, provider, conversations, currentConversationId, currentFamilyTitle, openingPath, onOpenDocument, onOpenPassage, onCreateDocument, onExplore: exploreHandler, onKeepOpen: keepOpenHandler, onAnswer: answerHandler, onShowOnMap: showOnMapHandler, askTitle, onAskAboutDocument: askHandler, onExploreTopic: exploreTopicHandler, canExploreWithAI = false, related: relatedActions }: {
  isOpen: boolean;
  variant?: "search" | "switcher";
  onClose: () => void;
  query: string;
  onQueryChange: (value: string) => void;
  provider: VaultSearchProvider;
  conversations: Record<string, Conversation>;
  currentConversationId?: string;
  currentFamilyTitle?: string;
  openingPath?: string | null;
  onOpenDocument: (hit: VaultSearchDocumentHit, mode: VaultSearchOpenMode) => void;
  onOpenPassage: (hit: VaultSearchPassageHit, mode: VaultSearchOpenMode) => void;
  /** The switcher creates and opens a document with this title. */
  onCreateDocument?: (title: string) => void;
  /** Opens the filters-and-connections view with the same query. */
  onExplore?: () => void;
  /** Keeps these results open beside the documents. */
  onKeepOpen?: (query: string, scope: VaultSearchScope) => void;
  /** Answers the search from passages of the vault, citing them. */
  onAnswer?: (question: string) => void;
  /** Lights what was found on the Map, brightest the strongest match. */
  onShowOnMap?: (query: string, scores: Record<string, number>) => void;
  /** The document Ask AI talks about, by its title. */
  askTitle?: string;
  /** Opens Ask AI about the document on screen, asking what was typed (nothing when the box is empty). */
  onAskAboutDocument?: (question: string) => void;
  /** Explore any public topic: Wikipedia articles and AI sub-topics, which open in the Map's Public space. */
  onExploreTopic?: (topic: PublicTopic, via: TopicVia) => void;
  /** Exploring a topic with AI needs a membership with AI turned on. */
  canExploreWithAI?: boolean;
  /** With a document open: the Related and Map tabs, what is near it, linked or not yet. */
  related?: SearchRelatedActions;
}) {
  // What is typed stays here, so a keystroke redraws only the search box and not
  // the whole workspace; the workspace hears the query when search closes or hands off.
  const switcher = variant === "switcher";
  // The switcher only finds and makes documents; asking, keeping and mapping belong to Cmd+K.
  const onKeepOpen = switcher ? undefined : keepOpenHandler;
  const onExplore = switcher ? undefined : exploreHandler;
  const onAnswer = switcher ? undefined : answerHandler;
  const onShowOnMap = switcher ? undefined : showOnMapHandler;
  const onAskAboutDocument = switcher ? undefined : askHandler;
  const onExploreTopic = switcher ? undefined : exploreTopicHandler;
  const [query, setQuery] = useState(savedQuery);
  // Find (the search), Related or Map (what is near the open document). Each opening starts on Find.
  const [view, setView] = useState<"find" | SearchRelatedMode>("find");
  const relatedView = !switcher && relatedActions && view !== "find" ? view : null;
  const relatedKeys = useRef<((event: KeyboardEvent<HTMLElement>) => boolean) | null>(null);
  // Related and Map filter by what is typed there; the search typed in Find waits for the way back.
  const findQuery = useRef<string | null>(null);
  function switchView(next: "find" | SearchRelatedMode) {
    if (next === view) return;
    if (view === "find") { findQuery.current = query; setQuery(""); }
    else if (next === "find") { setQuery(findQuery.current ?? ""); findQuery.current = null; }
    setView(next);
  }
  useEffect(() => {
    if (isOpen) return;
    setView("find");
    if (findQuery.current !== null) { setQuery(findQuery.current); findQuery.current = null; }
  }, [isOpen]);
  const [pendingEnter, setPendingEnter] = useState<{ mode: VaultSearchOpenMode; until: number } | null>(null);
  const [shownSavedQuery, setShownSavedQuery] = useState(savedQuery);
  if (savedQuery !== shownSavedQuery) { setShownSavedQuery(savedQuery); setQuery(savedQuery); }
  const keepQuery = () => { const kept = findQuery.current ?? query; if (kept !== savedQuery) onQueryChange(kept); };
  const onClose = () => { keepQuery(); closePalette(); };
  const [scope, setScope] = useState<VaultSearchScope>("all");
  // Obsidian's result order (file name A to Z unless changed) and its Match case button.
  const [sort, setSort] = useState<VaultSearchSort>(savedSort);
  const [matchCase, setMatchCase] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [passageLimit, setPassageLimit] = useState(PASSAGE_PAGE);
  const [documentLimit, setDocumentLimit] = useState(PASSAGE_PAGE);
  const deferredQuery = useDeferredValue(query);
  // Each keystroke would otherwise search the vault again; a short pause lets fast typing finish first.
  const [searchedQuery, setSearchedQuery] = useState(query);
  useEffect(() => {
    if (deferredQuery === searchedQuery) return;
    // Clearing the box or the first letter answer at once.
    if (!deferredQuery.trim() || !searchedQuery.trim()) { setSearchedQuery(deferredQuery); return; }
    const timer = setTimeout(() => setSearchedQuery(deferredQuery), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [deferredQuery, searchedQuery]);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const mod = isMac() ? "⌘" : "Ctrl";

  // Public topics: Wikipedia articles matching what was typed (free), and AI's sub-topics (uses AI credit, so it waits for Enter or a click).
  const [wikiTopics, setWikiTopics] = useState<{ query: string; topics: PublicTopic[] } | null>(null);
  const topicQuery = onExploreTopic && isOpen ? searchedQuery.trim() : "";
  useEffect(() => {
    if (topicQuery.length < 2) { setWikiTopics(null); return; }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      searchWikipediaTopics(topicQuery, controller.signal).then((topics) => { if (!controller.signal.aborted) setWikiTopics({ query: topicQuery, topics: topics.slice(0, 4) }); },
        () => { if (!controller.signal.aborted) setWikiTopics({ query: topicQuery, topics: [] }); });
    }, 250);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [topicQuery]);
  const results = useVaultSearchResults(provider, { query: searchedQuery, scope, currentConversationId, sort, matchCase }, isOpen);
  useEffect(() => { setPassageLimit(PASSAGE_PAGE); setDocumentLimit(PASSAGE_PAGE); setSelectedKey(null); }, [searchedQuery, scope, sort, matchCase]);
  // Reads the vault's documents while the box waits for the first letter, in short idle slices.
  useEffect(() => {
    if (!isOpen) return;
    let handle = 0;
    const idle = typeof window.requestIdleCallback === "function";
    const step = (deadline?: IdleDeadline) => {
      const until = performance.now() + 8;
      const done = prepareSearchSources(conversations, () => deadline && !deadline.didTimeout ? deadline.timeRemaining() > 2 : performance.now() < until);
      if (!done) handle = idle ? window.requestIdleCallback(step, { timeout: 500 }) : window.setTimeout(step, 16);
    };
    handle = idle ? window.requestIdleCallback(step, { timeout: 500 }) : window.setTimeout(step, 16);
    return () => { if (idle) window.cancelIdleCallback(handle); else window.clearTimeout(handle); };
  }, [isOpen, conversations]);
  useEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    inputRef.current?.focus();
    inputRef.current?.select();
    return () => { document.body.style.overflow = previousOverflow; if (previousFocus?.isConnected) previousFocus.focus(); };
  }, [isOpen]);

  const searching = !!query.trim();
  const parsedQuery = readVaultQuery(searchedQuery, matchCase);
  // "Found it" ranks documents by plain words and meaning; a query with operators is answered exactly, like Obsidian.
  const found = searching && !switcher && isPlainVaultQuery(parsedQuery) ? results?.found ?? null : null;
  // Typing in the search lists matching documents, each once with its matching lines (Obsidian's search);
  // with nothing typed, and in the switcher, documents are listed by title.
  const listFiles = searching && !switcher;
  // Cmd+K starts with a quick find by title, like Cmd+O; everything else it finds follows.
  const titleFind = listFiles && isPlainVaultQuery(parsedQuery);
  // Title rows get keys of their own, since the same document can also be listed below with its matching lines.
  const documents = switcher ? rankTitles(results?.documents ?? [], query)
    : titleFind ? rankTitles(results?.documents ?? [], query).map((hit) => ({ ...hit, key: `title:${hit.key}` }))
    : listFiles ? [] : results?.documents ?? [];
  const titleKeys = new Set(titleFind ? documents.map(targetOf) : []);
  // A document found only by its title (or its title heading) is already in Titles; one with other matching lines keeps them below.
  const titleOnly = (file: VaultSearchFileHit) => !file.moreLines && file.lines.every((line) => sameTitle(line.passage.replace(/^\s*#{1,6}\s+/u, ""), file.title));
  const files: VaultSearchFileHit[] = listFiles ? (results?.files ?? []).filter((file) => !(titleKeys.has(targetOf(file)) && titleOnly(file))) : [];
  const foundEntries = (found?.hits ?? []).filter((entry) => entry.kind !== "document" || !titleKeys.has(targetOf(entry.hit)));
  const matchTotal = files.reduce((total, file) => total + file.matchCount, 0);
  // When no document holds the words, the search index's matches by meaning stand in.
  const related = listFiles && !files.length && isPlainVaultQuery(parsedQuery) ? results?.related ?? [] : [];
  const canAnswer = !!onAnswer && query.trim().length >= 3;
  // A question puts the answer first; otherwise it follows what was found.
  const answerFirst = canAnswer && (found?.question ?? /\?\s*$/u.test(query));
  // Ask AI lives here rather than on a button of its own: first with nothing typed, beside the vault's answer otherwise.
  const canAsk = !!onAskAboutDocument;
  // On a phone the keyboard leaves room for a few rows: when documents hold the words, they come before
  // the AI rows (Ask, Answer, Explore), so a search shows what was found and the top row opens a document.
  const narrow = useNarrowScreen();
  const aiAfterMatches = narrow && files.length > 0;
  const askFirst = canAsk && (!searching || (found?.question ?? /\?\s*$/u.test(query)));
  // Typing a feature's name (or a word for it) offers to turn it on, after the titles that match.
  const features = useFeatures();
  const featureEntries: Entry[] = searching && !switcher ? matchFeatures(query).map((feature) => ({ kind: "feature" as const, hit: { key: `feature:${feature.id}`, feature } })) : [];
  const featuresEarly = !documents.length && !files.length && !foundEntries.length;
  // A one-letter search can match thousands of documents; drawing them all would stall typing.
  const shownDocuments = documents.slice(0, titleFind ? documentLimit - PASSAGE_PAGE + TITLE_FIND_LIMIT : documentLimit);
  const shownFiles = files.slice(0, passageLimit);
  const typedTitle = newDocumentTitle(query);
  const typedTopic = query.trim();
  const topicEntries: Entry[] = onExploreTopic && typedTopic.length >= 2 ? [
    ...(canExploreWithAI ? [{ kind: "topic" as const, hit: { key: "topic:ai", topic: aiTopic(typedTopic), via: "ai" as const } }] : []),
    ...(wikiTopics?.query === typedTopic ? wikiTopics.topics : []).map((topic) => ({ kind: "topic" as const, hit: { key: `topic:w:${topic.id}`, topic, via: "wikipedia" as const } })),
  ] : [];
  // A search that finds nothing at all offers to start a document by that name, after asking AI.
  const nothingFound = listFiles && searchedQuery === query && results !== null && results.complete !== false && !files.length && !foundEntries.length && !related.length;
  const createEntry: Entry | null = (switcher || nothingFound) && onCreateDocument && typedTitle && !documents.some((hit) => sameTitle(hit.title, typedTitle))
    ? { kind: "create", hit: { key: "create:document", title: typedTitle } } : null;
  // Nothing by that title: Enter makes it. Titles that only contain the words still come first.
  const createFirst = switcher && !!createEntry && !documents.length;
  const aiEntries: Entry[] = [
    ...(canAsk && !askFirst ? [ASK_ENTRY] : []),
    ...(canAnswer && !answerFirst ? [ANSWER_ENTRY] : []),
    ...topicEntries,
  ];
  const entries: Entry[] = [
    ...(createFirst ? [createEntry] : []),
    ...(askFirst ? [ASK_ENTRY] : []),
    ...(answerFirst ? [ANSWER_ENTRY] : []),
    ...(titleFind ? shownDocuments.map((hit) => ({ kind: "document" as const, hit })) : []),
    ...foundEntries,
    // With no titles to show, a feature typed by name comes before asking the vault.
    ...(featuresEarly ? featureEntries : []),
    ...(aiAfterMatches ? [] : aiEntries),
    ...(titleFind ? [] : shownDocuments.map((hit) => ({ kind: "document" as const, hit }))),
    ...shownFiles.flatMap((file): Entry[] => [{ kind: "document", hit: file }, ...file.lines.map((hit) => ({ kind: "passage" as const, hit }))]),
    ...(aiAfterMatches ? aiEntries : []),
    ...(featuresEarly ? [] : featureEntries),
    ...related.map((hit) => ({ kind: "passage" as const, hit })),
    ...(createEntry && !createFirst ? [createEntry] : []),
  ];
  const selected = entries.find((entry) => entryKey(entry) === selectedKey) ?? entries[0] ?? null;
  const selectedIndex = selected ? entries.indexOf(selected) : -1;
  const highlightTerms = vaultQueryHighlightWords(parsedQuery);
  const stale = searchedQuery !== query || (results !== null && results.query !== searchedQuery);

  const selectedEntryKey = selected ? entryKey(selected) : null;
  useEffect(() => {
    if (!selectedEntryKey) return;
    [...listRef.current?.querySelectorAll<HTMLElement>("[data-search-key]") ?? []]
      .find((element) => element.dataset.searchKey === selectedEntryKey)?.scrollIntoView?.({ block: "nearest" });
  }, [selectedEntryKey]);

  // Enter pressed before the search caught up with the typing acts once the titles are in, so a
  // document that exists (perhaps only in the cloud) opens instead of being made twice.
  const settling = stale || results === null || results.complete === false;
  useEffect(() => {
    if (!pendingEnter || !isOpen) return;
    if (stale || results === null || (results.complete === false && Date.now() < pendingEnter.until)) {
      const timer = setTimeout(() => setPendingEnter((pending) => pending && { ...pending }), 100);
      return () => clearTimeout(timer);
    }
    setPendingEnter(null);
    if (selected) open(selected, pendingEnter.mode);
  });

  if (!isOpen) return null;

  function create(title: string) {
    if (!onCreateDocument || !title) return;
    // The next Cmd+O starts empty instead of on the title just made.
    setQuery("");
    if (savedQuery) onQueryChange("");
    onCreateDocument(title);
  }

  function open(entry: Entry, mode: VaultSearchOpenMode) {
    if (entry.kind === "create") { create(entry.hit.title); return; }
    if (entry.kind === "answer") { onAnswer?.(query.trim()); return; }
    if (entry.kind === "ask") { setQuery(""); if (savedQuery) onQueryChange(""); onAskAboutDocument?.(query.trim()); return; }
    if (entry.kind === "topic") { keepQuery(); onExploreTopic?.(entry.hit.topic, entry.hit.via); return; }
    if (entry.kind === "feature") { setFeature(entry.hit.feature.id, !features[entry.hit.feature.id]); return; }
    if (entry.kind === "document") onOpenDocument(entry.hit, mode);
    else onOpenPassage(entry.hit, mode);
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    event.stopPropagation();
    if (event.key === "Escape") { event.preventDefault(); onClose(); return; }
    if (relatedView) { relatedKeys.current?.(event); return; }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!entries.length) return;
      event.preventDefault();
      const next = event.key === "ArrowDown" ? Math.min(selectedIndex + 1, entries.length - 1) : Math.max(selectedIndex - 1, 0);
      setSelectedKey(entryKey(entries[next]));
      return;
    }
    if (event.key === "Enter" && event.shiftKey && switcher && onCreateDocument && typedTitle) {
      event.preventDefault();
      create(typedTitle);
      return;
    }
    if (event.key === "Enter" && switcher && searching && settling && (event.target === inputRef.current || (event.target as HTMLElement).dataset.searchKey)) {
      event.preventDefault();
      setPendingEnter({ mode: event.metaKey || event.ctrlKey ? "beside" : "here", until: Date.now() + CREATE_WAIT_MS });
      return;
    }
    if (event.key === "Enter" && event.shiftKey && onKeepOpen && query.trim()) {
      event.preventDefault();
      keepQuery();
      onKeepOpen(query, scope);
      return;
    }
    if (event.key === "Enter" && selected && (event.target === inputRef.current || (event.target as HTMLElement).dataset.searchKey)) {
      event.preventDefault();
      open(selected, event.metaKey || event.ctrlKey ? "beside" : "here");
      return;
    }
    if (event.key !== "Tab") return;
    const controls = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input") ?? []).filter((element) => element.tabIndex >= 0);
    const first = controls[0], last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }

  const row = (entry: Entry, content: ReactNode, className = "") => {
    const key = entryKey(entry);
    const isSelected = key === selectedEntryKey;
    const cloudPath = cloudPathOf(entry);
    return <li className="vault-search-item" key={key}>
      <button aria-selected={isSelected} className={`vault-search-row${className ? ` ${className}` : ""}${isSelected ? " is-selected" : ""}`} data-search-key={key} id={`${id}-${key}`}
        disabled={!!cloudPath && openingPath === cloudPath} onClick={(event) => open(entry, event.metaKey || event.ctrlKey ? "beside" : "here")}
        onMouseMove={() => { if (!isSelected) setSelectedKey(key); }} role="option" tabIndex={-1} type="button">{content}</button>
      {entry.kind === "document" || entry.kind === "passage" ? <span className="vault-search-row-actions">
        {/* Right on the row, so a result opens without going down to the preview's buttons. */}
        <button disabled={!!cloudPath && openingPath === cloudPath} onClick={() => open(entry, "here")} onMouseDown={(event) => event.preventDefault()}
          onMouseMove={() => { if (!isSelected) setSelectedKey(key); }} tabIndex={-1} title="Open here (↵)" type="button">Open here</button>
        <button disabled={!!cloudPath && openingPath === cloudPath} onClick={() => open(entry, "beside")} onMouseDown={(event) => event.preventDefault()}
          onMouseMove={() => { if (!isSelected) setSelectedKey(key); }} tabIndex={-1} title={`Open beside (${mod}↵)`} type="button">Open beside</button>
      </span> : null}
    </li>;
  };

  const preview = (() => {
    if (!selected) return null;
    if (selected.kind === "create") {
      return <>
        <p className="vault-search-preview-crumb">New document</p>
        <h3>{selected.hit.title}</h3>
        <p className="vault-search-preview-text">{documents.length ? "No document has exactly this title." : "No document has this title yet."} Press Enter to create it and start writing.</p>
      </>;
    }
    if (selected.kind === "answer") {
      return <>
        <p className="vault-search-preview-crumb">Answer from my vault</p>
        <h3>{query.trim()}</h3>
        <p className="vault-search-preview-text">AI answers from your vault first. What your vault doesn't cover comes from Wikipedia, then the AI's general knowledge, each part labelled with where it came from. Only the question's key words go to Wikipedia. Nothing is saved unless you save it. Uses your AI allowance, like Ask AI.</p>
      </>;
    }
    if (selected.kind === "ask") {
      return <>
        <p className="vault-search-preview-crumb">Ask AI</p>
        <h3>{askTitle || "This document"}</h3>
        {searching ? <p className="vault-search-meta">{query.trim()}</p> : null}
        <p className="vault-search-preview-text">{searching ? "Asks AI this about the document you're reading, in a chat beside it." : "Opens a chat beside the document you're reading, about the whole of it."} Uses your AI allowance.</p>
      </>;
    }
    if (selected.kind === "topic") {
      const { topic, via } = selected.hit;
      return <>
        <p className="vault-search-preview-crumb">{via === "ai" ? "Explore with AI" : "Wikipedia"}</p>
        <h3>{topic.label}</h3>
        {topic.description ? <p className="vault-search-meta">{topic.description}</p> : null}
        <p className="vault-search-preview-text">{via === "ai" ? "AI splits this topic into sub-topics on the Map's Public space; each one opens further. Uses your AI allowance."
          : "Opens this article as a topic on the Map's Public space, with the topics it links to around it. Free."}</p>
      </>;
    }
    if (selected.kind === "feature") {
      const { feature } = selected.hit;
      return <>
        <p className="vault-search-preview-crumb">Settings › Features</p>
        <h3>{feature.name}</h3>
        <p className="vault-search-meta">{features[feature.id] ? "On" : "Off"}</p>
        <p className="vault-search-preview-text">{feature.description}</p>
        <p className="vault-search-preview-text">Adds: {feature.adds}</p>
        <p className="vault-search-meta">Turning it off later only hides these; what you made with it stays.</p>
      </>;
    }
    if (selected.kind === "passage") {
      const hit = selected.hit;
      return <>
        <p className="vault-search-preview-crumb">{hit.familyTitle ? `${hit.familyTitle} › ` : ""}{hit.title}</p>
        <h3>{hit.title}</h3>
        <p className="vault-search-meta">{hit.matchLabel} · {meta(hit)}</p>
        <MarkdownLivePreview className="vault-search-preview-passage" highlightTerms={highlightTerms} source={hit.passage}/>
        {hit.localOnly ? <p className="vault-search-meta">Private note. Only shared with AI when you choose to.</p> : null}
        {hit.cloudPath ? <p className="vault-search-preview-text">This document is still in your cloud vault. Opening it downloads it to this device.</p> : null}
      </>;
    }
    const hit = selected.hit;
    const cloud = hit.target.kind === "cloud";
    const text = hit.target.kind === "loaded" ? documentPreview(conversations[hit.target.conversationId]) : "";
    return <>
      <p className="vault-search-preview-crumb">{hit.familyTitle ? `${hit.familyTitle} › ` : ""}{hit.title}</p>
      <h3>{highlight(hit.title, searchedQuery, { title: true, matchCase })}</h3>
      <p className="vault-search-meta">{[hit.why, meta(hit)].filter(Boolean).join(" · ")}</p>
      {hit.hiddenFromAI ? <p className="vault-search-meta">Hidden from AI. Found by its title; AI never reads it.</p> : null}
      {cloud ? <p className="vault-search-preview-text">This document is still in your cloud vault. Opening it downloads it to this device.</p>
        : text ? <MarkdownLivePreview className="vault-search-preview-document" highlightTerms={highlightTerms} source={text}/> : null}
    </>;
  })();

  const status = switcher ? (!searching ? "Recent documents. Type a title to open it, or a new one to create it."
      : stale ? "Searching…"
      : !documents.length ? (createEntry ? `No title matches. Enter creates “${createEntry.hit.title}”` : "No title matches.")
      : `${documents.length} ${documents.length === 1 ? "title" : "titles"}${results?.complete === false ? " so far" : ""}${createEntry ? `. Shift+Enter creates “${createEntry.hit.title}”` : ""}`)
    : !searching ? "Recent documents. Type to search titles and passages in your whole vault."
    : stale ? "Searching…"
    : `${titleFind && documents.length ? `${documents.length} ${documents.length === 1 ? "title" : "titles"} match. ` : ""}${foundEntries.length ? `Found ${foundEntries.length === 1 ? `“${foundEntries[0].hit.title}”` : `${foundEntries.length} documents on this`}. ` : ""}${countsLine(foundEntries.length > 0, [
      [files.length, "document", "documents"], [matchTotal, "match", "matches"], [related.length, "best match", "best matches"],
    ])}${results?.complete === false ? " so far" : ""}${results?.notice ? `. ${results.notice}` : ""}`;

  const createRow = createEntry ? <>
    {createFirst ? null : <li className="vault-search-section" role="presentation"><span>New</span><span/></li>}
    {row(createEntry, <>
      <span className="vault-search-row-title vault-search-create-title"><span aria-hidden="true">+</span> Create “{createEntry.hit.title}”</span>
      <span className="vault-search-meta">{createFirst ? "No document has this title yet" : switcher ? <>New document · <kbd>⇧↵</kbd></> : "Nothing matches yet: start a document by this name"}</span>
    </>)}
  </> : null;

  const aiRows = <>
    {canAsk && !askFirst ? row(ASK_ENTRY, <>
      <span className="vault-search-row-title vault-search-answer-title"><span aria-hidden="true">✦</span> Ask AI about “{askTitle || "this document"}”</span>
      <span className="vault-search-meta">{searching ? query.trim() : "Type a question, or press Enter to open the chat"}</span>
    </>) : null}
    {canAnswer && !answerFirst ? row(ANSWER_ENTRY, <>
      <span className="vault-search-row-title vault-search-answer-title"><span aria-hidden="true">✦</span> Answer from my vault</span>
      <span className="vault-search-meta">A short answer that cites your documents</span>
    </>) : null}
    {topicEntries.length ? <li className="vault-search-section" role="presentation" title="Public topics open on the Map's Public space"><span>Explore any topic</span><span/></li> : null}
    {topicEntries.map((entry) => entry.kind === "topic" ? row(entry, <>
      <span className={`vault-search-row-title vault-search-topic-title is-${entry.hit.via}`}><span className="vault-search-topic-badge" aria-hidden="true">{entry.hit.via === "ai" ? "✦" : "W"}</span>
      {entry.hit.via === "ai" ? <>Explore “{entry.hit.topic.label}” with AI</> : entry.hit.topic.label}</span>
      <span className="vault-search-meta">{entry.hit.via === "ai" ? "Sub-topics from AI on the Public map · uses AI credit" : entry.hit.topic.description || "Wikipedia article"}</span>
    </>) : null)}
  </>;

  const titleRows = <>
    {documents.length ? <li className="vault-search-section" role="presentation"><span>{searching ? "Titles" : "Recent"}</span><span>{searching ? documents.length : ""}</span></li> : null}
    {shownDocuments.map((hit) => row({ kind: "document", hit }, <>
      <span className="vault-search-row-title">{highlight(hit.title, searchedQuery, { title: true, matchCase })}{hit.target.kind === "cloud" ? <span className="vault-search-cloud">{openingPath === hit.target.path ? "Opening…" : "In cloud"}</span> : null}</span>
      <span className="vault-search-meta">{meta(hit)}</span>
    </>))}
    {documents.length > shownDocuments.length ? <li role="presentation"><button className="vault-search-more" onClick={() => setDocumentLimit((limit) => limit + PASSAGE_PAGE)} type="button">Show {Math.min(PASSAGE_PAGE, documents.length - shownDocuments.length)} more titles</button></li> : null}
  </>;
  const featureRows = featureEntries.length ? <>
    <li className="vault-search-section" role="presentation"><span>Features</span><span>{featureEntries.length}</span></li>
    {featureEntries.map((entry) => entry.kind === "feature" ? row(entry, <>
      <span className="vault-search-row-title">{features[entry.hit.feature.id] ? `${entry.hit.feature.name} is on` : `Turn on ${entry.hit.feature.name}`}</span>
      <span className="vault-search-meta">{features[entry.hit.feature.id] ? "Press Enter to turn it off" : entry.hit.feature.description}</span>
    </>) : null)}
  </> : null;

  const modal = <div className="vault-search-backdrop" role="presentation" onPointerDown={(event) => event.stopPropagation()} onMouseDown={(event) => event.stopPropagation()}
    onClick={(event) => { event.stopPropagation(); if (event.target === event.currentTarget) onClose(); }}>
    <section aria-label={switcher ? "Open or create a document" : "Search your vault"} aria-modal="true" className={`vault-search${switcher ? " is-switcher" : ""}`} ref={dialogRef} role="dialog" onKeyDown={onKeyDown}>
      <label className="vault-search-input">
        <SearchIcon/>
        <span className="vault-search-hidden">{switcher ? "Find or create a document by title" : "Search titles and passages in your whole vault"}</span>
        <input ref={inputRef} aria-activedescendant={selected ? `${id}-${entryKey(selected)}` : undefined} aria-controls={`${id}-results`}
          aria-expanded="true" autoComplete="off" onChange={(event) => { setPendingEnter(null); setQuery(event.target.value); }}
          placeholder={switcher ? "Find or create a document…" : relatedView ? `Filter what is near “${relatedActions?.conversation.title || "this document"}”…` : onAskAboutDocument ? "Search your vault, or ask AI…" : "Search titles and passages in your whole vault…"}
          role="combobox" type="search" value={query}/>
        {/* The field's own clear × hides under voice typing's mic, which sits at the field's right end; this one comes after it. */}
        {query ? <button aria-label="Clear the search" className="vault-search-clear" onClick={() => { setPendingEnter(null); setQuery(""); inputRef.current?.focus(); }}
          title="Clear" type="button"><svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><circle cx="10" cy="10" r="7.5"/><path d="m7.5 7.5 5 5m0-5-5 5"/></svg></button> : null}
        <button aria-label="Close search" className="vault-search-close" onClick={onClose} type="button"><kbd>Esc</kbd><span className="vault-search-close-x" aria-hidden="true">×</span></button>
      </label>
      {!switcher && relatedActions ? <div aria-label="Search views" className="vault-search-views" role="tablist">
        {([["find", "Find"], ["related", "Related"], ["map", "Map"]] as const).map(([value, label]) => <button key={value} role="tab" type="button" aria-selected={view === value}
          title={value === "find" ? "Search your vault" : value === "related" ? `Notes near “${relatedActions.conversation.title || "this document"}”, linked or not yet` : "What is near this document, on a small map"}
          onClick={() => { switchView(value); inputRef.current?.focus(); }}>{label}</button>)}
      </div> : null}
      {switcher || relatedView ? null : <div aria-label="Narrow the search" className="vault-search-scopes" role="group">
        {SCOPES.filter((option) => option.id !== "roadmaps" || features.roadmaps || scope === "roadmaps").map((option) => <button aria-pressed={scope === option.id} key={option.id} onClick={() => { setScope(option.id); inputRef.current?.focus(); }}
          title={option.id === "family" && currentFamilyTitle ? `Only ${currentFamilyTitle} and the documents under it` : undefined} type="button">
          {option.id === "family" && currentFamilyTitle ? `In ${currentFamilyTitle}` : option.label}</button>)}
        <span className="vault-search-order">
          <button aria-label="Match case" aria-pressed={matchCase} className="vault-search-case" onClick={() => { setMatchCase((value) => !value); inputRef.current?.focus(); }} title="Match case" type="button">Aa</button>
          <label><span className="vault-search-hidden">Sort results</span>
            <select onChange={(event) => { const next = event.target.value as VaultSearchSort; setSort(next); saveSort(next); }} value={sort}>
              {VAULT_SEARCH_SORTS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </label>
        </span>
      </div>}
      {!switcher && !relatedView && searching && results?.explain && !stale ? <p className="vault-search-explain" title="How this search reads">{results.explain}</p> : null}
      {relatedView && relatedActions ? <SearchRelatedView mode={relatedView} filter={query} actions={relatedActions} keyHandler={relatedKeys} /> : <div className="vault-search-body">
        <div className="vault-search-list" ref={listRef}>
          <p className="vault-search-hidden" role="status">{status}</p>
          <ul aria-label="Search results" id={`${id}-results`} role="listbox">
            {createFirst ? createRow : null}
            {askFirst ? row(ASK_ENTRY, <>
              <span className="vault-search-row-title vault-search-answer-title"><span aria-hidden="true">✦</span> Ask AI about “{askTitle || "this document"}”</span>
              <span className="vault-search-meta">{searching ? query.trim() : "Type a question, or press Enter to open the chat"}</span>
            </>) : null}
            {answerFirst ? row(ANSWER_ENTRY, <>
              <span className="vault-search-row-title vault-search-answer-title"><span aria-hidden="true">✦</span> Answer from my vault</span>
              <span className="vault-search-meta">A short answer that cites your documents</span>
            </>) : null}
            {titleFind ? titleRows : null}
            {foundEntries.length ? <li className="vault-search-section is-found" role="presentation" title="The documents this search seems to be about, ranked whole"><span>{foundEntries.length === 1 ? "Found it" : "Found these"}</span><span>{foundEntries.length}</span></li> : null}
            {foundEntries.map((entry) => row(entry, <>
              <span className="vault-search-row-title">{highlight(entry.hit.title, searchedQuery, { title: true, matchCase })}
                {entry.kind === "document" && entry.hit.hiddenFromAI ? <span className="vault-search-cloud" title="Found by its title. AI never reads it.">Hidden from AI</span> : null}
                {cloudPathOf(entry) ? <span className="vault-search-cloud">{openingPath === cloudPathOf(entry) ? "Opening…" : "In cloud"}</span> : null}</span>
              <span className="vault-search-meta vault-search-why">{entry.hit.why}</span>
              {entry.kind === "passage" ? <span className="vault-search-snippet">{highlight(entry.hit.preview, searchedQuery, { matchCase })}</span> : null}
            </>))}
            {featuresEarly ? featureRows : null}
            {aiAfterMatches ? null : aiRows}
            {titleFind ? null : titleRows}
            {files.length ? <li className="vault-search-section" role="presentation" title={VAULT_SEARCH_SORTS.find((option) => option.id === sort)?.label}>
              <span>{files.length === 1 ? "1 document" : `${files.length} documents`}</span><span>{matchTotal ? `${matchTotal} ${matchTotal === 1 ? "match" : "matches"}` : ""}{results?.complete === false ? " so far" : ""}</span></li> : null}
            {shownFiles.map((file) => <Fragment key={file.key}>
              {row({ kind: "document", hit: file }, <>
                <span className="vault-search-row-title">
                  <span className="vault-search-file-name">{highlight(file.title, searchedQuery, { title: true, matchCase })}</span>
                  {file.target.kind === "cloud" ? <span className="vault-search-cloud">{openingPath === file.target.path ? "Opening…" : "In cloud"}</span> : null}
                  {file.matchCount ? <span className="vault-search-count" title={`${file.matchCount} ${file.matchCount === 1 ? "match" : "matches"} in this document`}>{file.matchCount}</span> : null}
                </span>
                <span className="vault-search-meta">{meta(file)}</span>
              </>, "is-file")}
              {file.lines.map((hit) => row({ kind: "passage", hit }, <span className="vault-search-snippet">{highlight(hit.preview, searchedQuery, { matchCase })}</span>, "is-line"))}
              {file.moreLines ? <li className="vault-search-more-lines" role="presentation">{file.moreLines} more {file.moreLines === 1 ? "line" : "lines"} in this document</li> : null}
            </Fragment>)}
            {aiAfterMatches ? aiRows : null}
            {featuresEarly ? null : featureRows}
            {related.length ? <li className="vault-search-section" role="presentation" title="No document holds these words; these are close in meaning"><span>Best matches</span><span>{related.length}</span></li> : null}
            {related.map((hit) => row({ kind: "passage", hit }, <>
              <span className="vault-search-row-title">{hit.title}{hit.cloudPath ? <span className="vault-search-cloud">{openingPath === hit.cloudPath ? "Opening…" : "In cloud"}</span> : null}<span className="vault-search-meta">{hit.matchLabel}</span></span>
              <span className="vault-search-snippet">{highlight(hit.preview, searchedQuery, { matchCase })}</span>
            </>))}
            {createFirst ? null : createRow}
          </ul>
          {files.length > shownFiles.length ? <button className="vault-search-more" onClick={() => setPassageLimit((limit) => limit + PASSAGE_PAGE)} type="button">Show {Math.min(PASSAGE_PAGE, files.length - shownFiles.length)} more documents</button> : null}
          {searching && !stale && !entries.length && results?.complete === false ? <p className="vault-search-empty">Searching your whole vault…</p> : null}
          {searching && !stale && !entries.length && results?.complete !== false && !switcher ? <p className="vault-search-empty">Nothing in your vault matches “{query.trim()}”{scope === "all" ? "" : " in this scope"}. {scope === "all" ? "Try a shorter word." : "Try Anywhere."}</p> : null}
        </div>
        <aside aria-label="Preview" className="vault-search-preview">
          {preview}
          {selected?.kind === "feature" ? <div className="vault-search-actions">
            <button className="vault-search-primary" onClick={() => open(selected, "here")} type="button">{features[selected.hit.feature.id] ? "Turn off" : "Turn on"} <kbd>↵</kbd></button>
          </div> : selected?.kind === "create" ? <div className="vault-search-actions">
            <button className="vault-search-primary" onClick={() => open(selected, "here")} type="button">Create <kbd>↵</kbd></button>
          </div> : selected?.kind === "ask" ? <div className="vault-search-actions">
            <button className="vault-search-primary" onClick={() => open(selected, "here")} type="button">{searching ? "Ask" : "Open the chat"} <kbd>↵</kbd></button>
          </div> : selected?.kind === "topic" ? <div className="vault-search-actions">
            <button className="vault-search-primary" onClick={() => open(selected, "here")} type="button">{selected.hit.via === "ai" ? "Explore with AI" : "Explore on the map"} <kbd>↵</kbd></button>
          </div> : selected?.kind === "answer" ? <div className="vault-search-actions">
            <button className="vault-search-primary" onClick={() => open(selected, "here")} type="button">Answer <kbd>↵</kbd></button>
          </div> : selected ? <div className="vault-search-actions">
            <button className="vault-search-primary" onClick={() => open(selected, "here")} type="button">Open here <kbd>↵</kbd></button>
            <button onClick={() => open(selected, "beside")} type="button">Open beside <kbd>{mod}↵</kbd></button>
          </div> : null}
        </aside>
      </div>}
      <footer className="vault-search-footer">
        <span aria-hidden="true">{relatedView ? "" : status}</span>
        {relatedView ? <span className="vault-search-keys"><kbd>↑</kbd><kbd>↓</kbd> move · <kbd>↵</kbd> open here · <kbd>{mod}↵</kbd> open beside · <kbd>{mod}L</kbd> link</span> : <span className="vault-search-keys"><kbd>↑</kbd><kbd>↓</kbd> move · <kbd>↵</kbd> open here · <kbd>{mod}↵</kbd> open beside{onKeepOpen ? <> · <kbd>⇧↵</kbd> keep open</> : null}{switcher && onCreateDocument ? <> · <kbd>⇧↵</kbd> create</> : null}</span>}
        {onShowOnMap && !relatedView && searching && !stale && Object.keys(spotlightFromSearch(results)).length
          ? <button className="vault-search-explore" onClick={() => onShowOnMap(query.trim(), spotlightFromSearch(results))} title="Light what was found on the Map" type="button">Show on Map</button> : null}
        {onKeepOpen && !relatedView && searching ? <button className="vault-search-explore" onClick={() => { keepQuery(); onKeepOpen(query, scope); }} title="Shift+Enter" type="button">Keep results open</button> : null}
        {onExplore && !relatedView ? <button className="vault-search-explore" onClick={() => { keepQuery(); onExplore(); }} type="button">Filters and connections</button> : null}
      </footer>
    </section>
  </div>;
  return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
}
