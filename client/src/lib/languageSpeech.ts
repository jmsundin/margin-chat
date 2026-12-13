import { apiFetch } from "./apiTransport";

/**
 * Reading aloud in the language being learned. A sentence or more is read by
 * the account's neural voice when the server has one; a single word, or
 * anything when it doesn't, is read by the device's own voice.
 */
let serverVoices: boolean | null = null;
const clips = new Map<string, string>();
let current: { stop: () => void } | null = null;

export function stopSpeaking() { current?.stop(); current = null; }

export const deviceCanSpeak = () => typeof speechSynthesis !== "undefined" && typeof SpeechSynthesisUtterance !== "undefined";

/** Reads `text` with the device's own voice at `rate` (1 is normal). Returns a way to stop it. */
/** The device's voices for a language ("en" matches en-US, en-GB…), best first: local voices before network ones. */
export function deviceVoicesFor(language: string): SpeechSynthesisVoice[] {
  if (!deviceCanSpeak()) return [];
  const primary = language.split("-")[0].toLowerCase();
  try {
    return speechSynthesis.getVoices().filter((voice) => voice.lang.replace("_", "-").split("-")[0].toLowerCase() === primary)
      .sort((a, b) => Number(b.localService) - Number(a.localService) || a.name.localeCompare(b.name));
  } catch { return []; }
}

export function speakOnDevice(text: string, language: string, rate: number, onEnd: (failed?: boolean) => void, voiceURI?: string): () => void {
  if (!deviceCanSpeak()) { onEnd(true); return () => undefined; }
  let done = false;
  const finish = (failed = false) => { if (!done) { done = true; onEnd(failed); } };
  try {
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language;
    const voice = voiceURI ? speechSynthesis.getVoices().find((candidate) => candidate.voiceURI === voiceURI) : undefined;
    if (voice) { utterance.voice = voice; utterance.lang = voice.lang; }
    utterance.rate = rate;
    utterance.onend = () => finish();
    // Cancelling one sentence to start another is not a failure; a device with no voice is.
    utterance.onerror = (event) => finish(event.error !== "interrupted" && event.error !== "canceled");
    speechSynthesis.speak(utterance);
  } catch { finish(true); }
  return () => { done = true; try { speechSynthesis.cancel(); } catch { /* Nothing was speaking. */ } };
}

/** Whether text is long enough that the neural voice is worth asking for. */
export const wantsNeuralVoice = (text: string) => text.trim().split(/\s+/u).length >= 3 && text.length <= 1200;

const inflight = new Map<string, Promise<string | null>>();

/** Whether the server's neural voices may still answer; false once it said it has none. */
export const serverVoicesMayAnswer = () => serverVoices !== false && typeof Audio !== "undefined";

/**
 * The neural voice reading `text`, as an object URL to play, or null when the device's own voice
 * must read it instead (no voice service, not signed in, no voice for the language, today's limit used).
 * Each clip is asked for once and kept, so asking ahead for the next sentence costs nothing later.
 */
export function speechClip(text: string, language: string, { slow = false, signal, voice }: { slow?: boolean; signal?: AbortSignal; /** An Azure voice to read with instead of the language's own. */ voice?: string } = {}): Promise<string | null> {
  const clean = text.replace(/\s+/gu, " ").trim();
  if (!clean || clean.length > 1200 || !serverVoicesMayAnswer()) return Promise.resolve(null);
  const key = `${language}|${slow ? 1 : 0}|${voice ?? ""}|${clean}`;
  const saved = clips.get(key);
  if (saved) return Promise.resolve(saved);
  const pending = inflight.get(key);
  if (pending && !signal) return pending;
  const request = apiFetch(`/api/language-speech?${new URLSearchParams({ language, text: clean, ...(slow ? { slow: "1" } : {}), ...(voice ? { voice } : {}) })}`, { credentials: "same-origin", signal })
    .then(async (response) => {
      // No voice service on this server, or not signed in: the device reads from now on.
      if (response.status === 503 || response.status === 401) serverVoices = false;
      if (!response.ok) return null;
      serverVoices = true;
      const url = URL.createObjectURL(await response.blob());
      if (clips.size > 200) { const [first, old] = clips.entries().next().value as [string, string]; URL.revokeObjectURL(old); clips.delete(first); }
      clips.set(key, url);
      return url;
    }, () => null)
    .finally(() => { if (inflight.get(key) === request) inflight.delete(key); });
  if (!signal) inflight.set(key, request);
  return request;
}

/** Reads `text` aloud; whatever was being read stops. Returns a way to stop it. */
export function speak(text: string, language: string, { slow = false, onEnd = () => undefined }: { slow?: boolean; onEnd?: () => void } = {}): () => void {
  stopSpeaking();
  const clean = text.replace(/\s+/gu, " ").trim();
  if (!clean) { onEnd(); return () => undefined; }
  let stopped = false;
  let stopInner: () => void = () => undefined;
  const handle = { stop: () => { stopped = true; stopInner(); } };
  current = handle;
  const ended = () => { if (current === handle) current = null; if (!stopped) onEnd(); };
  const device = () => { if (!stopped) stopInner = speakOnDevice(clean, language, slow ? 0.6 : 0.95, () => ended()); };
  if (serverVoices === false || !wantsNeuralVoice(clean) || typeof Audio === "undefined") { device(); return handle.stop; }
  const key = `${language}|${slow ? 1 : 0}||${clean}`;
  const play = (url: string) => {
    if (stopped) return;
    const audio = new Audio(url);
    audio.onended = ended;
    audio.onerror = device;
    stopInner = () => { audio.pause(); };
    void audio.play().catch(device);
  };
  const saved = clips.get(key);
  if (saved) { play(saved); return handle.stop; }
  const controller = new AbortController();
  stopInner = () => controller.abort();
  void speechClip(clean, language, { slow, signal: controller.signal }).then((url) => {
    if (stopped) return;
    if (url) play(url); else device();
  });
  return handle.stop;
}
