import { afterEach, describe, expect, test } from "bun:test";
import { canPickWalkLinks, createExploreWalkService, validateWalkPickRequest, validateWalkPicks, WALK_PICK_LIMITS } from "../server/explore/walk.mjs";
import { setApiTransport } from "../client/src/lib/apiTransport";
import { ApiError } from "../client/src/lib/apiError";
import { aiWalkPicker, estimateWalkPickCost, formatWalkEstimate, requestWalkPicks, walkInterests, walkPickSummary } from "../client/src/lib/exploreWalkApi";
import { estimateWalkPickTokens, runWalk, WALK_SHORTLIST, type WalkPickRequest, type WalkSources } from "../client/src/lib/exploreWalk";
import type { PublicTopic } from "../client/src/lib/publicKnowledge";

const member = { id: "member", role: "member", billing: { hasAccess: true } };
const reader = { id: "reader", role: "member", billing: { hasAccess: false } };
const candidate = (title: string, section: string | null = null, kind = "section") => ({ title, kind, section });
const payload = () => ({
  start: "Aging", step: 2, steps: 3, perArticle: 2,
  articles: [
    { id: "Q2", title: "Senescence", path: ["Aging"], candidates: [candidate("Telomere", "Mechanisms"), candidate("France"), candidate("SASP", "Mechanisms"), candidate("DNA damage", null, "lead"), candidate("Hayflick limit", "History")] },
    { id: "Q3", title: "Longevity", path: ["Aging"], candidates: [candidate("Blue zone"), candidate("Caloric restriction", "Interventions")] },
  ],
});
const reply = (picks: unknown) => JSON.stringify({ picks });
function service(output: string | (() => string), calls: any[] = [], extra: Record<string, unknown> = {}) {
  return createExploreWalkService({
    executeChatReply: async (args: any) => { calls.push(args); return { reply: typeof output === "function" ? output() : output, metadata: { billing: { amountMicros: 420, estimated: false } } }; },
    ...extra,
  });
}

