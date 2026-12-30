import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { isHiddenFromAI, type AppState } from "@margin-chat/workspace-contracts";
import {
  applyRediscoverAnswer, dayNumber, readRediscoverLevel, pickRediscoverNote, readRediscoverLog, readRediscoverOn, rediscoverDueToday,
  saveRediscoverLog, saveRediscoverOn, subscribeRediscoverOn, type RediscoverAnswer, type RediscoverPick,
} from "../lib/rediscover";
import { TAB_GAPS, pickSavedTab, type SavedTabPick } from "../lib/savedTabs";
import { interfaceSettingsLoaded, onInterfaceSettingsLoaded } from "../lib/interfaceSettings";
import { buildRelatedIndex } from "../lib/relatedBeside";
import { findConnectionPair, type ConnectionPair } from "../lib/connections";
import { readFeatures, setFeature, useFeature } from "../lib/features";
import "./RediscoverCard.css";

/** Long enough that the app has settled and the person has seen where they are. */
const SHOW_AFTER_MS = 4000;
/** An unanswered card leaves by itself, counted as no answer. */
const HIDE_AFTER_MS = 60_000;
/** While something else asks for attention, the card checks again this often. */
const WAIT_AGAIN_MS = 5000;
/** It comes when the person pauses: this long without typing, clicking or scrolling. */
export const REDISCOVER_PAUSE_MS = 8000;
const ACTIVITY_EVENTS = ["keydown", "pointerdown", "wheel", "touchstart"] as const;
let lastActivityAt = Date.now();
if (typeof window !== "undefined") {
  for (const type of ACTIVITY_EVENTS) window.addEventListener(type, () => { lastActivityAt = Date.now(); }, { capture: true, passive: true });
}
/** Whether the person is in the middle of something (typed, clicked or scrolled within the last few seconds). */
export function rediscoverInterrupts(now = Date.now(), lastActivity = lastActivityAt) {
  return now - lastActivity < REDISCOVER_PAUSE_MS;
}

/**
 * One thing at a time: the card waits while a page tip, the phone's open sidebar, a note sheet,
 * search or a dialog is showing, so it never covers them (on a phone it would sit right over them).
 */
export const REDISCOVER_WAITS_FOR = ".feature-hint, .workspace-mobile-backdrop, .note-sheet, .vault-search-backdrop, [role=dialog][aria-modal=true]";
export function rediscoverShouldWait(root: ParentNode = document) {
  return !!root.querySelector(REDISCOVER_WAITS_FOR);
}

/**
 * On a phone, the keyboard is up while the caret is in a page, a note or a box, and the card would
 * sit right over what is being written (a tap on that text then hit Open). It waits until editing stops.
 */
export function rediscoverWaitsForKeyboard(active: Element | null = typeof document === "undefined" ? null : document.activeElement,
  phone = typeof window !== "undefined" && !!window.matchMedia?.("(max-width: 720px) and (pointer: coarse)").matches) {
  if (!phone || !active) return false;
  return (active as HTMLElement).isContentEditable || active.getAttribute("contenteditable") === "true" || /^(INPUT|TEXTAREA|SELECT)$/u.test(active.tagName);
}

const FEEDBACK: Partial<Record<RediscoverAnswer, string>> = {
  glad: "It will come back later, a little further apart each time.",
  notNow: "It will come back in about two weeks.",
  stop: "This note won't come back.",
};

export function useRediscoverOn() {
  return useSyncExternalStore(subscribeRediscoverOn, readRediscoverOn, () => true);
}

export function useRediscoverLevel() {
  return useSyncExternalStore(subscribeRediscoverOn, readRediscoverLevel, () => "open" as const);
}

/**
 * Whether today's card is a pair (Connection questions on): every other day, or any day there is
 * no single note to bring back.
 */
export function pairDay(today: number) {
  return today % 2 === 0;
}

