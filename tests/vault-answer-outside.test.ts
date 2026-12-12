import { afterEach, describe, expect, test } from "bun:test";
import { createChatService, markCitedPassages as serverMarkCited, vaultSearchQuery } from "../server/chat/index.mjs";
import { findWikipediaArticles, wikipediaQuery } from "../server/chat/wikipediaContext.mjs";
import { normalizeAIExecution, normalizeAISettings } from "@margin-chat/workspace-contracts";
import { citationLabels, markCitedPassages, vaultAnswerMarkdown, vaultAnswerSettings, vaultAnswerWebSources } from "../client/src/lib/vaultAnswer";
import { citationsAsMarks } from "../client/src/components/VaultAnswerPanel";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

/** Wikipedia's API answering a search for `hits` and their openings. */
function wikipediaStub(hits: string[], seen: URL[] = []) {
  return (async (input: string | URL) => {
    const url = new URL(String(input));
    seen.push(url);
    if (url.searchParams.get("list") === "search") {
      return Response.json({ query: { search: url.searchParams.get("srsearch")?.includes("nothing") ? [] : hits.map((title) => ({ title })) } });
    }
    const titles = (url.searchParams.get("titles") ?? "").split("|");
    return Response.json({ query: { pages: titles.map((title) => title === "Mercury"
      ? { title, extract: "Mercury may refer to many things, including a planet and an element.", pageprops: { disambiguation: "" } }
      : { title, extract: `${title} is a well-studied subject. `.repeat(6) }) } });
  }) as unknown as typeof fetch;
}

describe("Wikipedia beside the vault", () => {
  test("searches Wikipedia with the question's key words only", () => {
    expect(wikipediaQuery("How does rapamycin extend lifespan in mice?")).toBe("rapamycin extend lifespan mice");
    expect(wikipediaQuery("What is the?")).toBe("");
  });

  test("returns article openings, skipping disambiguation pages and retrying with fewer words", async () => {
    const seen: URL[] = [];
    const articles = await findWikipediaArticles({ question: "Rapamycin mTOR", fetchImpl: wikipediaStub(["Sirolimus", "Mercury", "MTOR"], seen) });
    expect(articles.map((article) => article.title)).toEqual(["Sirolimus", "MTOR"]);
    expect(articles[0].url).toBe("https://en.wikipedia.org/wiki/Sirolimus");
    expect(seen[0].searchParams.get("srsearch")).toBe("Rapamycin mTOR");
    const retried: URL[] = [];
    await findWikipediaArticles({ question: "nothing matches these particular words together", fetchImpl: wikipediaStub(["Sirolimus"], retried) });
    const searches = retried.filter((url) => url.searchParams.get("list") === "search").map((url) => url.searchParams.get("srsearch"));
    expect(searches).toEqual(["nothing matches particular words together", "nothing particular together"]);
  });
});

describe("follow-up questions", () => {
  test("a short follow-up is searched with the question before it", () => {
    const messages = [
      { role: "user", content: "What did I write about rapamycin dosing?" },
      { role: "assistant", content: "You wrote…" },
      { role: "user", content: "and its side effects?" },
    ];
    expect(vaultSearchQuery(messages)).toBe("What did I write about rapamycin dosing?\nand its side effects?");
    expect(vaultSearchQuery([messages[0]])).toBe("What did I write about rapamycin dosing?");
    const long = { role: "user", content: "What do my notes say about the sleep study I read last spring?" };
    expect(vaultSearchQuery([...messages, long])).toBe(long.content);
  });
});

describe("citations from two kinds of source", () => {
  const retrieval: any = {
    status: "used", meaning: true,
    passages: [{ label: "Vault 1", id: "d1", kind: "document", title: "Rapamycin notes", matched: "both", openId: "d1" },
      { label: "Vault 2", id: "d2", kind: "document", title: "Sleep", matched: "keyword", openId: "d2" }],
    web: [{ label: "Wiki 1", source: "wikipedia", title: "Sirolimus", url: "https://en.wikipedia.org/wiki/Sirolimus" },
      { label: "Wiki 2", source: "wikipedia", title: "MTOR", url: "https://en.wikipedia.org/wiki/MTOR" }],
  };
  const answer = "## From your vault\n\nYou dose weekly [Vault 1].\n\n## From Wikipedia\n\nIt is also called sirolimus [Wiki 1].\n\nBoth agree [Vault 1, Wiki 1].";

  test("reads mixed citations", () => {
    expect(citationLabels("Vault 1, 3, Wiki 2")).toEqual(["Vault 1", "Vault 3", "Wiki 2"]);
    expect(citationsAsMarks("x [Vault 2] y [Wiki 1] z [Vault 1, Wiki 2]")).toBe("x [2] y [W1] z [1,W2]");
  });

  test("marks what was cited, on the server and in the app", () => {
    for (const marked of [serverMarkCited(retrieval, answer), markCitedPassages(retrieval, answer)]) {
      expect(marked.passages.map((passage: any) => Boolean(passage.cited))).toEqual([true, false]);
      expect(marked.web.map((article: any) => Boolean(article.cited))).toEqual([true, false]);
    }
    expect(vaultAnswerWebSources(markCitedPassages(retrieval, answer)).map((article) => article.title)).toEqual(["Sirolimus", "MTOR"]);
  });

  test("a saved answer links vault documents and Wikipedia articles", () => {
    const markdown = vaultAnswerMarkdown(answer, retrieval);
    expect(markdown).toContain("You dose weekly ([[Rapamycin notes]]).");
    expect(markdown).toContain("called sirolimus ([Sirolimus](https://en.wikipedia.org/wiki/Sirolimus)).");
    expect(markdown).toContain("Both agree ([[Rapamycin notes]], [Sirolimus](https://en.wikipedia.org/wiki/Sirolimus)).");
    expect(markdown.split("## Sources")[1]).toBe("\n\n- [[Rapamycin notes]]\n- [Sirolimus](https://en.wikipedia.org/wiki/Sirolimus) · Wikipedia");
  });

  test("receipts keep Wikipedia articles but only English Wikipedia addresses", () => {
    const execution = normalizeAIExecution({ schemaVersion: 1, model: "m", provider: "p", retrieval: { ...retrieval, searchedFor: "a b",
      web: [...retrieval.web, { label: "Wiki 3", title: "Bad", url: "https://example.com/wiki/Bad" }] } });
    expect(execution?.retrieval?.web?.map((article: any) => article.title)).toEqual(["Sirolimus", "MTOR"]);
    expect(execution?.retrieval?.searchedFor).toBe("a b");
    expect(normalizeAISettings({ outsideSources: true }).outsideSources).toBe(true);
    expect(vaultAnswerSettings(undefined).outsideSources).toBe(true);
  });
});

