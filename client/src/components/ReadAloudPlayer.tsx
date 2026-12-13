import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { guessTextLanguage, languageName } from "../lib/languageLearning";
import { deviceCanSpeak, deviceVoicesFor, serverVoicesMayAnswer, speakOnDevice, speechClip, stopSpeaking } from "../lib/languageSpeech";
import {
  MAX_SPEED, MIN_SPEED, READ_ALOUD_SPEEDS, findSentenceIn, formatClock, jumpTarget, loadFollowAlong, loadReadAloudPlace, loadReadAloudSpeed,
  loadVoicePick, naturalVoicesFor, readAloudSentences, readAloudTimeline, saveFollowAlong, saveReadAloudPlace, saveReadAloudSpeed,
  saveVoicePick, sentenceAtSecond, skipTarget,
} from "../lib/readAloud";
import "./ReadAloudPlayer.css";

export interface ReadAloudPlayerProps {
  documentId: string;
  title: string;
  blocks: ReadonlyArray<{ id: string; content: string }>;
  /** The page's language when it is known (a Language learning page); otherwise it is guessed from the text. */
  language?: string;
  onClose: () => void;
}

/** A silent clip played inside the first tap, so phones let the player go on to the next sentence by itself. */
const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";
const HIGHLIGHT = "read-aloud-sentence";
const SLEEP_MINUTES = [15, 30, 60] as const;

type Highlights = { set: (name: string, value: unknown) => void; delete: (name: string) => void };
const highlights = (): Highlights | null => (typeof CSS !== "undefined" && "highlights" in CSS ? (CSS as unknown as { highlights: Highlights }).highlights : null);
type Sleep = { kind: "minutes"; until: number; minutes: number } | { kind: "section"; section: number } | null;

/** The page's text as one string, with where each text node starts in it. */
function pageText(scope: Element) {
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  const nodes: Array<{ node: Text; start: number }> = [];
  let text = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    nodes.push({ node: node as Text, start: text.length });
    text += (node as Text).data;
  }
  const locate = (offset: number) => {
    let low = 0, high = nodes.length - 1;
    while (low < high) { const middle = Math.ceil((low + high) / 2); if (nodes[middle].start <= offset) low = middle; else high = middle - 1; }
    return { node: nodes[low].node, offset: Math.min(offset - nodes[low].start, nodes[low].node.data.length) };
  };
  const offsetOf = (node: Node, offset: number) => { const found = nodes.find((entry) => entry.node === node); return found ? found.start + offset : -1; };
  return { text, nodes, locate, offsetOf };
}

/**
 * The floating player for Read aloud: the document is read from where you left it, sentence by
 * sentence, by a natural (neural) voice when the server has one and the device's own voice otherwise.
 * Tapping its top row opens its settings: the voice, speed, a sleep timer, skipping by paragraph or
 * section, and whether the page follows along; while they are open, tapping a sentence reads from there.
 */
