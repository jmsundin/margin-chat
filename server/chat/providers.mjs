import Anthropic from "@anthropic-ai/sdk";
import { HttpError } from "../lib/errors.mjs";
import { extractConversationMessages } from "./systemPrompt.mjs";
import { parseProviderErrorResponse, parseServerSentEvents, parseStreamJson } from "./streaming.mjs";
import { normalizeProviderUsage, runMeteredProviderOperation } from "../billing/usage.mjs";

const outputLimit = (body) => body.max_output_tokens ?? body.max_tokens ?? body.generationConfig?.maxOutputTokens;
function assertKey(apiKey, provider) {
  if (!apiKey) throw new HttpError(503, `${provider} API is not configured. Add a provider API key first.`);
}

/** Statuses that mean the provider is busy or briefly down, not that the request was wrong. */
const BUSY_STATUSES = new Set([503, 504, 529]);
/** Whether an error is a provider saying it's busy: worth trying again in a moment. */
export const isProviderBusy = (error) => Boolean(error?.providerBusy);

export async function requestProviderJson({ apiKey, body, provider, url, signal, usageMeter, kind = "generation", fallbackError = `${provider} request failed.`, headers = {} }) {
  return runMeteredProviderOperation(usageMeter, {
    provider, model: body.model, body, kind, signal,
    maxOutputTokens: kind === "embedding" ? 0 : outputLimit(body),
  }, async (tracker) => {
    signal?.throwIfAborted();
    tracker.markDispatched();
    const response = await fetch(url, {
      body: JSON.stringify(body), method: "POST", signal,
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", ...headers },
    });
    if (!response.ok) tracker.markRejected();
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw providerHttpError(response.status, extractApiErrorMessage(payload) ?? withStatus(fallbackError, response.status), provider);
    tracker.recordUsage(payload);
    return payload;
  });
}

/** Responses API endpoints, by provider. Meta's Model API speaks the same format. */
export const RESPONSES_URLS = Object.freeze({
  openai: "https://api.openai.com/v1/responses",
  xai: "https://api.x.ai/v1/responses",
  meta: "https://api.meta.ai/v1/responses",
});
const RESPONSES_PROVIDERS = new Map(Object.entries(RESPONSES_URLS).map(([provider, url]) => [new URL(url).hostname, provider]));

/** `onEvent` sees every stream event, such as reasoning summary deltas. A provider
 * that answers with one JSON payload instead of a stream is read as that payload.
 * With `acceptIncomplete`, a response cut short (such as by its output limit) is
 * returned as it stands, as a non-streamed request would return it. */
export async function requestResponsesApiStream({ apiKey, body, fallbackError, onDelta, onEvent, onReady, url, signal, usageMeter, acceptIncomplete = false }) {
  const provider = RESPONSES_PROVIDERS.get(new URL(url).hostname) ?? "openai";
  const requestBody = { ...body, stream: true };
  return runMeteredProviderOperation(usageMeter, {
    provider, model: body.model, body: requestBody, maxOutputTokens: outputLimit(body), signal,
  }, async (tracker) => {
    signal?.throwIfAborted();
    tracker.markDispatched();
    const response = await fetch(url, {
      body: JSON.stringify(requestBody), headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, method: "POST", signal,
    });
    if (!response.ok) {
      tracker.markRejected();
      throw providerHttpError(response.status, extractApiErrorMessage(await parseProviderErrorResponse(response)) ?? withStatus(fallbackError, response.status), provider);
    }
    await onReady?.();
    if (response.headers.get("content-type")?.includes("application/json")) {
      const payload = await response.json().catch(() => null);
      tracker.recordUsage(payload);
      const text = extractOpenAIReply(payload);
      if (text) await onDelta?.(text);
      return { completedPayload: payload, reply: text, usage: normalizeProviderUsage(provider, payload) };
    }
    let completedPayload = null;
    let reply = "";
    for await (const data of parseServerSentEvents(response.body, signal)) {
      const event = parseStreamJson(data);
      if (!event) continue;
      await onEvent?.(event);
      if ((event.type === "response.output_text.delta" || event.type === "response.refusal.delta") && typeof event.delta === "string") {
        reply += event.delta;
        await onDelta?.(event.delta);
      } else if (event.type === "response.completed" || (event.type === "response.incomplete" && (acceptIncomplete || reply.trim()))) {
        // An answer cut short by its output limit is kept as far as it was written, rather than thrown away.
        completedPayload = event.response ?? null;
        tracker.recordUsage(completedPayload);
      } else if (["response.failed", "response.incomplete", "error"].includes(event.type)) {
        tracker.recordUsage(event.response ?? event);
        throw new HttpError(502, streamFailureMessage(event, provider) ?? fallbackError);
      }
    }
    if (!completedPayload) throw new HttpError(502, `${provider} stream ended before completion.`);
    return { completedPayload, reply, usage: normalizeProviderUsage(provider, completedPayload) };
  });
}

