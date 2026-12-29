import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { AppState, Conversation } from "@margin-chat/workspace-contracts";
import { onSyncedSettingChange, writeSyncedSetting } from "./interfaceSettings";
import { buildWordIndex, buildWordIndexInSlices, meaningTexts, relatedByWords, relatedExclusions, relatedFromCloud, wikipediaQueryFor, RELATED_LIMIT, type CloudRelatedResult, type RelatedCloudOptions, type RelatedDocument, type WordIndex } from "./relatedDocuments";
import { searchWikipediaTopics } from "./wikipedia";
import type { PublicTopic } from "./publicKnowledge";

export const KEEP_READING_WIKIPEDIA_KEY = "margin-chat:keep-reading-wikipedia";
/** The word index is rebuilt at most this often, or when a document is added or removed. */
const REBUILD_MS = 5 * 60_000;
/** Server answers kept for a document until it changes. */
const CLOUD_CACHE_SIZE = 60;
const WIKIPEDIA_LIMIT = 3;

export type RelatedCloud = (documentId: string, options?: RelatedCloudOptions) => Promise<CloudRelatedResult>;

let wordIndex: { index: WordIndex; builtAt: number; size: number } | null = null;
const cloudCache = new Map<string, CloudRelatedResult>();
const wikipediaCache = new Map<string, PublicTopic[]>();

/** After a document opens, and after the person stops writing in it, before its related documents are looked up. */
const OPEN_REST_MS = 400;
const EDIT_REST_MS = 2500;

/** A turn of the page's own work (drawing, taps, typing) between slices of reading the vault. */
const pause = () => new Promise<void>((resolve) => { window.setTimeout(resolve, 0); });

/** Runs `work` once the page has been still for `restMs` and has a free moment. Returns how to call it off. */
function whenIdle(work: () => void, restMs: number): () => void {
  let idle: number | null = null;
  const timer = window.setTimeout(() => {
    // Safari has no requestIdleCallback; the work is sliced, so a plain turn is fine there.
    if (typeof window.requestIdleCallback === "function") idle = window.requestIdleCallback(() => { idle = null; work(); }, { timeout: 2000 });
    else work();
  }, restMs);
  return () => {
    window.clearTimeout(timer);
    if (idle !== null) window.cancelIdleCallback(idle);
  };
}

/** The word index, read in slices so opening the app or a document never waits on the whole vault. */
async function currentWordIndex(state: Pick<AppState, "conversations">, stopped: () => boolean): Promise<WordIndex | null> {
  const size = Object.keys(state.conversations).length;
  if (wordIndex && wordIndex.size === size && Date.now() - wordIndex.builtAt <= REBUILD_MS) return wordIndex.index;
  const index = typeof performance === "undefined" ? buildWordIndex(state) : await buildWordIndexInSlices(state, pause, stopped);
  if (!index) return null;
  wordIndex = { index, builtAt: Date.now(), size };
  return index;
}

/** What a document says, as far as finding related documents goes: its title and its passages. */
export function relatedContentKey(conversation: Conversation): string {
  return `${conversation.title}\n${meaningTexts(conversation).join("\n")}`;
}

/** For tests: forget what was found. */
export function resetRelatedDocumentCaches() {
  wordIndex = null;
  cloudCache.clear();
  wikipediaCache.clear();
}

function readWikipediaOn() {
  try { return localStorage.getItem(KEEP_READING_WIKIPEDIA_KEY) === "true"; } catch { return false; }
}

/** Whether Keep reading shows Wikipedia articles too; off until the person asks once, then remembered on the account. */
export function useKeepReadingWikipedia(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore((listener) => {
    const stop = onSyncedSettingChange([KEEP_READING_WIKIPEDIA_KEY], listener);
    window.addEventListener("margin-chat:keep-reading-wikipedia", listener);
    return () => { stop(); window.removeEventListener("margin-chat:keep-reading-wikipedia", listener); };
  }, readWikipediaOn, () => false);
  return [on, (value: boolean) => {
    writeSyncedSetting(KEEP_READING_WIKIPEDIA_KEY, value ? "true" : "false");
    window.dispatchEvent(new Event("margin-chat:keep-reading-wikipedia"));
  }];
}

/**
 * Documents near `conversation` that it isn't connected to yet: `idea`, by meaning from the server
 * when there is a cloud vault, and `topic`, by shared words and phrases on this device.
 * And, when `wikipedia` is on, a few Wikipedia articles about it.
 */
