import { formatPricePerMillion, getModelListPrice, MODEL_PRICES_CHECKED_AT } from "@margin-chat/workspace-contracts/modelPrices";
import type { BackendServiceId } from "../types";

export interface BackendServiceModel {
  badgeLabel?: string;
  description: string;
  featured?: boolean;
  id: string;
  label: string;
}

export interface BackendServiceOption {
  id: BackendServiceId;
  label: string;
  description: string;
  iconLabel: string;
  keywords: string[];
  modeLabel: string;
  models: BackendServiceModel[];
  provider: string;
}

export interface RecentBackendServiceSelection {
  modelId: string;
  serviceId: BackendServiceId;
}

export const DEFAULT_BACKEND_SERVICE_ID: BackendServiceId = "backend-services";
export const MAX_RECENT_BACKEND_SERVICE_SELECTIONS = 5;

const OPENAI_MODELS: BackendServiceModel[] = [
  {
    badgeLabel: "FLAGSHIP",
    description:
      "OpenAI's newest and most capable model for demanding reasoning, coding, and professional work.",
    featured: true,
    id: "gpt-6.3-astra",
    label: "GPT-6.3 Astra",
  },
  {
    badgeLabel: "BALANCED",
    description: "Near-Astra performance for complex reasoning and coding at a lower cost.",
    featured: true,
    id: "gpt-6.2-sol",
    label: "GPT-6.2 Sol",
  },
  {
    badgeLabel: "VISUAL",
    description: "Fast, efficient GPT-6 model for visual reasoning and computer use at a low cost.",
    id: "gpt-6.1-terra",
    label: "GPT-6.1 Terra",
  },
  {
    badgeLabel: "FAST",
    description: "Efficient GPT-6 model for focused tasks and high-volume workloads.",
    id: "gpt-6-luna",
    label: "GPT-6 Luna",
  },
];

