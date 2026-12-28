import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createServer } from "node:http";
import { createApiHandler } from "../server/routes/api.mjs";
import { WALK_PICK_BODY_LIMIT } from "../server/explore/walk.mjs";

const user = { id: "owner", role: "member", billing: { hasAccess: true } };
const picks = { picks: { Q1: ["Senescence"] }, cost: { amountMicros: 300, estimated: false } };
const payload = { start: "Aging", step: 1, steps: 3, perArticle: 5, articles: [{ id: "Q1", title: "Aging", path: [], candidates: [{ title: "Senescence", kind: "lead", section: null }] }] };

describe("Explore API", () => {
  let server: ReturnType<typeof createServer>, origin: string;
  const calls: any[] = [];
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
    } as any));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(server.address() as any).port}`;
  });
  afterAll(async () => { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); });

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
});