const PROVIDER_NAMES = { openai: "OpenAI", xai: "xAI", meta: "Muse Wonder (Meta)", anthropic: "Claude", gemini: "Gemini", huggingface: "Hugging Face" };

/** "meta request failed." says nothing; with the HTTP status it at least tells a refusal from an outage. */
function withStatus(message, status) {
  return status ? `${message.replace(/\.$/u, "")} (HTTP ${status}).` : message;
}

/**
 * Why a Responses API stream stopped, in words, for a failed or cut-short response that carries
 * no error message of its own (such as one that spent its whole output limit reasoning).
 */
export function streamFailureMessage(event, provider) {
  const response = event?.response ?? event;
  const message = extractApiErrorMessage(response) ?? extractApiErrorMessage(event);
  if (message) return message;
  const name = PROVIDER_NAMES[provider] ?? provider;
  const reason = response?.incomplete_details?.reason;
  if (event?.type === "response.incomplete" || response?.status === "incomplete") {
    return reason === "max_output_tokens"
      ? `${name} used its whole output limit thinking before it wrote an answer. Try again, ask a shorter question, or switch to Fast mode.`
      : `${name} stopped before it wrote an answer${reason ? ` (${String(reason).replaceAll("_", " ")})` : ""}. Try again.`;
  }
  const code = response?.error?.code ?? response?.error?.type ?? event?.code;
  return `${name} stopped partway through its answer${code ? ` (${code})` : ""}. Try again in a moment.`;
}

/** Puts the image the user is asking about into the latest user message, in each provider's shape. */
function withImage(messages, image, imagePart, textPart) {
  if (!image) return messages;
  const index = messages.findLastIndex((message) => message.role === "user");
  if (index < 0) return messages;
  return messages.map((message, position) => position === index
    ? { ...message, content: [imagePart(image), textPart(message.content)] } : message);
}

const META_REPLY_EFFORT = { fast: "low", balanced: "medium", thorough: "high" };

function responsesBody(args, provider) {
  const messages = withImage(extractConversationMessages(args.chatRequest.messages).map(({ role, content }) => ({ role, content })), args.image,
    (image) => ({ type: "input_image", image_url: `data:${image.mediaType};base64,${image.data}` }), (text) => ({ type: "input_text", text }));
  // Muse Wonder can't skip reasoning; the AI mode sets how long it thinks, as in Agent mode.
  const reasoning = provider === "meta" ? { reasoning: { effort: META_REPLY_EFFORT[args.chatRequest.ai?.mode] ?? "medium" } } : {};
  return provider !== "xai"
    ? { input: messages, instructions: args.systemInstruction, max_output_tokens: args.maxOutputTokens, model: args.model, ...reasoning }
    : { input: [{ content: args.systemInstruction, role: "system" }, ...messages], max_output_tokens: args.maxOutputTokens, model: args.model };
}

