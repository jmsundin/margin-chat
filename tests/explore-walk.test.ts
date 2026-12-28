import { describe, expect, test } from "bun:test";
import { estimateWalk, runWalk, walkSettings, walkSummary, WALK_LIMITS, WALK_SHORTLIST, type WalkPickRequest, type WalkSources } from "../client/src/lib/exploreWalk";
import type { PublicTopic } from "../client/src/lib/publicKnowledge";
import type { WikipediaLinkCandidate } from "../client/src/lib/wikipedia";

const at = "2026-12-28T03:00:00.000Z";
const topic = (id: string, label: string): PublicTopic => ({ id, aliases: [], label, description: `${label} description`,
  wikidataUrl: `https://www.wikidata.org/wiki/${id}`, wikipediaUrl: `https://en.wikipedia.org/wiki/${label.replace(/ /g, "_")}`, retrievedAt: at });
const link = (title: string, kind: WikipediaLinkCandidate["kind"] = "lead", section: string | null = null, score = 20): WikipediaLinkCandidate => ({ title, kind, section, score });

/**
 * A small made-up Wikipedia: every article "A" links to "A.1" … "A.n", plus a broader topic and
 * whatever `extra` names. Ids are Q-numbers handed out in the order titles are first resolved.
 */
function wiki({ fanout = 6, extra = {}, missing = [], broken = [], redirects = {} }: {
  fanout?: number; extra?: Record<string, string[]>; missing?: string[]; broken?: string[]; redirects?: Record<string, string>;
} = {}) {
  const ids = new Map<string, string>();
  const idOf = (title: string) => ids.get(title) ?? ids.set(title, `Q${ids.size + 100}`).get(title)!;
  const calls = { outline: [] as string[], resolve: [] as string[][], pick: [] as WalkPickRequest[], pauses: 0, running: 0, mostAtOnce: 0 };
  const track = async <T>(work: () => T): Promise<T> => {
    calls.running += 1; calls.mostAtOnce = Math.max(calls.mostAtOnce, calls.running);
    await Promise.resolve();
    try { return work(); } finally { calls.running -= 1; }
  };
  const sources: WalkSources = {
    outline: (title) => track(() => {
      calls.outline.push(title);
      if (broken.includes(title)) throw new Error("Wikipedia is temporarily unavailable (503).");
      return { title, description: `${title} in short`, candidates: [
        link("Science", "broader", null, 100),
        ...Array.from({ length: fanout }, (_, index) => link(`${title}.${index + 1}`, index === 0 ? "main" : "section", index === 0 ? null : "Parts")),
        ...(extra[title] ?? []).map((name) => link(name, "see-also", "See also", 12)),
      ] };
    }),
    resolve: (titles) => track(() => {
      calls.resolve.push(titles);
      return new Map(titles.filter((title) => !missing.includes(title)).map((title) => {
        const canonical = redirects[title] ?? title;
        return [title, topic(idOf(canonical), canonical)];
      }));
    }),
    pause: async () => { calls.pauses += 1; },
  };
  return { sources, calls, idOf };
}

const start = topic("Q1", "Aging");

describe("walk settings and estimate", () => {
  test("defaults to 3 steps and about 100 articles, and keeps every setting inside its limits", () => {
    expect(walkSettings()).toEqual({ steps: 3, maxArticles: 100, perArticle: 5 });
    expect(walkSettings({ steps: 9, maxArticles: 5000, perArticle: 40 })).toEqual({ steps: WALK_LIMITS.maxSteps, maxArticles: WALK_LIMITS.maxArticles, perArticle: WALK_LIMITS.maxPerArticle });
    expect(walkSettings({ steps: 0, maxArticles: 1, perArticle: 0 })).toEqual({ steps: 1, maxArticles: 10, perArticle: 2 });
    expect(walkSettings({ steps: Number.NaN, maxArticles: Infinity })).toEqual({ steps: 3, maxArticles: 100, perArticle: 5 });
  });

  test("estimates the reads and requests of a walk before it runs", () => {
    // 1 + 5 + 25 articles are read; the last step shares the 70 left among its 25 articles.
    expect(estimateWalk()).toMatchObject({ reads: 31, articles: 100 });
    expect(estimateWalk({ steps: 1 })).toMatchObject({ reads: 1, articles: 5, picks: 1 });
    const large = estimateWalk({ steps: 4, maxArticles: 300 });
    expect(large.articles).toBe(300);
    expect(large.reads).toBe(1 + 5 + 25 + 125);
    // Well under Wikipedia's allowance even for the largest walk.
    expect(large.requests).toBeLessThan(200);
  });
});