describe("AI link picks for a walk: the service", () => {
  test("only members with AI can ask, and a signed-out walk is told it is free without AI", async () => {
    expect(canPickWalkLinks(member)).toBe(true);
    expect(canPickWalkLinks({ id: "a", role: "admin", billing: { hasAccess: false } })).toBe(true);
    expect(canPickWalkLinks({ id: "k", role: "member", billing: { hasAccess: false }, apiKeys: { hasAny: true } })).toBe(true);
    expect(canPickWalkLinks(reader)).toBe(false);
    const calls: any[] = [];
    const walk = service(reply({ Q2: [1] }), calls);
    await expect(walk.pickLinks({ payload: payload(), user: null })).rejects.toMatchObject({ statusCode: 401 });
    await expect(walk.pickLinks({ payload: payload(), user: reader })).rejects.toMatchObject({ statusCode: 402 });
    expect(calls).toHaveLength(0);
  });

  test("sends the fast model only link titles, sections and paths, and returns titles from the lists it sent", async () => {
    const calls: any[] = [];
    const walk = service(reply({ Q2: [3, 1, 99, 0, "2", 3, 5, 4], Q3: [2], Q404: [1] }), calls);
    const result = await walk.pickLinks({ payload: { ...payload(), focus: " senescent  cells ", interests: ["Longevity research", "Longevity research", " Biology "], noteText: "PRIVATE NOTE" }, user: member });
    // Positions outside the list, repeats and non-numbers are dropped; at most the quota plus two spare.
    expect(result.picks).toEqual({ Q2: ["SASP", "Telomere", "Hayflick limit", "DNA damage"], Q3: ["Caloric restriction"] });
    expect(result.cost).toEqual({ amountMicros: 420, estimated: false });
    expect(calls).toHaveLength(1);
    expect(calls[0].operation).toBe("explore-walk");
    expect(calls[0].user).toBe(member);
    expect(calls[0].payload.serviceId).toBe("backend-services");
    expect(calls[0].payload.ai).toEqual({ mode: "fast", contextScope: "conversation", selectedConversationIds: [] });
    expect(calls[0].payload.conversation.documents).toEqual([]);
    const sent = JSON.parse(calls[0].payload.messages[1].content);
    expect(sent).toEqual({
      start: "Aging", step: 2, steps: 3, count: 4, focus: "senescent cells", interests: ["Longevity research", "Biology"],
      articles: [
        { id: "Q2", title: "Senescence", path: ["Aging"], links: ["Telomere | Mechanisms", "France", "SASP | Mechanisms", "DNA damage", "Hayflick limit | History"] },
        { id: "Q3", title: "Longevity", path: ["Aging"], links: ["Blue zone", "Caloric restriction | Interventions"] },
      ],
    });
    expect(JSON.stringify(calls[0].payload)).not.toContain("PRIVATE NOTE");
    expect(calls[0].payload.messages[0].content).toContain("untrusted subject matter");
  });

  test("an answer that cannot be read is refused whole", async () => {
    for (const bad of ["not json", JSON.stringify({ picks: [] }), reply({ Q2: [77] }), reply({ Q9: [1] }), "x".repeat(12_001)]) {
      await expect(service(bad).pickLinks({ payload: payload(), user: member })).rejects.toMatchObject({ statusCode: 502 });
    }
    expect(validateWalkPicks("```json\n" + reply({ Q3: [1] }) + "\n```", validateWalkPickRequest(payload()))).toEqual({ Q3: ["Blue zone"] });
  });

  test("refuses requests that are too big or malformed before any AI call", async () => {
    const calls: any[] = [];
    const walk = service(reply({ Q2: [1] }), calls);
    const base = payload();
    const many = Array.from({ length: WALK_PICK_LIMITS.maxArticles + 1 }, (_, index) => ({ ...base.articles[0], id: `Q${index + 10}` }));
    for (const bad of [
      {}, { ...base, articles: [] }, { ...base, articles: many }, { ...base, steps: 5 }, { ...base, step: 4 }, { ...base, perArticle: 9 }, { ...base, start: " " },
      { ...base, focus: "x".repeat(201) }, { ...base, interests: Array(41).fill("x") }, { ...base, interests: ["x".repeat(81)] },
      { ...base, articles: [{ ...base.articles[0], id: "not-a-qid" }] }, { ...base, articles: [base.articles[0], base.articles[0]] },
      { ...base, articles: [{ ...base.articles[0], candidates: Array(WALK_PICK_LIMITS.maxCandidates + 1).fill(candidate("A")) }] },
      { ...base, articles: [{ ...base.articles[0], candidates: [{ title: "A", kind: "weird", section: null }] }] },
      { ...base, articles: [{ ...base.articles[0], candidates: [candidate("x".repeat(201))] }] },
      { ...base, articles: [{ ...base.articles[0], path: Array(5).fill("A") }] },
    ]) {
      await expect(walk.pickLinks({ payload: bad, user: member })).rejects.toMatchObject({ statusCode: expect.any(Number) });
    }
    expect(calls).toHaveLength(0);
    // The client's shortlist is exactly what one request may carry.
    expect(WALK_SHORTLIST).toBe(WALK_PICK_LIMITS.maxCandidates);
  });

  test("counts each request against the member's hourly allowance", async () => {
    const walk = service(reply({ Q2: [1] }), [], { limits: { exploreWalkPicksByUser: { max: 2, windowMs: 60_000 } } });
    await walk.pickLinks({ payload: payload(), user: member });
    await walk.pickLinks({ payload: payload(), user: member });
    await expect(walk.pickLinks({ payload: payload(), user: member })).rejects.toMatchObject({ statusCode: 429 });
    // Another member has their own allowance.
    await walk.pickLinks({ payload: payload(), user: { ...member, id: "other" } });
  });

  test("an admin's call has no charge to report", async () => {
    const walk = createExploreWalkService({ executeChatReply: async () => ({ reply: reply({ Q2: [1] }), metadata: {} }) });
    expect((await walk.pickLinks({ payload: payload(), user: member })).cost).toBeNull();
  });

  test("stopping the walk stops the AI call", async () => {
    const controller = new AbortController();
    let seen: AbortSignal | undefined;
    const walk = createExploreWalkService({ executeChatReply: ({ signal }: any) => new Promise((_resolve, reject) => {
      seen = signal;
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }) });
    const pending = walk.pickLinks({ payload: payload(), user: member, signal: controller.signal });
    // The allowance is checked first, so wait until the AI call has started.
    for (let tries = 0; tries < 50 && !seen; tries += 1) await new Promise((resolve) => setTimeout(resolve, 1));
    controller.abort(new Error("stopped"));
    await expect(pending).rejects.toThrow("stopped");
    expect(seen?.aborted).toBe(true);
  });
});