async function responsesReply(args, provider, stream) {
  assertKey(args.apiKey, provider);
  const body = responsesBody(args, provider);
  const url = RESPONSES_URLS[provider];
  const result = stream
    ? await requestResponsesApiStream({ ...args, body, url, fallbackError: `${provider} request failed.` })
    : { completedPayload: await requestProviderJson({ ...args, body, url, provider }) };
  const payload = result.completedPayload;
  const reply = stream ? result.reply : extractOpenAIReply(payload);
  if (!reply?.trim()) throw new HttpError(502, `${provider} returned a response without assistant text.`);
  return { model: typeof payload?.model === "string" && payload.model.trim() ? payload.model : args.model, reply, usage: normalizeProviderUsage(provider, payload) };
}

export const requestOpenAIResponse = (args) => responsesReply(args, "openai", false);
export const requestOpenAIResponseStream = (args) => responsesReply(args, "openai", true);
export const requestXAIResponse = (args) => responsesReply(args, "xai", false);
export const requestXAIResponseStream = (args) => responsesReply(args, "xai", true);
export const requestMetaResponse = (args) => responsesReply(args, "meta", false);
export const requestMetaResponseStream = (args) => responsesReply(args, "meta", true);
export const requestOpenAIResponsesPayload = (args) => requestProviderJson({ ...args, provider: "openai", url: RESPONSES_URLS.openai });

function geminiBody(args) {
  return {
    contents: withImage(extractConversationMessages(args.chatRequest.messages), args.image,
      (image) => ({ inline_data: { mime_type: image.mediaType, data: image.data } }), (text) => ({ text }))
      .map((message) => ({ parts: Array.isArray(message.content) ? message.content : [{ text: message.content }], role: message.role === "assistant" ? "model" : "user" })),
    generationConfig: { maxOutputTokens: args.maxOutputTokens, candidateCount: 1 },
    system_instruction: { parts: [{ text: args.systemInstruction }] },
  };
}
function huggingFaceBody(args, stream) {
  return {
    messages: [{ content: args.systemInstruction, role: "system" }, ...extractConversationMessages(args.chatRequest.messages).map(({ content, role }) => ({ content, role }))],
    model: args.model, max_tokens: args.maxOutputTokens,
    ...(stream ? { stream: true, stream_options: { include_usage: true } } : {}),
  };
}
function streamText(provider, payload) {
  if (provider === "gemini") return (payload.candidates?.[0]?.content?.parts ?? []).filter((part) => !part.thought).map((part) => typeof part.text === "string" ? part.text : "").join("");
  const content = payload.choices?.[0]?.delta?.content;
  return typeof content === "string" ? content : Array.isArray(content) ? content.map((part) => typeof part === "string" ? part : typeof part?.text === "string" ? part.text : "").join("") : "";
}

