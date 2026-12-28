// Published list prices for every model the app offers, in micro-dollars per million tokens
// ($1 = 1,000,000 micros), so the model picker can show them and each answer can show
// what its input and output cost. Checked against each provider's own pricing page on
// MODEL_PRICES_CHECKED_AT:
//   OpenAI      https://developers.openai.com/api/docs/pricing
//   Anthropic   https://platform.claude.com/docs/en/about-claude/pricing
//   Google      https://aistudio.google.com/docs/pricing
//   xAI         https://docs.grok.com/docs/models
//   Meta        https://dev.meta.ai/docs/models (Muse Wonder $4 / $0.20 cached / $20)
//   Hugging Face https://router.huggingface.co/v1/models (each host sets its own price)
// Cache writes are the short (5- or 30-minute) cache write. Hugging Face models are served
// by whichever host the router picks, so they carry the lowest and highest host rates.
export const MODEL_PRICES_CHECKED_AT = "2026-12-28";

const $ = (dollars) => Math.round(dollars * 1_000_000);
/** input, cached input, cache write (or null), output, in dollars per million tokens. */
const p = (input, cachedInput, cacheWrite, output, extra = {}) => ({
  input: $(input), cachedInput: $(cachedInput), ...(cacheWrite === null ? {} : { cacheWrite: $(cacheWrite) }), output: $(output), ...extra,
});
/** Higher prices once a request's prompt passes `aboveInputTokens`. */
const longer = (aboveInputTokens, input, cachedInput, cacheWrite, output) => ({ longContext: { aboveInputTokens, ...p(input, cachedInput, cacheWrite, output) } });
const hosts = (low, high) => ({ ...low, varies: { high } });

