import { Fragment, useDeferredValue, useEffect, useState, type MouseEvent } from "react";
import {
  DEFAULT_VAULT_SEARCH_SORT, VAULT_SEARCH_SORTS, type VaultSearchDocumentHit, type VaultSearchFileHit, type VaultSearchPassageHit, type VaultSearchProvider,
  type VaultSearchScope, type VaultSearchSort,
} from "../lib/vaultSearch";
import { useVaultSearchResults } from "../lib/useVaultSearchResults";
import { cloudPathOf, highlight, meta, type VaultSearchOpenMode } from "./VaultSearchPalette";
import "./SearchResultsPanel.css";

type Hit = { kind: "document"; hit: VaultSearchDocumentHit } | { kind: "passage"; hit: VaultSearchPassageHit };

const SCOPE_LABELS: Record<VaultSearchScope, string> = { all: "Anywhere", family: "This family", documents: "Documents", notes: "Notes", recent: "Last 12 months", roadmaps: "Roadmaps" };
const PAGE = 40;

const yearOf = (value?: string) => value && Number.isFinite(Date.parse(value)) ? new Date(value).getFullYear() : null;

/**
 * Results that stay open while you read, like Obsidian's search pane: each matching
 * document once with its matching lines, narrowed by year, opened beside.
 */
