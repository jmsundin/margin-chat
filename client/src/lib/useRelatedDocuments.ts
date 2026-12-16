import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { AppState, Conversation } from "@margin-chat/workspace-contracts";
import { onSyncedSettingChange, writeSyncedSetting } from "./interfaceSettings";
import { buildWordIndex, meaningTexts, relatedByWords, relatedExclusions, relatedFromCloud, wikipediaQueryFor, RELATED_LIMIT, type CloudRelatedResult, type RelatedCloudOptions, type RelatedDocument, type WordIndex } from "./relatedDocuments";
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

function currentWordIndex(state: Pick<AppState, "conversations">): WordIndex {
  const size = Object.keys(state.conversations).length;
  if (!wordIndex || wordIndex.size !== size || Date.now() - wordIndex.builtAt > REBUILD_MS) wordIndex = { index: buildWordIndex(state), builtAt: Date.now(), size };
  return wordIndex.index;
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
  const cloudKey = `${id}\n${changedAt}`;
  const [cloud, setCloud] = useState<CloudRelatedResult | null>(() => cloudCache.get(cloudKey) ?? null);
  const [words, setWords] = useState<RelatedDocument[]>([]);
  const [articles, setArticles] = useState<PublicTopic[] | null>(null);
  const [wikipediaError, setWikipediaError] = useState(false);
  const latest = { state, conversation };

  // On-device words: after the page settles, so opening a document never waits on it.
  useEffect(() => {
    if (!conversation) { setWords([]); return; }
    const handle = window.setTimeout(() => {
      const { state: now, conversation: doc } = latest;
      if (!doc) return;
      setWords(relatedByWords(currentWordIndex(now), doc.id, relatedExclusions(doc, now), limit + 6));
    }, 400);
    return () => window.clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, changedAt, limit, revision]);

  useEffect(() => {
    if (!id || !relatedCloud) { setCloud(null); return; }
    const cached = cloudCache.get(cloudKey);
    if (cached) { setCloud(cached); return; }
    setCloud(null);
    const controller = new AbortController();
    // A document being written changes often; ask once it has been still for a moment.
    const handle = window.setTimeout(() => {
      const doc = latest.conversation;
      const texts = doc ? meaningTexts(doc) : [];
      relatedCloud(id, { limit: 12, signal: controller.signal, ...(texts.length ? { title: doc?.title ?? "", texts } : {}) }).then((result) => {
        cloudCache.set(cloudKey, result);
        if (cloudCache.size > CLOUD_CACHE_SIZE) cloudCache.delete(cloudCache.keys().next().value!);
        if (!controller.signal.aborted) setCloud(result);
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
