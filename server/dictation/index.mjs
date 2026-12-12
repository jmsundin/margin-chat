import { randomUUID } from "node:crypto";
import { HttpError } from "../lib/errors.mjs";
import { extractApiErrorMessage } from "../chat/providers.mjs";
import { decryptSecret, encryptSecret } from "../apiKeys/crypto.mjs";

// Billed by the minute of audio. Replaces gpt-4o-mini-transcribe, which OpenAI shuts down on 2027-02-26.
export const TRANSCRIPTION_MODEL = "gpt-transcribe";
// Streams words while the person is still talking. OpenAI bills it by the minute.
export const LIVE_TRANSCRIPTION_MODEL = "gpt-live-transcribe";
// Each hosted hold covers ten minutes; the app renews it before then, so a
// session runs as long as the person keeps talking and has credit.
export const MAX_LIVE_SECONDS = 10 * 60;
const LIVE_TOKEN_PREFIX = "dictation-live:";
// Under Vercel's 4.5 MB request limit. The app sends long recordings a few minutes at a time.
export const MAX_DICTATION_AUDIO_BYTES = 4 * 1024 * 1024;

const AUDIO_EXTENSIONS = new Map([
  ["audio/webm", "webm"], ["video/webm", "webm"],
  ["audio/ogg", "ogg"],
  ["audio/mp4", "mp4"], ["video/mp4", "mp4"], ["audio/x-m4a", "m4a"], ["audio/m4a", "m4a"],
  ["audio/mpeg", "mp3"], ["audio/mp3", "mp3"],
  ["audio/wav", "wav"], ["audio/x-wav", "wav"], ["audio/wave", "wav"],
]);

export function dictationAudioExtension(contentType) {
  return AUDIO_EXTENSIONS.get(String(contentType ?? "").split(";")[0].trim().toLowerCase()) ?? null;
}

// Hosted recordings are billed by their length. WAV says its length in its
// header. Compressed audio doesn't, so the hold assumes the slowest speech a
// browser records (6 kbps Opus) and, when OpenAI doesn't report the length,
// the charge assumes the 32 kbps the app records voice typing at.
const MIN_COMPRESSED_BYTES_PER_SECOND = 750;
const RECORDED_BYTES_PER_SECOND = 4_000;

/** Seconds of sound in a PCM WAV file, from its header, or null when it isn't one. */
export function wavDurationSeconds(bytes) {
  if (!bytes || bytes.length < 12 || String.fromCharCode(...bytes.subarray(0, 4)) !== "RIFF" || String.fromCharCode(...bytes.subarray(8, 12)) !== "WAVE") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let byteRate = 0;
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const id = String.fromCharCode(...bytes.subarray(offset, offset + 4));
    const size = view.getUint32(offset + 4, true);
    if (id === "fmt " && offset + 20 <= bytes.length) byteRate = view.getUint32(offset + 16, true);
    if (id === "data") {
      if (!byteRate) return null;
      // A streamed WAV can leave the size unset; the bytes that came are the sound.
      const dataBytes = Math.min(size, bytes.length - offset - 8);
      return dataBytes / byteRate;
    }
    offset += 8 + size + (size % 2);
  }
  return null;
}

/** The most seconds a recording can hold, which its hosted hold covers. */
export function dictationSecondsBound(bytes) {
  const wav = wavDurationSeconds(bytes);
  return Math.max(1, Math.ceil(wav ?? bytes.length / MIN_COMPRESSED_BYTES_PER_SECOND));
}

/** Seconds to charge: OpenAI's reported length, else the WAV header's, else an estimate from size; never above the hold. */
export function dictationSecondsUsed(bytes, usage) {
  const bound = dictationSecondsBound(bytes);
  if (usage?.type === "duration" && Number.isFinite(usage.seconds) && usage.seconds >= 0) {
    return { seconds: Math.min(bound, Math.max(1, Math.ceil(usage.seconds))), usageSource: "provider" };
  }
  const wav = wavDurationSeconds(bytes);
  if (wav !== null) return { seconds: Math.min(bound, Math.max(1, Math.ceil(wav))), usageSource: "wav-header" };
  return { seconds: Math.min(bound, Math.max(1, Math.ceil(bytes.length / RECORDED_BYTES_PER_SECOND))), usageSource: "estimated-from-size" };
}

function getTranscriptionKey(context, env) {
  if (context.apiKeys?.openai) return { apiKey: context.apiKeys.openai, hosted: false };
  if (context.allowHosted !== false && env.OPENAI_API_KEY) return { apiKey: env.OPENAI_API_KEY, hosted: true };
  return null;
}

/** Per-minute price of a hosted model, from `microsPerMinute` in HOSTED_MODEL_PRICES_JSON. */
export function getHostedPerMinutePrice(env, provider, model) {
  let prices;
  try { prices = JSON.parse(env.HOSTED_MODEL_PRICES_JSON ?? "{}"); }
  catch { throw new HttpError(503, "Hosted model pricing is not configured correctly."); }
  const micros = prices?.[`${provider}:${model}`]?.microsPerMinute;
  if (!Number.isSafeInteger(micros) || micros <= 0) {
    throw new HttpError(503, `Hosted usage pricing is unavailable for ${provider}:${model}. Use a personal API key or ask the administrator to configure this model.`);
  }
  return micros;
}

