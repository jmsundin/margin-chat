import { getRuntimeDefaultModelForService, isBackendModelIdForService, getDefaultModelIdForService } from "../lib/backendModels.mjs";

// Application preferences, not measured rankings. Keep exact IDs in the existing
// supported catalog; provider documentation is evidence of capabilities, not
// evidence of comparative quality on this application's tasks.
export const MODEL_PROFILE_VERSION = "heuristic-2026-10-09.1";
export const PROFILE_EVIDENCE = Object.freeze({
  kind: "heuristic",
  reviewedAt: "2026-10-09",
  sources: [
    "https://developers.openai.com/api/docs/guides/model-selection",
    "https://platform.claude.com/docs/en/about-claude/models/overview",
    "https://ai.google.dev/gemini-api/docs/models",
    "https://docs.x.ai/developers/models",
    "https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1017",
    "https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro-0813",
    "https://huggingface.co/zai-org/GLM-5.3",
    "https://huggingface.co/zai-org/GLM-5.3-Flash",
    "https://huggingface.co/Qwen/Qwen4-35B-A3B",
    "https://huggingface.co/docs/inference-providers/index",
  ],
  limitation: "Task preferences are configurable heuristics; no application benchmark scores are available.",
});

const FAST_MODELS = {
  "openai-api": "gpt-6-luna",
  "anthropic-api": "claude-haiku-5-5",
  "gemini-api": "gemini-3.5-flash-lite",
  "huggingface-api": "Qwen/Qwen4-35B-A3B",
  "xai-api": "grok-4.3",
};

export function selectProfileModel(serviceId, { mode, task }, runtimeConfig) {
  let model = getRuntimeDefaultModelForService(runtimeConfig, serviceId);
  if (mode === "fast") model = FAST_MODELS[serviceId] ?? model;
  if (serviceId === "huggingface-api" && mode !== "fast") {
    if (task === "coding") model = "zai-org/GLM-5.3";
    if (task === "reasoning") model = "deepseek-ai/DeepSeek-V4-Pro-0813";
  }
  if (serviceId === "gemini-api" && mode !== "fast" && (task === "reasoning" || mode === "thorough")) {
    model = "gemini-3.1-pro-preview";
  }
  if (mode === "balanced" && task === "summary") {
    if (serviceId === "gemini-api") model = "gemini-3.8-flash";
    if (serviceId === "openai-api") model = "gpt-6.2-sol";
    if (serviceId === "anthropic-api") model = "claude-sonnet-5-5";
  }
  return isBackendModelIdForService(serviceId, model) ? model : getDefaultModelIdForService(serviceId);
}

// Explicit routing preferences rather than fabricated quality scores. The
// configured default breaks ties and controls ordinary conversational requests.
// Muse Wonder is last: Auto uses it for Agent mode, not for plain replies.
export const TASK_PROVIDER_PREFERENCES = Object.freeze({
  coding: ["openai-api", "anthropic-api", "huggingface-api", "gemini-api", "xai-api", "meta-api"],
  reasoning: ["openai-api", "anthropic-api", "huggingface-api", "gemini-api", "xai-api", "meta-api"],
  research: ["gemini-api", "openai-api", "anthropic-api", "xai-api", "huggingface-api", "meta-api"],
  summary: ["gemini-api", "openai-api", "anthropic-api", "huggingface-api", "xai-api", "meta-api"],
  writing: ["openai-api", "anthropic-api", "gemini-api", "xai-api", "huggingface-api", "meta-api"],
});
