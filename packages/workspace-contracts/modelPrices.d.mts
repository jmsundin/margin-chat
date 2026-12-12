/** Rates in micro-dollars per million tokens. */
export interface ModelPriceRates {
  input: number;
  cachedInput: number;
  cacheWrite?: number;
  output: number;
}
export interface ModelListPrice extends ModelPriceRates {
  webSearch?: number;
  /** Rates once a request's prompt passes `aboveInputTokens`. */
  longContext?: ModelPriceRates & { aboveInputTokens: number };
  /** Set when the price depends on which host serves the model; the base rates are the cheapest host's. */
  varies?: { high: ModelPriceRates };
}
export interface ModelUsageCall {
  provider: string;
  model: string;
  usage: { inputTokens: number; outputTokens: number; cachedInputTokens?: number; cacheWriteInputTokens?: number; reasoningTokens?: number } | null | undefined;
}
export interface ModelUsageSummary {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  calls: number;
  inputCostMicros?: number;
  outputCostMicros?: number;
  inputMaxCostMicros?: number;
  outputMaxCostMicros?: number;
  pricesCheckedAt?: string;
}
export const MODEL_PRICES_CHECKED_AT: string;
export function priceProvider(providerOrService: string): string;
export function getModelListPrice(providerOrService: string, model: string): ModelListPrice | null;
export function summarizeModelUsage(calls: readonly ModelUsageCall[]): ModelUsageSummary | null;
export function formatPricePerMillion(micros: number): string;
export function formatCost(micros: number): string;