/** Charge for a live session from the server's own clock, rounded up to the second, within its hold. */
export function liveDictationCharge({ startedAt, endedAt, microsPerMinute, reservedMicros }) {
  const seconds = Math.max(1, Math.ceil((endedAt - startedAt) / 1000));
  return { seconds, amountMicros: Math.min(reservedMicros, Math.ceil((seconds * microsPerMinute) / 60)) };
}

// Hints that help the model spell names, like the open document's title.
const MAX_HINT_PROMPT_CHARS = 1000;
const MAX_HINT_KEYWORDS = 10;
const MAX_HINT_KEYWORD_CHARS = 80;

/** Keeps only well-formed, bounded hints; anything else is dropped rather than refused. */
export function cleanDictationHints({ prompt, keywords } = {}) {
  const text = typeof prompt === "string" ? prompt.replace(/\s+/gu, " ").trim().slice(-MAX_HINT_PROMPT_CHARS) : "";
  const words = Array.isArray(keywords)
    ? [...new Set(keywords.filter((word) => typeof word === "string").map((word) => word.replace(/\s+/gu, " ").trim().slice(0, MAX_HINT_KEYWORD_CHARS)).filter(Boolean))].slice(0, MAX_HINT_KEYWORDS)
    : [];
  return { prompt: text || null, keywords: words };
}