describe("answers from search look beyond the vault", () => {
  function service(search: (args: any) => any, findWikipedia: (args: any) => Promise<any[]>) {
    return createChatService({
      database: {},
      documentService: { retrieveContext: async () => ({ chunks: [], instruction: null }) },
      passageService: { available: true, search },
      env: { GEMINI_API_KEY: "gemini-key" },
      runtimeConfig: { defaultBackendProvider: "gemini-api", geminiModel: "gemini-3.1-pro-preview", huggingFaceModel: "openai/gpt-oss-120b", openaiModel: "gpt-5.6", xaiModel: "grok-4.5" },
      findWikipedia,
    });
  }
  const payload = (outsideSources: boolean, messages = [{ content: "How does rapamycin work?", role: "user" }]) => ({
    ai: { mode: "fast", contextScope: "workspace", selectedConversationIds: [], ...(outsideSources ? { outsideSources: true } : {}) },
    conversation: { ancestorContext: [], branchAnchor: null, documents: [], id: "conversation-1", parentId: null, title: "Questions" },
    messages, workspaceContext: [], modelId: "gemini-3.1-pro-preview", serviceId: "gemini-api",
  });
  function captureSystem() {
    const calls = { system: "" };
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      calls.system = JSON.parse(String(init.body)).system_instruction.parts[0].text;
      return Response.json({ candidates: [{ content: { parts: [{ text: "## From Wikipedia\n\nAn mTOR inhibitor [Wiki 1]." }] } }] });
    }) as typeof fetch;
    return calls;
  }
  const article = { title: "Sirolimus", url: "https://en.wikipedia.org/wiki/Sirolimus", text: "Sirolimus, also known as rapamycin, is a macrolide compound." };

  test("Wikipedia articles go in beside vault passages, with the order of preference", async () => {
    const calls = captureSystem();
    const asked: string[] = [];
    const reply = await service(async () => ({ meaning: true, results: [{ id: "d1", sourceKind: "conversation", kind: "document", title: "Rapamycin notes", text: "Weekly dose.", matched: "both" }] }),
      async ({ question }) => { asked.push(question); return [article]; }).requestReply(payload(true), { userId: "u1" });
    expect(asked).toEqual(["How does rapamycin work?"]);
    expect(calls.system).toContain("[Vault 1: Rapamycin notes]");
    expect(calls.system).toContain("[Wiki 1: Sirolimus]");
    expect(calls.system).toContain("From general knowledge");
    expect(reply.metadata.execution.retrieval.web).toEqual([{ label: "Wiki 1", source: "wikipedia", title: "Sirolimus", url: article.url, excerpt: article.text, cited: true }]);
  });

  test("an empty vault still gets Wikipedia; a Wikipedia failure still answers", async () => {
    const calls = captureSystem();
    const reply = await service(async () => ({ meaning: true, results: [] }), async () => [article]).requestReply(payload(true), { userId: "u1" });
    expect(calls.system).toContain("[Wiki 1: Sirolimus]");
    expect(reply.metadata.execution.retrieval.status).toBe("none-found");
    await service(async () => ({ meaning: true, results: [] }), async () => { throw new Error("offline"); }).requestReply(payload(true), { userId: "u1" });
    expect(calls.system).toContain("Wikipedia couldn't be reached");
  });

  test("ordinary Ask AI never asks Wikipedia, and a follow-up searches the vault with its subject", async () => {
    captureSystem();
    let wikipediaCalls = 0;
    const searches: any[] = [];
    await service(async (args) => { searches.push(args); return { meaning: true, results: [] }; }, async () => { wikipediaCalls++; return []; })
      .requestReply(payload(false, [{ content: "Rapamycin dosing", role: "user" }, { content: "…", role: "assistant" }, { content: "side effects?", role: "user" }]), { userId: "u1" });
    expect(wikipediaCalls).toBe(0);
    expect(searches[0].query).toBe("Rapamycin dosing\nside effects?");
  });
});
