import { afterEach, describe, expect, test } from "bun:test";
import { cleanDictationHints, createDictationService, dictationAudioExtension, dictationSecondsBound, dictationSecondsUsed, liveDictationCharge, wavDurationSeconds, MAX_DICTATION_AUDIO_BYTES } from "../server/dictation/index.mjs";
import { matchApiRoute } from "../server/routes/registry.mjs";
import { joinTranscripts, splitForCleanup } from "../client/src/lib/dictationText";
import { buildChatTitleInstruction, DOCUMENT_TITLE_MODEL_ID, sanitizeCleanedDictation, validateChatTitleRequest } from "../server/chat/title.mjs";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

// Fictional per-minute rates.
const env = {
  OPENAI_API_KEY: "hosted-key",
  API_KEY_ENCRYPTION_KEY: "a".repeat(64),
  HOSTED_MODEL_PRICES_JSON: JSON.stringify({
    "openai:gpt-transcribe": { microsPerMinute: 4_500 },
    "openai:gpt-live-transcribe": { microsPerMinute: 6_000 },
  }),
};
const audio = Buffer.alloc(3_200, 1);
const usage = { type: "tokens", input_tokens: 40, input_token_details: { audio_tokens: 40, text_tokens: 0 }, output_tokens: 12, total_tokens: 52 };

/** A 16 kHz mono 16-bit WAV holding `seconds` of silence, like a Language lesson piece. */
function wav(seconds: number) {
  const dataBytes = Math.round(seconds * 32_000);
  const bytes = Buffer.alloc(44 + dataBytes);
  bytes.write("RIFF", 0); bytes.writeUInt32LE(36 + dataBytes, 4); bytes.write("WAVE", 8);
  bytes.write("fmt ", 12); bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(16_000, 24); bytes.writeUInt32LE(32_000, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36); bytes.writeUInt32LE(dataBytes, 40);
  return bytes;
}

function meterFixture() {
  const reservations: any[] = [];
  const settlements: any[] = [];
  const billingService = {
    reserveHostedRequest: async (args: any) => { reservations.push(args); },
    settleHostedRequest: async (args: any) => { settlements.push(args); return { settled: true }; },
  };
  // The usage meter only says hosted credit pays; transcription bills by the minute through billingService.
  return { reservations, settlements, meter: {}, service: createDictationService({ env, billingService }) };
}

function stubOpenAI(reply: (url: string) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => { calls.push({ url: String(url), init }); return reply(String(url)); }) as typeof fetch;
  return calls;
}