export function createDictationService({ env = process.env, billingService = null, now = () => Date.now() } = {}) {
  async function transcribe({ bytes, contentType, language = null, prompt = null, context, userId = null }) {
    const extension = dictationAudioExtension(contentType);
    if (!extension) throw new HttpError(415, "Voice typing needs WebM, Ogg, MP4, MP3 or WAV audio.");
    if (!bytes?.length) throw new HttpError(400, "No audio was recorded.");
    if (bytes.length > MAX_DICTATION_AUDIO_BYTES) throw new HttpError(413, "That piece of the recording is too large to transcribe.");
    if (language !== null && !/^[a-z]{2,3}$/u.test(language)) throw new HttpError(400, "Choose a two-letter language code.");
    const key = getTranscriptionKey(context, env);
    if (!key) throw new HttpError(402, "Voice typing needs an OpenAI API key in Settings, or the Plus plan.");

    const model = TRANSCRIPTION_MODEL;
    const billed = Boolean(key.hosted && context.usageMeter && billingService);
    if (billed && !userId) throw new HttpError(500, "Hosted voice typing needs the account it bills.");
    // Hosted pieces hold the cost of the longest sound they could hold and settle at their length.
    let hold = null;
    if (billed) {
      const microsPerMinute = getHostedPerMinutePrice(env, "openai", model);
      const maxSeconds = dictationSecondsBound(bytes);
      const reservedMicros = Math.max(1, Math.ceil((maxSeconds * microsPerMinute) / 60));
      hold = { requestId: `dictation:${randomUUID()}`, microsPerMinute, maxSeconds, reservedMicros };
      await billingService.reserveHostedRequest({ requestId: hold.requestId, userId, amountMicros: reservedMicros, metadata: {
        operation: "dictation", kind: "transcription", provider: "openai", model, microsPerMinute, maxSeconds, audioBytes: bytes.length,
      } });
    }
    let dispatched = false;
    let rejected = false;
    let payload = null;
    const settle = async (outcome) => {
      if (!hold) return;
      const unbilled = rejected || !dispatched;
      const used = unbilled ? { seconds: 0, usageSource: "not-billed" } : dictationSecondsUsed(bytes, payload?.usage);
      const amountMicros = Math.min(hold.reservedMicros, Math.ceil((used.seconds * hold.microsPerMinute) / 60));
      await billingService.settleHostedRequest({ requestId: hold.requestId, userId, amountMicros, metadata: {
        outcome, ...used, amountMicros, reservedMicros: hold.reservedMicros,
      } });
    };
    try {
      context.signal?.throwIfAborted();
      const form = new FormData();
      form.set("model", model);
      form.set("response_format", "json");
      if (language) form.set("language", language);
      const hints = cleanDictationHints({ prompt });
      if (hints.prompt) form.set("prompt", hints.prompt);
      form.set("file", new Blob([bytes], { type: String(contentType).split(";")[0].trim() }), `dictation.${extension}`);
      dispatched = true;
      const response = await fetch("https://api.openai.com/v1/audio/transcriptions", {
        body: form, method: "POST", signal: context.signal,
        headers: { Authorization: `Bearer ${key.apiKey}` },
      });
      if (!response.ok) rejected = true;
      payload = await response.json().catch(() => null);
      // A rejected provider key must not read as the user's own session expiring.
      if (!response.ok) throw new HttpError([401, 403].includes(response.status) ? 502 : response.status,
        extractApiErrorMessage(payload) ?? "OpenAI could not transcribe that recording.");
      if (typeof payload?.text !== "string") throw new HttpError(502, "OpenAI returned no transcript.");
    } catch (error) {
      await settle("failed");
      throw error;
    }
    await settle("completed");
    return { text: payload.text.trim(), model };
  }

  /** Holds ten minutes of live transcription and returns the token that settles it. */
  async function reserveLiveHold({ userId, model, microsPerMinute }) {
    const reservedMicros = Math.ceil((MAX_LIVE_SECONDS * microsPerMinute) / 60);
    const requestId = `dictation-live:${randomUUID()}`;
    // Encrypt before reserving, so a missing server secret never strands a hold.
    const startedAt = now();
    const token = LIVE_TOKEN_PREFIX + encryptSecret(JSON.stringify({ requestId, userId, startedAt, microsPerMinute, reservedMicros, model }), env);
    await billingService.reserveHostedRequest({ requestId, userId, amountMicros: reservedMicros, metadata: {
      operation: "dictation", kind: "transcription", provider: "openai", model, microsPerMinute, maxSeconds: MAX_LIVE_SECONDS,
    } });
    return { requestId, token, reservedMicros };
  }

  function readLiveToken(token, userId) {
    if (typeof token !== "string" || !token.startsWith(LIVE_TOKEN_PREFIX)) throw new HttpError(400, "That live voice typing session is not valid.");
    let session;
    try { session = JSON.parse(decryptSecret(token.slice(LIVE_TOKEN_PREFIX.length), env)); }
    catch { throw new HttpError(400, "That live voice typing session is not valid."); }
    if (session?.userId !== userId) throw new HttpError(403, "That live voice typing session belongs to another account.");
    if (!billingService) throw new HttpError(503, "Billing is not configured.");
    return session;
  }

  async function settleLive(session, userId) {
    const { seconds, amountMicros } = liveDictationCharge({ ...session, endedAt: now() });
    const result = await billingService.settleHostedRequest({ requestId: session.requestId, userId, amountMicros, metadata: {
      outcome: "completed", usageSource: "server-clock", seconds, amountMicros, reservedMicros: session.reservedMicros,
    } });
    return { settled: result?.settled !== false, seconds };
  }

  /**
   * Opens a live transcription session. The browser streams the microphone to
   * OpenAI with the short-lived secret and shows words as they arrive. Hosted
   * sessions hold the cost of the longest recording and settle on `finishLive`.
   */
  async function startLive({ language = null, prompt = null, keywords = null, context, userId }) {
    if (language !== null && !/^[a-z]{2,3}$/u.test(language)) throw new HttpError(400, "Choose a two-letter language code.");
    const key = getTranscriptionKey(context, env);
    if (!key) throw new HttpError(402, "Voice typing needs an OpenAI API key in Settings, or the Plus plan.");
    const model = LIVE_TRANSCRIPTION_MODEL;
    const hints = cleanDictationHints({ prompt, keywords });
    const billed = key.hosted && context.usageMeter && billingService;
    const hold = billed ? await reserveLiveHold({ userId, model, microsPerMinute: getHostedPerMinutePrice(env, "openai", model) }) : null;
    try {
      context.signal?.throwIfAborted();
      const response = await fetch("https://api.openai.com/v1/realtime/client_secrets", {
        method: "POST", signal: context.signal,
        headers: { Authorization: `Bearer ${key.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          expires_after: { anchor: "created_at", seconds: 60 },
          session: {
            type: "transcription",
            // The app streams 24 kHz PCM over a WebSocket, so audio heard before the connection opened can go out at once.
            audio: { input: { format: { type: "audio/pcm", rate: 24000 }, transcription: {
              model, ...(language ? { language } : {}),
              ...(hints.prompt ? { prompt: hints.prompt } : {}),
              ...(hints.keywords.length ? { keywords: hints.keywords } : {}),
            }, turn_detection: null } },
          },
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new HttpError([401, 403].includes(response.status) ? 502 : response.status,
        extractApiErrorMessage(payload) ?? "OpenAI could not start live transcription.");
      if (typeof payload?.value !== "string") throw new HttpError(502, "OpenAI returned no live transcription session.");
      return { clientSecret: payload.value, model, maxSeconds: MAX_LIVE_SECONDS, token: hold?.token ?? null };
    } catch (error) {
      if (hold) await billingService.settleHostedRequest({ requestId: hold.requestId, userId, amountMicros: 0, metadata: { outcome: "failed", usageSource: "not-billed" } });
      throw error;
    }
  }

  /** Settles a hosted live session at the time it ran. Repeats are harmless. */
  async function finishLive({ token, userId }) {
    return settleLive(readLiveToken(token, userId), userId);
  }

  /**
   * Keeps a long session going: bills the time so far and holds the next ten
   * minutes. A session that already ended can't be renewed.
   */
  async function renewLive({ token, userId }) {
    const session = readLiveToken(token, userId);
    const { settled, seconds } = await settleLive(session, userId);
    if (!settled) throw new HttpError(409, "That live voice typing session already ended.");
    const hold = await reserveLiveHold({ userId, model: session.model, microsPerMinute: session.microsPerMinute });
    return { token: hold.token, seconds };
  }

  return { transcribe, startLive, finishLive, renewLive };
}
