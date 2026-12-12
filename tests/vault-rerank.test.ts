import { afterEach, describe, expect, test } from "bun:test";
import { createChatService } from "../server/chat/index.mjs";
import { rerankVaultPassages, VAULT_RERANK_CANDIDATES, VAULT_RERANK_MODEL } from "../server/chat/vaultRerank.mjs";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

const passage = (n: number) => ({ id: `doc-${n}`, sourceKind: "conversation", kind: "document", title: `Doc ${n}`, heading: null,
  text: `Passage ${n} text.`, matched: "both" });
const found = (count: number) => Array.from({ length: count }, (_, index) => passage(index + 1));

describe("Luna reranker for vault passages", () => {
  test("puts the passages Luna picks first and keeps the rest in search order", async () => {
    let body: any = null;
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      return Response.json({ output_text: JSON.stringify({ useful: ["P3", "P1", "P3", "P9"] }) });
    }) as typeof fetch;
    const result = await rerankVaultPassages({ messages: [{ role: "user", content: "Rapamycin?" }, { role: "assistant", content: "It is…" }, { role: "user", content: "and its side effects?" }],
      passages: found(4), apiKey: "k", usageMeter: null });
    expect(result?.order.map((item: any) => item.id)).toEqual(["doc-3", "doc-1", "doc-2", "doc-4"]);
    expect(result?.picked).toBe(2);
    expect(body.model).toBe(VAULT_RERANK_MODEL);
    const input = JSON.parse(body.input);
    // Earlier turns go along, so a follow-up keeps its subject.
    expect(input.messages).toHaveLength(3);
    expect(input.passages[0]).toEqual({ id: "P1", title: "Doc 1", text: "Passage 1 text." });
    expect(body.text.format.schema.properties.useful.items.enum).toEqual(["P1", "P2", "P3", "P4"]);
  });

  test("does nothing without a key or with one passage", async () => {
    expect(await rerankVaultPassages({ messages: [], passages: found(4), apiKey: null, usageMeter: null })).toBeNull();
    expect(await rerankVaultPassages({ messages: [], passages: found(1), apiKey: "k", usageMeter: null })).toBeNull();
  });

  function service(search: (args: any) => any, env: Record<string, string> = { GEMINI_API_KEY: "gemini-key", OPENAI_API_KEY: "openai-key" }) {
    return createChatService({
      database: {},
      documentService: { retrieveContext: async () => ({ chunks: [], instruction: null }) },
      passageService: { available: true, search },
      env,
      runtimeConfig: { defaultBackendProvider: "gemini-api", geminiModel: "gemini-3.1-pro-preview", huggingFaceModel: "openai/gpt-oss-120b", openaiModel: "gpt-5.6", xaiModel: "grok-4.5" },
    });
  }
  const payload = (mode = "balanced") => ({
    ai: { mode, contextScope: "workspace", selectedConversationIds: [] },
    conversation: { ancestorContext: [], branchAnchor: null, documents: [], id: "conversation-1", parentId: null, title: "Questions" },
    messages: [{ content: "What did I write about sleep?", role: "user" }],
    workspaceContext: [],
    modelId: "gemini-3.1-pro-preview",
    serviceId: "gemini-api",
  });
  function stub(rerank: () => Response) {
    const calls = { rerank: 0, system: "" };
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      if (String(url).includes("api.openai.com")) { calls.rerank += 1; return rerank(); }
      calls.system = JSON.parse(String(init.body)).system_instruction.parts[0].text;
      return Response.json({ candidates: [{ content: { parts: [{ text: "Answer [Vault 1]." }] } }] });
    }) as typeof fetch;
    return calls;
  }

  test("Ask AI searches more matches, sends Luna's best and says so in the details", async () => {
    const searches: any[] = [];
    const calls = stub(() => Response.json({ output_text: JSON.stringify({ useful: ["P9", "P2"] }) }));
    const reply = await service(async (args: any) => { searches.push(args); return { meaning: true, results: found(12) }; }).requestReply(payload(), { userId: "u1" });
    // Plus one for the open conversation, which is never a match.
    expect(searches[0].limit).toBe(VAULT_RERANK_CANDIDATES + 1);
    expect(calls.rerank).toBe(1);
    expect(calls.system).toContain("[Vault 1: Doc 9]");
    expect(calls.system).toContain("[Vault 2: Doc 2]");
    expect(calls.system).toContain("[Vault 3: Doc 1]");
    expect(calls.system).not.toContain("[Vault 7");
    expect(reply.metadata.execution.retrieval).toMatchObject({ status: "used", reranked: true });
    expect(reply.metadata.execution.retrieval.passages.map((item: any) => item.id).slice(0, 2)).toEqual(["doc-9", "doc-2"]);
  });

  test("a failed rerank keeps the search's order and still answers", async () => {
    const calls = stub(() => Response.json({ error: { message: "busy" } }, { status: 500 }));
    const reply = await service(async () => ({ meaning: true, results: found(12) })).requestReply(payload(), { userId: "u1" });
    expect(calls.rerank).toBe(1);
    expect(calls.system).toContain("[Vault 1: Doc 1]");
    expect(reply.metadata.execution.retrieval.reranked).toBeUndefined();
  });

  test("Fast mode, words-only search, or too few matches skip the reranker", async () => {
    const calls = stub(() => Response.json({ output_text: JSON.stringify({ useful: ["P2"] }) }));
    const fast: any[] = [];
    await service(async (args: any) => { fast.push(args); return { meaning: true, results: found(12) }; }).requestReply(payload("fast"), { userId: "u1" });
    expect(fast[0].limit).toBe(4 + 1);
    // Search by meaning was off, so vault text isn't sent to OpenAI to rerank either.
    await service(async () => ({ meaning: false, results: found(12) })).requestReply(payload(), { userId: "u1" });
    await service(async () => ({ meaning: true, results: found(5) })).requestReply(payload(), { userId: "u1" });
    expect(calls.rerank).toBe(0);
  });
});