describe("voice typing transcription", () => {
  test("routes the transcription endpoint", () => {
    expect(matchApiRoute("POST", "/api/dictation/transcribe")?.id).toBe("dictationTranscribe");
    expect(matchApiRoute("GET", "/api/dictation/transcribe")).toBeNull();
  });

  test("accepts the formats browsers record", () => {
    expect(dictationAudioExtension("audio/webm;codecs=opus")).toBe("webm");
    expect(dictationAudioExtension("audio/mp4")).toBe("mp4");
    expect(dictationAudioExtension("audio/ogg; codecs=opus")).toBe("ogg");
    expect(dictationAudioExtension("application/json")).toBeNull();
  });

  test("holds the longest a compressed recording could be and settles at the length OpenAI reports", async () => {
    const calls = stubOpenAI(() => Response.json({ text: " Hello there. ", usage: { type: "duration", seconds: 0.8 } }));
    const { meter, reservations, settlements, service } = meterFixture();
    const result = await service.transcribe({
      bytes: audio, contentType: "audio/webm;codecs=opus", language: "en", userId: "member",
      context: { allowHosted: true, apiKeys: {}, usageMeter: meter },
    });
    expect(result).toEqual({ text: "Hello there.", model: "gpt-transcribe" });
    expect(calls[0].url).toBe("https://api.openai.com/v1/audio/transcriptions");
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer hosted-key");
    const form = calls[0].init.body as FormData;
    expect(form.get("model")).toBe("gpt-transcribe");
    expect(form.get("language")).toBe("en");
    expect((form.get("file") as File).name).toBe("dictation.webm");
    // 3,200 bytes at 6 kbps is at most 5 seconds.
    expect(reservations[0]).toMatchObject({ userId: "member", amountMicros: Math.ceil(5 * 4_500 / 60) });
    expect(reservations[0].metadata).toMatchObject({ operation: "dictation", kind: "transcription", model: "gpt-transcribe", maxSeconds: 5 });
    expect(settlements[0]).toMatchObject({ requestId: reservations[0].requestId, userId: "member", amountMicros: 75 });
    expect(settlements[0].metadata).toMatchObject({ outcome: "completed", seconds: 1, usageSource: "provider" });
  });

  test("Language lesson WAV pieces are held and billed at their exact length", async () => {
    stubOpenAI(() => Response.json({ text: "Hola.", usage }));
    const { meter, reservations, settlements, service } = meterFixture();
    await service.transcribe({ bytes: wav(90.2), contentType: "audio/wav", userId: "member", context: { allowHosted: true, apiKeys: {}, usageMeter: meter } });
    expect(reservations[0].amountMicros).toBe(Math.ceil(91 * 4_500 / 60));
    expect(settlements[0].amountMicros).toBe(Math.ceil(91 * 4_500 / 60));
    expect(settlements[0].metadata.usageSource).toBe("wav-header");
  });

  test("measures recordings by WAV header, else by size at the app's recording rate", () => {
    expect(wavDurationSeconds(wav(2.5))).toBeCloseTo(2.5, 3);
    expect(wavDurationSeconds(audio)).toBeNull();
    expect(dictationSecondsBound(audio)).toBe(5);
    expect(dictationSecondsBound(wav(2.5))).toBe(3);
    // No reported length: 3,200 bytes at 32 kbps.
    expect(dictationSecondsUsed(audio, usage)).toEqual({ seconds: 1, usageSource: "estimated-from-size" });
    const minute = Buffer.alloc(240_000, 1);
    expect(dictationSecondsUsed(minute, undefined)).toEqual({ seconds: 60, usageSource: "estimated-from-size" });
    // A reported length can't exceed the hold.
    expect(dictationSecondsUsed(audio, { type: "duration", seconds: 9_999 })).toEqual({ seconds: 5, usageSource: "provider" });
  });

  test("an admin, with no usage meter, transcribes without a hold", async () => {
    stubOpenAI(() => Response.json({ text: "Free", usage }));
    const { reservations, service } = meterFixture();
    expect((await service.transcribe({ bytes: audio, contentType: "audio/webm", userId: "admin", context: { allowHosted: true, apiKeys: {}, usageMeter: null } })).text).toBe("Free");
    expect(reservations).toHaveLength(0);
  });

  test("missing per-minute pricing stops before OpenAI", async () => {
    const calls = stubOpenAI(() => Response.json({ text: "never" }));
    const service = createDictationService({ env: { ...env, HOSTED_MODEL_PRICES_JSON: "{}" }, billingService: { reserveHostedRequest: async () => {}, settleHostedRequest: async () => {} } });
    await expect(service.transcribe({ bytes: audio, contentType: "audio/webm", userId: "member", context: { allowHosted: true, apiKeys: {}, usageMeter: {} } })).rejects.toMatchObject({ statusCode: 503 });
    expect(calls).toHaveLength(0);
  });

  test("uses the person's own OpenAI key without charging credit", async () => {
    const calls = stubOpenAI(() => Response.json({ text: "Mine", usage }));
    const { meter, reservations, service } = meterFixture();
    const result = await service.transcribe({
      bytes: audio, contentType: "audio/mp4", userId: "member",
      context: { allowHosted: false, apiKeys: { openai: "personal-key" }, usageMeter: meter },
    });
    expect(result.text).toBe("Mine");
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer personal-key");
    expect(reservations).toHaveLength(0);
  });

  test("explains what is missing and rejects bad recordings before calling OpenAI", async () => {
    const calls = stubOpenAI(() => Response.json({ text: "never" }));
    const service = createDictationService({ env });
    const context = { allowHosted: false, apiKeys: {}, usageMeter: null };
    await expect(service.transcribe({ bytes: audio, contentType: "audio/webm", context })).rejects.toMatchObject({ statusCode: 402 });
    await expect(service.transcribe({ bytes: audio, contentType: "text/plain", context })).rejects.toMatchObject({ statusCode: 415 });
    await expect(service.transcribe({ bytes: Buffer.alloc(0), contentType: "audio/webm", context })).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.transcribe({ bytes: Buffer.alloc(MAX_DICTATION_AUDIO_BYTES + 1), contentType: "audio/webm", context })).rejects.toMatchObject({ statusCode: 413 });
    await expect(service.transcribe({ bytes: audio, contentType: "audio/webm", language: "english", context: { ...context, apiKeys: { openai: "k" } } })).rejects.toMatchObject({ statusCode: 400 });
    expect(calls).toHaveLength(0);
  });

  test("a rejected OpenAI key is not reported as the user's session expiring, and is not billed", async () => {
    stubOpenAI(() => Response.json({ error: { message: "Incorrect API key provided." } }, { status: 401 }));
    const { meter, settlements, service } = meterFixture();
    await expect(service.transcribe({
      bytes: audio, contentType: "audio/webm", userId: "member", context: { allowHosted: true, apiKeys: {}, usageMeter: meter },
    })).rejects.toMatchObject({ statusCode: 502, message: "Incorrect API key provided." });
    expect(settlements[0].amountMicros).toBe(0);
  });

  test("routes live sessions", () => {
    expect(matchApiRoute("POST", "/api/dictation/live")?.id).toBe("dictationLive");
    expect(matchApiRoute("POST", "/api/dictation/live/finish")?.id).toBe("dictationLiveFinish");
    expect(matchApiRoute("POST", "/api/dictation/live/renew")?.id).toBe("dictationLiveRenew");
  });

  test("charges live sessions by the second, within their hold", () => {
    expect(liveDictationCharge({ startedAt: 0, endedAt: 30_000, microsPerMinute: 6_000, reservedMicros: 60_000 })).toEqual({ seconds: 30, amountMicros: 3_000 });
    expect(liveDictationCharge({ startedAt: 0, endedAt: 1_200, microsPerMinute: 6_000, reservedMicros: 60_000 })).toEqual({ seconds: 2, amountMicros: 200 });
    expect(liveDictationCharge({ startedAt: 0, endedAt: 3_600_000, microsPerMinute: 6_000, reservedMicros: 60_000 }).amountMicros).toBe(60_000);
  });

  function liveFixture() {
    const reservations: any[] = [];
    const settlements: any[] = [];
    const billingService = {
      reserveHostedRequest: async (args: any) => { reservations.push(args); },
      settleHostedRequest: async (args: any) => { settlements.push(args); return { settled: settlements.filter((entry) => entry.requestId === args.requestId).length === 1 }; },
    };
    let clock = 1_000_000;
    const service = createDictationService({ env, billingService, now: () => clock });
    return { service, reservations, settlements, advance: (ms: number) => { clock += ms; } };
  }

  test("a hosted live session holds ten minutes and settles at the time it ran", async () => {
    const calls = stubOpenAI(() => Response.json({ value: "ek_live", expires_at: 123 }));
    const { service, reservations, settlements, advance } = liveFixture();
    const session = await service.startLive({ language: "en", userId: "member", context: { allowHosted: true, apiKeys: {}, usageMeter: {} } });
    expect(session).toMatchObject({ clientSecret: "ek_live", model: "gpt-live-transcribe", maxSeconds: 600 });
    expect(typeof session.token).toBe("string");
    expect(session.token).not.toContain("member");
    expect(calls[0].url).toBe("https://api.openai.com/v1/realtime/client_secrets");
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer hosted-key");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      expires_after: { anchor: "created_at", seconds: 60 },
      session: { type: "transcription", audio: { input: { format: { type: "audio/pcm", rate: 24000 }, transcription: { model: "gpt-live-transcribe", language: "en" }, turn_detection: null } } },
    });
    expect(reservations[0]).toMatchObject({ userId: "member", amountMicros: 60_000 });
    advance(45_000);
    await expect(service.finishLive({ token: session.token, userId: "intruder" })).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.finishLive({ token: "dictation-live:garbage", userId: "member" })).rejects.toMatchObject({ statusCode: 400 });
    expect(await service.finishLive({ token: session.token, userId: "member" })).toEqual({ settled: true, seconds: 45 });
    expect(settlements[0]).toMatchObject({ requestId: reservations[0].requestId, userId: "member", amountMicros: 4_500 });
    expect((await service.finishLive({ token: session.token, userId: "member" })).settled).toBe(false);
  });

  test("passes the field's text and the document title as spelling hints", async () => {
    const calls = stubOpenAI((url) => String(url).includes("client_secrets") ? Response.json({ value: "ek_hints" }) : Response.json({ text: "ok", usage }));
    const { service } = liveFixture();
    await service.startLive({ userId: "admin", prompt: "  Notes on   rapamycin ", keywords: ["Longevity notes", "Longevity notes", 7, "", "x".repeat(200)], context: { allowHosted: true, apiKeys: {}, usageMeter: null } });
    expect(JSON.parse(String(calls[0].init.body)).session.audio.input.transcription).toEqual({
      model: "gpt-live-transcribe", prompt: "Notes on rapamycin", keywords: ["Longevity notes", "x".repeat(80)],
    });
    await service.transcribe({ bytes: audio, contentType: "audio/webm", prompt: "x".repeat(1200), context: { allowHosted: false, apiKeys: { openai: "k" } } });
    expect((calls[1].init.body as FormData).get("prompt")).toBe("x".repeat(1000));
    expect(cleanDictationHints({ prompt: 5, keywords: "nope" })).toEqual({ prompt: null, keywords: [] });
  });

  test("own keys and admins open live sessions without a hold", async () => {
    const calls = stubOpenAI(() => Response.json({ value: "ek_mine" }));
    const { service, reservations } = liveFixture();
    expect((await service.startLive({ userId: "member", context: { allowHosted: false, apiKeys: { openai: "personal" }, usageMeter: {} } })).token).toBeNull();
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer personal");
    expect((await service.startLive({ userId: "admin", context: { allowHosted: true, apiKeys: {}, usageMeter: null } })).token).toBeNull();
    expect(reservations).toHaveLength(0);
  });

  test("a failed live start releases its hold, and missing pricing stops before OpenAI", async () => {
    stubOpenAI(() => Response.json({ error: { message: "Bad key" } }, { status: 401 }));
    const { service, reservations, settlements } = liveFixture();
    const context = { allowHosted: true, apiKeys: {}, usageMeter: {} };
    await expect(service.startLive({ userId: "member", context })).rejects.toMatchObject({ statusCode: 502 });
    expect(settlements[0]).toMatchObject({ requestId: reservations[0].requestId, amountMicros: 0 });
    const calls = stubOpenAI(() => Response.json({ value: "never" }));
    const unpriced = createDictationService({ env: { ...env, HOSTED_MODEL_PRICES_JSON: "{}" }, billingService: { reserveHostedRequest: async () => {}, settleHostedRequest: async () => ({}) } });
    await expect(unpriced.startLive({ userId: "member", context })).rejects.toMatchObject({ statusCode: 503 });
    expect(calls).toHaveLength(0);
    await expect(service.startLive({ userId: "member", context: { allowHosted: false, apiKeys: {}, usageMeter: null } })).rejects.toMatchObject({ statusCode: 402 });
  });

  test("long sessions renew their hold: the time so far is billed and the next ten minutes held", async () => {
    stubOpenAI(() => Response.json({ value: "ek_live" }));
    const { service, reservations, settlements, advance } = liveFixture();
    const session = await service.startLive({ userId: "member", context: { allowHosted: true, apiKeys: {}, usageMeter: {} } });
    advance(9 * 60_000);
    await expect(service.renewLive({ token: session.token, userId: "intruder" })).rejects.toMatchObject({ statusCode: 403 });
    const renewed = await service.renewLive({ token: session.token, userId: "member" });
    expect(renewed.seconds).toBe(540);
    expect(settlements[0]).toMatchObject({ requestId: reservations[0].requestId, amountMicros: 54_000 });
    expect(reservations).toHaveLength(2);
    expect(reservations[1]).toMatchObject({ userId: "member", amountMicros: 60_000 });
    expect(renewed.token).not.toBe(session.token);
    await expect(service.renewLive({ token: session.token, userId: "member" })).rejects.toMatchObject({ statusCode: 409 });
    advance(30_000);
    expect(await service.finishLive({ token: renewed.token, userId: "member" })).toEqual({ settled: true, seconds: 30 });
    expect(settlements.at(-1)).toMatchObject({ requestId: reservations[1].requestId, amountMicros: 3_000 });
  });
});

