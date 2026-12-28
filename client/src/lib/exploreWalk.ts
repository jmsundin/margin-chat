import type { PublicTopic } from "./publicKnowledge";
import type { WikipediaConnectionKind, WikipediaLinkCandidate } from "./wikipedia";

/**
 * A walk through Wikipedia (thread "Build the AI Wikipedia walk in the map"): from one article,
 * follow a few of its links, then a few links of each article found, for a set number of steps.
 * What comes back is a tree of articles and the links between them, for Explore to draw as one
 * landscape. The articles are also handed over a few at a time while the walk runs (`onFound`), so
 * Explore can show them as they are found. Nothing here touches the vault.
 *
 * The engine is pure: it reads Wikipedia only through the `sources` it is given, one request at a
 * time with a short pause between them, which is what Wikipedia's API etiquette asks of clients
 * (https://www.mediawiki.org/wiki/API:Etiquette: requests in series, titles batched with "|").
 * Without `sources.pick` it follows Wikipedia's own ranking of each article's links and costs
 * nothing; with it, something else (AI) chooses among those same links.
 */

export const WALK_LIMITS = {
  minSteps: 1, maxSteps: 4, defaultSteps: 3,
  minArticles: 10, maxArticles: 300, defaultArticles: 100,
  minPerArticle: 2, maxPerArticle: 8, defaultPerArticle: 5,
} as const;
/** The sizes the walk form offers. */
export const WALK_ARTICLE_CHOICES = [25, 50, 100, 200, 300] as const;

/** How many of an article's ranked links are offered to whoever picks (Wikipedia's order, or AI). */
export const WALK_SHORTLIST = 24;
/**
 * Articles read, then picked and resolved together. What a group finds is handed over as soon as
 * it is resolved (`onFound`), so groups are small: the map fills in every few seconds instead of
 * once a step. A big step uses bigger groups, which keeps its AI calls few.
 */
export const walkGroupSize = (articlesInStep: number) => articlesInStep > 50 ? 10 : 5;
/** Wikipedia resolves at most this many titles in one request. */
const RESOLVE_BATCH = 50;
/** Spare picks beyond the quota, since some links turn out to be redirects to pages already found. */
const SPARE = 3;
/** Between requests, as Wikimedia's robot policy suggests ("a small delay (100ms or so)"). */
const REQUEST_PAUSE_MS = 150;

export interface WalkSettings { steps: number; maxArticles: number; perArticle: number }

const whole = (value: unknown, fallback: number, min: number, max: number) => {
  const number = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(max, Math.max(min, number));
};

export function walkSettings(partial: Partial<WalkSettings> = {}): WalkSettings {
  return {
    steps: whole(partial.steps, WALK_LIMITS.defaultSteps, WALK_LIMITS.minSteps, WALK_LIMITS.maxSteps),
    maxArticles: whole(partial.maxArticles, WALK_LIMITS.defaultArticles, WALK_LIMITS.minArticles, WALK_LIMITS.maxArticles),
    perArticle: whole(partial.perArticle, WALK_LIMITS.defaultPerArticle, WALK_LIMITS.minPerArticle, WALK_LIMITS.maxPerArticle),
  };
}

/** An article the walk found, hanging off the article whose link led to it. */
export interface WalkArticle {
  topic: PublicTopic;
  /** The Wikidata id of the article that linked to it. */
  parentId: string;
  /** Steps from the starting article, from 1. */
  depth: number;
  kind: WikipediaConnectionKind;
  /** The section of the parent article the link sits in, or null for its lead. */
  section: string | null;
}

/** A link between two articles of the map that is not a parent line: `from` mentions `to`. */
export interface WalkLink { from: string; to: string }

export type WalkEnd = "done" | "stopped" | "limit" | "failed";

export interface WalkResult {
  articles: WalkArticle[];
  links: WalkLink[];
  /** How many articles were read for their links, and how many of those could not be read. */
  read: number;
  unread: number;
  /** Requests made to Wikipedia. */
  requests: number;
  /** Steps that added at least one article. */
  steps: number;
  /** "done" ran every step, "limit" reached the article cap, "stopped" was stopped by the person, "failed" hit an error part-way. */
  end: WalkEnd;
  /** Why it failed, when it did. What was found before that is still returned. */
  error?: string;
}

export interface WalkProgress { step: number; steps: number; found: number; maxArticles: number; read: number; reading: string }

