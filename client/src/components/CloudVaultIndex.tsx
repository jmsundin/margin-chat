import { useDeferredValue, useState } from "react";
import type { SyncActivityRow } from "../lib/syncActivity";
import type { VaultFetchStatus } from "../lib/useMarkdownVault";
import { searchVaultIndex } from "../lib/vaultHydration";
import type { VaultIndexEntry } from "../lib/vaultTypes";
import "./CloudVaultIndex.css";

const VISIBLE_LIMIT = 40;

function formatDate(value?: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return "";
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/** How many documents the sync list names before it says how many more there are. */
const SYNC_ROWS_SHOWN = 6;

function syncRowState(row: SyncActivityRow) {
  if (row.state === "failed") return "Didn't upload";
  if (row.state === "waiting") return "Waiting";
  if (row.removed) return row.state === "done" ? "Removed" : "Removing";
  if (row.direction === "down") return row.state === "done" ? "Downloaded" : "Downloading";
  return row.state === "done" ? "Uploaded" : "Uploading";
}

/** The documents a sync is moving, each with which way it is going and how far it has got. */
function SyncRows({ rows }: { rows: SyncActivityRow[] }) {
  const shown = rows.slice(0, SYNC_ROWS_SHOWN);
  const more = rows.length - shown.length;
  return <ul className="vault-fetch-rows" aria-label="Documents syncing">
    {shown.map((row) => <li key={row.path} className="vault-fetch-row" data-state={row.state} data-direction={row.direction} title={row.path}>
      <span className="vault-fetch-row-icon" aria-hidden="true">
        {row.state === "syncing" ? <span className="vault-fetch-spinner" />
          : row.state === "done" ? "✓" : row.state === "failed" ? "!" : row.direction === "down" ? "↓" : "↑"}
      </span>
      <span className="vault-fetch-row-title">{row.title}</span>
      <span className="vault-fetch-row-state">{syncRowState(row)}</span>
    </li>)}
    {more > 0 ? <li className="vault-fetch-row is-more">and {more.toLocaleString("en-US")} more</li> : null}
  </ul>;
}

/**
 * A quiet note that documents are arriving; the documents themselves show the progress. When a sync is moving
 * documents, the line names them, and the phone's sidebar lists each one (the phone's small pill over a document
 * has room only for the line). `corner` is the computer's: see CornerSyncIndicator.
 */
export function VaultFetchIndicator({ status, compact = false, corner = false, onDismiss }: {
  status: VaultFetchStatus | null; compact?: boolean; corner?: boolean;
  /** Close a finished sync that names documents that didn't upload. */
  onDismiss?: () => void;
}) {
  if (!status) return null;
  if (corner) return <CornerSyncIndicator status={status} onDismiss={onDismiss} />;
  return <FetchCard status={status} compact={compact} onDismiss={onDismiss} />;
}

function fetchCount(status: VaultFetchStatus) {
  const counted = status.total ? Math.min(status.done ?? 0, status.total) : null;
  const count = counted !== null && status.total && !status.finished
    ? `${counted.toLocaleString("en-US")} of ${status.total.toLocaleString("en-US")}` : null;
  return { counted, count };
}

const hasFailed = (status: VaultFetchStatus) => !!status.rows?.some((row) => row.state === "failed");

function FetchCard({ status, compact = false, corner = false, onDismiss, className = "", live = true }: {
  status: VaultFetchStatus; compact?: boolean; corner?: boolean; onDismiss?: () => void; className?: string; live?: boolean;
}) {
  const { counted, count } = fetchCount(status);
  const rows = !compact && status.rows?.length ? status.rows : null;
  const failed = hasFailed(status);
  const dismissable = failed && status.finished && onDismiss;
  return <div className={`vault-fetch-indicator${compact ? " is-compact" : ""}${corner ? " is-corner" : ""}${rows ? " has-rows" : ""}${status.finished ? " is-finished" : ""}${failed ? " has-failed" : ""}${dismissable ? " is-dismissable" : ""}${className}`}
    role={live ? "status" : undefined} aria-live={live ? "polite" : undefined} title={count ? `${status.label} ${count}` : status.label}>
    <span className="vault-fetch-head">
      {failed && status.finished ? <span className="vault-fetch-failed" aria-hidden="true">!</span>
        : status.finished ? <span className="vault-fetch-done" aria-hidden="true">✓</span> : <span className="vault-fetch-spinner" aria-hidden="true" />}
      <span className="vault-fetch-label">{status.label}</span>
      {count ? <span className="vault-fetch-count">{count}</span> : null}
      {dismissable ? <button type="button" className="vault-fetch-close" aria-label="Close" onClick={onDismiss}>×</button> : null}
    </span>
    {rows ? <SyncRows rows={rows} /> : null}
    {corner && counted !== null && status.total && !status.finished
      ? <span className="vault-fetch-bar" aria-hidden="true"><span style={{ width: `${Math.round(counted / status.total * 100)}%` }} /></span> : null}
  </div>;
}

/**
 * On a computer, routine loading and syncing is only a small ring in the top right corner, filling as files finish
 * when that is known, and gone the moment the work is done. Pointing at it (or tabbing to it) opens the card that
 * says what is happening and names each document. A sync with documents that didn't upload shows the card
 * itself, and keeps it until it is closed or the next sync starts.
 */
function CornerSyncIndicator({ status, onDismiss }: { status: VaultFetchStatus; onDismiss?: () => void }) {
  if (hasFailed(status)) return <FetchCard status={status} corner onDismiss={onDismiss} />;
  // A finished sync has nothing left to say in the corner.
  if (status.finished) return null;
  const { counted } = fetchCount(status);
  const fraction = counted !== null && status.total ? counted / status.total : null;
  const RADIUS = 7;
  const circumference = 2 * Math.PI * RADIUS;
  return <div className="vault-sync-corner">
    <button type="button" className="vault-sync-dot" aria-label={status.label}>
      {fraction === null ? <span className="vault-fetch-spinner" aria-hidden="true" />
        : <svg className="vault-sync-ring" viewBox="0 0 18 18" aria-hidden="true">
          <circle cx="9" cy="9" r={RADIUS} className="vault-sync-ring-track" />
          <circle cx="9" cy="9" r={RADIUS} className="vault-sync-ring-fill"
            strokeDasharray={circumference} strokeDashoffset={circumference * (1 - fraction)} />
        </svg>}
    </button>
    <FetchCard status={status} corner className=" vault-sync-card" live={false} />
    {/* Screen readers still hear what is happening, without the card on screen. */}
    <span className="vault-sync-announce" role="status" aria-live="polite">{status.label}</span>
  </div>;
}

/** Every document still in the cloud, searchable by title, downloaded only when opened. */
export default function CloudVaultIndex({ documents, openingPath, arrivingPaths, onOpen }: {
  documents: VaultIndexEntry[];
  openingPath: string | null;
  /** Recent documents streaming in right now. */
  arrivingPaths: ReadonlySet<string>;
  onOpen: (path: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const deferredQuery = useDeferredValue(query);
  if (!documents.length) return null;
  const matches = searchVaultIndex(documents, deferredQuery);
  const visible = showAll || deferredQuery.trim() ? matches : matches.slice(0, VISIBLE_LIMIT);
  return <section className="cloud-vault-index" aria-label="Documents in your cloud vault">
    <div className="cloud-vault-index-header">
      <span>In your cloud vault</span>
      <span className="thread-section-count">{documents.length}</span>
    </div>
    <p className="cloud-vault-index-hint">These open when you select them. Nothing else needs to download first.</p>
    <input
      aria-label="Search your whole vault"
      className="cloud-vault-index-search"
      onChange={(event) => setQuery(event.target.value)}
      placeholder="Search your whole vault"
      type="search"
      value={query}
    />
    <ul className="cloud-vault-index-list">
      {visible.map((entry) => {
        const opening = openingPath === entry.path;
        const arriving = !opening && arrivingPaths.has(entry.path);
        return <li key={entry.path}>
          <button
            aria-busy={opening}
            className={`cloud-vault-index-item${opening ? " is-opening" : ""}${arriving ? " is-arriving" : ""}`}
            disabled={!!openingPath}
            onClick={() => onOpen(entry.path)}
            title={entry.title}
            type="button"
          >
            <span className="cloud-vault-index-title">{entry.title}</span>
            <span className="cloud-vault-index-meta">
              {opening || arriving ? <><span className="vault-fetch-spinner" aria-hidden="true" />{opening ? "Opening…" : "Arriving…"}</>
                : formatDate(entry.updated ?? entry.created)}
            </span>
          </button>
        </li>;
      })}
    </ul>
    {!visible.length ? <p className="cloud-vault-index-hint">No documents in your vault match “{deferredQuery}”.</p> : null}
    {visible.length < matches.length ? <button className="cloud-vault-index-more" onClick={() => setShowAll(true)} type="button">
      Show all {matches.length}
    </button> : null}
  </section>;
}
