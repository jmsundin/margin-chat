import { useEffect, useState } from "react";
import "./PublicHistorySettings.css";
import type { PublicGraphNode, PublicGraphSource, PublicGraphTrail, PublicGraphTrailStep } from "../lib/publicGraphApi";

const SOURCE_NAMES: Record<PublicGraphSource, string> = { wikipedia: "Wikipedia", wikidata: "Wikidata", ai: "AI" };
const ACTION_WORDS: Record<PublicGraphTrailStep["action"], string> = { open: "Opened", expand: "Expanded", save: "Added to your vault" };

function dayName(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Earlier";
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(date); day.setHours(0, 0, 0, 0);
  const days = Math.round((today.getTime() - day.getTime()) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: date.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}

/**
 * Settings → History: the public topics you opened, expanded and added to your vault, newest first,
 * like a browser's history. Only you can see it. Choosing one opens it in the Public graph.
 */
export default function PublicHistorySettings({ trail, signedIn, onOpenTopic }: {
  trail: PublicGraphTrail;
  signedIn: boolean;
  onOpenTopic?: (node: PublicGraphNode) => void;
}) {
  const [steps, setSteps] = useState<PublicGraphTrailStep[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    setSteps(null); setError("");
    trail.read(abort.signal).then(setSteps, (failure) => { if (!abort.signal.aborted) setError(failure instanceof Error ? failure.message : "Your history could not be loaded."); });
    return () => abort.abort();
  }, [trail]);

  const needle = query.trim().toLowerCase();
  // The same topic opened again and again in a row reads as one entry.
  const shown = (steps ?? [])
    .filter((step, index, list) => !(index > 0 && step.action === "open" && list[index - 1].action === "open" && list[index - 1].node.id === step.node.id))
    .filter((step) => !needle || step.node.label.toLowerCase().includes(needle) || step.node.description.toLowerCase().includes(needle));
  const groups: { day: string; steps: PublicGraphTrailStep[] }[] = [];
  for (const step of shown) {
    const day = dayName(step.visitedAt);
    if (groups.at(-1)?.day === day) groups.at(-1)!.steps.push(step); else groups.push({ day, steps: [step] });
  }
  const empty = steps !== null && !steps.length;

  return <div className="settings-public-history">
    <p className="settings-public-history-note">{signedIn ? "It's kept with your account." : "It's kept on this device."}</p>
    {!empty ? <input type="search" className="settings-public-history-search" value={query} placeholder="Search history" aria-label="Search history" maxLength={120} onChange={(event) => setQuery(event.target.value)} /> : null}
    {error ? <p role="alert">{error}</p>
      : steps === null ? <p role="status">Loading your history…</p>
      : empty ? <p className="settings-public-history-empty">Nothing yet. Topics you open, expand or add to your vault in the Public graph show up here.</p>
      : !shown.length ? <p className="settings-public-history-empty">Nothing in your history matches.</p> : null}
    {groups.map((group) => <section key={group.day} className="settings-public-history-day" aria-label={group.day}>
      <h3>{group.day}</h3>
      <ul>
        {group.steps.map((step, index) => <li key={`${step.visitedAt}-${index}`}>
          <button type="button" disabled={!onOpenTopic} title={onOpenTopic ? `Open ${step.node.label} in the Public graph` : undefined} onClick={() => onOpenTopic?.(step.node)}>
            <time dateTime={step.visitedAt}>{new Date(step.visitedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</time>
            <span className="settings-public-history-label">{step.node.label}</span>
            <small>{ACTION_WORDS[step.action]}{step.action === "expand" && step.source ? ` from ${SOURCE_NAMES[step.source]}` : ""}</small>
          </button>
        </li>)}
      </ul>
    </section>)}
    {steps?.length ? <footer className="settings-public-history-footer">
      {confirming ? <>
        <span>Clear all of your public history?</span>
        <button type="button" className="is-danger" onClick={() => { void trail.clear().then(() => { setSteps([]); setConfirming(false); setQuery(""); }, (failure) => setError(failure instanceof Error ? failure.message : "Your history could not be cleared.")); }}>Clear history</button>
        <button type="button" onClick={() => setConfirming(false)}>Keep it</button>
      </> : <button type="button" onClick={() => setConfirming(true)}>Clear history…</button>}
    </footer> : null}
  </div>;
}