describe("voice typing cleanup", () => {
  test("always uses Luna and accepts a few thousand characters at a time", () => {
    const request = validateChatTitleRequest({ kind: "dictation", prompt: "um so like ".repeat(800), serviceId: "anthropic-api" });
    expect(request).toMatchObject({ kind: "dictation", modelId: DOCUMENT_TITLE_MODEL_ID, serviceId: "openai-api" });
    expect(() => validateChatTitleRequest({ kind: "dictation", prompt: "x".repeat(12_001) })).toThrow();
    expect(buildChatTitleInstruction("dictation")).toContain("never answer it");
  });

  test("keeps paragraphs and drops labels and fences", () => {
    expect(sanitizeCleanedDictation("Cleaned text: First idea.\n\n\n\nSecond idea.")).toBe("First idea.\n\nSecond idea.");
    expect(sanitizeCleanedDictation("```text\nBuild the thing.\n```")).toBe("Build the thing.");
    expect(sanitizeCleanedDictation('"Just this."')).toBe("Just this.");
    expect(sanitizeCleanedDictation(null)).toBe("");
  });

  test("splits long transcripts at sentence ends, or spaces, for cleanup", () => {
    const sentences = Array.from({ length: 60 }, (_, index) => `Sentence number ${index} goes on a while.`).join(" ");
    const pieces = splitForCleanup(sentences, 400);
    expect(pieces.every((piece) => piece.length <= 400 && piece.endsWith("."))).toBe(true);
    expect(pieces.join(" ")).toBe(sentences);
    const rambling = "and then ".repeat(200).trim();
    const words = splitForCleanup(rambling, 300);
    expect(words.every((piece) => piece.length <= 300)).toBe(true);
    expect(words.join(" ")).toBe(rambling);
    expect(splitForCleanup("short")).toEqual(["short"]);
    expect(joinTranscripts([" one ", "", "two"])).toBe("one two");
  });
});
