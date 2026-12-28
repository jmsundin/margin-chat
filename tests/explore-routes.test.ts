import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createServer } from "node:http";
import { createApiHandler } from "../server/routes/api.mjs";
import { WALK_PICK_BODY_LIMIT } from "../server/explore/walk.mjs";
import { EXPLORE_WALK_BODY_LIMIT } from "../server/explore/walks.mjs";

const user = { id: "owner", role: "member", billing: { hasAccess: true } };
const picks = { picks: { Q1: ["Senescence"] }, cost: { amountMicros: 300, estimated: false } };
const payload = { start: "Aging", step: 1, steps: 3, perArticle: 5, articles: [{ id: "Q1", title: "Aging", path: [], candidates: [{ title: "Senescence", kind: "lead", section: null }] }] };

describe("Explore API", () => {
  let server: ReturnType<typeof createServer>, origin: string;
  const calls: any[] = [];
  const walkCalls: any[] = [];
  const nearCalls: any[] = [];
  const subtopicCalls: any[] = [];
  const near = { near: [{ id: "topic:Q1", similarity: 0.61, note: { id: "n1", title: "Sleep and memory", kind: "document", sourceKind: "conversation" } }], indexed: true };
  const walkId = "11111111-1111-4111-8111-111111111111", missingId = "22222222-2222-4222-8222-222222222222";
  const headers = { "Content-Type": "application/json", "X-Test-Signed-In": "1", "X-Margin-Vault-User": "owner" };
  beforeAll(async () => {
    server = createServer(createApiHandler({
      runtimeConfig: { host: "127.0.0.1", port: 0 },
      authService: { getAuthContext: async (request: any) => ({ user: request.headers["x-test-signed-in"] ? user : null }) },
      exploreWalkService: { pickLinks: async (args: any) => {
        calls.push(args);
        if (args.payload.fail) throw Object.assign(new Error("No AI credit left."), { statusCode: 402 });
        return picks;
      } },
      exploreSubtopicService: { outline: async (args: any) => { subtopicCalls.push(args); return { branches: [{ label: "Senescence", description: "", children: [] }] }; } },
      exploreNearNotesService: { near: async (args: any) => { nearCalls.push(args); return near; } },
      exploreWalksService: Object.fromEntries(["list", "read", "create", "update", "remove"].map((name) => [name, async (args: any) => {
        walkCalls.push({ name, ...args });
        if (args.id === missingId) throw Object.assign(new Error("That walk is no longer in your walks."), { statusCode: 404 });
        return { done: name };
      }])),
    } as any));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(server.address() as any).port}`;
  });
  afterAll(async () => { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); });

  test("sub-topics go to the account's own service, and signed-out or cross-site requests never reach it", async () => {
    const send = (extra: Record<string, string> = {}) => fetch(`${origin}/api/explore/subtopics`, { method: "POST", headers: { ...headers, ...extra }, body: JSON.stringify({ topic: { label: "Aging" } }) });
    expect((await send({ "X-Test-Signed-In": "" })).status).toBe(401);
    expect((await send({ "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
    expect(subtopicCalls).toHaveLength(0);
    const response = await send();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ branches: [{ label: "Senescence", description: "", children: [] }] });
    expect(subtopicCalls[0].user).toBe(user);
    expect(subtopicCalls[0].payload).toEqual({ topic: { label: "Aging" } });
  });

  test("link picks refuse signed-out, stale-account and cross-site requests before any AI call", async () => {
    const before = calls.length;
    for (const [overrides, status] of [
      [{ "X-Test-Signed-In": "" }, 401], [{ "X-Margin-Vault-User": "other" }, 409],
      [{ "Sec-Fetch-Site": "cross-site" }, 403], [{ "Content-Type": "text/plain" }, 403],
    ] as const) {
      const response = await fetch(`${origin}/api/explore/walk/picks`, { method: "POST", headers: { ...headers, ...overrides }, body: JSON.stringify(payload) });
      expect(response.status).toBe(status);
    }
    expect(calls).toHaveLength(before);
  });

  test("link picks bound the request and answer privately with the signed-in account", async () => {
    const tooBig = await fetch(`${origin}/api/explore/walk/picks`, { method: "POST", headers, body: JSON.stringify({ start: "x".repeat(WALK_PICK_BODY_LIMIT) }) });
    expect(tooBig.status).toBe(413);
    const response = await fetch(`${origin}/api/explore/walk/picks`, { method: "POST", headers, body: JSON.stringify({ ...payload, user: { id: "attacker" } }) });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("private, no-store");
    expect(await response.json()).toEqual(picks);
    expect(calls.at(-1).user).toBe(user);
    expect(calls.at(-1).signal).toBeInstanceOf(AbortSignal);
    const refused = await fetch(`${origin}/api/explore/walk/picks`, { method: "POST", headers, body: JSON.stringify({ ...payload, fail: true }) });
    expect(refused.status).toBe(402);
    expect((await refused.json()).error).toBe("No AI credit left.");
    expect((await fetch(`${origin}/api/explore/walk/picks`, { headers })).status).toBe(404);
  });

  test("topics near your notes are asked only by the signed-in account, from Margin Chat itself", async () => {
    const topics = { topics: [{ id: "topic:Q1", label: "Glymphatic system", description: "Waste clearance pathway" }] };
    for (const [overrides, status] of [
      [{ "X-Test-Signed-In": "" }, 401], [{ "X-Margin-Vault-User": "other" }, 409],
      [{ "Sec-Fetch-Site": "cross-site" }, 403], [{ "Content-Type": "text/plain" }, 403],
    ] as const) {
      const response = await fetch(`${origin}/api/explore/near-notes`, { method: "POST", headers: { ...headers, ...overrides }, body: JSON.stringify(topics) });
      expect(response.status).toBe(status);
    }
    expect(nearCalls).toHaveLength(0);
    expect((await fetch(`${origin}/api/explore/near-notes`, { headers })).status).toBe(404);
    const tooBig = await fetch(`${origin}/api/explore/near-notes`, { method: "POST", headers, body: JSON.stringify({ topics: "x".repeat(64 * 1024) }) });
    expect(tooBig.status).toBe(413);
    const response = await fetch(`${origin}/api/explore/near-notes`, { method: "POST", headers, body: JSON.stringify(topics) });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("private, no-store");
    expect(await response.json()).toEqual(near);
    expect(nearCalls.at(-1).user).toBe(user);
    expect(nearCalls.at(-1).payload).toEqual(topics);
    expect(nearCalls.at(-1).signal).toBeInstanceOf(AbortSignal);
  });

  test("saved walks need a signed-in account, and changes come only from Margin Chat itself", async () => {
    const before = walkCalls.length;
    const body = JSON.stringify({ title: "Aging", walk: {} });
    for (const [path, method, overrides, status] of [
      ["/api/explore/walks", "GET", { "X-Test-Signed-In": "" }, 401], ["/api/explore/walks", "POST", { "X-Test-Signed-In": "" }, 401],
      [`/api/explore/walks/${walkId}`, "GET", { "X-Margin-Vault-User": "other" }, 409], [`/api/explore/walks/${walkId}`, "DELETE", { "X-Margin-Vault-User": "other" }, 409],
      ["/api/explore/walks", "POST", { "Sec-Fetch-Site": "cross-site" }, 403], [`/api/explore/walks/${walkId}`, "PUT", { "Sec-Fetch-Site": "cross-site" }, 403],
      [`/api/explore/walks/${walkId}`, "DELETE", { "Sec-Fetch-Site": "cross-site" }, 403],
      ["/api/explore/walks", "POST", { "Content-Type": "text/plain" }, 403], [`/api/explore/walks/${walkId}`, "PUT", { "Content-Type": "text/plain" }, 403],
      ["/api/explore/walks/not-an-id", "GET", {}, 404],
    ] as const) {
      const response = await fetch(`${origin}${path}`, { method, headers: { ...headers, ...overrides }, ...(method === "GET" || method === "DELETE" ? {} : { body }) });
      expect(`${method} ${path} ${response.status}`).toBe(`${method} ${path} ${status}`);
    }
    expect(walkCalls).toHaveLength(before);
  });

  test("saved walks list, save, open, save over and delete for the signed-in account", async () => {
    const send = async (path: string, method: string, body?: unknown) => {
      const response = await fetch(`${origin}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      // An answer that carries a walk is never cached; an error carries none.
      if (response.ok) expect(response.headers.get("cache-control")).toContain("private, no-store");
      return { status: response.status, body: await response.json() };
    };
    expect(await send("/api/explore/walks", "GET")).toEqual({ status: 200, body: { done: "list" } });
    expect(await send("/api/explore/walks", "POST", { title: "Aging", user: { id: "attacker" } })).toEqual({ status: 200, body: { done: "create" } });
    expect(walkCalls.at(-1)).toMatchObject({ name: "create", user, body: { title: "Aging" } });
    expect(await send(`/api/explore/walks/${walkId}`, "GET")).toEqual({ status: 200, body: { done: "read" } });
    expect(walkCalls.at(-1)).toMatchObject({ name: "read", user, id: walkId });
    expect(await send(`/api/explore/walks/${walkId}`, "PUT", { title: "Aging" })).toEqual({ status: 200, body: { done: "update" } });
    expect(walkCalls.at(-1)).toMatchObject({ name: "update", id: walkId, body: { title: "Aging" } });
    expect(await send(`/api/explore/walks/${walkId}`, "DELETE")).toEqual({ status: 200, body: { done: "remove" } });
    expect((await send(`/api/explore/walks/${missingId}`, "GET")).status).toBe(404);
    const tooBig = await fetch(`${origin}/api/explore/walks`, { method: "POST", headers, body: JSON.stringify({ title: "x".repeat(EXPLORE_WALK_BODY_LIMIT) }) });
    expect(tooBig.status).toBe(413);
  });
});