export const BACKEND_SERVICE_OPTIONS: BackendServiceOption[] = [
  {
    id: "backend-services",
    label: "Automatic",
    description: "Choose a model for the task, your context, and your speed preference. Each answer explains the selection.",
    iconLabel: "MC",
    keywords: ["automatic", "smart routing", "default", "orchestration", "backend"],
    modeLabel: "Auto",
    models: [
      {
        description:
          "Match the task to an available model, with saved selection and context details for every answer.",
        id: "smart-routing",
        label: "Auto",
      },
    ],
    provider: "Margin Chat",
  },
  {
    id: "openai-api",
    label: "OpenAI",
    description: "Route the conversation directly through OpenAI's latest GPT models.",
    iconLabel: "OA",
    keywords: ["openai", "gpt", "responses", "reasoning", "chatgpt"],
    modeLabel: "Direct",
    models: OPENAI_MODELS,
    provider: "OpenAI",
  },
  {
    id: "openai-agent",
    label: "OpenAI Agent",
    description:
      "Use OpenAI with Margin Chat's workspace tools so the model can inspect your saved threads and branches before answering.",
    iconLabel: "AG",
    keywords: [
      "openai",
      "agent",
      "tools",
      "workspace memory",
      "threads",
      "branches",
    ],
    modeLabel: "Agent",
    models: OPENAI_MODELS.map((model) => ({
      ...model,
      featured: false,
    })),
    provider: "OpenAI Agent",
  },
  {
    id: "anthropic-api",
    label: "Anthropic Claude",
    description: "Route the conversation through Anthropic's latest Claude models.",
    iconLabel: "AC",
    keywords: ["anthropic", "claude", "opus", "sonnet", "haiku", "fable", "reasoning", "writing"],
    modeLabel: "Direct",
    models: [
      {
        badgeLabel: "FLAGSHIP",
        description: "Anthropic's current Opus for complex reasoning, coding, and long knowledge work.",
        featured: true,
        id: "claude-opus-5-6",
        label: "Claude Opus 5.6",
      },
      {
        badgeLabel: "BALANCED",
        description: "Fast, capable Claude for everyday writing, coding, and analysis at a lower cost than Opus.",
        featured: true,
        id: "claude-sonnet-5-6",
        label: "Claude Sonnet 5.6",
      },
      {
        badgeLabel: "FAST",
        description: "Fast, low-cost Claude for quick answers and high-volume work.",
        id: "claude-haiku-5-5",
        label: "Claude Haiku 5.5",
      },
      {
        badgeLabel: "MOST CAPABLE",
        description: "Anthropic's most capable model for the hardest reasoning and longest tasks. Highest cost; answers can take longer.",
        id: "claude-fable-5-2",
        label: "Claude Fable 5.2",
      },
    ],
    provider: "Anthropic",
  },
  {
    id: "gemini-api",
    label: "Google Gemini",
    description: "Route the conversation through Google's strongest Gemini API models.",
    iconLabel: "G",
    keywords: ["gemini", "google", "generative language", "multimodal", "flash"],
    modeLabel: "Direct",
    models: [
      {
        badgeLabel: "BALANCED",
        description: "Google's fast, efficient current-generation model for everyday chat, coding, and high-volume work.",
        featured: true,
        id: "gemini-helium",
        label: "Gemini Helium",
      },
      {
        badgeLabel: "FLAGSHIP",
        description: "Google's Gemini 4 model with frontier intelligence and faster task completion.",
        featured: true,
        id: "gemini-4-neon",
        label: "Gemini 4 Neon",
      },
      {
        badgeLabel: "MOST CAPABLE",
        description: "Google's strongest reasoning model for complex coding, science, and hard problems. Highest Gemini cost.",
        featured: true,
        id: "gemini-4-carbon",
        label: "Gemini 4 Carbon",
      },
      {
        badgeLabel: "FAST",
        description: "Stable, economical Gemini model for quick responses and high-volume work.",
        id: "gemini-3.5-flash-lite",
        label: "Gemini 3.5 Flash-Lite",
      },
    ],
    provider: "Google",
  },
  {
    id: "huggingface-api",
    label: "Hugging Face",
    description: "Open-source and custom-license open-weight models served through Hugging Face. License details appear on each choice.",
    iconLabel: "HF",
    keywords: [
      "hugging face",
      "huggingface",
      "hf",
      "inference",
      "open models",
      "open source",
      "open weight",
      "deepseek",
      "qwen",
      "glm",
      "minimax",
      "kimi",
      "moonshot",
    ],
    modeLabel: "Direct",
    models: [
      {
        badgeLabel: "MIT",
        description: "Efficient general chat and reasoning from DeepSeek's latest Flash release (December 2026). MIT-licensed weights.",
        featured: true,
        id: "deepseek-ai/DeepSeek-V4.1-Flash-1214",
        label: "DeepSeek V4.1 Flash",
      },
      {
        badgeLabel: "MIT",
        description: "DeepSeek's flagship reasoning and coding release. MIT-licensed weights.",
        featured: true,
        id: "deepseek-ai/DeepSeek-V4-Pro-0813",
        label: "DeepSeek V4 Pro",
      },
      {
        badgeLabel: "APACHE 2.0",
        description: "Compact, fast Qwen 4 model for responsive everyday tasks. Apache 2.0-licensed weights.",
        id: "Qwen/Qwen4-35B-A3B",
        label: "Qwen4 35B",
      },
      {
        badgeLabel: "OPEN-WEIGHT",
        description: "Z.ai's newest flagship coding and agentic model (December 2026). Custom GLM license; review terms before commercial use.",
        featured: true,
        id: "zai-org/GLM-5.4",
        label: "GLM 5.4",
      },
      {
        badgeLabel: "MIT",
        description: "Fast, economical GLM model for quick everyday tasks. MIT-licensed weights.",
        id: "zai-org/GLM-5.3-Flash",
        label: "GLM 5.3 Flash",
      },
      {
        badgeLabel: "OPEN-WEIGHT",
        description:
          "Moonshot AI's flagship for long-context reasoning, coding, and knowledge work. Custom Kimi K3.1 Pro license.",
        featured: true,
        id: "moonshotai/Kimi-K3.1-Pro",
        label: "Kimi K3.1 Pro",
      },
      {
        badgeLabel: "OPEN-WEIGHT",
        description: "Large Qwen flagship for research, reasoning, and professional text work. Custom Qwen3.8-Max license.",
        id: "Qwen/Qwen3.8-2.4T-A95B",
        label: "Qwen3.8 2.4T",
      },
      {
        badgeLabel: "OPEN-WEIGHT",
        description: "Fast, economical long-context model for general work. Custom MiniMax Community license.",
        id: "MiniMaxAI/MiniMax-M3.1-Flash",
        label: "MiniMax M3.1 Flash",
      },
    ],
    provider: "Hugging Face",
  },
  {
    id: "xai-api",
    label: "xAI Grok",
    description: "Route the conversation through xAI's Grok Responses API.",
    iconLabel: "XI",
    keywords: ["xai", "x.ai", "grok", "responses", "reasoning", "fast"],
    modeLabel: "Direct",
    models: [
      {
        badgeLabel: "FLAGSHIP",
        description: "xAI's flagship model for code, agentic tool use, configurable reasoning, and general chat.",
        featured: true,
        id: "grok-4.7",
        label: "Grok 4.7",
      },
      {
        badgeLabel: "BALANCED",
        description: "Current stable Grok model with configurable reasoning and a large context window.",
        featured: true,
        id: "grok-4.3",
        label: "Grok 4.3",
      },
    ],
    provider: "xAI",
  },
  {
    id: "meta-api",
    label: "Meta Muse",
    description: "Route the conversation through Meta's Model API. Muse Wonder is Agent mode's default model.",
    iconLabel: "MU",
    keywords: ["meta", "muse", "wonder", "agent", "agentic", "tools", "reasoning"],
    modeLabel: "Direct",
    models: [
      {
        badgeLabel: "PREVIEW",
        description: "Meta's agent-focused frontier model for long, multi-step work with tools. Preview release; behavior may change.",
        featured: true,
        id: "muse-wonder-1.0",
        label: "Muse Wonder",
      },
    ],
    provider: "Meta",
  },
];