async function otherProviderReply(args, provider, stream) {
  assertKey(args.apiKey, provider);
  const body = provider === "gemini" ? geminiBody(args) : huggingFaceBody(args, stream);
  const url = provider === "gemini"
    ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(args.model)}:${stream ? "streamGenerateContent?alt=sse&" : "generateContent?"}key=${encodeURIComponent(args.apiKey)}`
    : "https://router.huggingface.co/v1/chat/completions";
  const description = { provider, model: args.model, body, maxOutputTokens: args.maxOutputTokens, signal: args.signal };
  return runMeteredProviderOperation(args.usageMeter, description, async (tracker) => {
    args.signal?.throwIfAborted();
    tracker.markDispatched();
    const response = await fetch(url, {
      body: JSON.stringify(body), method: "POST", signal: args.signal,
      headers: { "Content-Type": "application/json", ...(provider === "huggingface" ? { Authorization: `Bearer ${args.apiKey}` } : {}) },
    });
    if (!response.ok) {
      tracker.markRejected();
      throw providerHttpError(response.status, extractApiErrorMessage(await parseProviderErrorResponse(response)) ?? withStatus(`${provider} request failed.`, response.status), provider);
    }
    let reply = "";
    let resolvedModel = args.model;
    let usage = null;
    if (stream) {
      await args.onReady?.();
      for await (const data of parseServerSentEvents(response.body, args.signal)) {
        const payload = parseStreamJson(data);
        if (!payload) continue;
        if (payload.error) throw new HttpError(502, extractApiErrorMessage(payload) ?? `${provider} request failed.`);
        const model = provider === "gemini" ? payload.modelVersion : payload.model;
        if (typeof model === "string" && model.trim()) resolvedModel = model;
        const reported = normalizeProviderUsage(provider, payload);
        if (reported) {
          usage = reported;
          const complete = provider === "gemini"
            ? Boolean(payload.candidates?.some((candidate) => candidate.finishReason)) || !payload.candidates?.length
            : !payload.choices?.length || payload.choices.some((choice) => choice.finish_reason);
          tracker.recordUsage(payload, Boolean(complete));
        }
        const delta = streamText(provider, payload);
        if (delta) { reply += delta; await args.onDelta?.(delta); }
      }
    } else {
      const payload = await response.json().catch(() => null);
      tracker.recordUsage(payload);
      usage = normalizeProviderUsage(provider, payload);
      reply = provider === "gemini" ? extractGeminiReply(payload) : extractHuggingFaceReply(payload);
      const model = provider === "gemini" ? payload?.modelVersion : payload?.model;
      if (typeof model === "string" && model.trim()) resolvedModel = model;
    }
    if (!reply.trim()) throw new HttpError(502, `${provider} returned a response without assistant text.`);
    return { model: resolvedModel, reply, usage };
  });
}

export const requestGeminiResponse = (args) => otherProviderReply(args, "gemini", false);
export const requestGeminiResponseStream = (args) => otherProviderReply(args, "gemini", true);
export const requestHuggingFaceResponse = (args) => otherProviderReply(args, "huggingface", false);
export const requestHuggingFaceResponseStream = (args) => otherProviderReply(args, "huggingface", true);

// Claude's Opus, Sonnet and Fable models can decline a request through safety
// classifiers; the default server-side fallback retries on Anthropic's
// recommended model for that refusal category instead of failing the turn.
const ANTHROPIC_FALLBACK_MODELS = new Set(["claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-6", "claude-sonnet-5-6", "claude-opus-5-5", "claude-sonnet-5-5"]);
const ANTHROPIC_FALLBACK_BETA = "server-side-fallback-2026-07-01";
// Personal-key requests have no hosted output cap; Claude requires max_tokens.
const ANTHROPIC_DEFAULT_MAX_TOKENS = 32_000;

function anthropicEffort(args) {
  // Thinking is always on for these models; effort is the depth control.
  // Short operations such as titles keep thinking from using the whole limit.
  if (args.maxOutputTokens !== undefined && args.maxOutputTokens <= 1024) return "low";
  const mode = args.chatRequest.ai?.mode;
  return mode === "fast" ? "low" : mode === "thorough" ? "high" : "medium";
}

export function anthropicBody(args) {
  return {
    model: args.model,
    max_tokens: args.maxOutputTokens ?? ANTHROPIC_DEFAULT_MAX_TOKENS,
    system: args.systemInstruction,
    messages: withImage(extractConversationMessages(args.chatRequest.messages).map(({ role, content }) => ({ role, content })), args.image,
      (image) => ({ type: "image", source: { type: "base64", media_type: image.mediaType, data: image.data } }), (text) => ({ type: "text", text })),
    output_config: { effort: anthropicEffort(args) },
    ...(ANTHROPIC_FALLBACK_MODELS.has(args.model) ? { fallbacks: "default" } : {}),
  };
}

/**
 * An error from an AI provider, passed on with the provider's status. A provider
 * that refuses our key answers 401 or 407, which the browser would read as the
 * user's own session ending and sign them out; those go back as 502 instead.
 */
export function providerHttpError(status, message, provider = "The AI provider") {
  if (status === 401 || status === 407) {
    return new HttpError(502, `${provider} refused its API key (HTTP ${status}): ${message}`);
  }
  const error = new HttpError(status, message);
  if (BUSY_STATUSES.has(status)) Object.assign(error, { providerBusy: true, provider });
  return error;
}

function anthropicError(error, fallbackError) {
  if (error instanceof Anthropic.APIUserAbortError) return error;
  if (error instanceof Anthropic.APIError) {
    return providerHttpError(error.status ?? 502, extractApiErrorMessage(error.error) ?? fallbackError, "anthropic");
  }
  return error;
}

async function anthropicReply(args, stream) {
  assertKey(args.apiKey, "anthropic");
  const body = anthropicBody(args);
  const fallbackError = "anthropic request failed.";
  const description = { provider: "anthropic", model: args.model, body, maxOutputTokens: body.max_tokens, signal: args.signal };
  return runMeteredProviderOperation(args.usageMeter, description, async (tracker) => {
    args.signal?.throwIfAborted();
    // Retries are left to the app's own provider fallback so one turn is one
    // metered provider operation.
    const client = new Anthropic({ apiKey: args.apiKey, maxRetries: 0 });
    tracker.markDispatched();
    let events;
    try {
      events = body.fallbacks
        ? await client.beta.messages.create({ ...body, stream: true, betas: [ANTHROPIC_FALLBACK_BETA] }, { signal: args.signal })
        : await client.messages.create({ ...body, stream: true }, { signal: args.signal });
    } catch (error) {
      if (error instanceof Anthropic.APIError && error.status) tracker.markRejected();
      throw anthropicError(error, fallbackError);
    }
    if (stream) await args.onReady?.();
    let reply = "";
    let resolvedModel = args.model;
    let usage = null;
    let stopReason = null;
    let stopDetails = null;
    try {
      for await (const event of events) {
        if (event.type === "message_start") {
          if (typeof event.message?.model === "string" && event.message.model.trim()) resolvedModel = event.message.model;
          usage = { ...event.message?.usage };
        } else if (event.type === "content_block_delta" && event.delta?.type === "text_delta" && event.delta.text) {
          reply += event.delta.text;
          if (stream) await args.onDelta?.(event.delta.text);
        } else if (event.type === "message_delta") {
          // Delta usage is cumulative; fields it omits keep their start values.
          for (const [key, value] of Object.entries(event.usage ?? {})) if (value !== null && value !== undefined) usage = { ...usage, [key]: value };
          stopReason = event.delta?.stop_reason ?? stopReason;
          stopDetails = event.delta?.stop_details ?? stopDetails;
        } else if (event.type === "message_stop") {
          tracker.recordUsage({ usage });
        }
      }
    } catch (error) {
      if (usage) tracker.recordUsage({ usage }, false);
      throw anthropicError(error, fallbackError);
    }
    if (stopReason === "refusal") {
      const category = typeof stopDetails?.category === "string" ? ` (${stopDetails.category})` : "";
      throw new HttpError(422, `Claude declined to answer this request${category}. Try rephrasing it or choose another model.`);
    }
    if (!reply.trim()) throw new HttpError(502, "anthropic returned a response without assistant text.");
    return { model: resolvedModel, reply: stream ? reply : reply.trim(), usage: normalizeProviderUsage("anthropic", { usage }) };
  });
}

/** One Messages call that may return tool_use blocks. The final message comes
 * from the SDK's stream helper so long outputs never time out; `onEvent` sees
 * each raw stream event as it arrives, such as thinking deltas. */
export async function requestAnthropicMessage({ apiKey, body, signal, usageMeter, onEvent }) {
  assertKey(apiKey, "anthropic");
  const fallbackError = "anthropic request failed.";
  const description = { provider: "anthropic", model: body.model, body, maxOutputTokens: body.max_tokens, signal };
  return runMeteredProviderOperation(usageMeter, description, async (tracker) => {
    signal?.throwIfAborted();
    const client = new Anthropic({ apiKey, maxRetries: 0 });
    tracker.markDispatched();
    let message;
    try {
      const stream = body.fallbacks
        ? client.beta.messages.stream({ ...body, betas: [ANTHROPIC_FALLBACK_BETA] }, { signal })
        : client.messages.stream(body, { signal });
      if (onEvent) for await (const event of stream) await onEvent(event);
      message = await stream.finalMessage();
    } catch (error) {
      if (error instanceof Anthropic.APIError && error.status) tracker.markRejected();
      throw anthropicError(error, fallbackError);
    }
    tracker.recordUsage({ usage: message.usage });
    if (message.stop_reason === "refusal") {
      const category = typeof message.stop_details?.category === "string" ? ` (${message.stop_details.category})` : "";
      throw new HttpError(422, `Claude declined to answer this request${category}. Try rephrasing it or choose another model.`);
    }
    return message;
  });
}

export const requestAnthropicResponse = (args) => anthropicReply(args, false);
export const requestAnthropicResponseStream = (args) => anthropicReply(args, true);

export function extractOpenAIReply(payload) {
  if (
    payload &&
    typeof payload.output_text === "string" &&
    payload.output_text.trim()
  ) {
    return payload.output_text.trim();
  }

  const textChunks = [];

  for (const item of payload?.output ?? []) {
    if (item.type !== "message") {
      continue;
    }

    for (const content of item.content ?? []) {
      if (
        (content.type === "output_text" || content.type === "text") &&
        typeof content.text === "string" &&
        content.text.trim()
      ) {
        textChunks.push(content.text.trim());
      }
    }
  }

  return textChunks.join("\n\n").trim();
}

function extractGeminiReply(payload) {
  const parts =
    payload?.candidates?.[0]?.content?.parts
      ?.filter((part) => !part.thought)
      .map((part) => (typeof part.text === "string" ? part.text.trim() : ""))
      .filter(Boolean) ?? [];

  return parts.join("\n\n").trim();
}

function extractHuggingFaceReply(payload) {
  const content = payload?.choices?.[0]?.message?.content;

  if (typeof content === "string" && content.trim()) {
    return content.trim();
  }

  if (!Array.isArray(content)) {
    return "";
  }

  return content
    .map((part) => {
      if (typeof part === "string") {
        return part.trim();
      }

      if (typeof part?.text === "string") {
        return part.text.trim();
      }

      return "";
    })
    .filter(Boolean)
    .join("\n\n")
    .trim();
}

export function extractApiErrorMessage(payload) {
  if (typeof payload?.error === "string" && payload.error) {
    return payload.error;
  }

  if (
    typeof payload?.error?.message === "string" &&
    payload.error.message
  ) {
    return payload.error.message;
  }

  const nestedErrorMessage = payload?.errors
    ?.map((error) =>
      typeof error?.message === "string" && error.message
        ? error.message
        : "",
    )
    ?.find(Boolean);

  if (nestedErrorMessage) {
    return nestedErrorMessage;
  }

  if (typeof payload?.message === "string" && payload.message) {
    return payload.message;
  }

  // Some APIs answer { detail: "..." } or { detail: [{ msg: "..." }] }.
  if (typeof payload?.detail === "string" && payload.detail) {
    return payload.detail;
  }
  const detail = Array.isArray(payload?.detail)
    ? payload.detail.map((item) => typeof item?.msg === "string" ? item.msg : typeof item?.message === "string" ? item.message : "").find(Boolean)
    : null;
  if (detail) {
    return detail;
  }

  return null;
}