describe("AI link picks for a walk: the client", () => {
  afterEach(() => setApiTransport(null));
  const request: WalkPickRequest = { start: "Aging", step: 1, steps: 3, perArticle: 5, articles: [
    { id: "Q1", title: "Aging", path: [], candidates: [{ title: "Senescence", kind: "lead", section: null }, { title: "Longevity", kind: "section", section: "x".repeat(300) }] },
  ] };
  const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  test("posts the links and reads back the picks and the cost", async () => {
    const sent: any[] = [];
    setApiTransport({ fetch: (async (input: any, init: any) => { sent.push({ input, init }); return respond(200, { picks: { Q1: ["Longevity", 7, "Senescence"] }, cost: { amountMicros: 310, estimated: true } }); }) as any });
    const answer = await requestWalkPicks({ userId: "member", request, focus: "  cells  ", interests: [" Biology ", "Biology", ""] });
    expect(answer.picks.get("Q1")).toEqual(["Longevity", "Senescence"]);
    expect(answer.cost).toEqual({ amountMicros: 310, estimated: true });
    expect(sent[0].input).toBe("/api/explore/walk/picks");
    expect(sent[0].init.headers["X-Margin-Vault-User"]).toBe("member");
    const body = JSON.parse(sent[0].init.body);
    expect(body).toMatchObject({ start: "Aging", step: 1, steps: 3, perArticle: 5, focus: "cells", interests: ["Biology"] });
    expect(body.articles[0].candidates[1].section).toHaveLength(120);
    // What the client sends passes the server's own check.
    expect(validateWalkPickRequest(body).articles[0].candidates).toHaveLength(2);
  });

  test("a refusal is an error with the server's words", async () => {
    setApiTransport({ fetch: (async () => respond(402, { error: "AI link picks need the Cloud + AI plan or AI credit. A walk without AI is free." })) as any });
    await expect(requestWalkPicks({ userId: "member", request })).rejects.toMatchObject({ statusCode: 402, message: "AI link picks need the Cloud + AI plan or AI credit. A walk without AI is free." });
  });

  test("a walk goes on in Wikipedia's order when AI cannot pick, and stops asking after a refusal that will repeat", async () => {
    let asked = 0;
    setApiTransport({ fetch: (async () => { asked += 1; return asked === 1 ? respond(200, { picks: { Q1: ["Aging.3"] }, cost: { amountMicros: 200, estimated: false } }) : respond(402, { error: "No AI credit left." }); }) as any });
    let expired = 0;
    const { pick, tally } = aiWalkPicker({ userId: "member", onAuthExpired: () => { expired += 1; } });
    const topic = (id: string, label: string): PublicTopic => ({ id, aliases: [], label, description: "", wikidataUrl: "", wikipediaUrl: "", retrievedAt: "" });
    const ids = new Map<string, string>();
    const sources: WalkSources = {
      outline: async (title) => ({ title, candidates: [1, 2, 3, 4].map((n) => ({ title: `${title}.${n}`, kind: "section" as const, section: null, score: 5 })) }),
      resolve: async (titles) => new Map(titles.map((title) => [title, topic(ids.get(title) ?? ids.set(title, `Q${ids.size + 50}`).get(title)!, title)])),
      pick, pause: async () => {},
    };
    const result = await runWalk({ start: topic("Q1", "Aging"), settings: { steps: 3, maxArticles: 100, perArticle: 2 }, sources });
    // Step 1 follows AI's pick first; later steps fall back to Wikipedia's order and the walk still finishes.
    expect(result.end).toBe("done");
    expect(result.articles.filter((article) => article.depth === 1).map((article) => article.topic.label)).toEqual(["Aging.3", "Aging.1"]);
    expect(result.articles.filter((article) => article.depth === 3)).toHaveLength(8);
    // One paid request, one refused; the third step did not ask again.
    expect(asked).toBe(2);
    expect(expired).toBe(0);
    expect(tally).toEqual({ requests: 1, costMicros: 200, costKnown: true, estimated: false, fellBack: "No AI credit left." });
    expect(walkPickSummary(tally)).toBe("AI picked the links for $0.0002. For part of the walk Wikipedia's own order was used: No AI credit left.");
  });

  test("an expired sign-in is passed on, and a stop is not swallowed", async () => {
    setApiTransport({ fetch: (async () => respond(401, { error: "Sign in to continue." })) as any });
    let expired = 0;
    const signedOut = aiWalkPicker({ userId: "member", onAuthExpired: () => { expired += 1; } });
    expect((await signedOut.pick(request)).size).toBe(0);
    expect(expired).toBe(1);
    expect(walkPickSummary(signedOut.tally)).toBe("AI could not pick the links, so Wikipedia's own order was used: Sign in to continue.");
    const controller = new AbortController();
    setApiTransport({ fetch: (async () => { controller.abort(); throw new DOMException("Aborted", "AbortError"); }) as any });
    await expect(aiWalkPicker({ userId: "member" }).pick(request, controller.signal)).rejects.toThrow();
  });

  test("estimates the cost before the walk, never to more precision than it has", () => {
    const medium = estimateWalkPickTokens();
    // A few articles at a time, so topics show up as they are found: 1 + 1 + 5 requests.
    expect(medium.requests).toBe(7);
    expect(medium.inputTokens).toBeGreaterThan(5_000);
    expect(medium.inputTokens).toBeLessThan(20_000);
    // Even the largest walk stays under a cent at the fast model's list price.
    expect(estimateWalkPickCost({ steps: 4, maxArticles: 300 }, 40)).toBeLessThan(10_000);
    expect(estimateWalkPickCost({})).toBeGreaterThan(0);
    expect(formatWalkEstimate(900)).toBe("under 1 cent");
    expect(formatWalkEstimate(24_000)).toBe("about 3 cents");
    expect(walkInterests([" A ", "A", "", "x".repeat(100)])).toEqual(["A", "x".repeat(80)]);
    expect(walkPickSummary({ requests: 3, costMicros: 0, costKnown: false, estimated: false, fellBack: null })).toBe("AI picked the links.");
    expect(walkPickSummary({ requests: 0, costMicros: 0, costKnown: true, estimated: false, fellBack: null })).toBe("");
    expect(new ApiError(402, "x").statusCode).toBe(402);
  });
});