// Keep saved chats and recent selections intact without promoting older models
// in the fresh model catalog. Provider availability may still change over time.
const LEGACY_OPENAI_MODELS: BackendServiceModel[] = [
  { id: "gpt-6-astra", label: "GPT-6 Astra", description: "Previous Astra release, retained for saved chats." },
  { id: "gpt-6.1-sol", label: "GPT-6.1 Sol", description: "Previous Sol release, retained for saved chats." },
  { id: "gpt-6-sol", label: "GPT-6 Sol", description: "Previous Sol release, retained for saved chats." },
  { id: "gpt-5.6", label: "GPT-5.6 Sol", description: "Previous Sol release, retained for saved chats." },
  { id: "gpt-5.6-terra", label: "GPT-5.6 Terra", description: "Previous balanced model, retained for saved chats." },
  { id: "gpt-5.6-luna", label: "GPT-5.6 Luna", description: "Previous Luna release, retained for saved chats." },
];
const LEGACY_MODELS: Partial<Record<BackendServiceId, BackendServiceModel[]>> = {
  "openai-api": LEGACY_OPENAI_MODELS,
  "openai-agent": LEGACY_OPENAI_MODELS,
  "gemini-api": [
    { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", description: "Previous-generation Flash, retained for saved chats." },
    { id: "gemini-3.1-pro-preview", label: "Gemini 3.1 Pro Preview", description: "Previous Pro preview, retained for saved chats." },
    { id: "gemini-3.5-flash", label: "Gemini 3.5 Flash", description: "Previous Flash release, retained for saved chats." },
    { id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite", description: "Previous Flash-Lite release, retained for saved chats." },
  ],
  "anthropic-api": [
    { id: "claude-opus-5-5", label: "Claude Opus 5.5", description: "Previous Opus release, retained for saved chats." },
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", description: "Previous Sonnet release, retained for saved chats." },
    { id: "claude-fable-5-1", label: "Claude Fable 5.1", description: "Previous Fable release, retained for saved chats." },
  ],
  "huggingface-api": [
    { id: "deepseek-ai/DeepSeek-V4.1-Flash-1017", label: "DeepSeek V4.1 Flash (October)", description: "Earlier DeepSeek V4.1 Flash snapshot, retained for saved chats." },
    { id: "deepseek-ai/DeepSeek-V4.1-Flash", label: "DeepSeek V4.1 Flash (September)", description: "Earlier DeepSeek V4.1 Flash snapshot, retained for saved chats." },
    { id: "zai-org/GLM-5.3", label: "GLM 5.3", description: "Previous GLM flagship, retained for saved chats." },
    { id: "Qwen/Qwen3.8-27B", label: "Qwen3.8 27B", description: "Previous compact Qwen selection, retained for saved chats." },
    { id: "moonshotai/Kimi-K3", label: "Kimi K3", description: "Previous Kimi release, retained for saved chats." },
    { id: "MiniMaxAI/MiniMax-M3", label: "MiniMax M3", description: "Previous MiniMax selection, retained for saved chats." },
    { id: "openai/gpt-oss-120b", label: "gpt-oss-120b", description: "Previous open-weight selection, retained for saved chats." },
    { id: "deepseek-ai/DeepSeek-R1", label: "DeepSeek R1", description: "Previous reasoning selection, retained for saved chats." },
    { id: "Qwen/Qwen3-Coder-480B-A35B-Instruct", label: "Qwen3 Coder 480B", description: "Previous coding selection, retained for saved chats." },
  ],
  "xai-api": [
    { id: "grok-4.6", label: "Grok 4.6", description: "Previous flagship, retained for saved chats." },
    { id: "grok-4.5", label: "Grok 4.5", description: "Previous Grok flagship, retained for saved chats." },
  ],
};

const FALLBACK_MODEL_LABEL = "Auto";

const BACKEND_SERVICE_OPTIONS_BY_ID = new Map(
  BACKEND_SERVICE_OPTIONS.map((service) => [service.id, service]),
);

/** Services whose models can call tools, so Agent mode can run on them. Auto
 * picks a model per reply; if it picks one without tools, the reply says so. */
const AGENT_SERVICE_IDS = new Set<BackendServiceId>(["backend-services", "openai-api", "openai-agent", "anthropic-api", "xai-api", "meta-api"]);

export function supportsAgentMode(serviceId: BackendServiceId) {
  return AGENT_SERVICE_IDS.has(serviceId);
}

/** The old "OpenAI Agent" choice: still runs for saved chats, no longer offered. */
export const RETIRED_SERVICE_IDS: ReadonlySet<BackendServiceId> = new Set(["openai-agent"]);

export function isBackendServiceId(
  value: unknown,
): value is BackendServiceId {
  return BACKEND_SERVICE_OPTIONS.some((service) => service.id === value);
}

export function getBackendServiceLabel(serviceId: BackendServiceId): string {
  return (
    getBackendServiceOption(serviceId)?.label ??
    "Automatic"
  );
}

export function getBackendServiceOption(
  serviceId: BackendServiceId,
): BackendServiceOption | undefined {
  return BACKEND_SERVICE_OPTIONS_BY_ID.get(serviceId);
}

export function getBackendServiceModel(
  serviceId: BackendServiceId,
  modelId: string,
): BackendServiceModel | undefined {
  return getBackendServiceOption(serviceId)?.models.find((model) => model.id === modelId)
    ?? LEGACY_MODELS[serviceId]?.find((model) => model.id === modelId);
}

export function isBackendServiceModelId(
  serviceId: BackendServiceId,
  modelId: string,
): boolean {
  return Boolean(getBackendServiceModel(serviceId, modelId));
}

export function getDefaultModelIdForService(
  serviceId: BackendServiceId,
): string {
  return (
    getBackendServiceOption(serviceId)?.models[0]?.id ??
    BACKEND_SERVICE_OPTIONS[0]?.models[0]?.id ??
    "smart-routing"
  );
}

export function resolveBackendServiceModelId(
  serviceId: BackendServiceId,
  modelId: unknown,
): string {
  return typeof modelId === "string" && isBackendServiceModelId(serviceId, modelId)
    ? modelId
    : getDefaultModelIdForService(serviceId);
}

export function sanitizeRecentBackendServiceSelections(
  input: unknown,
): RecentBackendServiceSelection[] {
  if (!Array.isArray(input)) {
    return [];
  }

  const recentSelections: RecentBackendServiceSelection[] = [];
  const seen = new Set<string>();

  for (const selection of input) {
    if (!selection || typeof selection !== "object" || Array.isArray(selection)) {
      continue;
    }

    const { modelId, serviceId } = selection as {
      modelId?: unknown;
      serviceId?: unknown;
    };

    if (
      !isBackendServiceId(serviceId) ||
      typeof modelId !== "string" ||
      !isBackendServiceModelId(serviceId, modelId)
    ) {
      continue;
    }

    const selectionKey = `${serviceId}:${modelId}`;

    if (seen.has(selectionKey)) {
      continue;
    }

    seen.add(selectionKey);
    recentSelections.push({
      modelId,
      serviceId,
    });

    if (recentSelections.length >= MAX_RECENT_BACKEND_SERVICE_SELECTIONS) {
      break;
    }
  }

  return recentSelections;
}

export function upsertRecentBackendServiceSelection(
  selections: RecentBackendServiceSelection[],
  selection: RecentBackendServiceSelection,
): RecentBackendServiceSelection[] {
  const normalizedSelection = {
    modelId: resolveBackendServiceModelId(selection.serviceId, selection.modelId),
    serviceId: selection.serviceId,
  };

  return [
    normalizedSelection,
    ...selections.filter(
      (currentSelection) =>
        !(
          currentSelection.serviceId === normalizedSelection.serviceId &&
          currentSelection.modelId === normalizedSelection.modelId
        ),
    ),
  ].slice(0, MAX_RECENT_BACKEND_SERVICE_SELECTIONS);
}

export function getBackendServiceModelLabel(
  serviceId: BackendServiceId,
  modelId: string,
): string {
  return (
    getBackendServiceModel(serviceId, modelId)?.label ??
    getBackendServiceModel(
      serviceId,
      getDefaultModelIdForService(serviceId),
    )?.label ??
    FALLBACK_MODEL_LABEL
  );
}

export function getBackendServiceSelectionLabel(
  serviceId: BackendServiceId,
  modelId: string,
): string {
  const service = getBackendServiceOption(serviceId);
  const modelLabel = getBackendServiceModelLabel(serviceId, modelId);

  if (!service || service.id === "backend-services") {
    return modelLabel;
  }

  return `${service.label} / ${modelLabel}`;
}

const priceRange = (low: number, high: number) => low === high ? formatPricePerMillion(low) : `${formatPricePerMillion(low)}–${formatPricePerMillion(high).slice(1)}`;

/** A model's list price for the picker, "$8 in · $40 out per 1M", or null when none is on record. */
export function getModelPriceLabel(serviceId: BackendServiceId, modelId: string): string | null {
  const price = getModelListPrice(serviceId, modelId);
  if (!price) return null;
  const high = price.varies?.high ?? price;
  return `${priceRange(price.input, high.input)} in · ${priceRange(price.output, high.output)} out per 1M`;
}

/** The longer explanation behind a price label, for its tooltip. */
export function getModelPriceNote(serviceId: BackendServiceId, modelId: string): string | null {
  const price = getModelListPrice(serviceId, modelId);
  if (!price) return null;
  const notes = [`Cached input ${formatPricePerMillion(price.cachedInput)} per 1M tokens.`];
  if (price.longContext) notes.push(`Prompts over ${Math.round(price.longContext.aboveInputTokens / 1000)}K tokens cost ${formatPricePerMillion(price.longContext.input)} in · ${formatPricePerMillion(price.longContext.output)} out.`);
  if (price.varies) notes.push("The price depends on which host Hugging Face sends the request to.");
  notes.push(`Provider list prices, checked ${MODEL_PRICES_CHECKED_AT}.`);
  return notes.join(" ");
}