describe("walking Wikipedia without AI", () => {
  test("follows each article's best links for the set number of steps, breadth first", async () => {
    const { sources, calls } = wiki();
    const result = await runWalk({ start, settings: { steps: 2, maxArticles: 100, perArticle: 3 }, sources });
    expect(result.end).toBe("done");
    expect(result.steps).toBe(2);
    expect(result.articles.map((article) => article.topic.label)).toEqual([
      "Aging.1", "Aging.2", "Aging.3",
      "Aging.1.1", "Aging.1.2", "Aging.1.3", "Aging.2.1", "Aging.2.2", "Aging.2.3", "Aging.3.1", "Aging.3.2", "Aging.3.3",
    ]);
    expect(result.articles[0]).toMatchObject({ parentId: "Q1", depth: 1, kind: "main", section: null });
    expect(result.articles[4]).toMatchObject({ depth: 2, kind: "section", section: "Parts" });
    expect(result.articles[4].parentId).toBe(result.articles[0].topic.id);
    // The start and the three articles of step 1 were read; step 2's articles were not.
    expect(calls.outline).toEqual(["Aging", "Aging.1", "Aging.2", "Aging.3"]);
    expect(result.read).toBe(4);
    // Broader topics lead out of the subject, so they are never followed.
    expect(calls.resolve.flat()).not.toContain("Science");
  });

  test("makes one request at a time, pauses between them, and resolves titles in batches", async () => {
    const { sources, calls } = wiki();
    const result = await runWalk({ start, settings: { steps: 3, maxArticles: 100, perArticle: 5 }, sources });
    expect(calls.mostAtOnce).toBe(1);
    expect(result.requests).toBe(calls.outline.length + calls.resolve.length);
    expect(calls.pauses).toBe(result.requests - 1);
    expect(calls.resolve.every((titles) => titles.length <= 50)).toBe(true);
    // Fewer requests than articles found: titles are resolved together, not one by one.
    expect(calls.resolve.length).toBeLessThan(calls.outline.length);
  });

  test("hands over what it finds a few articles at a time, each exactly once and in the order found", async () => {
    const { sources, calls } = wiki();
    const groups: string[][] = [];
    const readsAtGroup: number[] = [];
    const result = await runWalk({ start, settings: { steps: 3, maxArticles: 100, perArticle: 5 }, sources,
      onFound: (articles) => { groups.push(articles.map((article) => article.topic.label)); readsAtGroup.push(calls.outline.length); } });
    // Everything in the result was handed over, once, in the same order, before the walk returned.
    expect(groups.flat()).toEqual(result.articles.map((article) => article.topic.label));
    expect(new Set(groups.flat()).size).toBe(result.articles.length);
    // Step 1 is one group, and after it no group waits for more than five articles to be read.
    expect(groups[0]).toEqual(["Aging.1", "Aging.2", "Aging.3", "Aging.4", "Aging.5"]);
    expect(readsAtGroup[0]).toBe(1);
    expect(groups.length).toBe(1 + 1 + 5);
    for (let index = 1; index < readsAtGroup.length; index += 1) expect(readsAtGroup[index] - readsAtGroup[index - 1]).toBeLessThanOrEqual(5);
    expect(groups.every((group) => group.length > 0)).toBe(true);
    // A parent is always handed over in an earlier group than its branches.
    const groupOf = new Map(groups.flatMap((group, index) => group.map((label) => [label, index] as const)));
    for (const label of groups.flat()) {
      const parent = label.slice(0, label.lastIndexOf("."));
      if (parent !== "Aging") expect(groupOf.get(parent)!).toBeLessThan(groupOf.get(label)!);
    }
  });

  test("a stop keeps every group handed over so far, and hands over nothing after it", async () => {
    const { sources } = wiki();
    const controller = new AbortController();
    const seen: string[] = [];
    const result = await runWalk({ start, settings: { steps: 3, maxArticles: 100, perArticle: 5 }, sources, signal: controller.signal,
      onFound: (articles) => { seen.push(...articles.map((article) => article.topic.label)); if (seen.length >= 30) controller.abort(); } });
    expect(result.end).toBe("stopped");
    expect(seen.length).toBeGreaterThanOrEqual(30);
    expect(seen.length).toBeLessThan(100);
    expect(result.articles.map((article) => article.topic.label)).toEqual(seen);
  });

  test("does not read on from an article that is no longer wanted", async () => {
    const { sources, calls, idOf } = wiki();
    const result = await runWalk({ start, settings: { steps: 3, maxArticles: 100, perArticle: 3 }, sources,
      // The person removed Aging.2 from the map as soon as it appeared.
      keep: (id) => id !== idOf("Aging.2") });
    expect(calls.outline).not.toContain("Aging.2");
    const labels = result.articles.map((article) => article.topic.label);
    expect(labels).toContain("Aging.2");
    expect(labels.some((label) => label.startsWith("Aging.2."))).toBe(false);
    expect(labels).toContain("Aging.1.1.1");
    expect(result.end).toBe("done");
  });

  test("uses bigger groups for a big step, so AI is not asked too often", async () => {
    const { sources, calls } = wiki({ fanout: 8 });
    sources.pick = async (request) => { calls.pick.push(request); return new Map(); };
    await runWalk({ start, settings: { steps: 4, maxArticles: 300, perArticle: 5 }, sources });
    expect(calls.pick.every((request) => request.articles.length <= 10)).toBe(true);
    expect(calls.pick.filter((request) => request.step < 4).every((request) => request.articles.length <= 5)).toBe(true);
    expect(calls.pick.some((request) => request.step === 4 && request.articles.length === 10)).toBe(true);
    // The estimate shown before a walk is an upper one: the walk ends as soon as it has its 300.
    expect(calls.pick.length).toBeLessThanOrEqual(estimateWalk({ steps: 4, maxArticles: 300, perArticle: 5 }).picks);
    expect(estimateWalk({ steps: 4, maxArticles: 300, perArticle: 5 }).picks).toBe(1 + 1 + 5 + 13);
    expect(estimateWalk().picks).toBe(7);
  });

  test("stops at the article cap and gives every article of the last step a share of what is left", async () => {
    const { sources } = wiki({ fanout: 8 });
    const result = await runWalk({ start, settings: { steps: 3, maxArticles: 20, perArticle: 5 }, sources });
    expect(result.articles).toHaveLength(20);
    expect(result.end).toBe("limit");
    // Step 1 finds 5, step 2 has 15 left for 5 articles: 3 each, so no branch is left bare.
    const stepTwo = result.articles.filter((article) => article.depth === 2);
    const perParent = new Map<string, number>();
    for (const article of stepTwo) perParent.set(article.parentId, (perParent.get(article.parentId) ?? 0) + 1);
    expect([...perParent.values()]).toEqual([3, 3, 3, 3, 3]);
  });

  test("never adds a topic twice or one already on the map, and keeps the first path to it", async () => {
    const { sources, idOf } = wiki({ fanout: 2, extra: { "Aging.1": ["Aging.2", "Senescence"], "Aging.2": ["Senescence"] }, redirects: { "Ageing": "Aging" } });
    const known = [{ id: "Q777", titles: ["Aging.2.1"] }];
    // Make the known topic resolve to the id the map already holds.
    const resolve = sources.resolve;
    sources.resolve = async (titles, signal) => {
      const found = await resolve(titles, signal);
      if (found.has("Aging.2.1")) found.set("Aging.2.1", topic("Q777", "Aging.2.1"));
      return found;
    };
    const result = await runWalk({ start, known, settings: { steps: 2, maxArticles: 100, perArticle: 4 }, sources });
    const labels = result.articles.map((article) => article.topic.label);
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels).not.toContain("Aging.2.1");
    // "Senescence" is linked from both step-1 articles; it hangs off the first one.
    const senescence = result.articles.find((article) => article.topic.label === "Senescence")!;
    expect(senescence.parentId).toBe(idOf("Aging.1"));
    // The second mention becomes a link between articles, as does the mention of a sibling and of the known topic.
    const pairs = result.links.map((item) => `${item.from}>${item.to}`);
    expect(pairs).toContain(`${idOf("Aging.2")}>${senescence.topic.id}`);
    expect(pairs).toContain(`${idOf("Aging.1")}>${idOf("Aging.2")}`);
    expect(pairs).toContain(`${idOf("Aging.2")}>Q777`);
    // A parent line is not repeated as a link, and no pair is listed twice.
    expect(pairs).not.toContain(`Q1>${idOf("Aging.1")}`);
    expect(new Set(result.links.map((item) => [item.from, item.to].sort().join("|"))).size).toBe(result.links.length);
  });

  test("skips links that lead nowhere and takes the next ones instead", async () => {
    const { sources } = wiki({ fanout: 6, missing: ["Aging.1", "Aging.3"] });
    const result = await runWalk({ start, settings: { steps: 1, maxArticles: 100, perArticle: 3 }, sources });
    expect(result.articles.map((article) => article.topic.label)).toEqual(["Aging.2", "Aging.4", "Aging.5"]);
  });

  test("offers at most a shortlist of each article's links", async () => {
    const { sources, calls } = wiki({ fanout: 60 });
    sources.pick = async (request) => { calls.pick.push(request); return new Map(); };
    await runWalk({ start, settings: { steps: 1 }, sources });
    expect(calls.pick[0].articles[0].candidates).toHaveLength(WALK_SHORTLIST);
  });
});