export default function SearchResultsPanel({ initialQuery, initialScope, provider, currentConversationId, openingPath, onOpenDocument, onOpenPassage, onClose }: {
  initialQuery: string;
  initialScope: VaultSearchScope;
  provider: VaultSearchProvider;
  currentConversationId?: string;
  openingPath?: string | null;
  onOpenDocument: (hit: VaultSearchDocumentHit, mode: VaultSearchOpenMode) => void;
  onOpenPassage: (hit: VaultSearchPassageHit, mode: VaultSearchOpenMode) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [scope, setScope] = useState(initialScope);
  const [year, setYear] = useState<number | null>(null);
  const [sort, setSort] = useState<VaultSearchSort>(DEFAULT_VAULT_SEARCH_SORT);
  const [matchCase, setMatchCase] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [openedKey, setOpenedKey] = useState<string | null>(null);
  const deferredQuery = useDeferredValue(query);

  useEffect(() => { setQuery(initialQuery); setScope(initialScope); setYear(null); }, [initialQuery, initialScope]);
  const results = useVaultSearchResults(provider, { query: deferredQuery, scope, currentConversationId, sort, matchCase });
  useEffect(() => { setLimit(PAGE); }, [deferredQuery, scope, year, sort, matchCase]);

  const searching = !!deferredQuery.trim();
  const all: VaultSearchFileHit[] = searching && results ? results.files : [];
  const counts = new Map<number, number>();
  for (const file of all) { const value = yearOf(file.updatedAt); if (value !== null) counts.set(value, (counts.get(value) ?? 0) + 1); }
  const years = [...counts.keys()].sort((left, right) => left - right);
  const tallest = Math.max(1, ...counts.values());
  const shown = year === null ? all : all.filter((file) => yearOf(file.updatedAt) === year);
  const visible = shown.slice(0, limit);
  const matchTotal = shown.reduce((total, file) => total + file.matchCount, 0);

  function open(item: Hit, event: MouseEvent) {
    const mode: VaultSearchOpenMode = event.metaKey || event.ctrlKey ? "here" : "beside";
    setOpenedKey(item.hit.key);
    if (item.kind === "document") onOpenDocument(item.hit, mode);
    else onOpenPassage(item.hit, mode);
  }

  return <aside aria-label={`Search results for ${query}`} className="search-results-panel">
    <header className="search-results-header">
      <label className="search-results-input">
        <span className="vault-search-hidden">Search your vault</span>
        <input onChange={(event) => setQuery(event.target.value)} placeholder="Search your vault…" type="search" value={query}/>
      </label>
      <button aria-label="Match case" aria-pressed={matchCase} className="search-results-case" onClick={() => setMatchCase((value) => !value)} title="Match case" type="button">Aa</button>
      <button aria-label="Close search results" className="search-results-close" onClick={onClose} type="button">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>
      </button>
    </header>
    <div className="search-results-controls">
      <div aria-label="Narrow the search" className="search-results-scopes" role="group">
        {(Object.keys(SCOPE_LABELS) as VaultSearchScope[]).map((option) => <button aria-pressed={scope === option} key={option} onClick={() => setScope(option)} type="button">{SCOPE_LABELS[option]}</button>)}
      </div>
      {searching && results?.explain ? <p className="search-results-explain">{results.explain}</p> : null}
      {years.length > 1 ? <div aria-label="Filter by year" className="search-results-years" role="group">
        {years.map((value) => <button aria-pressed={year === value} className={year === null || year === value ? "is-in" : ""} key={value}
          onClick={() => setYear((current) => current === value ? null : value)} title={`${counts.get(value)} documents from ${value}`} type="button">
          <span aria-hidden="true" className="search-results-year-bar" style={{ height: `${Math.max(3, Math.round(32 * (counts.get(value) ?? 0) / tallest))}px` }}/>
          {value}
        </button>)}
      </div> : null}
      <div className="search-results-summary">
        <span role="status">{!searching ? "Type to search your vault." : `${shown.length} ${shown.length === 1 ? "document" : "documents"}, ${matchTotal} ${matchTotal === 1 ? "match" : "matches"}${year ? ` from ${year}` : ""}${results?.complete === false ? " so far" : ""}${results?.notice ? `. ${results.notice}` : ""}`}</span>
        <div className="search-results-grouping">
          <button aria-pressed={collapsed} onClick={() => setCollapsed((value) => !value)} title="Show only the documents, without their matching lines" type="button">Collapse</button>
          <label><span className="vault-search-hidden">Sort results</span>
            <select onChange={(event) => setSort(event.target.value as VaultSearchSort)} value={sort}>
              {VAULT_SEARCH_SORTS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
          </label>
        </div>
      </div>
    </div>
    <div className="search-results-list">
      <ul>
        {visible.map((file) => {
          const cloudPath = cloudPathOf({ kind: "document", hit: file });
          return <Fragment key={file.key}>
            <li>
              <button aria-current={openedKey === file.key ? "true" : undefined} className={`search-results-row is-file${openedKey === file.key ? " is-open" : ""}`}
                disabled={!!cloudPath && openingPath === cloudPath} onClick={(event) => open({ kind: "document", hit: file }, event)} title="Open beside (⌘-click to open here)" type="button">
                <span className="vault-search-row-title"><span className="vault-search-file-name">{highlight(file.title, deferredQuery, { title: true, matchCase })}</span>
                  {cloudPath ? <span className="vault-search-cloud">{openingPath === cloudPath ? "Opening…" : "In cloud"}</span> : null}
                  {file.matchCount ? <span className="vault-search-count">{file.matchCount}</span> : null}</span>
                <span className="vault-search-meta">{meta(file)}</span>
              </button>
            </li>
            {collapsed ? null : file.lines.map((line) => <li key={line.key}>
              <button aria-current={openedKey === line.key ? "true" : undefined} className={`search-results-row is-line${openedKey === line.key ? " is-open" : ""}`}
                disabled={!!line.cloudPath && openingPath === line.cloudPath} onClick={(event) => open({ kind: "passage", hit: line }, event)} title="Open beside at this line (⌘-click to open here)" type="button">
                <span className="vault-search-snippet">{highlight(line.preview, deferredQuery, { matchCase })}</span>
              </button>
            </li>)}
            {!collapsed && file.moreLines ? <li className="vault-search-more-lines">{file.moreLines} more {file.moreLines === 1 ? "line" : "lines"} in this document</li> : null}
          </Fragment>;
        })}
      </ul>
      {shown.length > visible.length ? <button className="vault-search-more" onClick={() => setLimit((current) => current + PAGE)} type="button">Show {Math.min(PAGE, shown.length - visible.length)} more</button> : null}
      {searching && results && !shown.length && results.complete ? <p className="vault-search-empty">Nothing matches{year ? ` from ${year}` : ""}. {year ? "Pick another year." : scope === "all" ? "Try a shorter word." : "Try Anywhere."}</p> : null}
    </div>
  </aside>;
}
