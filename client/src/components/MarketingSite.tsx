import { lazy, Suspense, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { createDemoVault } from "../lib/demoVault";
import { AUTH_PATHS, MARKETING_PATHS, SUPPORT_EMAIL, type MarketingPage } from "../lib/siteRoutes";
import { GUEST_PATH } from "../lib/guestMode";
import {
  detectVisitorPlatform, downloadHref, fetchDesktopRelease, primaryDownload, readDownloadLinks, withDesktopRelease, PLATFORM_LABELS,
  type DownloadLinks, type VisitorPlatform,
} from "../lib/platform";
import { claimAutoOpen, readDesktopPreference, saveDesktopPreference } from "../lib/desktopHandoff";
import { apiFetch } from "../lib/apiTransport";
import ConnectAppsPage from "./landing/ConnectAppsPage";
import LegalPage from "./landing/LegalPage";
import SeeItWorking, { Clip } from "./landing/SeeItWorking";
import "./MarketingSite.css";

// The live previews run the real map and document editor, so they load in their own chunk.
const loadLivePreviews = () => import("./landing/LivePreviews");
const LiveMapPreview = lazy(() => loadLivePreviews().then((module) => ({ default: module.LiveMapPreview })));
const LiveSideDocumentPreview = lazy(() => loadLivePreviews().then((module) => ({ default: module.LiveSideDocumentPreview })));

interface MarketingSiteProps {
  page: MarketingPage;
  signedIn: boolean;
  onNavigate(path: string): void;
  downloadLinks?: DownloadLinks;
  platform?: VisitorPlatform;
  /** Whether the server offers the Cloud plan; fetched when omitted. */
  cloudPlanAvailable?: boolean;
}

interface SiteContext {
  /** null while unknown; false greys the Cloud plan out as "Coming soon". */
  cloudAvailable: boolean | null;
  signedIn: boolean;
  links: DownloadLinks;
  platform: VisitorPlatform;
  webAppPath: string;
  go(event: MouseEvent<HTMLAnchorElement>): void;
}

function useCloudPlanAvailable(known?: boolean) {
  const [available, setAvailable] = useState<boolean | null>(known ?? null);
  useEffect(() => {
    if (known !== undefined) return;
    let cancelled = false;
    apiFetch("/api/billing/plans")
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => { if (!cancelled) setAvailable(payload?.cloud === true); })
      .catch(() => { if (!cancelled) setAvailable(false); });
    return () => { cancelled = true; };
  }, [known]);
  return available;
}

export default function MarketingSite({ page, signedIn, onNavigate, downloadLinks, platform, cloudPlanAvailable }: MarketingSiteProps) {
  const cloudAvailable = useCloudPlanAvailable(cloudPlanAvailable);
  const [published, setPublished] = useState<DownloadLinks | null>(null);
  // Which installers exist comes from the server, so a new desktop release
  // shows up without rebuilding the site.
  useEffect(() => {
    if (downloadLinks) return;
    let active = true;
    void fetchDesktopRelease().then((release) => {
      if (active && release) setPublished(withDesktopRelease(readDownloadLinks(), release));
    });
    return () => { active = false; };
  }, [downloadLinks]);
  const links = useMemo(() => downloadLinks ?? published ?? readDownloadLinks(), [downloadLinks, published]);
  const [visitorPlatform] = useState<VisitorPlatform>(() => platform ?? detectVisitorPlatform());
  useEffect(() => {
    const target = window.location.hash ? document.getElementById(window.location.hash.slice(1)) : null;
    if (target) target.scrollIntoView?.();
    else window.scrollTo?.(0, 0);
  }, [page]);

  const site: SiteContext = {
    cloudAvailable,
    signedIn,
    links,
    platform: visitorPlatform,
    webAppPath: signedIn ? "/" : AUTH_PATHS.signup,
    go(event) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const href = event.currentTarget.getAttribute("href");
      if (!href?.startsWith("/")) return;
      event.preventDefault();
      onNavigate(href);
    },
  };

  return (
    <div className="mk">
      <SiteHeader page={page} site={site} />
      <main>
        {page === "home" ? <HomePage site={site} />
          : page === "pricing" ? <PricingPage site={site} />
          : page === "connect" ? <ConnectAppsPage webAppPath={site.webAppPath} signedIn={site.signedIn} go={site.go} />
          : page === "terms" || page === "privacy" ? <LegalPage page={page} go={site.go} />
          : <DownloadPage site={site} />}
      </main>
      <SiteFooter site={site} />
    </div>
  );
}