describe("stopping and failing", () => {
  test("a stop keeps everything found so far", async () => {
    const { sources, calls } = wiki();
    const controller = new AbortController();
    const outline = sources.outline;
    sources.outline = async (title, signal) => {
      // Stop while the second article of step 2 is being read.
      if (calls.outline.length === 2) controller.abort();
      return outline(title, signal);
    };
    const result = await runWalk({ start, settings: { steps: 3, maxArticles: 100, perArticle: 5 }, sources, signal: controller.signal });
    expect(result.end).toBe("stopped");
    expect(result.articles.map((article) => article.topic.label)).toEqual(["Aging.1", "Aging.2", "Aging.3", "Aging.4", "Aging.5"]);
    expect(walkSummary("Aging", result)).toBe("Stopped. The walk from Aging found 5 articles in 1 step, and they are on this map. Nothing was added to your vault.");
  });

  test("one article that cannot be read is skipped; the walk goes on", async () => {
    const { sources } = wiki({ fanout: 3, broken: ["Aging.2"] });
    const result = await runWalk({ start, settings: { steps: 2, maxArticles: 100, perArticle: 3 }, sources });
    expect(result.end).toBe("done");
    expect(result.unread).toBe(1);
    expect(result.articles.filter((article) => article.depth === 2).map((article) => article.topic.label)).toEqual([
      "Aging.1.1", "Aging.1.2", "Aging.1.3", "Aging.3.1", "Aging.3.2", "Aging.3.3",
    ]);
  });

  test("Wikipedia failing over and over ends the walk with what it has", async () => {
    const titles = Array.from({ length: 8 }, (_, index) => `Aging.${index + 1}`);
    const { sources } = wiki({ fanout: 8, broken: titles });
    const result = await runWalk({ start, settings: { steps: 3, maxArticles: 100, perArticle: 8 }, sources });
    expect(result.end).toBe("failed");
    expect(result.error).toContain("503");
    expect(result.articles).toHaveLength(8);
    expect(walkSummary("Aging", result)).toContain("found 8 articles in 1 step, then stopped");
  });

  test("throws only when the starting article cannot be read", async () => {
    const { sources } = wiki({ broken: ["Aging"] });
    await expect(runWalk({ start, sources })).rejects.toThrow("503");
  });

  test("says so when everything is already on the map", async () => {
    const { sources } = wiki({ fanout: 2 });
    const known = [{ id: "Q100", titles: ["Aging.1"] }, { id: "Q101", titles: ["Aging.2"] }];
    const result = await runWalk({ start, known, settings: { steps: 1 }, sources });
    expect(result.articles).toHaveLength(0);
    expect(walkSummary("Aging", result)).toBe("Every link the walk tried from Aging is already on this map.");
  });
});