/**
 * The Rediscover card: once a day at most, one older note that seems to matter, with four answers
 * that set when it comes back. See lib/rediscover.ts for how the note and the timing are chosen.
 * With Connection questions on, some days it is two older notes that never link but share an idea
 * (lib/connections.ts), and "Ask how they connect" opens both and has the AI ask how.
 */
export default function RediscoverCard({ ready, state, activeId, onOpen, onConnectPair, onFinishTab }: {
  /** The vault is read and the workspace can be used. */
  ready: boolean;
  state: Pick<AppState, "conversations">;
  activeId: string;
  onOpen: (conversationId: string, blockId?: string) => void;
  /** Opens the first note with the second beside it, and asks the AI how they connect. */
  onConnectPair?: (pair: ConnectionPair) => void;
  /** Ticks a page off in the Saved tabs document. */
  onFinishTab?: (conversationId: string, url: string) => void;
}) {
  const on = useRediscoverOn();
  const connections = useFeature("connections");
  const [pick, setPick] = useState<RediscoverPick | null>(null);
  const [pair, setPair] = useState<ConnectionPair | null>(null);
  const [tab, setTab] = useState<SavedTabPick | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [settingsLoaded, setSettingsLoaded] = useState(interfaceSettingsLoaded);
  const tried = useRef(false);
  const held = useRef(new Set<string>());
  const latest = useRef({ state, activeId });
  latest.current = { state, activeId };
  const onConnectPairRef = useRef(onConnectPair);
  onConnectPairRef.current = onConnectPair;

  useEffect(() => onInterfaceSettingsLoaded(() => setSettingsLoaded(true)), []);

  // Wait for the account's answers, so another device's card or "Stop showing" counts here too.
  useEffect(() => {
    if (!ready || !on || !settingsLoaded || tried.current) return;
    let timer = 0;
    const attempt = () => {
      if (rediscoverShouldWait() || rediscoverWaitsForKeyboard()) { timer = window.setTimeout(attempt, WAIT_AGAIN_MS); return; }
      // Never in the middle of writing or reading: it waits for a pause.
      if (rediscoverInterrupts()) { timer = window.setTimeout(attempt, 1000); return; }
      tried.current = true;
      const now = Date.now();
      const today = dayNumber(now);
      const log = readRediscoverLog();
      if (!rediscoverDueToday(log, today)) return;
      const { state: current, activeId: active } = latest.current;
      const page = pickSavedTab(current, log, now);
      const showPage = () => { saveRediscoverLog({ ...log, shown: today }); setTab(page); };
      // Still one card a day: a page left in the browser and a note take turns.
      if (page && !pairDay(today)) { showPage(); return; }
      const next = pickRediscoverNote({ state: current, log, now, skipIds: [active] });
      if (readFeatures().connections && onConnectPairRef.current && (!next || pairDay(today))) {
        const skip = new Set([active, ...Object.values(current.conversations).filter((doc) => isHiddenFromAI(doc)).map((doc) => doc.id)]);
        const found = findConnectionPair({ index: buildRelatedIndex(current, now), state: current, log, now, skip });
        if (found) { saveRediscoverLog({ ...log, shown: today }); setPair(found); return; }
      }
      if (!next) { if (page) showPage(); return; }
      saveRediscoverLog({ ...log, shown: today });
      setPick(next);
    };
    timer = window.setTimeout(attempt, SHOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [ready, on, settingsLoaded]);

  function answerPair(kind: RediscoverAnswer) {
    if (!pair) return;
    const today = dayNumber(Date.now());
    saveRediscoverLog(applyRediscoverAnswer(applyRediscoverAnswer(readRediscoverLog(), pair.a.id, kind, today), pair.b.id, kind, today));
    if (kind === "open") { setPair(null); onConnectPair?.(pair); return; }
    const message = kind === "notNow" ? "These two will come back in about two weeks." : null;
    if (!message) { setPair(null); return; }
    setFeedback(message);
    window.setTimeout(() => { setPair(null); setFeedback(null); }, 2600);
  }

  function answerTab(kind: RediscoverAnswer) {
    if (!tab) return;
    saveRediscoverLog(applyRediscoverAnswer(readRediscoverLog(), tab.key, kind, dayNumber(Date.now()), TAB_GAPS));
    if (kind === "stop") onFinishTab?.(tab.conversationId, tab.url);
    const message = kind === "stop" ? "Ticked off in your Saved tabs." : kind === "notNow" ? "It will come back in a few days." : null;
    if (!message) { setTab(null); return; }
    setFeedback(message);
    window.setTimeout(() => { setTab(null); setFeedback(null); }, 2600);
  }

  function answer(kind: RediscoverAnswer) {
    if (tab) { answerTab(kind); return; }
    if (pair) { answerPair(kind); return; }
    if (!pick) return;
    saveRediscoverLog(applyRediscoverAnswer(readRediscoverLog(), pick.id, kind, dayNumber(Date.now())));
    if (kind === "open") { setPick(null); onOpen(pick.id, pick.blockId); return; }
    const message = FEEDBACK[kind];
    if (!message) { setPick(null); return; }
    setFeedback(message);
    window.setTimeout(() => { setPick(null); setFeedback(null); }, 2600);
  }

  // Leaves by itself when it isn't answered, unless the pointer or focus is on it.
  const answerRef = useRef(answer);
  answerRef.current = answer;
  useEffect(() => {
    if ((!pick && !pair && !tab) || feedback) return;
    let timer = 0;
    const check = () => {
      if (held.current.size) timer = window.setTimeout(check, 10_000);
      else answerRef.current("ignored");
    };
    timer = window.setTimeout(check, HIDE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [pick, pair, tab, feedback]);

  const hold = (reason: string) => { held.current.add(reason); };
  const release = (reason: string) => { held.current.delete(reason); };

  function turnOff() {
    saveRediscoverOn(false);
    setFeedback("Rediscover is off. Turn it back on in Settings → Editor & look.");
    window.setTimeout(() => { setPick(null); setTab(null); setFeedback(null); }, 4000);
  }

  function turnOffConnections() {
    setFeature("connections", false);
    setFeedback("Connection questions are off. Turn them back on in Settings → Features.");
    window.setTimeout(() => { setPair(null); setFeedback(null); }, 4000);
  }

  if (pair && (on && (connections || feedback))) {
    return (
      <aside className="rediscover-card is-pair" aria-labelledby="rediscover-pair-title"
        onPointerEnter={() => hold("hover")} onPointerLeave={() => release("hover")}
        onFocus={() => hold("focus")} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) release("focus"); }}>
        <div className="rediscover-card-head">
          <span className="rediscover-card-eyebrow" id="rediscover-pair-title">Two notes that might connect</span>
          <button type="button" className="rediscover-card-close" aria-label="Close" onClick={() => answer("ignored")}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        </div>
        <div className="rediscover-card-pair">
          <button type="button" className="rediscover-card-title" onClick={() => { setPair(null); onOpen(pair.a.id); }}>
            {pair.a.title}{pair.a.when ? <span className="rediscover-card-pair-when">{pair.a.when}</span> : null}
          </button>
          <span className="rediscover-card-and" aria-hidden="true">and</span>
          <button type="button" className="rediscover-card-title" onClick={() => { setPair(null); onOpen(pair.b.id); }}>
            {pair.b.title}{pair.b.when ? <span className="rediscover-card-pair-when">{pair.b.when}</span> : null}
          </button>
        </div>
        <p className="rediscover-card-question">They never link to each other, but both mention {joinShared(pair.shared)}. How might they connect?</p>
        {feedback ? <p className="rediscover-card-feedback" role="status">{feedback}</p> : (
          <div className="rediscover-card-actions">
            <button type="button" className="rediscover-card-action is-primary" onClick={() => answer("open")}>Ask how they connect</button>
            <button type="button" className="rediscover-card-action" onClick={() => answer("notNow")}>Not now</button>
          </div>
        )}
        {feedback ? null : (
          <div className="rediscover-card-footer">
            <button type="button" className="rediscover-card-off" onClick={turnOffConnections}>Turn off connection questions</button>
          </div>
        )}
      </aside>
    );
  }
  if (tab && (on || feedback)) {
    return (
      <aside className="rediscover-card is-page" aria-labelledby="rediscover-page-title"
        onPointerEnter={() => hold("hover")} onPointerLeave={() => release("hover")}
        onFocus={() => hold("focus")} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) release("focus"); }}>
        <div className="rediscover-card-head">
          <span className="rediscover-card-eyebrow">A page to come back to</span>
          <button type="button" className="rediscover-card-close" aria-label="Close" onClick={() => answer("ignored")}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        </div>
        <a className="rediscover-card-title" id="rediscover-page-title" href={tab.url} target="_blank" rel="noopener noreferrer" onClick={() => answer("open")}>{tab.title}</a>
        <p className="rediscover-card-why">{tab.host}{tab.lastSeen ? ` · opened ${tab.lastSeen}` : ""}</p>
        {feedback ? <p className="rediscover-card-feedback" role="status">{feedback}</p> : (
          <>
            <div className="rediscover-card-actions">
              <a className="rediscover-card-action is-primary" href={tab.url} target="_blank" rel="noopener noreferrer" onClick={() => answer("open")}>Open page</a>
              <button type="button" className="rediscover-card-action" onClick={() => answer("stop")}>Done with it</button>
              <button type="button" className="rediscover-card-action" onClick={() => answer("notNow")}>Not now</button>
            </div>
            <div className="rediscover-card-footer">
              <button type="button" className="rediscover-card-off" onClick={() => { const { conversationId } = tab; setTab(null); onOpen(conversationId); }}>See all saved tabs</button>
              <button type="button" className="rediscover-card-off" onClick={turnOff}>Turn off Rediscover</button>
            </div>
          </>
        )}
      </aside>
    );
  }
  if (!pick || (!on && !feedback)) return null;
  return (
    <aside className="rediscover-card" aria-labelledby="rediscover-title" aria-describedby="rediscover-excerpt"
      onPointerEnter={() => hold("hover")} onPointerLeave={() => release("hover")}
      onFocus={() => hold("focus")} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) release("focus"); }}>
      <div className="rediscover-card-head">
        <span className="rediscover-card-eyebrow">Rediscover{pick.lastSeen ? ` · last edited ${pick.lastSeen}` : ""}</span>
        <button type="button" className="rediscover-card-close" aria-label="Close" onClick={() => answer("ignored")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </div>
      <button type="button" className="rediscover-card-title" id="rediscover-title" onClick={() => answer("open")}>{pick.title}</button>
      <p className="rediscover-card-excerpt" id="rediscover-excerpt">{pick.excerpt}</p>
      {pick.reasons.length ? <p className="rediscover-card-why">Why now: {pick.reasons.join(", ")}.</p> : null}
      {feedback ? <p className="rediscover-card-feedback" role="status">{feedback}</p> : (
        <div className="rediscover-card-actions">
          <button type="button" className="rediscover-card-action is-primary" onClick={() => answer("open")}>Open</button>
          <button type="button" className="rediscover-card-action" onClick={() => answer("glad")}>Glad I saw this</button>
          <button type="button" className="rediscover-card-action" onClick={() => answer("notNow")}>Not now</button>
        </div>
      )}
      {feedback ? null : (
        <div className="rediscover-card-footer">
          <button type="button" className="rediscover-card-off" onClick={() => answer("stop")}>Stop showing this note</button>
          <button type="button" className="rediscover-card-off" onClick={turnOff}>Turn off Rediscover</button>
        </div>
      )}
    </aside>
  );
}

function joinShared(words: string[]) {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}
