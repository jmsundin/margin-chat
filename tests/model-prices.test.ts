import { describe, expect, test } from "bun:test";
import {
  formatCost,
  formatPricePerMillion,
  getModelListPrice,
  normalizeAIExecution,
  summarizeModelUsage,
} from "@margin-chat/workspace-contracts";
import { BACKEND_SERVICE_OPTIONS, getModelPriceLabel } from "../client/src/lib/services";
import { runMeteredProviderOperation, withUsageTally } from "../server/billing/usage.mjs";

describe("model list prices", () => {
  test("every model the picker offers has a price", () => {
    for (const service of BACKEND_SERVICE_OPTIONS) {
      if (service.id === "backend-services") continue;
      for (const model of service.models) expect([service.id, model.id, getModelListPrice(service.id, model.id)]).not.toContain(null);
    }
  });

  test("GPT-6.3 Astra is priced from OpenAI's page", () => {
    expect(getModelListPrice("openai-api", "gpt-6.3-astra")).toMatchObject({ input: 8_000_000, cachedInput: 400_000, output: 40_000_000 });
    expect(getModelPriceLabel("openai-api", "gpt-6.3-astra")).toBe("$8 in · $40 out per 1M");
    expect(getModelPriceLabel("anthropic-api", "claude-haiku-5-5")).toBe("$0.10 in · $0.50 out per 1M");
    expect(getModelPriceLabel("huggingface-api", "MiniMaxAI/MiniMax-M3")).toBe("$0.23–0.30 in · $0.96–1.20 out per 1M");
  });

  test("formats prices and costs briefly", () => {
    expect(formatPricePerMillion(2_500_000)).toBe("$2.50");
    expect(formatPricePerMillion(125_000)).toBe("$0.125");
    expect(formatPricePerMillion(400_000)).toBe("$0.40");
    expect(formatCost(0)).toBe("$0");
    expect(formatCost(42)).toBe("<$0.0001");
    expect(formatCost(4_200)).toBe("$0.0042");
    expect(formatCost(123_456)).toBe("$0.12");
  });
});

describe("answer token costs", () => {
  test("splits input and output cost, with cached input at its own rate", () => {
    const usage = summarizeModelUsage([{ provider: "openai", model: "gpt-6.3-astra",
      usage: { inputTokens: 10_000, cachedInputTokens: 4_000, cacheWriteInputTokens: 0, outputTokens: 1_000, reasoningTokens: 200 } }]);
    // 6,000 × $8 + 4,000 × $0.40 per million = $0.0496; 1,000 × $40 per million = $0.04.
    expect(usage).toMatchObject({ inputTokens: 10_000, cachedInputTokens: 4_000, outputTokens: 1_000, reasoningTokens: 200, calls: 1,
      inputCostMicros: 49_600, outputCostMicros: 40_000 });
  });

  test("long prompts pay the long-context rates and agent calls add up", () => {
    const usage = summarizeModelUsage([
      { provider: "openai", model: "gpt-6.3-astra", usage: { inputTokens: 300_000, outputTokens: 0 } },
      { provider: "anthropic", model: "claude-opus-5-5", usage: { inputTokens: 1_000, outputTokens: 1_000 } },
    ]);
    expect(usage).toMatchObject({ calls: 2, inputCostMicros: 4_800_000 + 4_000, outputCostMicros: 20_000 });
  });

  test("an unpriced model shows tokens only, and host-priced models carry a range", () => {
    expect(summarizeModelUsage([{ provider: "openai", model: "unknown", usage: { inputTokens: 5, outputTokens: 5 } }])).not.toHaveProperty("inputCostMicros");
    expect(summarizeModelUsage([{ provider: "huggingface", model: "MiniMaxAI/MiniMax-M3", usage: { inputTokens: 1_000_000, outputTokens: 0 } }]))
      .toMatchObject({ inputCostMicros: 230_000, inputMaxCostMicros: 300_000 });
    expect(summarizeModelUsage([])).toBeNull();
  });

  test("saved answers keep their usage", () => {
    const execution = normalizeAIExecution({ schemaVersion: 1, model: "gpt-6.3-astra", provider: "openai-api",
      usage: { inputTokens: 10, cachedInputTokens: 0, outputTokens: 5, reasoningTokens: 0, calls: 1, inputCostMicros: 80, outputCostMicros: 200, pricesCheckedAt: "2026-12-12" } });
    expect(execution?.usage).toEqual({ inputTokens: 10, cachedInputTokens: 0, outputTokens: 5, reasoningTokens: 0, calls: 1, inputCostMicros: 80, outputCostMicros: 200, pricesCheckedAt: "2026-12-12" });
    expect(normalizeAIExecution({ schemaVersion: 1, model: "m", provider: "p", usage: { inputTokens: -1 } })?.usage).toBeUndefined();
  });

  test("calls on a personal key are tallied too", async () => {
    const calls: unknown[] = [];
    await withUsageTally(calls, () => runMeteredProviderOperation(null, { provider: "openai", model: "gpt-6.2-sol" }, async (tracker: any) => {
      tracker.recordUsage({ usage: { input_tokens: 100, output_tokens: 20 } });
    }));
    expect(calls).toEqual([{ provider: "openai", model: "gpt-6.2-sol", usage: expect.objectContaining({ inputTokens: 100, outputTokens: 20 }) }]);
  });
});