const PRICES = {
  // OpenAI: requests over 272K input tokens pay the long-context rates.
  "openai:gpt-6.3-astra": p(8, 0.4, 10, 40, longer(272_000, 16, 0.8, 20, 60)),
  "openai:gpt-6.2-sol": p(2, 0.1, 2.5, 10, longer(272_000, 4, 0.2, 5, 15)),
  "openai:gpt-6.1-terra": p(1, 0.05, 1.25, 5, longer(272_000, 2, 0.1, 2.5, 7.5)),
  "openai:gpt-6-luna": p(0.1, 0.01, 0.125, 0.5, longer(272_000, 0.2, 0.02, 0.25, 0.75)),
  "openai:gpt-6-astra": p(10, 1, 12.5, 50, longer(272_000, 20, 2, 25, 75)),
  "openai:gpt-6.1-sol": p(2, 0.1, 2.5, 10, longer(272_000, 4, 0.2, 5, 15)),
  "openai:gpt-6-sol": p(2, 0.2, 2.5, 10, longer(272_000, 4, 0.4, 5, 15)),
  "openai:gpt-5.6": p(5, 0.5, 6.25, 30, longer(272_000, 10, 1, 12.5, 45)),
  "openai:gpt-5.6-terra": p(2, 0.2, 2.5, 12, longer(272_000, 4, 0.4, 5, 18)),
  "openai:gpt-5.6-luna": p(0.2, 0.02, 0.25, 1.2, longer(272_000, 0.4, 0.04, 0.5, 1.8)),
  "openai:text-embedding-3-small": p(0.02, 0.02, null, 0),
  // Anthropic: the full context window is one price, except Haiku 5.5 over 100K tokens.
  "anthropic:claude-opus-5-6": p(4, 0.2, 5, 20, { webSearch: $(0.01) }),
  "anthropic:claude-sonnet-5-6": p(2, 0.1, 2.5, 10, { webSearch: $(0.01) }),
  "anthropic:claude-opus-5-5": p(4, 0.2, 5, 20, { webSearch: $(0.01) }),
  "anthropic:claude-sonnet-5-5": p(2, 0.1, 2.5, 10, { webSearch: $(0.01) }),
  "anthropic:claude-haiku-5-5": p(0.1, 0.01, 0.125, 0.5, { webSearch: $(0.01), ...longer(100_000, 0.5, 0.05, 0.625, 2.5) }),
  "anthropic:claude-fable-5-2": p(8, 0.2, 10, 40, { webSearch: $(0.01) }),
  "anthropic:claude-fable-5-1": p(10, 0.25, 12.5, 50, { webSearch: $(0.01) }),
  // Google: output includes thinking. Gemini 3.8 Flash doubles on 2027-01-01 ($1.50 / $0.15 / $7.50).
  // Gemini 4 cache writes start costing 1.25x input on 2027-01-12.
  "gemini:gemini-4-carbon": p(4, 0.2, null, 20),
  "gemini:gemini-4-neon": p(3, 0.15, null, 15),
  "gemini:gemini-helium": p(1.5, 0.075, null, 7.5),
  "gemini:gemini-3.8-flash": p(0.75, 0.075, null, 3.75),
  "gemini:gemini-3.1-pro-preview": p(2, 0.2, null, 12, longer(200_000, 4, 0.4, null, 18)),
  "gemini:gemini-3.5-flash-lite": p(0.3, 0.03, null, 2.5),
  "gemini:gemini-3.1-flash-lite": p(0.25, 0.025, null, 1.5),
  // xAI: prompts of 200K tokens or more pay double.
  "xai:grok-4.7": p(2, 0.5, null, 6, { webSearch: $(0.005), ...longer(199_999, 4, 1, null, 12) }),
  "xai:grok-4.6": p(2, 0.5, null, 6, { webSearch: $(0.005), ...longer(199_999, 4, 1, null, 12) }),
  "xai:grok-4.5": p(2, 0.3, null, 6, { webSearch: $(0.005), ...longer(199_999, 4, 0.6, null, 12) }),
  "xai:grok-4.3": p(1.25, 0.2, null, 2.5, { webSearch: $(0.005), ...longer(199_999, 2.5, 0.4, null, 5) }),
  // Meta: no cache-write fee and no long-context premium.
  "meta:muse-wonder-1.0": p(4, 0.2, 4, 20, { webSearch: $(0.0025) }),
  // Hugging Face: the lowest and highest rate any host charges (from the router's model list).
  "huggingface:deepseek-ai/DeepSeek-V4.1-Flash-1214": hosts(p(0.02, 0.0006, null, 0.1), p(0.9, 0.085, null, 3.65)),
  "huggingface:deepseek-ai/DeepSeek-V4.1-Flash-1017": hosts(p(0.04, 0.00015, null, 0.23), p(0.39, 0.0111, null, 1.56)),
  "huggingface:deepseek-ai/DeepSeek-V4.1-Flash": hosts(p(0.05, 0.002, null, 0.2), p(0.3, 0.03, null, 1.2)),
  "huggingface:deepseek-ai/DeepSeek-V4-Pro-0813": hosts(p(0.9, 0.043, null, 2.6), p(1.32, 0.132, null, 3.96)),
  "huggingface:Qwen/Qwen4-35B-A3B": hosts(p(0.02, 0.0015, null, 0.15), p(0.06, 0.02, null, 0.36)),
  "huggingface:Qwen/Qwen3.8-27B": hosts(p(0.04, 0.018, null, 1.25), p(0.99, 0.99, null, 3.2)),
  "huggingface:zai-org/GLM-5.4": hosts(p(0.9, 0.18, null, 2.4), p(1.4, 0.5, null, 6.5)),
  "huggingface:zai-org/GLM-5.3": hosts(p(0.0774, 0.03, null, 1.5), p(1.68, 0.312, null, 5.28)),
  "huggingface:zai-org/GLM-5.3-Flash": hosts(p(0.042, 0.012, null, 0.184), p(0.225, 0.05, null, 0.75)),
  "huggingface:moonshotai/Kimi-K3.1-Pro": hosts(p(0.3, 0.05, null, 4.01), p(4, 0.25, null, 20)),
  "huggingface:moonshotai/Kimi-K3": hosts(p(0.345, 0.118, null, 7.5), p(3, 0.3, null, 16.58)),
  "huggingface:Qwen/Qwen3.8-2.4T-A95B": p(2, 0.25, null, 6),
  "huggingface:MiniMaxAI/MiniMax-M3.1-Flash": hosts(p(0.09, 0.0075, null, 0.39), p(0.15, 0.015, null, 0.6)),
  "huggingface:MiniMaxAI/MiniMax-M3": hosts(p(0.23, 0.05, null, 0.96), p(0.3, 0.06, null, 1.2)),
  "huggingface:openai/gpt-oss-120b": hosts(p(0.03, 0.012, null, 0.15), p(0.35, 0.35, null, 0.95)),
  "huggingface:Qwen/Qwen3-Coder-480B-A35B-Instruct": p(0.3, 0.1, null, 1),
};