describe("links chosen by something other than Wikipedia's order", () => {
  test("follows the picks first, ignores titles that were not offered, and tops up from Wikipedia's order", async () => {
    const { sources, calls } = wiki({ fanout: 6 });
    sources.pick = async (request) => {
      calls.pick.push(request);
      return new Map(request.articles.map((article) => [article.id, article.id === "Q1" ? ["Aging.5", "Not a link", "Aging.3"] : []]));
    };
    const result = await runWalk({ start, settings: { steps: 2, maxArticles: 100, perArticle: 3 }, sources });
    expect(result.articles.filter((article) => article.depth === 1).map((article) => article.topic.label)).toEqual(["Aging.5", "Aging.3", "Aging.1"]);
    expect(calls.resolve.flat()).not.toContain("Not a link");
    // Each step is one request for picks, told the path that led to each article.
    expect(calls.pick).toHaveLength(2);
    expect(calls.pick[0]).toMatchObject({ start: "Aging", step: 1, steps: 2, perArticle: 3 });
    expect(calls.pick[1].articles.map((article) => article.path)).toEqual([["Aging"], ["Aging"], ["Aging"]]);
    expect(calls.pick[1].articles[0].candidates[0]).toEqual({ title: "Aging.5.1", kind: "main", section: null });
  });

  test("a failed pick ends the walk and keeps what was found", async () => {
    const { sources } = wiki();
    let asked = 0;
    sources.pick = async () => { asked += 1; if (asked === 2) throw new Error("AI credit ran out."); return new Map(); };
    const result = await runWalk({ start, settings: { steps: 3 }, sources });
    expect(result.end).toBe("failed");
    expect(result.error).toBe("AI credit ran out.");
    expect(result.articles).toHaveLength(5);
  });
});