function Logo() {
  return (
    <svg width="28" height="28" viewBox="0 0 64 64" aria-hidden="true">
      <rect x="0.5" y="0.5" width="63" height="63" rx="13.5" fill="#0b1318" stroke="rgba(224, 236, 230, 0.22)" />
      <path d="M14 42V26a9 9 0 0 1 18 0v16M32 26a9 9 0 0 1 18 0v16" fill="none" stroke="#ecf4ef" strokeWidth="4.5" strokeLinecap="round" />
      <circle cx="14" cy="42" r="5.5" fill="#7acaa4" />
      <circle cx="32" cy="42" r="5.5" fill="#c9b8ff" />
      <circle cx="50" cy="42" r="5.5" fill="#ff8d6d" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m5 12 5 5L20 7" />
    </svg>
  );
}

function SiteHeader({ page, site }: { page: MarketingPage; site: SiteContext }) {
  const current = (target: MarketingPage) => (page === target ? "page" : undefined);
  return (
    <header className="mk-header">
      <div className="mk-wrap mk-header-row">
        <a className="mk-brand" href={MARKETING_PATHS.home} onClick={site.go}>
          <Logo /><span>Margin Chat</span>
        </a>
        <nav className="mk-nav" aria-label="Main">
          <a className="mk-hide-sm" href="/#features" onClick={page === "home" ? undefined : site.go}>Features</a>
          <a className="mk-hide-sm" href={MARKETING_PATHS.connect} onClick={site.go} aria-current={current("connect")}>Connect AI</a>
          <a href={MARKETING_PATHS.pricing} onClick={site.go} aria-current={current("pricing")}>Pricing</a>
          <a href={MARKETING_PATHS.download} onClick={site.go} aria-current={current("download")}>Download</a>
          {site.signedIn ? (
            <a className="mk-btn mk-btn-primary mk-btn-sm" href="/" onClick={site.go}>Open Margin Chat</a>
          ) : (
            <>
              <a href={AUTH_PATHS.login} onClick={site.go}>Log in</a>
              <a className="mk-btn mk-btn-primary mk-btn-sm" href={AUTH_PATHS.signup} onClick={site.go}>Get started</a>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

// Choosing the browser for this visit keeps the workspace from opening the desktop app by itself.
function stayInBrowser() {
  claimAutoOpen();
}

// Downloading the app brings back the workspace's offer to open it, even after "Use the browser".
function offerDesktopAgain() {
  if (readDesktopPreference() === "web") saveDesktopPreference(null);
}

function PrimaryActions({ site }: { site: SiteContext }) {
  const primary = primaryDownload(site.platform, site.links);
  return (
    <>
      <div className="mk-actions">
        {primary.kind === "desktop" ? (
          <a className="mk-btn mk-btn-primary mk-btn-lg" href={downloadHref(primary.href ?? "", "hero")} onClick={offerDesktopAgain}><DownloadIcon />{primary.label}</a>
        ) : (
          <a className="mk-btn mk-btn-primary mk-btn-lg" href={site.webAppPath} onClick={site.go}>{site.signedIn ? "Open Margin Chat" : primary.label}</a>
        )}
        {/* A plain link: the trial loads as its own page, without the member app around it. */}
        {!site.signedIn ? (
          <a className="mk-btn mk-btn-ghost mk-btn-lg" href={GUEST_PATH}>Try it now, no sign-up</a>
        ) : primary.kind === "desktop" ? (
          <a className="mk-btn mk-btn-ghost mk-btn-lg" href={site.webAppPath} onClick={(event) => { stayInBrowser(); site.go(event); }}>Open in your browser</a>
        ) : (
          <a className="mk-btn mk-btn-ghost mk-btn-lg" href={MARKETING_PATHS.pricing} onClick={site.go}>See pricing</a>
        )}
      </div>
      <p className="mk-action-note">
        {primary.note} <a href={MARKETING_PATHS.download} onClick={site.go}>Other platforms</a>
      </p>
    </>
  );
}

const MAP_NODES = [
  { label: "The printing press", x: 50, y: 50, kind: "center" },
  { label: "Gutenberg Bible", x: 27, y: 27, kind: "note" },
  { label: "Who could read in 1500?", x: 30, y: 76, kind: "note" },
  { label: "Reformation", x: 73, y: 25, kind: "linked" },
  { label: "Information overload", x: 76, y: 74, kind: "linked" },
  { label: "+ Movable type (Wikipedia)", x: 12, y: 48, kind: "suggested" },
  { label: "+ Martin Luther", x: 90, y: 49, kind: "suggested" },
  { label: "+ Ask AI: Literacy", x: 13, y: 86, kind: "suggested" },
] as const;
const MAP_EDGES: [number, number][] = [[0, 1], [0, 2], [0, 3], [0, 4], [1, 5], [3, 6], [4, 6], [2, 7]];

function MapPreview() {
  return (
    <div className="mk-map" role="img" aria-label="A map of linked notes around The printing press, with suggested topics from Wikipedia and Ask AI">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {MAP_EDGES.map(([from, to]) => (
          <line key={`${from}-${to}`} x1={MAP_NODES[from].x} y1={MAP_NODES[from].y} x2={MAP_NODES[to].x} y2={MAP_NODES[to].y} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      {MAP_NODES.map((node) => (
        <span key={node.label} className={`mk-map-node is-${node.kind}`} style={{ left: `${node.x}%`, top: `${node.y}%` }} aria-hidden="true">{node.label}</span>
      ))}
      <div className="mk-map-modes" aria-hidden="true"><span className="is-active">Canvas</span><span>Focus</span><span>Clusters</span></div>
    </div>
  );
}

function Feature({ eyebrow, tone, title, children, visual, reverse }: { eyebrow: string; tone: string; title: string; children: ReactNode; visual: ReactNode; reverse?: boolean }) {
  return (
    <section className="mk-section">
      <div className={reverse ? "mk-wrap mk-split is-reverse" : "mk-wrap mk-split"}>
        <div>
          <p className={`mk-eyebrow is-${tone}`}>{eyebrow}</p>
          <h2 className="mk-h2">{title}</h2>
          {children}
        </div>
        {visual}
      </div>
    </section>
  );
}

function HomePage({ site }: { site: SiteContext }) {
  // One sample vault feeds both live previews, so a side document made in one shows up on the map.
  const [vault, setVault] = useState(createDemoVault);
  return (
    <>
      <section className="mk-hero">
        <div className="mk-wrap">
          <p className="mk-eyebrow is-sage">FOR MAC, THE WEB AND CHROME</p>
          <h1 className="mk-h1">Think in the margins.</h1>
          <p className="mk-lede">Read, write and think with AI in one document. Select any passage to leave a margin note beside it, or open a side document for the new idea it gave you. Then see how everything connects on the Map.</p>
          <PrimaryActions site={site} />
        </div>
        <div className="mk-wrap mk-hero-preview"><Clip name="web-docs" label="Margin Chat on a computer: making a margin note and a side document from a passage" /></div>
      </section>

      <section className="mk-section" id="see-it-working">
        <div className="mk-wrap">
          <p className="mk-eyebrow is-sage">SEE IT WORKING</p>
          <h2 className="mk-h2">The same vault on your computer, beside any web page, and on your phone.</h2>
          <p className="mk-body is-intro">These are recordings of the real app, not mockups.</p>
          <SeeItWorking />
        </div>
      </section>

      <section className="mk-section is-roomy">
        <div className="mk-wrap">
          <h2 className="mk-h2 is-wide">Chats scroll away. Ideas shouldn’t.</h2>
          <p className="mk-body is-intro">A normal AI chat is one long line. Every tangent pushes the original question further up the page, and the good answers end up buried in a history you never reopen. In Margin Chat everything is a document, and each tangent gets its own place beside the words that started it.</p>
          <div className="mk-grid3">
            <div className="mk-point is-coral"><h3>Notes in the margin</h3><p>Select a sentence to comment on it or ask AI about it. The note sits beside that passage and the document stays where you left it.</p></div>
            <div className="mk-point is-sage"><h3>Side documents for new ideas</h3><p>When a passage sparks something bigger, open a side document in its own pane, linked to the words it came from.</p></div>
            <div className="mk-point is-violet"><h3>See the shape of it</h3><p>Open the map and your notes become a graph you can arrange, cluster and grow.</p></div>
          </div>
        </div>
      </section>

      <section className="mk-section" id="features">
        <div className="mk-wrap">
          <p className="mk-eyebrow is-coral">BRANCHES AND NOTES</p>
          <div className="mk-split is-tight">
            <h2 className="mk-h2">Follow a tangent without losing your place.</h2>
            <p className="mk-body">Select any passage and open a side document beside it, linked to the words you highlighted. The original stays exactly where you left it. Try it below: this is the real editor, running on a sample vault in your browser.</p>
          </div>
          <Suspense fallback={<div className="mk-live-loading" role="status">Loading the live preview…</div>}>
            <LiveSideDocumentPreview vault={vault} setVault={setVault} />
          </Suspense>
          <p className="mk-live-caption">Nothing here is saved or sent anywhere. Reload the page to start over.</p>
        </div>
      </section>

      <Feature
        eyebrow="YOUR VAULT"
        tone="sage"
        title="Plain Markdown, on your own disk."
        reverse
        visual={(
          <pre className="mk-panel mk-code" aria-label="Example note file">
            <span className="is-muted">~/Vault/Reading/who-could-read-in-1500.md</span>{"\n\n"}
            <span className="is-sage">---</span>{"\n"}
            parent: <span className="is-coral">"[[The printing press]]"</span>{"\n"}
            related:{"\n"}
            {"  - "}<span className="is-coral">"[[Reformation]]"</span>{"\n"}
            source: chat{"\n"}
            <span className="is-sage">---</span>{"\n"}
            <span className="is-ink"># Who could read in 1500?</span>{"\n"}
            Signatures on marriage registers suggest…{"\n\n"}
            {"```mermaid\ngraph LR; Press-->Books-->Readers\n```"}
          </pre>
        )}
      >
        <p className="mk-body">Point Margin Chat at a folder and your notes stay ordinary files you can open in any editor. Links between notes are written as wikilinks in the frontmatter, so the connections travel with the files.</p>
        <ul className="mk-list">
          <li>Live Preview editor with Mermaid diagrams</li>
          <li>Video and YouTube embeds with clickable timestamps</li>
          <li>Optional cloud vault so your notes are on every device</li>
        </ul>
      </Feature>

      <section className="mk-section" id="maps">
        <div className="mk-wrap">
          <p className="mk-eyebrow is-violet">MAPS</p>
          <div className="mk-split is-tight">
            <h2 className="mk-h2">See how your ideas connect, then grow the map.</h2>
            <p className="mk-body">The map draws every note and link in your vault. Search a topic to pull in its Wikipedia article and related pages, or ask AI to suggest what belongs next to it.</p>
          </div>
          <Suspense fallback={<MapPreview />}>
            <LiveMapPreview vault={vault} setVault={setVault} />
          </Suspense>
          <p className="mk-live-caption">This is the real Map view. Drag the canvas, zoom, switch between Canvas, Focus and Clusters, and open a card to read it. Side documents you created above appear here too.</p>
          <div className="mk-grid3 is-compact">
            <div><h3 className="mk-h3">Canvas</h3><p className="mk-body">Place notes where you want them, drag to arrange, and tidy up in one click.</p></div>
            <div><h3 className="mk-h3">Focus</h3><p className="mk-body">Center one note and see only what it links to and from.</p></div>
            <div><h3 className="mk-h3">Clusters</h3><p className="mk-body">Group notes by their links or by your own groups, even across thousands of notes.</p></div>
          </div>
        </div>
      </section>

      <section className="mk-section">
        <div className="mk-wrap">
          <h2 className="mk-h2">And the rest of the toolkit</h2>
          <div className="mk-grid3">
            <div className="mk-panel mk-card"><h3 className="mk-h3">Agent mode</h3><p className="mk-body">Switch Ask AI to Agent and it works through your notes on its own, showing each step it takes.</p></div>
            <div className="mk-panel mk-card"><h3 className="mk-h3">Search that shows the passage</h3><p className="mk-body">Results open as rendered previews with your search terms highlighted, so you find the line, not just the file.</p></div>
            <div className="mk-panel mk-card"><h3 className="mk-h3">Titles that write themselves</h3><p className="mk-body">New chats and notes get a short, sensible title automatically, so your vault stays readable.</p></div>
          </div>
        </div>
      </section>

      <section className="mk-section" id="ai-apps">
        <div className="mk-wrap">
          <p className="mk-eyebrow is-violet">SECOND BRAIN</p>
          <div className="mk-split is-tight">
            <h2 className="mk-h2">Bring the AI you already pay for.</h2>
            <div>
              <p className="mk-body">Connect Claude, ChatGPT, Gemini, Muse, Claude Code or Cursor to your vault. While you chat there, they search your notes and save what you make together into Margin Chat, so every app adds to the same second brain.</p>
              <p><a className="mk-strong-link" href={MARKETING_PATHS.connect} onClick={site.go}>Set up your AI apps →</a></p>
            </div>
          </div>
          <a className="mk-connect-teaser-link" href={MARKETING_PATHS.connect} onClick={site.go}>
            <picture>
              <source media="(max-width: 640px)" srcSet="/connect/ai-apps-to-margin-chat-narrow.svg" width={480} height={1220} />
              <img className="mk-connect-teaser" src="/connect/ai-apps-to-margin-chat.svg" width={1200} height={660} loading="lazy" alt="Your AI apps connect to Margin Chat's MCP server, which searches and reads your vault and can create documents or add to them, but never edits or deletes." />
            </picture>
          </a>
        </div>
      </section>

      <section className="mk-section">
        <div className="mk-wrap">
          <h2 className="mk-h2">Wherever you read</h2>
          <p className="mk-body is-intro">One account, the same vault, four ways in.</p>
          <div className="mk-grid4">
            <a className="mk-panel mk-card mk-card-link" href={MARKETING_PATHS.download} onClick={site.go}><strong>Desktop app</strong><span>{site.links.mac || site.links.windows || site.links.linux ? "macOS, Windows and Linux." : "Coming soon."}</span></a>
            <a className="mk-panel mk-card mk-card-link" href={site.webAppPath} onClick={site.go}><strong>Web</strong><span>Any modern browser, nothing to install.</span></a>
            <a className="mk-panel mk-card mk-card-link" href={MARKETING_PATHS.download} onClick={site.go}><strong>Chrome extension</strong><span>Your workspace docked beside any web page.</span></a>
            <a className="mk-panel mk-card mk-card-link" href={site.webAppPath} onClick={site.go}><strong>Phone</strong><span>Swipe in for the sidebar. + and the mic sit by your thumb.</span></a>
          </div>
        </div>
      </section>

      <section className="mk-section">
        <div className="mk-wrap mk-split is-top">
          <div>
            <h2 className="mk-h2">Simple pricing</h2>
            <p className="mk-body">The desktop app is free with your own AI keys and no account. Cloud and Cloud + AI add the web and every device, free for the trial.</p>
            <p><a className="mk-strong-link" href={MARKETING_PATHS.pricing} onClick={site.go}>See full pricing →</a></p>
          </div>
          <div className="mk-grid3">
            <div className="mk-plan-mini"><strong>Free</strong><span className="mk-price">$0</span><span>Desktop app, no account. Your own API keys.</span></div>
            <div className={`mk-plan-mini${site.cloudAvailable === false ? " is-unavailable" : ""}`}><strong>Cloud{site.cloudAvailable === false ? <small> · Coming soon</small> : null}</strong><span className="mk-price">$10<small>/mo</small></span><span>Your own API keys. Cloud vault that syncs automatically.</span></div>
            <div className="mk-plan-mini is-featured"><strong>Cloud + AI</strong><span className="mk-price">$20<small>/mo</small></span><span>Includes $20 of AI credit every month. Cloud vault.</span></div>
          </div>
        </div>
      </section>

      <section className="mk-section is-cta">
        <div className="mk-wrap">
          <h2 className="mk-h1 is-cta">Your next tangent deserves a margin.</h2>
          <PrimaryActions site={site} />
        </div>
      </section>
    </>
  );
}

const PLUS_FEATURES = [
  <><strong>$20 of AI credit every month</strong>, which rolls over</>,
  "No API keys needed: hosted Claude and GPT models",
  "Chrome extension and Cloud Inbox",
  "Agent mode in Ask AI",
  "Everything in Cloud",
];
const CLOUD_FEATURES = [
  <><strong>Cloud vault</strong>, so your notes are on every device</>,
  "Automatic sync between web, Mac and phone",
  "Keep using your own OpenAI, Anthropic or Gemini API keys",
  "Everything in Free",
];
const FREE_FEATURES = [
  "Branches, notes, maps and search",
  "A folder of Markdown files on your computer, no account",
  "Use your own OpenAI, Anthropic or Gemini API keys",
  "Sync between computers with iCloud Drive or Google Drive",
  "Mac, Windows and Linux",
];
const COMPARE_ROWS: [string, string, string, string][] = [
  ["Branches, notes, maps, search", "Yes", "Yes", "Yes"],
  ["Local Markdown vault", "Yes", "Yes", "Yes"],
  ["Cloud vault with automatic sync", "No", "Yes", "Yes"],
  ["AI with your own API keys", "Yes", "Yes", "Yes"],
  ["Hosted AI, no keys needed", "With top-up credit", "With top-up credit", "$20 of credit each month"],
  ["Chrome extension", "No", "No", "Yes"],
  ["Desktop app", "Yes", "Yes", "Yes"],
  ["Web and phone", "No", "Yes", "Yes"],
];
const FAQ: [string, string][] = [
  ["How is AI usage charged?", "Each request costs what the model provider charges for its tokens, taken from your credit. You can see every charge under Billing in your profile."],
  ["What happens to unused credit?", "It rolls over to the next month, and you keep it if you cancel."],
  ["Do my own API keys use credit?", "No. Requests made with your own keys are billed by your provider and never touch your Margin Chat credit."],
  ["Where are my notes stored?", "In a folder on your computer by default. Cloud and Cloud + AI add a cloud vault that syncs automatically, so the same notes are on every device."],
  ["What's the difference between Cloud and Cloud + AI?", "Cloud is storage and sync: AI runs on your own API keys. Cloud + AI includes everything in Cloud, $20 of hosted AI credit each month, and the Chrome extension."],
  ["Can I switch from Cloud to Cloud + AI?", "Yes, from Billing in your profile. You pay $20 that day, get $20 of credit, and your new monthly period starts then."],
  ["Can I cancel any time?", "Yes, from Billing in your profile. Your plan stays active until the end of the period you paid for."],
  ["Can I add credit without subscribing?", "Yes. Top-ups from $5 to $500 work on any plan, including Free and Cloud."],
];

function PricingPage({ site }: { site: SiteContext }) {
  return (
    <>
      <section className="mk-page-head">
        <div className="mk-wrap">
          <h1 className="mk-h1 is-page">Pay for the AI you use</h1>
          <p className="mk-lede">The desktop app is free with your own API keys, and needs no account. Cloud keeps your vault synced everywhere, on the web too. Cloud + AI also runs the models for you and turns your subscription into AI credit, dollar for dollar. Both start with a free trial.</p>
        </div>
      </section>
      <section>
        <div className="mk-wrap mk-wrap-narrow mk-grid3 is-plans">
          <div className="mk-plan">
            <div><h2 className="mk-h3">Free</h2><p className="mk-muted">The desktop app, with your own keys</p></div>
            <div className="mk-price is-large">$0</div>
            <a className="mk-btn mk-btn-ghost" href={MARKETING_PATHS.download} onClick={site.go}>Download the app</a>
            <ul className="mk-checks">{FREE_FEATURES.map((item) => <li key={item}><CheckIcon />{item}</li>)}</ul>
          </div>
          <div className={`mk-plan${site.cloudAvailable === false ? " is-unavailable" : ""}`}>
            <div><h2 className="mk-h3">Cloud</h2><p className="mk-muted">Cloud vault and sync, your own keys</p></div>
            <div><span className="mk-price is-large">$10</span><span className="mk-muted"> / month</span></div>
            {site.cloudAvailable === false
              ? <span className="mk-btn mk-btn-ghost" aria-disabled="true">Coming soon</span>
              : <a className="mk-btn mk-btn-ghost" href={site.webAppPath} onClick={site.go}>{site.signedIn ? "Choose Cloud in Billing" : "Start with Cloud, free trial"}</a>}
            <ul className="mk-checks">{CLOUD_FEATURES.map((item, index) => <li key={index}><CheckIcon /><span>{item}</span></li>)}</ul>
          </div>
          <div className="mk-plan is-featured">
            <div><h2 className="mk-h3">Cloud + AI</h2><p className="mk-muted">Hosted AI and a cloud vault</p></div>
            <div><span className="mk-price is-large">$20</span><span className="mk-muted"> / month</span></div>
            <a className="mk-btn mk-btn-primary" href={site.webAppPath} onClick={site.go}>{site.signedIn ? "Upgrade in Billing" : "Start with Cloud + AI, free trial"}</a>
            <ul className="mk-checks">{PLUS_FEATURES.map((item, index) => <li key={index}><CheckIcon /><span>{item}</span></li>)}</ul>
          </div>
        </div>
      </section>
      <section className="mk-section is-short">
        <div className="mk-wrap mk-wrap-narrow">
          <div className="mk-panel mk-topup">
            <div>
              <h2 className="mk-h3">Need more? Top up any time.</h2>
              <p className="mk-body">Add $5 to $500 of credit in one payment, on any plan. Credit stays yours if you cancel.</p>
            </div>
          </div>
        </div>
      </section>
      <section className="mk-section is-short">
        <div className="mk-wrap mk-wrap-narrow">
          <h2 className="mk-h2">Compare plans</h2>
          <div className="mk-table-box">
            <table className="mk-table">
              <thead><tr><th scope="col">Feature</th><th scope="col">Free</th><th scope="col">Cloud</th><th scope="col">Cloud + AI</th></tr></thead>
              <tbody>{COMPARE_ROWS.map(([feature, free, cloud, plus]) => <tr key={feature}><th scope="row">{feature}</th><td>{free}</td><td>{cloud}</td><td>{plus}</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      </section>
      <section className="mk-section is-short is-last">
        <div className="mk-wrap mk-wrap-narrow">
          <h2 className="mk-h2">Questions</h2>
          <dl className="mk-faq">
            {FAQ.map(([question, answer]) => <div key={question}><dt>{question}</dt><dd>{answer}</dd></div>)}
          </dl>
        </div>
      </section>
    </>
  );
}

const DOWNLOAD_TABS = ["mac", "windows", "linux", "ios", "android"] as const;
type DownloadTab = (typeof DOWNLOAD_TABS)[number];

function tabForPlatform(platform: VisitorPlatform): DownloadTab {
  if (platform === "chromeos" || platform === "unknown") return "linux";
  return platform;
}

function DownloadPage({ site }: { site: SiteContext }) {
  const detected = tabForPlatform(site.platform);
  const [tab, setTab] = useState<DownloadTab>(detected);
  const { links } = site;
  const extension = links.chromeExtension
    ? <a className="mk-btn mk-btn-ghost mk-btn-lg" href={links.chromeExtension}>Add to Chrome</a>
    : null;
  // "Open in your browser" beside an installer means this visit stays in the browser.
  const webApp = (label = "Open the web app", tone = "primary") => <a className={`mk-btn mk-btn-${tone} mk-btn-lg`} href={site.webAppPath} onClick={(event) => { if (tone === "ghost") stayInBrowser(); site.go(event); }}>{label}</a>;

  let title: string;
  let body: string;
  let actions: ReactNode;
  // The installers are not code-signed yet, so the system warns on first open.
  let firstOpen: string | null = null;
  const version = links.desktopVersion ? ` Version ${links.desktopVersion}.` : "";
  const installer = (href: string, label: string, tone = "primary") => <a className={`mk-btn mk-btn-${tone} mk-btn-lg`} href={downloadHref(href, "download-page")} onClick={offerDesktopAgain}><DownloadIcon />{label}</a>;
  if (tab === "mac") {
    // The Mac app isn't notarized by Apple, so the web app added to the Dock is the main way in; the download is for
    // people who want their vault as a folder of Markdown files on the Mac.
    title = "Margin Chat for macOS";
    body = "Open Margin Chat, then add it to your Dock so it opens in its own window like any other app."
      + " In Safari, choose File, then Add to Dock. In Chrome, open the ⋮ menu, then Cast, save, and share, then Install page as app.";
    actions = <>{webApp()}{links.mac ? installer(links.mac, "Download the Mac app", "ghost") : null}</>;
    firstOpen = links.mac
      ? `The Mac app keeps your vault as a folder of Markdown files you can open in other apps. Apple hasn’t checked it, so the first time you open it, macOS says it can’t verify the app: open System Settings, then Privacy & Security, and choose Open Anyway. Apple Silicon and Intel.${version}`
      : null;
  } else if (tab === "windows" && links.windows) {
    title = "Margin Chat for Windows";
    body = `The desktop app keeps your vault on your PC and tells you when an update is ready. For 64-bit Windows 10 and 11.${version}`;
    actions = <>{installer(links.windows, "Download for Windows")}{webApp("Open in your browser", "ghost")}</>;
    firstOpen = "If Windows shows “Windows protected your PC”, choose More info, then Run anyway.";
  } else if (tab === "linux" && (links.linux || links.linuxDeb)) {
    title = "Margin Chat for Linux";
    body = `The AppImage runs on most distributions; the .deb installs on Debian, Ubuntu and ChromeOS Linux. For 64-bit Intel and AMD.${version}`;
    actions = <>
      {links.linux && installer(links.linux, "Download AppImage")}
      {links.linuxDeb && installer(links.linuxDeb, "Download .deb", links.linux ? "ghost" : "primary")}
    </>;
    firstOpen = "Make the AppImage executable (right-click, Properties, or chmod +x) before you run it.";
  } else if (tab === "ios" || tab === "android") {
    title = `Margin Chat on ${PLATFORM_LABELS[tab]}`;
    body = tab === "ios"
      ? "Open it in Safari, tap Share, then Add to Home Screen. Swipe for the sidebar and pull down to search."
      : "Open it in Chrome, then choose Add to Home screen. Swipe for the sidebar and pull down to search.";
    actions = webApp();
  } else {
    title = `The ${PLATFORM_LABELS[tab]} app is on its way`;
    body = "Everything works in your browser today, with your vault and maps exactly as they are in the app.";
    actions = <>{webApp()}{extension}</>;
  }

  return (
    <>
      <section className="mk-page-head">
        <div className="mk-wrap">
          <h1 className="mk-h1 is-page">Download Margin Chat</h1>
          <p className="mk-lede">We picked the version for your device. Choose another if that’s not right.</p>
          <div className="mk-os-tabs" role="tablist" aria-label="Operating system">
            {DOWNLOAD_TABS.map((option) => (
              <button
                key={option}
                type="button"
                role="tab"
                id={`mk-os-${option}`}
                aria-selected={tab === option}
                aria-controls="mk-os-panel"
                className={tab === option ? "mk-os-tab is-active" : "mk-os-tab"}
                onClick={() => setTab(option)}
              >
                {option === "ios" ? "iPhone" : PLATFORM_LABELS[option]}
              </button>
            ))}
          </div>
          <div className="mk-panel mk-os-panel" id="mk-os-panel" role="tabpanel" aria-labelledby={`mk-os-${tab}`}>
            {tab === detected && site.platform !== "unknown" && <p className="mk-muted">Looks like you’re on {PLATFORM_LABELS[site.platform]}</p>}
            <h2 className="mk-h2">{title}</h2>
            <p className="mk-body">{body}</p>
            <div className="mk-actions">{actions}</div>
            {firstOpen && <p className="mk-muted">{firstOpen}</p>}
          </div>
        </div>
      </section>
      <section className="mk-section is-short is-last">
        <div className="mk-wrap">
          <h2 className="mk-h2">All ways to use Margin Chat</h2>
          <div className="mk-grid3">
            <PlatformCard title="macOS" detail={links.mac ? "Apple Silicon and Intel" : "Coming soon"}>
              {links.mac ? <a href={downloadHref(links.mac, "download-list")}>Download (.dmg)</a> : <span className="mk-muted">Use the web app until it’s ready.</span>}
            </PlatformCard>
            <PlatformCard title="Web app" detail="Chrome, Edge, Safari, Firefox">
              <a href={site.webAppPath} onClick={site.go}>Open marginchat.com</a>
              <span className="mk-muted">Folder vaults need Chrome or Edge.</span>
            </PlatformCard>
            <PlatformCard title="Chrome extension" detail={links.chromeExtension ? "Chrome and Chromium browsers" : "Coming soon to the Chrome Web Store"}>
              {links.chromeExtension ? <a href={links.chromeExtension}>Add to Chrome</a> : null}
              <span className="mk-muted">Chat beside any page in a docked panel.</span>
            </PlatformCard>
            <PlatformCard title="Windows" detail={links.windows ? "Windows 10 and 11, 64-bit" : "Coming soon"}>
              {links.windows ? <a href={downloadHref(links.windows, "download-list")}>Download (.exe)</a> : <span className="mk-muted">Use the web app today.</span>}
            </PlatformCard>
            <PlatformCard title="Linux" detail={links.linux || links.linuxDeb ? "64-bit Intel and AMD" : "Coming soon"}>
              {links.linux && <a href={downloadHref(links.linux, "download-list")}>Download (AppImage)</a>}
              {links.linuxDeb && <a href={downloadHref(links.linuxDeb, "download-list")}>Download (.deb)</a>}
              {!links.linux && !links.linuxDeb && <span className="mk-muted">Use the web app today.</span>}
            </PlatformCard>
            <PlatformCard title="iPhone and Android" detail="In your phone’s browser">
              <a href={site.webAppPath} onClick={site.go}>Open the web app</a>
              <span className="mk-muted">Add it to your Home Screen for a full-screen app.</span>
            </PlatformCard>
          </div>
        </div>
      </section>
    </>
  );
}

function PlatformCard({ title, detail, children }: { title: string; detail: string; children: ReactNode }) {
  return (
    <div className="mk-panel mk-card mk-platform">
      <h3 className="mk-h3">{title}</h3>
      <span className="mk-muted">{detail}</span>
      {children}
    </div>
  );
}

function SiteFooter({ site }: { site: SiteContext }) {
  return (
    <footer className="mk-footer">
      <div className="mk-wrap mk-footer-grid">
        <div>
          <strong className="mk-footer-brand">Margin Chat</strong>
          <p className="mk-muted">Think in the margins.</p>
          <p className="mk-muted">Help: <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></p>
        </div>
        <nav aria-label="Product">
          <strong>Product</strong>
          <a href={MARKETING_PATHS.home} onClick={site.go}>Overview</a>
          <a href={MARKETING_PATHS.pricing} onClick={site.go}>Pricing</a>
          <a href={MARKETING_PATHS.download} onClick={site.go}>Download</a>
          <a href={MARKETING_PATHS.connect} onClick={site.go}>Connect your AI apps</a>
        </nav>
        <nav aria-label="Account">
          <strong>Account</strong>
          {site.signedIn ? <a href="/" onClick={site.go}>Open Margin Chat</a> : (
            <>
              <a href={AUTH_PATHS.login} onClick={site.go}>Log in</a>
              <a href={AUTH_PATHS.signup} onClick={site.go}>Sign up</a>
            </>
          )}
          <a href={MARKETING_PATHS.terms} onClick={site.go}>Terms</a>
          <a href={MARKETING_PATHS.privacy} onClick={site.go}>Privacy</a>
        </nav>
      </div>
    </footer>
  );
}