export function useRelatedDocuments({ conversation, state, relatedCloud, wikipedia, limit = RELATED_LIMIT, revision = 0 }: {
  conversation: Conversation | null;
  state: Pick<AppState, "conversations">;
  relatedCloud?: RelatedCloud;
  wikipedia: boolean;
  limit?: number;
  /** Bump to look again (after Link or Not related). */
  revision?: number;
}) {
  const id = conversation?.id ?? "";
  const changedAt = conversation?.updatedAt ?? "";
  // Asked again only when the words change: linking a note or marking one not related changes the
  // document's time but not what it says, and the answer for it is already here.
  const content = useMemo(() => conversation ? relatedContentKey(conversation) : "",
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id, changedAt]);
  const cloudKey = `${id}\n${content}`;
  const [cloud, setCloud] = useState<CloudRelatedResult | null>(() => cloudCache.get(cloudKey) ?? null);
  const [words, setWords] = useState<RelatedDocument[]>([]);
  const [articles, setArticles] = useState<PublicTopic[] | null>(null);
  const [wikipediaError, setWikipediaError] = useState(false);
  const latest = { state, conversation };

  // On-device words: after the page settles, so opening a document never waits on it, and not between
  // keystrokes: a document being written is looked at again once the writing rests.
  const lookedUp = useRef("");
  useEffect(() => {
    if (!conversation) { setWords([]); return; }
    const key = `${id}\n${limit}\n${revision}`;
    let stopped = false;
    const cancel = whenIdle(() => {
      const { state: now, conversation: doc } = latest;
      if (!doc) return;
      void currentWordIndex(now, () => stopped).then((index) => {
        if (stopped || !index) return;
        lookedUp.current = key;
        setWords(relatedByWords(index, doc.id, relatedExclusions(doc, now), limit + 6));
      });
    }, lookedUp.current === key ? EDIT_REST_MS : OPEN_REST_MS);
    return () => { stopped = true; cancel(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, changedAt, limit, revision]);

  const cloudFor = useRef("");
  useEffect(() => {
    if (!id || !relatedCloud) { setCloud(null); cloudFor.current = ""; return; }
    const cached = cloudCache.get(cloudKey);
    if (cached) { setCloud(cached); cloudFor.current = id; return; }
    // While the same document is looked at again after an edit, its last answer stays up.
    if (cloudFor.current !== id) setCloud(null);
    const controller = new AbortController();
    // A document being written changes often; ask once it has been still for a moment.
    const handle = window.setTimeout(() => {
      const doc = latest.conversation;
      const texts = doc ? meaningTexts(doc) : [];
      relatedCloud(id, { limit: 12, signal: controller.signal, ...(texts.length ? { title: doc?.title ?? "", texts } : {}) }).then((result) => {
        cloudCache.set(cloudKey, result);
        if (cloudCache.size > CLOUD_CACHE_SIZE) cloudCache.delete(cloudCache.keys().next().value!);
        if (!controller.signal.aborted) { setCloud(result); cloudFor.current = id; }
      }).catch((error) => {
        if (!controller.signal.aborted) console.warn("Related documents are unavailable", error);
      });
    }, 800);
    return () => { window.clearTimeout(handle); controller.abort(); };
  }, [cloudKey, id, relatedCloud]);

  const query = useMemo(() => conversation ? wikipediaQueryFor(conversation, wordIndex?.index) : "",
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id, conversation?.title, words]);
  useEffect(() => {
    if (!wikipedia || !query) { setArticles(null); return; }
    const cached = wikipediaCache.get(query);
    if (cached) { setArticles(cached); return; }
    setArticles(null);
    setWikipediaError(false);
    const controller = new AbortController();
    searchWikipediaTopics(query, controller.signal).then((topics) => {
      const picked = topics.filter((topic) => topic.wikipediaUrl).slice(0, WIKIPEDIA_LIMIT);
      wikipediaCache.set(query, picked);
      if (!controller.signal.aborted) setArticles(picked);
    }).catch(() => { if (!controller.signal.aborted) { setArticles([]); setWikipediaError(true); } });
    return () => controller.abort();
  }, [wikipedia, query]);

  // Two lists: the same idea in other words (by meaning, from the server), and more on the same
  // topic (shared words and phrases, on this device), without repeating a document.
  const lists = useMemo(() => {
    if (!conversation) return { idea: [], topic: [] };
    const exclude = relatedExclusions(conversation, state);
    const idea = cloud?.indexed ? relatedFromCloud(cloud, state, exclude, limit) : [];
    const seen = new Set(idea.map((entry) => entry.id));
    return { idea, topic: words.filter((entry) => !seen.has(entry.id) && !exclude.has(entry.id)).slice(0, limit) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloud, words, id, limit, revision, conversation?.linkedConversationIds, conversation?.relations]);
  /** Both, best first, for one list (search's Related tab). */
  const vault = useMemo(() => [...lists.idea, ...lists.topic].slice(0, limit), [lists, limit]);

  return { vault, idea: lists.idea, topic: lists.topic, wikipedia: articles, wikipediaError, wikipediaQuery: query };
}