const SERVICE_PROVIDERS = {
  "openai-api": "openai", "openai-agent": "openai", "anthropic-api": "anthropic", "gemini-api": "gemini",
  "huggingface-api": "huggingface", "xai-api": "xai", "meta-api": "meta",
};

/** The provider name prices are keyed by, from a provider name or a picker service ID. */
export function priceProvider(providerOrService) {
  return SERVICE_PROVIDERS[providerOrService] ?? providerOrService;
}

/** A model's list price, or null when the app has none on record. */
export function getModelListPrice(providerOrService, model) {
  return PRICES[`${priceProvider(providerOrService)}:${model}`] ?? null;
}

const isCount = (value) => Number.isSafeInteger(value) && value >= 0;

/** Input and output cost in micro-dollars of one model call, at the rates its prompt length pays. */
function callCost(price, usage) {
  const tier = price.longContext && usage.inputTokens > price.longContext.aboveInputTokens ? price.longContext : price;
  const cached = usage.cachedInputTokens ?? 0;
  const written = usage.cacheWriteInputTokens ?? 0;
  const plain = Math.max(0, usage.inputTokens - cached - written);
  const input = (plain * tier.input + cached * tier.cachedInput + written * (tier.cacheWrite ?? tier.input)) / 1_000_000;
  return { input, output: (usage.outputTokens * tier.output) / 1_000_000 };
}

/**
 * Tokens and list-price cost of the model calls behind one answer. Each call is
 * `{ provider, model, usage }` with the usage a provider reported. Costs are left out
 * when any call's model has no price on record; `inputMaxMicros`/`outputMaxMicros`
 * appear when the price depends on which host served it.
 */
export function summarizeModelUsage(calls) {
  const totals = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, reasoningTokens: 0, calls: 0 };
  let low = { input: 0, output: 0 };
  let high = { input: 0, output: 0 };
  let priced = true;
  let varies = false;
  for (const call of calls) {
    const usage = call?.usage;
    if (!usage || !isCount(usage.inputTokens) || !isCount(usage.outputTokens)) continue;
    totals.calls += 1;
    totals.inputTokens += usage.inputTokens;
    totals.cachedInputTokens += isCount(usage.cachedInputTokens) ? usage.cachedInputTokens : 0;
    totals.outputTokens += usage.outputTokens;
    totals.reasoningTokens += isCount(usage.reasoningTokens) ? usage.reasoningTokens : 0;
    const price = getModelListPrice(call.provider, call.model);
    if (!price) { priced = false; continue; }
    const cost = callCost(price, usage);
    low = { input: low.input + cost.input, output: low.output + cost.output };
    if (price.varies) {
      varies = true;
      const dear = callCost(price.varies.high, usage);
      high = { input: high.input + dear.input, output: high.output + dear.output };
    } else high = { input: high.input + cost.input, output: high.output + cost.output };
  }
  if (!totals.calls) return null;
  const micros = (value) => Math.max(0, Math.round(value));
  return {
    ...totals,
    ...(priced ? {
      inputCostMicros: micros(low.input), outputCostMicros: micros(low.output),
      ...(varies ? { inputMaxCostMicros: micros(high.input), outputMaxCostMicros: micros(high.output) } : {}),
      pricesCheckedAt: MODEL_PRICES_CHECKED_AT,
    } : {}),
  };
}

const trim = (text) => text.includes(".") ? text.replace(/0+$/u, "").replace(/\.$/u, "") : text;

/** A per-million-token price for the picker: "$8", "$2.50", "$0.40", "$0.125". */
export function formatPricePerMillion(micros) {
  const dollars = micros / 1_000_000;
  if (Number.isInteger(dollars)) return `$${dollars}`;
  // Whole cents keep two decimals; smaller prices keep the digits they need.
  const text = trim(dollars.toFixed(dollars >= 1 ? 2 : 4));
  return `$${/\.\d$/u.test(text) ? `${text}0` : text}`;
}

/** What an answer cost: "$0.12", "$0.0042", "<$0.0001". */
export function formatCost(micros) {
  if (!micros) return "$0";
  const dollars = micros / 1_000_000;
  if (dollars >= 0.1) return `$${dollars.toFixed(2)}`;
  if (dollars < 0.0001) return "<$0.0001";
  return `$${trim(dollars.toFixed(4))}`;
}