/** One article of a step, with the links offered for it. */
export interface WalkPickArticle {
  id: string;
  title: string;
  /** Titles from the starting article down to this one's parent. */
  path: string[];
  candidates: Array<Pick<WikipediaLinkCandidate, "title" | "kind" | "section">>;
}
export interface WalkPickRequest { start: string; step: number; steps: number; perArticle: number; articles: WalkPickArticle[] }

export interface WalkSources {
  /** An article's ranked links, such as `wikipediaArticleOutline`. */
  outline(title: string, signal?: AbortSignal): Promise<{ title: string; description?: string; candidates: WikipediaLinkCandidate[] }>;
  /** Up to 50 titles to topics, keyed by the title asked for, such as `resolveWikipediaTitles`. */
  resolve(titles: string[], signal?: AbortSignal): Promise<Map<string, PublicTopic>>;
  /**
   * Chooses which of each article's offered links to follow, best first, keyed by article id.
   * Titles that were not offered are ignored. Left out, Wikipedia's own order is used.
   */
  pick?(request: WalkPickRequest, signal?: AbortSignal): Promise<Map<string, string[]>>;
  /** Waits between requests; tests pass one that returns at once. */
  pause?(ms: number, signal?: AbortSignal): Promise<void>;
}

export interface WalkInput {
  start: PublicTopic;
  /** The article title to read for the start, when it differs from the topic's label. */
  startTitle?: string;
  /** Topics already on the map: never added again, but links to them are kept. */
  known?: Array<{ id: string; titles: string[] }>;
  settings?: Partial<WalkSettings>;
  sources: WalkSources;
  signal?: AbortSignal;
  onProgress?(progress: WalkProgress): void;
  /**
   * Called with each group of new articles as soon as it is found, in the order found. Every
   * article of the result is handed over exactly once, before the walk returns, so a caller that
   * shows them as they come has shown everything by the time the walk ends or is stopped.
   */
  onFound?(articles: WalkArticle[]): void;
  /**
   * Whether an article this walk found is still wanted, by its Wikidata id. One that is not, such
   * as a topic the person removed from the map while the walk ran, is not read for its links.
   */
  keep?(id: string): boolean;
}

const titleKey = (title: string) => title.replace(/_/g, " ").replace(/\s+/g, " ").trim().toLocaleLowerCase("en-US");

const defaultPause = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve) => {
  if (signal?.aborted) { resolve(); return; }
  const timer = setTimeout(done, ms);
  function done() { clearTimeout(timer); signal?.removeEventListener("abort", done); resolve(); }
  signal?.addEventListener("abort", done, { once: true });
});

/**
 * How big a walk can get, before it runs: the articles it may read for their links, the requests
 * that takes, and the articles it may find. An upper estimate; real articles often have fewer new links.
 */
export function estimateWalk(partial: Partial<WalkSettings> = {}): { reads: number; requests: number; articles: number; picks: number } {
  const { steps, maxArticles, perArticle } = walkSettings(partial);
  let frontier = 1, found = 0, reads = 0, requests = 0, picks = 0;
  for (let step = 1; step <= steps && frontier > 0 && found < maxArticles; step += 1) {
    const remaining = maxArticles - found;
    const quota = Math.min(perArticle, Math.max(1, Math.ceil(remaining / frontier)));
    const added = Math.min(remaining, frontier * quota);
    reads += frontier;
    const group = walkGroupSize(frontier), groups = Math.ceil(frontier / group);
    picks += groups;
    requests += frontier + groups * Math.ceil((Math.min(group, frontier) * (quota + SPARE)) / RESOLVE_BATCH);
    found += added;
    frontier = added;
  }
  return { reads, requests, articles: found, picks };
}

/**
 * Roughly how many tokens AI link picks take for a walk of this size: each request carries the
 * instruction and, per article, its title, path and shortlist of link titles; the answer is a few
 * numbers per article. `interests` is how many topic-group names ride along. An upper estimate.
 */
export function estimateWalkPickTokens(partial: Partial<WalkSettings> = {}, interests = 0): { inputTokens: number; outputTokens: number; requests: number } {
  const { perArticle } = walkSettings(partial);
  const { reads, picks } = estimateWalk(partial);
  const perRequest = 480 + Math.min(40, Math.max(0, interests)) * 5;
  const perArticleIn = 30 + WALK_SHORTLIST * 9;
  const perArticleOut = 10 + (perArticle + 2) * 3;
  return { inputTokens: Math.round(picks * perRequest + reads * perArticleIn), outputTokens: Math.round(20 * picks + reads * perArticleOut), requests: picks };
}

