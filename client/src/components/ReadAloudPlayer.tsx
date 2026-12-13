import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { guessTextLanguage } from "../lib/languageLearning";
import { deviceCanSpeak, serverVoicesMayAnswer, speakOnDevice, speechClip, stopSpeaking } from "../lib/languageSpeech";
import {
  READ_ALOUD_SPEEDS, findSentenceIn, formatClock, loadReadAloudPlace, loadReadAloudSpeed, readAloudSentences, readAloudTimeline,
  saveReadAloudPlace, saveReadAloudSpeed, sentenceAtSecond, skipTarget,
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

type Highlights = { set: (name: string, value: unknown) => void; delete: (name: string) => void };
const highlights = (): Highlights | null => (typeof CSS !== "undefined" && "highlights" in CSS ? (CSS as unknown as { highlights: Highlights }).highlights : null);

/**
 * The floating player for Read aloud: the document is read from where you left it, sentence by
 * sentence, by the account's neural voice when the server has one and the device's own voice otherwise.
 * The sentence being read is marked on the page and kept on screen.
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

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const run = useRef(0);
  const stopDevice = useRef<() => void>(() => undefined);
  const output = useRef<{ kind: "audio" | "device" | null; startedAt: number; pausedAudio: boolean }>({ kind: null, startedAt: 0, pausedAudio: false });
  const lastFound = useRef(0);
  const live = useRef({ at, rate, sentences, language });
  live.current = { at, rate, sentences, language };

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

  /** Marks the sentence on the page and scrolls it into view when it's off screen. */
  const mark = useCallback((index: number) => {
    const store = highlights();
    const root = document.querySelector(`[data-block-editor-conversation-id="${CSS.escape(documentId)}"]`);
    const sentence = live.current.sentences[index];
    if (!root || !sentence) { store?.delete(HIGHLIGHT); return; }
    const scope = root.querySelector(".cm-content") ?? root;
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    const nodes: Array<{ node: Text; start: number }> = [];
    let text = "";
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      nodes.push({ node: node as Text, start: text.length });
      text += (node as Text).data;
    }
    const found = findSentenceIn(text, sentence.text, index === 0 ? 0 : lastFound.current);
    if (!found) { store?.delete(HIGHLIGHT); return; }
    lastFound.current = found.end;
    const locate = (offset: number) => {
      let low = 0, high = nodes.length - 1;
      while (low < high) { const middle = Math.ceil((low + high) / 2); if (nodes[middle].start <= offset) low = middle; else high = middle - 1; }
      return { node: nodes[low].node, offset: Math.min(offset - nodes[low].start, nodes[low].node.data.length) };
    };
    const range = document.createRange();
    const from = locate(found.start), to = locate(found.end);
    range.setStart(from.node, from.offset);
    range.setEnd(to.node, to.offset);
    if (store && typeof (window as unknown as { Highlight?: unknown }).Highlight === "function") {
      store.set(HIGHLIGHT, new (window as unknown as { Highlight: new (range: Range) => unknown }).Highlight(range));
    }
    const box = range.getBoundingClientRect();
    if (box.height && (box.top < 90 || box.bottom > window.innerHeight - 140)) {
      from.node.parentElement?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [documentId]);

  const halt = useCallback(() => {
    run.current += 1;
    stopDevice.current();
    stopDevice.current = () => undefined;
    const element = audioRef.current;
    if (element) { element.onended = null; element.onerror = null; element.pause(); }
    output.current = { kind: null, startedAt: 0, pausedAudio: false };
    setLoading(false);
  }, []);

  const playFrom = useCallback((index: number) => {
    halt();
    const { sentences: list, language: voice, rate: speed } = live.current;
    if (index >= list.length) {
      setPlaying(false); setAt(0); setClock(0); saveReadAloudPlace(documentId, 0); highlights()?.delete(HIGHLIGHT);
      return;
    }
    const token = run.current;
    const sentence = list[index];
    setNoVoice(false);
    setAt(index); setPlaying(true); saveReadAloudPlace(documentId, index);
    mark(index);
    const next = () => { if (run.current === token) playFrom(index + 1); };
    const device = () => {
      if (run.current !== token) return;
      if (!deviceCanSpeak()) { setPlaying(false); setNoVoice(true); return; }
      output.current = { kind: "device", startedAt: performance.now(), pausedAudio: false };
      stopDevice.current = speakOnDevice(sentence.text, voice, speed, (failed) => {
        if (run.current !== token) return;
        // No voice on this device for the page's language: stop here rather than race through the page.
        if (failed) { output.current.kind = null; setPlaying(false); setNoVoice(true); return; }
        next();
      });
    };
    if (!serverVoicesMayAnswer()) { device(); return; }
    // Ask ahead for the next sentences, so the voice doesn't stop to wait between them.
    for (const ahead of list.slice(index + 1, index + 3)) void speechClip(ahead.text, voice);
    setLoading(true);
    void speechClip(sentence.text, voice).then((url) => {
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

  function play() {
    // Phones only let sound start inside a tap: play silence now so the voice may go on by itself after.
    const element = audio();
    if (element && !element.src) { element.src = SILENCE; void element.play().catch(() => undefined); }
    if (deviceCanSpeak()) { try { speechSynthesis.speak(new SpeechSynthesisUtterance("")); } catch { /* No voice. */ } }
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
    setPlaying(false); setAt(0); setClock(0); lastFound.current = 0;
    saveReadAloudPlace(documentId, 0);
    highlights()?.delete(HIGHLIGHT);
  }

  function skip(delta: number) {
    if (!sentences.length) return;
    const target = skipTarget(starts, total, at, elapsed() / rate, delta, rate);
    if (playing) playFrom(target);
    else { halt(); setAt(target); saveReadAloudPlace(documentId, target); mark(target); }
  }

  function changeSpeed() {
    const next = READ_ALOUD_SPEEDS[(READ_ALOUD_SPEEDS.indexOf(rate as typeof READ_ALOUD_SPEEDS[number]) + 1) % READ_ALOUD_SPEEDS.length];
    setRate(next); saveReadAloudSpeed(next);
    live.current.rate = next;
    if (audioRef.current) audioRef.current.playbackRate = next;
    // The device's voice takes a new speed only from the next sentence: start this one again at it.
    if (playing && output.current.kind === "device") playFrom(at);
  }

  function seek(index: number) {
    if (playing) playFrom(index);
    else { halt(); setAt(index); saveReadAloudPlace(documentId, index); mark(index); }
  }

  // The time shown moves while a sentence is read.
  useEffect(() => {
    if (!playing) { setClock(starts[at] ?? 0); return undefined; }
    const tick = () => setClock((starts[at] ?? 0) + Math.min(elapsed(), (starts[at + 1] ?? total) - (starts[at] ?? 0)));
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [playing, at, starts, total, elapsed]);

  // Headphone and lock-screen buttons work the player too.
  const controls = useRef({ play, pause, skip });
  controls.current = { play, pause, skip };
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
  const icon = (path: string, label?: string) => <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={path} />{label ? <text x="12" y="15.6" textAnchor="middle">{label}</text> : null}
  </svg>;
  const BACK = "M12 4a8 8 0 1 1-7.4 5h2.2A6 6 0 1 0 12 6v3L7.5 5 12 1z";
  const FORWARD = "M12 4a8 8 0 1 0 7.4 5h-2.2A6 6 0 1 1 12 6v3l4.5-4L12 1z";

  return createPortal(<div className="read-aloud-player" role="region" aria-label={`Read aloud: ${title || "Untitled"}`}>
    <div className="read-aloud-top">
      <span className="read-aloud-title" title={title}>{title || "Untitled"}</span>
      <span className="read-aloud-time" aria-live="off">{empty ? "Nothing to read" : noVoice ? "No voice to read with on this device" : loading && playing ? "Loading voice…" : `${formatClock(clock / rate)} / ${formatClock(shownTotal)}`}</span>
      <button type="button" className="read-aloud-close" aria-label="Close Read aloud" title="Close" onClick={() => { halt(); onClose(); }}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6 10.6 12 5 6.4z" /></svg>
      </button>
    </div>
    <input type="range" className="read-aloud-progress" min={0} max={Math.max(0, sentences.length - 1)} step={1} value={at} disabled={empty}
      aria-label="Place in the document" aria-valuetext={`Sentence ${at + 1} of ${sentences.length}`}
      style={{ ["--read-aloud-done" as string]: `${sentences.length > 1 ? (sentenceAtSecond(starts, clock) / (sentences.length - 1)) * 100 : 0}%` }}
      onChange={(event) => seek(Number(event.currentTarget.value))} />
    <div className="read-aloud-controls">
      <button type="button" className="read-aloud-speed" aria-label={`Speed ${rate}×. Change speed`} title="Speed" onClick={changeSpeed}>{rate}×</button>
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
