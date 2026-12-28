const DEFAULT_MODEL_IDS = {
  "anthropic-api": "claude-opus-5-6",
  "backend-services": "smart-routing",
  "gemini-api": "gemini-helium",
  "huggingface-api": "deepseek-ai/DeepSeek-V4.1-Flash-1214",
  "meta-api": "muse-wonder-1.0",
  "openai-api": "gpt-6.3-astra",
  "openai-agent": "gpt-6.3-astra",
  "xai-api": "grok-4.7",
};

// Include earlier picker IDs so persisted chats remain valid. The client offers
// only the reviewed catalog for new selections; this is a compatibility superset.
const MODEL_IDS_BY_SERVICE = {
  "anthropic-api": new Set([
    "claude-opus-5-6",
    "claude-sonnet-5-6",
    "claude-opus-5-5",
    "claude-sonnet-5-5",
    "claude-haiku-5-5",
    "claude-fable-5-2",
    "claude-fable-5-1",
  ]),
  "backend-services": new Set(["smart-routing"]),
  "gemini-api": new Set([
    "gemini-helium",
    "gemini-4-neon",
    "gemini-4-carbon",
    "gemini-3.8-flash",
    "gemini-3.5-flash-lite",
    "gemini-3.1-pro-preview",
    "gemini-3.5-flash",
    "gemini-3.1-flash-lite",
  ]),
  "huggingface-api": new Set([
    "deepseek-ai/DeepSeek-V4.1-Flash-1214",
    "deepseek-ai/DeepSeek-V4.1-Flash-1017",
    "Qwen/Qwen4-35B-A3B",
    "moonshotai/Kimi-K3.1-Pro",
    "MiniMaxAI/MiniMax-M3.1-Flash",
    "deepseek-ai/DeepSeek-V4.1-Flash",
    "deepseek-ai/DeepSeek-V4-Pro-0813",
    "Qwen/Qwen3.8-27B",
    "zai-org/GLM-5.4",
    "zai-org/GLM-5.3",
    "zai-org/GLM-5.3-Flash",
    "Qwen/Qwen3.8-2.4T-A95B",
    "MiniMaxAI/MiniMax-M3",
    "moonshotai/Kimi-K3",
    "openai/gpt-oss-120b",
    "deepseek-ai/DeepSeek-R1",
    "Qwen/Qwen3-Coder-480B-A35B-Instruct",
  ]),
  "meta-api": new Set(["muse-wonder-1.0"]),
  "openai-api": new Set([
    "gpt-6.3-astra",
    "gpt-6.2-sol",
    "gpt-6.1-terra",
    "gpt-6-astra",
    "gpt-6.1-sol",
    "gpt-6-sol",
    "gpt-6-luna",
    "gpt-5.6",
    "gpt-5.6-terra",
    "gpt-5.6-luna",
  ]),
  "openai-agent": new Set([
    "gpt-6.3-astra",
    "gpt-6.2-sol",
    "gpt-6.1-terra",
    "gpt-6-astra",
    "gpt-6.1-sol",
    "gpt-6-sol",
    "gpt-6-luna",
    "gpt-5.6",
    "gpt-5.6-terra",
    "gpt-5.6-luna",
  ]),
  "xai-api": new Set([
    "grok-4.7",
    "grok-4.6",
    "grok-4.5",
    "grok-4.3",
  ]),
};

export function getDefaultModelIdForService(serviceId) {
  return DEFAULT_MODEL_IDS[serviceId] ?? DEFAULT_MODEL_IDS["backend-services"];
}

export function isBackendModelIdForService(serviceId, modelId) {
  return Boolean(
    typeof modelId === "string" &&
      MODEL_IDS_BY_SERVICE[serviceId]?.has(modelId),
  );
}

export function normalizeBackendModelId(serviceId, modelId) {
  return isBackendModelIdForService(serviceId, modelId)
    ? modelId
    : getDefaultModelIdForService(serviceId);
}

export function getRuntimeDefaultModelForService(runtimeConfig, serviceId) {
  if (serviceId === "openai-api" || serviceId === "openai-agent") {
    return runtimeConfig.openaiModel || getDefaultModelIdForService(serviceId);
  }

  if (serviceId === "anthropic-api") {
    return runtimeConfig.anthropicModel || getDefaultModelIdForService(serviceId);
  }

  if (serviceId === "gemini-api") {
    return runtimeConfig.geminiModel || getDefaultModelIdForService(serviceId);
  }

  if (serviceId === "huggingface-api") {
    return (
      runtimeConfig.huggingFaceModel || getDefaultModelIdForService(serviceId)
    );
  }

  if (serviceId === "xai-api") {
    return runtimeConfig.xaiModel || getDefaultModelIdForService(serviceId);
  }

  if (serviceId === "meta-api") {
    return runtimeConfig.metaModel || getDefaultModelIdForService(serviceId);
  }

  return getDefaultModelIdForService(serviceId);
}