/**
 * Runs a walk. It never throws for a stop or for Wikipedia failing part-way: it returns what it
 * found with `end` saying how it ended, so nothing already found is lost. It throws only when
 * the starting article itself cannot be read.
 */
export async function runWalk({ start, startTitle, known = [], settings: partial, sources, signal, onProgress, onFound, keep }: WalkInput): Promise<WalkResult> {
  const settings = walkSettings(partial);
  const pause = sources.pause ?? defaultPause;
  const stopped = () => signal?.aborted === true;
  // Every title that is known to name a topic on the map, for links between articles.
  const idByTitle = new Map<string, string>();
  const taken = new Set<string>([start.id]);
  for (const item of known) { taken.add(item.id); for (const title of item.titles) if (title) idByTitle.set(titleKey(title), item.id); }
  idByTitle.set(titleKey(start.label), start.id);
  if (startTitle) idByTitle.set(titleKey(startTitle), start.id);

  const articles: WalkArticle[] = [];
  const titleOf = new Map<string, string>([[start.id, startTitle ?? start.label]]);
  const parentOf = new Map<string, string>();
  /** Every link title of each article read, to find the links between articles at the end. */
  const mentions = new Map<string, string[]>();
  let read = 0, unread = 0, requests = 0, stepsDone = 0;
  let end: WalkEnd = "done";
  let error: string | undefined;

  const pathTo = (id: string) => {
    const path: string[] = [];
    for (let at = parentOf.get(id); at; at = parentOf.get(at)) path.unshift(titleOf.get(at) ?? "");
    return path.filter(Boolean);
  };
  const request = async <T>(work: () => Promise<T>): Promise<T> => {
    if (requests) await pause(REQUEST_PAUSE_MS, signal);
    requests += 1;
    return work();
  };

  let frontier: string[] = [start.id];
  walk: for (let step = 1; step <= settings.steps && frontier.length; step += 1) {
    const remainingAtStep = settings.maxArticles - articles.length;
    if (remainingAtStep <= 0) { end = "limit"; break; }
    // When the cap is near, every article of this step still gets a share of what is left.
    const quota = Math.min(settings.perArticle, Math.max(1, Math.ceil(remainingAtStep / frontier.length)));
    const next: string[] = [];
    const group = walkGroupSize(frontier.length);
    for (let at = 0; at < frontier.length; at += group) {
      if (articles.length >= settings.maxArticles) { end = "limit"; break walk; }
      const chunk = frontier.slice(at, at + group);
      // 1. Read each article's links, one request at a time.
      const offered: WalkPickArticle[] = [];
      for (const id of chunk) {
        if (stopped()) { end = "stopped"; break walk; }
        if (id !== start.id && keep && !keep(id)) continue;
        const title = titleOf.get(id)!;
        onProgress?.({ step, steps: settings.steps, found: articles.length, maxArticles: settings.maxArticles, read, reading: title });
        let outline;
        try { outline = await request(() => sources.outline(title, signal)); }
        catch (cause) {
          if (stopped()) { end = "stopped"; break walk; }
          if (id === start.id) throw cause;
          unread += 1;
          // Wikipedia asking for fewer requests ends the walk; one unreadable article does not.
          if (unread >= 5 && unread > read) { end = "failed"; error = cause instanceof Error ? cause.message : "Wikipedia could not be read."; break walk; }
          continue;
        }
        read += 1;
        idByTitle.set(titleKey(outline.title), id);
        const links = outline.candidates.filter((candidate) => titleKey(candidate.title) !== titleKey(outline.title));
        mentions.set(id, links.map((candidate) => candidate.title));
        // Broader topics lead back up and out of the subject, so a walk goes deeper instead.
        const candidates = links.filter((candidate) => candidate.kind !== "broader").slice(0, WALK_SHORTLIST);
        if (candidates.length) offered.push({ id, title: outline.title, path: pathTo(id), candidates: candidates.map(({ title: name, kind, section }) => ({ title: name, kind, section })) });
      }
      if (!offered.length) continue;
      // 2. Choose which links to follow: AI's picks when given, topped up from Wikipedia's order.
      let picked = new Map<string, string[]>();
      if (sources.pick) {
        if (stopped()) { end = "stopped"; break walk; }
        try { picked = await sources.pick({ start: titleOf.get(start.id)!, step, steps: settings.steps, perArticle: quota, articles: offered }, signal); }
        catch (cause) {
          if (stopped()) { end = "stopped"; break walk; }
          end = "failed"; error = cause instanceof Error ? cause.message : "The links could not be picked."; break walk;
        }
      }
      const wanted = new Map<string, WalkPickArticle["candidates"]>();
      for (const article of offered) {
        const byTitle = new Map(article.candidates.map((candidate) => [titleKey(candidate.title), candidate]));
        const order: WalkPickArticle["candidates"] = [];
        const seen = new Set<string>();
        for (const title of [...(picked.get(article.id) ?? []), ...article.candidates.map((candidate) => candidate.title)]) {
          const candidate = byTitle.get(titleKey(title));
          if (!candidate || seen.has(candidate.title)) continue;
          seen.add(candidate.title); order.push(candidate);
          if (order.length >= quota + SPARE) break;
        }
        wanted.set(article.id, order);
      }
      // 3. Resolve the chosen titles to topics, 50 a request.
      const titles = [...new Set([...wanted.values()].flatMap((list) => list.map((candidate) => candidate.title)))];
      const resolved = new Map<string, PublicTopic>();
      for (let from = 0; from < titles.length; from += RESOLVE_BATCH) {
        if (stopped()) { end = "stopped"; break walk; }
        try {
          const batch = await request(() => sources.resolve(titles.slice(from, from + RESOLVE_BATCH), signal));
          for (const [title, topic] of batch) resolved.set(title, topic);
        } catch (cause) {
          if (stopped()) { end = "stopped"; break walk; }
          end = "failed"; error = cause instanceof Error ? cause.message : "Wikipedia could not be read."; break walk;
        }
      }
      // 4. Add what is new, each under the article that led to it first.
      const foundFrom = articles.length;
      for (const article of offered) {
        let added = 0;
        for (const candidate of wanted.get(article.id) ?? []) {
          if (added >= quota || articles.length >= settings.maxArticles) break;
          const topic = resolved.get(candidate.title);
          if (!topic) continue;
          idByTitle.set(titleKey(candidate.title), topic.id);
          idByTitle.set(titleKey(topic.label), topic.id);
          if (taken.has(topic.id)) continue;
          taken.add(topic.id);
          titleOf.set(topic.id, topic.label);
          parentOf.set(topic.id, article.id);
          articles.push({ topic, parentId: article.id, depth: step, kind: candidate.kind, section: candidate.section });
          next.push(topic.id);
          added += 1;
        }
      }
      if (articles.length > foundFrom) { stepsDone = step; onFound?.(articles.slice(foundFrom)); }
      onProgress?.({ step, steps: settings.steps, found: articles.length, maxArticles: settings.maxArticles, read, reading: "" });
    }
    if (articles.length >= settings.maxArticles && step < settings.steps) end = "limit";
    frontier = next;
  }

  // Links between articles on the map, beyond the parent lines: an article read mentions another.
  const links: WalkLink[] = [];
  const seenLinks = new Set<string>();
  for (const [from, titles] of mentions) {
    for (const title of titles) {
      const to = idByTitle.get(titleKey(title));
      if (!to || to === from || parentOf.get(to) === from || parentOf.get(from) === to) continue;
      const key = from < to ? `${from}|${to}` : `${to}|${from}`;
      if (seenLinks.has(key)) continue;
      seenLinks.add(key); links.push({ from, to });
    }
  }
  return { articles, links, read, unread, requests, steps: stepsDone, end, ...(error ? { error } : {}) };
}

/** What a finished walk says, in one line. */
export function walkSummary(startLabel: string, result: Pick<WalkResult, "articles" | "steps" | "end" | "error">): string {
  const count = result.articles.length;
  const found = `${count} article${count === 1 ? "" : "s"}`;
  const steps = `${result.steps} step${result.steps === 1 ? "" : "s"}`;
  if (!count) {
    return result.end === "stopped" ? `The walk from ${startLabel} was stopped before it found anything.`
      : result.end === "failed" ? `The walk from ${startLabel} could not go on: ${result.error ?? "Wikipedia could not be read."}`
      : `Every link the walk tried from ${startLabel} is already on this map.`;
  }
  const kept = "Nothing was added to your vault.";
  if (result.end === "stopped") return `Stopped. The walk from ${startLabel} found ${found} in ${steps}, and they are on this map. ${kept}`;
  if (result.end === "failed") return `The walk from ${startLabel} found ${found} in ${steps}, then stopped: ${result.error ?? "Wikipedia could not be read."} ${kept}`;
  if (result.end === "limit") return `The walk from ${startLabel} reached its ${found} in ${steps}. ${kept}`;
  return `The walk from ${startLabel} found ${found} in ${steps}. ${kept}`;
}