export default function ReadAloudPlayer({ documentId, title, blocks, language: knownLanguage, onClose }: ReadAloudPlayerProps) {
  const language = useMemo(() => knownLanguage
    || guessTextLanguage(blocks.map((block) => block.content).join("\n").slice(0, 6000))
    || (typeof navigator !== "undefined" && navigator.language) || "en", [knownLanguage, blocks]);
  const sentences = useMemo(() => readAloudSentences(blocks, language), [blocks, language]);
  const { starts, total } = useMemo(() => readAloudTimeline(sentences), [sentences]);
  const [at, setAt] = useState(() => Math.min(loadReadAloudPlace(documentId), Math.max(0, sentences.length - 1)));
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(loadReadAloudSpeed);
  const [clock, setClock] = useState(0);
  const [loading, setLoading] = useState(false);
  const [noVoice, setNoVoice] = useState(false);
  const [open, setOpen] = useState(false);
  const [voicePick, setVoicePick] = useState(() => loadVoicePick(language));
  const [follow, setFollow] = useState(loadFollowAlong);
  const [sleep, setSleep] = useState<Sleep>(null);
  const [deviceVoices, setDeviceVoices] = useState<SpeechSynthesisVoice[]>(() => deviceVoicesFor(language));
  const naturalVoices = naturalVoicesFor(language);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const run = useRef(0);
  const stopDevice = useRef<() => void>(() => undefined);
  const output = useRef<{ kind: "audio" | "device" | null; startedAt: number; pausedAudio: boolean }>({ kind: null, startedAt: 0, pausedAudio: false });
  const lastFound = useRef(0);
  const live = useRef({ at, rate, sentences, language, voicePick, follow, sleep });
  live.current = { at, rate, sentences, language, voicePick, follow, sleep };

  useEffect(() => { setVoicePick(loadVoicePick(language)); setDeviceVoices(deviceVoicesFor(language)); }, [language]);
  // Some browsers list their voices only after a moment.
  useEffect(() => {
    if (!deviceCanSpeak()) return undefined;
    const update = () => setDeviceVoices(deviceVoicesFor(language));
    try { speechSynthesis.addEventListener?.("voiceschanged", update); } catch { /* No event. */ }
    return () => { try { speechSynthesis.removeEventListener?.("voiceschanged", update); } catch { /* No event. */ } };
  }, [language]);

  const audio = () => {
    if (!audioRef.current && typeof Audio !== "undefined") audioRef.current = new Audio();
    return audioRef.current;
  };

  /** Seconds into the current sentence, at normal speed. */
  const elapsed = useCallback(() => {
    const { kind, startedAt } = output.current;
    if (kind === "audio" && audioRef.current) return audioRef.current.currentTime;
    if (kind === "device" && startedAt) return ((performance.now() - startedAt) / 1000) * live.current.rate;
    return 0;
  }, []);

  const scopeOf = useCallback(() => {
    const root = document.querySelector(`[data-block-editor-conversation-id="${CSS.escape(documentId)}"]`);
    return root ? root.querySelector(".cm-content") ?? root : null;
  }, [documentId]);

  /** Marks the sentence on the page and scrolls it into view when it's off screen. */
  const mark = useCallback((index: number) => {
    const store = highlights();
    const scope = scopeOf();
    const sentence = live.current.sentences[index];
    if (!live.current.follow || !scope || !sentence) { store?.delete(HIGHLIGHT); return; }
    const page = pageText(scope);
    const found = page.nodes.length ? findSentenceIn(page.text, sentence.text, index === 0 ? 0 : lastFound.current) : null;
    if (!found) { store?.delete(HIGHLIGHT); return; }
    lastFound.current = found.end;
    const range = document.createRange();
    const from = page.locate(found.start), to = page.locate(found.end);
    range.setStart(from.node, from.offset);
    range.setEnd(to.node, to.offset);
    if (store && typeof (window as unknown as { Highlight?: unknown }).Highlight === "function") {
      store.set(HIGHLIGHT, new (window as unknown as { Highlight: new (range: Range) => unknown }).Highlight(range));
    }
    const box = range.getBoundingClientRect();
    const playerTop = document.querySelector(".read-aloud-player")?.getBoundingClientRect().top ?? window.innerHeight - 140;
    if (box.height && (box.top < 90 || box.bottom > playerTop - 12)) {
      from.node.parentElement?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [scopeOf]);

  const halt = useCallback(() => {
    run.current += 1;
    stopDevice.current();
    stopDevice.current = () => undefined;
    const element = audioRef.current;
    if (element) { element.onended = null; element.onerror = null; element.pause(); }
    output.current = { kind: null, startedAt: 0, pausedAudio: false };
    setLoading(false);
  }, []);

  /** Reads from sentence `index` on; with `once`, only that sentence (to hear a voice). */
  const playFrom = useCallback((index: number, once = false) => {
    halt();
    const { sentences: list, language: speech, rate: speed, voicePick: pick, sleep: timer } = live.current;
    if (index >= list.length) {
      setPlaying(false); setAt(0); setClock(0); saveReadAloudPlace(documentId, 0); highlights()?.delete(HIGHLIGHT); setSleep(null);
      return;
    }
    const sentence = list[index];
    // The sleep timer stops between sentences: at its time, or where the next section begins.
    if (!once && index > live.current.at && ((timer?.kind === "minutes" && Date.now() >= timer.until) || (timer?.kind === "section" && sentence.section !== timer.section))) {
      setPlaying(false); setAt(index); saveReadAloudPlace(documentId, index); setSleep(null);
      return;
    }
    const token = run.current;
    setNoVoice(false);
    setAt(index); setPlaying(true); saveReadAloudPlace(documentId, index);
    mark(index);
    const next = () => { if (run.current !== token) return; if (once) { setPlaying(false); output.current.kind = null; } else playFrom(index + 1); };
    const device = () => {
      if (run.current !== token) return;
      if (!deviceCanSpeak()) { setPlaying(false); setNoVoice(true); return; }
      output.current = { kind: "device", startedAt: performance.now(), pausedAudio: false };
      stopDevice.current = speakOnDevice(sentence.text, speech, speed, (failed) => {
        if (run.current !== token) return;
        // No voice on this device for the page's language: stop here rather than race through the page.
        if (failed) { output.current.kind = null; setPlaying(false); setNoVoice(true); return; }
        next();
      }, pick.startsWith("device:") ? pick.slice(7) : undefined);
    };
    if (pick.startsWith("device:") || !serverVoicesMayAnswer()) { device(); return; }
    const natural = pick.startsWith("natural:") ? pick.slice(8) : undefined;
    // Ask ahead for the next sentences, so the voice doesn't stop to wait between them.
    if (!once) for (const ahead of list.slice(index + 1, index + 3)) void speechClip(ahead.text, speech, { voice: natural });
    setLoading(true);
    void speechClip(sentence.text, speech, { voice: natural }).then((url) => {
      if (run.current !== token) return;
      setLoading(false);
      const element = url ? audio() : null;
      if (!url || !element) { device(); return; }
      element.onended = next;
      element.onerror = device;
      element.src = url;
      element.playbackRate = live.current.rate;
      output.current = { kind: "audio", startedAt: performance.now(), pausedAudio: false };
      void element.play().catch(device);
    });
  }, [documentId, halt, mark]);

  /** Phones only let sound start inside a tap: play silence now so the voice may go on by itself after. */
  function unlock() {
    const element = audio();
    if (element && !element.src) { element.src = SILENCE; void element.play().catch(() => undefined); }
    if (deviceCanSpeak()) { try { speechSynthesis.speak(new SpeechSynthesisUtterance("")); } catch { /* No voice. */ } }
  }

  function play() {
    unlock();
    const element = audioRef.current;
    if (output.current.pausedAudio && element) {
      output.current.pausedAudio = false;
      element.playbackRate = rate;
      void element.play().then(() => setPlaying(true), () => playFrom(at));
      setPlaying(true);
      return;
    }
    playFrom(at);
  }

  function pause() {
    const element = audioRef.current;
    if (output.current.kind === "audio" && element && !element.paused) {
      element.pause();
      output.current.pausedAudio = true;
      setPlaying(false);
      return;
    }
    // The device's voice can't pause cleanly everywhere, so it picks up again at the start of the sentence.
    halt();
    setPlaying(false);
  }

  function stop() {
    halt();
    setPlaying(false); setAt(0); setClock(0); lastFound.current = 0; setSleep(null);
    saveReadAloudPlace(documentId, 0);
    highlights()?.delete(HIGHLIGHT);
  }

  /** Goes to a sentence: reading on from it while playing, else waiting there. */
  function goTo(index: number) {
    if (playing) { playFrom(index); return; }
    halt(); setAt(index); saveReadAloudPlace(documentId, index); mark(index);
  }

  function skip(delta: number) {
    if (sentences.length) goTo(skipTarget(starts, total, at, elapsed() / rate, delta, rate));
  }

  function changeSpeed(next: number) {
    const speed = Math.round(Math.min(MAX_SPEED, Math.max(MIN_SPEED, next)) * 100) / 100;
    setRate(speed); saveReadAloudSpeed(speed);
    live.current.rate = speed;
    if (audioRef.current) audioRef.current.playbackRate = speed;
  }
  /** The device's voice takes a new speed only from the next sentence: start this one again at it. */
  function speedSettled() { if (playing && output.current.kind === "device") playFrom(at); }
  function stepSpeed() {
    const next = READ_ALOUD_SPEEDS.find((speed) => speed > rate + 0.001) ?? READ_ALOUD_SPEEDS[0];
    changeSpeed(next); speedSettled();
  }

  function pickVoice(pick: string) {
    setVoicePick(pick); saveVoicePick(language, pick);
    live.current.voicePick = pick;
    unlock();
    // Hear it at once: reading carries on in the new voice, or this sentence is read as a sample.
    playFrom(at, !playing);
  }

  function changeFollow(on: boolean) {
    setFollow(on); saveFollowAlong(on);
    live.current.follow = on;
    if (on) mark(at); else highlights()?.delete(HIGHLIGHT);
  }

  // Headphone and lock-screen buttons work the player too; the sleep timer pauses through these as well.
  const controls = useRef({ play, pause, skip });
  controls.current = { play, pause, skip };

  // The time shown moves while a sentence is read; the sleep timer is checked as it does.
  useEffect(() => {
    if (!playing) { setClock(starts[at] ?? 0); return undefined; }
    const tick = () => {
      setClock((starts[at] ?? 0) + Math.min(elapsed(), (starts[at + 1] ?? total) - (starts[at] ?? 0)));
      const timer = live.current.sleep;
      if (timer?.kind === "minutes" && Date.now() >= timer.until) { controls.current.pause(); setSleep(null); }
    };
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [playing, at, starts, total, elapsed]);

  // While the settings are open, tapping a sentence on the page reads from there.
  useEffect(() => {
    if (!open) return undefined;
    function onClick(event: MouseEvent) {
      const scope = scopeOf();
      const target = event.target instanceof Element ? event.target : null;
      if (!scope || !target || !scope.contains(target) || target.closest("a, button, input, textarea")) return;
      const point = (document as unknown as { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null }).caretPositionFromPoint?.(event.clientX, event.clientY);
      const range = point ? null : document.caretRangeFromPoint?.(event.clientX, event.clientY);
      const node = point?.offsetNode ?? range?.startContainer, offset = point?.offset ?? range?.startOffset ?? 0;
      if (!node) return;
      const page = pageText(scope);
      const clicked = page.offsetOf(node, offset);
      if (clicked < 0) return;
      let from = 0;
      for (const sentence of live.current.sentences) {
        const found = findSentenceIn(page.text, sentence.text, from);
        if (!found || found.start < from) continue;
        if (found.start > clicked) break;
        from = found.end;
        if (clicked < found.end) {
          event.preventDefault(); event.stopPropagation();
          unlock();
          lastFound.current = found.start;
          playFrom(sentence.index);
          return;
        }
      }
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [open, scopeOf, playFrom]);

  useEffect(() => {
    const session = typeof navigator !== "undefined" ? navigator.mediaSession : undefined;
    if (!session) return undefined;
    try {
      if (typeof MediaMetadata !== "undefined") session.metadata = new MediaMetadata({ title: title || "Untitled", artist: "Margin Chat" });
      session.setActionHandler("play", () => controls.current.play());
      session.setActionHandler("pause", () => controls.current.pause());
      session.setActionHandler("seekbackward", () => controls.current.skip(-10));
      session.setActionHandler("seekforward", () => controls.current.skip(10));
    } catch { /* Not every browser knows every action. */ }
    return () => {
      try { for (const action of ["play", "pause", "seekbackward", "seekforward"] as const) session.setActionHandler(action, null); } catch { /* Nothing set. */ }
    };
  }, [title]);

  // The page gets room at its end, so its last lines can scroll above the player.
  useEffect(() => {
    document.body.classList.add("is-reading-aloud");
    return () => document.body.classList.remove("is-reading-aloud");
  }, []);

  // Closing the player, or opening it on another document, stops the voice.
  useEffect(() => () => { halt(); stopSpeaking(); highlights()?.delete(HIGHLIGHT); }, [documentId, halt]);

  const shownTotal = total / rate;
  const empty = !sentences.length;
  const speedLabel = `${rate.toFixed(2).replace(/\.?0+$/u, "")}×`;
  const icon = (path: string, label?: string) => <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={path} />{label ? <text x="12" y="15.6" textAnchor="middle">{label}</text> : null}
  </svg>;
  const BACK = "M12 4a8 8 0 1 1-7.4 5h2.2A6 6 0 1 0 12 6v3L7.5 5 12 1z";
  const FORWARD = "M12 4a8 8 0 1 0 7.4 5h-2.2A6 6 0 1 1 12 6v3l4.5-4L12 1z";
  const naturalOn = serverVoicesMayAnswer();
  const defaultName = naturalOn && naturalVoices[0] ? naturalVoices[0].name : "This device's voice";
  const pickedName = voicePick.startsWith("natural:") ? naturalVoices.find((voice) => voice.id === voicePick.slice(8))?.name
    : voicePick.startsWith("device:") ? deviceVoices.find((voice) => voice.voiceURI === voicePick.slice(7))?.name : undefined;
  const sleepLeft = sleep?.kind === "minutes" ? Math.max(0, Math.ceil((sleep.until - Date.now()) / 60_000)) : 0;
  const voiceRow = (pick: string, name: string, detail: string) => <button key={pick || "default"} type="button" role="radio" aria-checked={voicePick === pick}
    className="read-aloud-voice" onClick={() => pickVoice(pick)} title="Pick this voice and hear it">
    <span className="read-aloud-voice-name">{name}</span><span className="read-aloud-voice-detail">{detail}</span>
  </button>;

  return createPortal(<div className={`read-aloud-player${open ? " is-open" : ""}`} role="region" aria-label={`Read aloud: ${title || "Untitled"}`}>
    <div className="read-aloud-top">
      <button type="button" className="read-aloud-expand" aria-expanded={open} aria-controls="read-aloud-settings"
        title={open ? "Hide voice and settings" : "Voice, speed, sleep timer and more"} onClick={() => setOpen((value) => !value)}>
        <span className="read-aloud-title">{title || "Untitled"}</span>
        <span className="read-aloud-time" aria-live="off">{empty ? "Nothing to read" : noVoice ? "No voice to read with on this device" : loading && playing ? "Loading voice…"
          : `${formatClock(clock / rate)} / ${formatClock(shownTotal)}${sleep ? sleep.kind === "minutes" ? ` · sleep ${sleepLeft} min` : " · sleep at section end" : ""}`}</span>
        <svg className="read-aloud-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M7.4 15.4 12 10.8l4.6 4.6L18 14l-6-6-6 6z" /></svg>
      </button>
      <button type="button" className="read-aloud-close" aria-label="Close Read aloud" title="Close" onClick={() => { halt(); onClose(); }}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6 10.6 12 5 6.4z" /></svg>
      </button>
    </div>
    {open ? <div id="read-aloud-settings" className="read-aloud-settings">
      <p className="read-aloud-tip">Tap a sentence on the page to read from there. Natural voices sound like a person; device voices work offline.</p>
      <section aria-labelledby="read-aloud-voice-heading">
        <h3 id="read-aloud-voice-heading">Voice <span>{languageName(language.split("-")[0]) || language}{pickedName ? ` · ${pickedName}` : ""}</span></h3>
        <div role="radiogroup" aria-labelledby="read-aloud-voice-heading" className="read-aloud-voices">
          {voiceRow("", "Automatic", defaultName)}
          {naturalOn ? naturalVoices.map((voice) => voiceRow(`natural:${voice.id}`, voice.name, voice.detail)) : null}
          {deviceVoices.slice(0, 12).map((voice) => voiceRow(`device:${voice.voiceURI}`, voice.name.replace(/\s*\(.*\)\s*$/u, ""), `device · ${voice.lang}`))}
        </div>
      </section>
      <section>
        <h3 id="read-aloud-speed-heading">Speed <span>{speedLabel}</span></h3>
        <input type="range" className="read-aloud-speed-slider" min={MIN_SPEED} max={MAX_SPEED} step={0.05} value={rate} aria-labelledby="read-aloud-speed-heading"
          onChange={(event) => changeSpeed(Number(event.currentTarget.value))} onPointerUp={speedSettled} onKeyUp={speedSettled} />
      </section>
      <section>
        <h3>Skip</h3>
        <div className="read-aloud-chips">
          <button type="button" disabled={empty} onClick={() => goTo(jumpTarget(sentences, at, "section", -1))}>⇤ Section</button>
          <button type="button" disabled={empty} onClick={() => goTo(jumpTarget(sentences, at, "paragraph", -1))}>← Paragraph</button>
          <button type="button" disabled={empty} onClick={() => goTo(jumpTarget(sentences, at, "paragraph", 1))}>Paragraph →</button>
          <button type="button" disabled={empty} onClick={() => goTo(jumpTarget(sentences, at, "section", 1))}>Section ⇥</button>
        </div>
      </section>
      <section>
        <h3>Sleep timer</h3>
        <div className="read-aloud-chips" role="radiogroup" aria-label="Sleep timer">
          <button type="button" role="radio" aria-checked={!sleep} onClick={() => setSleep(null)}>Off</button>
          {SLEEP_MINUTES.map((minutes) => <button key={minutes} type="button" role="radio" aria-checked={sleep?.kind === "minutes" && sleep.minutes === minutes}
            onClick={() => setSleep({ kind: "minutes", minutes, until: Date.now() + minutes * 60_000 })}>{minutes} min</button>)}
          <button type="button" role="radio" aria-checked={sleep?.kind === "section"} disabled={empty}
            onClick={() => setSleep({ kind: "section", section: sentences[at]?.section ?? 0 })}>End of section</button>
        </div>
      </section>
      <label className="read-aloud-switch">
        <input type="checkbox" checked={follow} onChange={(event) => changeFollow(event.currentTarget.checked)} />
        <span>Follow along<small>Mark the sentence being read and scroll the page with it</small></span>
      </label>
    </div> : null}
    <input type="range" className="read-aloud-progress" min={0} max={Math.max(0, sentences.length - 1)} step={1} value={at} disabled={empty}
      aria-label="Place in the document" aria-valuetext={`Sentence ${at + 1} of ${sentences.length}`}
      style={{ ["--read-aloud-done" as string]: `${sentences.length > 1 ? (sentenceAtSecond(starts, clock) / (sentences.length - 1)) * 100 : 0}%` }}
      onChange={(event) => goTo(Number(event.currentTarget.value))} />
    <div className="read-aloud-controls">
      <button type="button" className="read-aloud-speed" aria-label={`Speed ${speedLabel}. Change speed`} title="Speed" onClick={stepSpeed}>{speedLabel}</button>
      <button type="button" aria-label="Back 30 seconds" title="Back 30 seconds" disabled={empty} onClick={() => skip(-30)}>{icon(BACK, "30")}</button>
      <button type="button" aria-label="Back 10 seconds" title="Back 10 seconds" disabled={empty} onClick={() => skip(-10)}>{icon(BACK, "10")}</button>
      <button type="button" className="read-aloud-play" aria-label={playing ? "Pause" : "Play"} title={playing ? "Pause" : "Play"} disabled={empty}
        onClick={() => playing ? pause() : play()}>
        {playing ? icon("M7 5h3.5v14H7zM13.5 5H17v14h-3.5z") : icon("M8 5.2v13.6L19 12z")}
      </button>
      <button type="button" aria-label="Forward 10 seconds" title="Forward 10 seconds" disabled={empty} onClick={() => skip(10)}>{icon(FORWARD, "10")}</button>
      <button type="button" aria-label="Forward 30 seconds" title="Forward 30 seconds" disabled={empty} onClick={() => skip(30)}>{icon(FORWARD, "30")}</button>
      <button type="button" aria-label="Stop" title="Stop and go back to the start" disabled={empty} onClick={stop}>{icon("M6.5 6.5h11v11h-11z")}</button>
    </div>
  </div>, document.body);
}
