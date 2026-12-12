import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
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
import { Clip, type ClipName } from "./landing/Clip";
import "./MarketingSite.css";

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

function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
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

// Seeded so the night sky behind the hero window is the same on every visit.
const SKY = (() => {
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const colors = ["var(--mk-sage)", "var(--mk-violet)", "var(--mk-coral)", "var(--mk-ink)"];
  const dots = Array.from({ length: 64 }, (_, index) => ({
    x: next() * 1000, y: next() * 640, r: 1 + next() * 2.6, color: colors[Math.floor(next() * colors.length)], pulse: next() < 0.18, delay: (index % 9) * 0.55,
  }));
  const links: { d: string; color: string }[] = [];
  dots.forEach((from, index) => {
    dots.map((to, other) => ({ other, distance: Math.hypot(from.x - to.x, from.y - to.y) }))
      .filter((candidate) => candidate.other > index && candidate.distance < 200)
      .sort((left, right) => left.distance - right.distance)
      .slice(0, 2)
      .forEach(({ other }) => {
        const to = dots[other];
        const bendX = (from.x + to.x) / 2 + (from.y - to.y) * 0.18;
        const bendY = (from.y + to.y) / 2 + (to.x - from.x) * 0.18;
        links.push({ d: `M${from.x.toFixed(1)},${from.y.toFixed(1)} Q${bendX.toFixed(1)},${bendY.toFixed(1)} ${to.x.toFixed(1)},${to.y.toFixed(1)}`, color: from.color });
      });
  });
  return { dots, links };
})();

function NightSky() {
  return (
    <svg className="mh-sky" viewBox="0 0 1000 640" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <radialGradient id="mh-glow" cx="50%" cy="55%" r="60%"><stop offset="0" stopColor="#16303a" /><stop offset="1" stopColor="#0b1318" /></radialGradient>
      </defs>
      <rect width="1000" height="640" fill="url(#mh-glow)" />
      {SKY.links.map((link, index) => <path key={index} d={link.d} stroke={link.color} strokeOpacity={0.16} fill="none" />)}
      {SKY.dots.map((dot, index) => (
        <g key={index}>
          <circle cx={dot.x} cy={dot.y} r={dot.r * 3.2} fill={dot.color} opacity={0.08} />
          <circle className={dot.pulse ? "mh-pulse" : undefined} style={dot.pulse ? { animationDelay: `${dot.delay}s` } : undefined} cx={dot.x} cy={dot.y} r={dot.r} fill={dot.color} opacity={0.75} />
        </g>
      ))}
    </svg>
  );
}

function HeroActions({ site }: { site: SiteContext }) {
  const primary = primaryDownload(site.platform, site.links);
  return (
    <div className="mh-actions">
      <div className="mh-row">
        {primary.kind === "desktop" ? (
          <a className="mk-btn mh-btn is-solid" href={downloadHref(primary.href ?? "", "hero")} onClick={offerDesktopAgain}><DownloadIcon />{primary.label}</a>
        ) : (
          <a className="mk-btn mh-btn is-solid" href={site.webAppPath} onClick={site.go}>{site.signedIn ? "Open Margin Chat" : primary.label}</a>
        )}
        {/* A plain link: the trial loads as its own page, without the member app around it. */}
        {!site.signedIn ? (
          <a className="mk-btn mh-btn" href={GUEST_PATH}>Try it now, no sign-up</a>
        ) : primary.kind === "desktop" ? (
          <a className="mk-btn mh-btn" href={site.webAppPath} onClick={(event) => { stayInBrowser(); site.go(event); }}>Open in your browser</a>
        ) : null}
      </div>
      <p className="mh-small">{primary.note} <a href={MARKETING_PATHS.download} onClick={site.go}>Other platforms</a></p>
    </div>
  );
}

const FEATURE_TILES: { clip: ClipName; lead: string; rest: string; label: string; wide?: boolean }[] = [
  { clip: "margin-note", lead: "Notes in the margin.", rest: "Select a phrase and write beside it. The page stays exactly where you left it.", label: "Writing a margin note beside a phrase" },
  { clip: "map-view", lead: "A map of everything you know.", rest: "Every note and link drawn as one map beside the page. Click from idea to idea without losing your place.", label: "The Map beside a note, clicking from note to note" },
  { clip: "vault-search", lead: "Ask your own notes.", rest: "Press ⌘K to find the passage, not just the file, or get an answer drawn from your vault with its sources.", label: "Search answering from the vault" },
  { clip: "roadmap", lead: "Learn anything in order.", rest: "Type a goal and AI drafts a roadmap of lessons inside your vault, ready to read, question and extend.", label: "Typing a goal, AI drafts a roadmap, opening lesson one" },
  { clip: "explore", lead: "Explore past the edge of your notes.", rest: "Pull Wikipedia and AI topics onto the map like shelves in a library, read about each one, and keep what’s useful as a note.", label: "Wikipedia shelves on the map, AI topic details, saving one as a note", wide: true },
];

const AI_STEPS: { title: string; call: ReactNode }[] = [
  { title: "Search every note by words or meaning", call: <><b>search_vault</b>(<i>"rapamycin dose and immune effects"</i>)</> },
  { title: "Read a document and see what it links to", call: <><b>read_document</b>(<em>"mTOR and rapamycin"</em>) · <b>list_related</b>(…)</> },
  { title: "Save an answer as a new note, linked to its source", call: <><b>create_document</b>(title: <i>"Weekly dosing trials"</i>, parent: <em>"mTOR and rapamycin"</em>)</> },
  { title: "Turn a course or syllabus into a study roadmap", call: <><b>create_roadmap</b>(<i>"Biology of aging, 12 weeks"</i>)</> },
  { title: "Edit only what AI wrote, never your own lines", call: <><b>update_document</b>(…) <i>// your lines stay yours</i></> },
];

const ICON_FEATURES: { title: string; text: string; icon: ReactNode }[] = [
  { title: "Plain Markdown", text: "Open your notes in any editor.", icon: <><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5M9 13h7M9 17h5" /></> },
  { title: "Your own keys", text: "Use any model you already pay for.", icon: <><circle cx="8" cy="15" r="4" /><path d="M11 12l8-8m-3 3 3 3m-6 0 2 2" /></> },
  { title: "Agent mode", text: "AI works through your notes step by step.", icon: <><path d="M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" /><path d="M19 16l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" /></> },
  { title: "Wiki links", text: "Type [[ to link any note to another.", icon: <><path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1" /><path d="M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1" /></> },
  { title: "Code that runs", text: "Python, SQL and JavaScript cells in a page.", icon: <path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14" /> },
  { title: "Search that answers", text: "Find the line, or ask the whole vault.", icon: <><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></> },
  { title: "Hide from AI", text: "Private notes stay out of every request.", icon: <><path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z" /><path d="M4 4l16 16" /></> },
  { title: "Quiet by default", text: "Extra tools stay off until you want them.", icon: <><path d="M4 5h16v11H4zM8 20h8" /><path d="M8 9h3M8 12h5" /></> },
];

function Lead({ lead, children }: { lead: string; children: ReactNode }) {
  return <p className="mh-lead"><strong>{lead}</strong> <span>{children}</span></p>;
}

function HomePage({ site }: { site: SiteContext }) {
  const hasDesktop = Boolean(site.links.mac || site.links.windows || site.links.linux);
  return (
    <div className="mh">
      <section className="mh-wrap mh-grid mh-hero" aria-label="Introduction">
        <div className="mh-tile mh-pad mh-intro">
          <span className="mh-mark"><Logo size={64} /></span>
          <h1 className="mh-h1">Meet Margin Chat. <span>A second brain for hard problems.</span></h1>
          <HeroActions site={site} />
        </div>
        <div className="mh-tile mh-stage">
          <NightSky />
          <div className="mh-window">
            <div className="mh-window-bar" aria-hidden="true"><i /><i /><i /><span>mTOR and rapamycin</span></div>
            <Clip name="askai" className="mh-video" label="Highlighting a sentence and asking AI: the answer opens as a linked side document" />
          </div>
        </div>
      </section>

      <section className="mh-wrap mh-grid" aria-label="What Margin Chat is">
        <div className="mh-tile mh-pad">
          <Lead lead="Margin Chat is where you think a hard problem through, with AI beside you.">
            Highlight any line to write a note in its margin or ask AI about it. The answer opens as its own document, linked to the words that started it, so a tangent never buries the question. Everything you write is plain Markdown on your own disk, drawn as one map you can walk through.
          </Lead>
        </div>
      </section>

      <section className="mh-wrap mh-grid mh-two" id="features" aria-label="Features">
        {FEATURE_TILES.map((tile) => (
          <article key={tile.clip} className={`mh-tile mh-feature${tile.wide ? " is-wide" : ""}`}>
            <div className="mh-shot"><Clip name={tile.clip} className="mh-video" label={tile.label} /></div>
            <Lead lead={tile.lead}>{tile.rest}</Lead>
          </article>
        ))}
      </section>
      <p className="mh-wrap mh-small mh-note">These are recordings of the real app, using a sample vault about aging research.</p>

      <section className="mh-wrap" id="ai-apps" aria-labelledby="mh-ai-title">
        <div className="mh-band">
          <div>
            <h2 className="mh-h2" id="mh-ai-title">Your AI apps can read and write your vault.</h2>
            <p className="mh-lead"><span>Keep using the AI you already pay for. Connect it once and it searches your notes while you chat, then saves what you make together back into Margin Chat.</span></p>
            <div className="mh-steps">
              {AI_STEPS.map((step, index) => (
                <details key={step.title} open={index === 0}>
                  <summary>{step.title}</summary>
                  <code>{step.call}</code>
                </details>
              ))}
            </div>
            <div className="mh-apps" aria-label="Works with">
              {["Claude", "ChatGPT", "Gemini", "Muse", "Claude Code", "Cursor"].map((app) => <span key={app}>{app}</span>)}
            </div>
            <p><a className="mk-strong-link" href={MARKETING_PATHS.connect} onClick={site.go}>Set up your AI apps →</a></p>
          </div>
          <div className="mh-chat" aria-label="Example of an AI app using Margin Chat">
            <div className="mh-msg is-me">What did my notes say about weekly rapamycin doses? Save a summary next to them.</div>
            <div className="mh-tool"><i /><span><b>search_vault</b> · 6 passages in 3 notes</span></div>
            <div className="mh-tool"><i /><span><b>read_document</b> · mTOR and rapamycin</span></div>
            <div className="mh-msg">Your note on <u>mTOR and rapamycin</u> asks whether a low weekly dose slows aging in humans. Two linked notes cite the 2009 mouse study and one trial on immune response in older adults. I’ve saved a short summary beside them.</div>
            <div className="mh-tool"><i /><span><b>create_document</b> · Weekly dosing trials</span></div>
            <div className="mh-saved"><Logo size={16} />Saved to your vault, linked to “mTOR and rapamycin”</div>
            <p className="mh-small">Sample conversation.</p>
          </div>
        </div>
      </section>

      <section className="mh-wrap mh-grid mh-files" aria-label="Your files and keys">
        <div className="mh-tile mh-pad">
          <div className="mh-path">~/iCloud/Vault/Aging/mTOR and rapamycin.md</div>
          <pre className="mh-code" aria-label="Example note file">
            <span className="is-coral">---</span>{"\n"}
            <span className="is-coral">parent:</span> <span className="is-sage">"[[Why we age]]"</span>{"\n"}
            <span className="is-coral">related:</span>{"\n"}
            {"  - "}<span className="is-sage">"[[Autophagy]]"</span>{"\n"}
            {"  - "}<span className="is-sage">"[[Caloric restriction]]"</span>{"\n"}
            <span className="is-coral">---</span>{"\n"}
            <span className="is-ink"># mTOR and rapamycin</span>{"\n"}
            mTOR is a protein that senses nutrients and{"\n"}tells the cell to grow. Rapamycin blocks it.
          </pre>
        </div>
        <div className="mh-tile mh-pad">
          <h2 className="mh-h2">Your files. Your keys.</h2>
          <p className="mh-lead"><span>The desktop app is free and needs no account. Point it at a folder and your notes stay ordinary Markdown files, links and all.</span></p>
          <ul className="mh-ticks">
            <li><CheckIcon /><span><strong>Bring your own AI.</strong> Add an OpenAI, Anthropic or Gemini key and pay them directly.</span></li>
            <li><CheckIcon /><span><strong>Sync with what you have.</strong> Keep the folder in iCloud Drive or Google Drive.</span></li>
            <li><CheckIcon /><span><strong>Hide anything from AI.</strong> One switch keeps a note out of every AI request.</span></li>
          </ul>
        </div>
      </section>

      <section className="mh-wrap mh-grid mh-two" aria-label="Platforms">
        <div className="mh-tile mh-pad">
          <Lead lead="Made for the computer you think on.">A desktop app first, with the same vault on the web, your phone and beside any page in Chrome.</Lead>
          <dl className="mh-pills">
            <dt>Apps</dt>
            <dd><span className={site.links.mac ? "is-on" : undefined}>Mac</span><span>Web</span><span>iPhone &amp; Android</span><span>Chrome extension</span></dd>
            <dt>{hasDesktop ? "Also" : "Coming"}</dt>
            <dd>{!site.links.mac ? <span>Mac app</span> : null}<span>Windows</span><span>Linux</span></dd>
          </dl>
        </div>
        <div className="mh-tile mh-pad mh-maker">
          <div className="mh-dots" aria-hidden="true"><i className="is-sage" /><i className="is-violet" /><i className="is-coral" /></div>
          <Lead lead="Built for one hard problem first.">Margin Chat started as a tool for working on longevity research with AI. It works the same for any question too big for one chat.</Lead>
        </div>
      </section>

      <section className="mh-wrap" aria-label="More features">
        <div className="mh-tile mh-icons">
          {ICON_FEATURES.map((feature) => (
            <div key={feature.title}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{feature.icon}</svg>
              <h3>{feature.title}</h3>
              <p>{feature.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mh-wrap mh-pricing" aria-labelledby="mh-price-title">
        <h2 className="mh-h2" id="mh-price-title">Free to start. Pay for the cloud when you want it.</h2>
        <div className="mh-grid mh-plans">
          <div className="mh-tile mh-pad mh-plan">
            <h3>Free</h3><div className="mh-price">$0</div>
            <p>The desktop app with your own AI keys.</p>
            <ul><li>No account needed</li><li>Vault folder on your disk</li><li>iCloud or Google Drive sync</li></ul>
            <a className="mk-btn mh-btn is-solid" href={MARKETING_PATHS.download} onClick={site.go}>Download the app</a>
          </div>
          <div className={`mh-tile mh-pad mh-plan${site.cloudAvailable === false ? " is-unavailable" : ""}`}>
            <h3>Cloud{site.cloudAvailable === false ? <small> · Coming soon</small> : null}</h3><div className="mh-price">$10<small> / month</small></div>
            <p>Your vault on every device, your own keys.</p>
            <ul><li>Web and phone</li><li>Cloud vault that syncs itself</li><li>Connect Claude, ChatGPT and Gemini</li></ul>
            <a className="mk-btn mh-btn" href={MARKETING_PATHS.pricing} onClick={site.go}>14-day free trial</a>
          </div>
          <div className="mh-tile mh-pad mh-plan is-featured">
            <h3>Cloud + AI</h3><div className="mh-price">$20<small> / month</small></div>
            <p>Everything in Cloud, and we run the models.</p>
            <ul><li>$20 of AI credit every month</li><li>Unused credit rolls over</li><li>Chrome extension</li></ul>
            <a className="mk-btn mk-btn-primary mh-btn" href={MARKETING_PATHS.pricing} onClick={site.go}>14-day free trial</a>
          </div>
        </div>
      </section>

      <section className="mh-wrap mh-cta" aria-label="Get Margin Chat">
        <Logo size={56} />
        <h2 className="mh-h2">Give your next idea a margin.</h2>
        <HeroActions site={site} />
      </section>
    </div>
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

/** The Mac app is signed but not notarized by Apple, so macOS blocks the first
 * open until the person allows it once in System Settings. */
function MacFirstOpen({ homebrew }: { homebrew: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(homebrew).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }, () => undefined);
  };
  return (
    <div className="mk-first-open">
      <h3 className="mk-h3">The first time you open it</h3>
      <p className="mk-muted">Apple hasn’t reviewed Margin Chat yet, so macOS asks you to allow it once.</p>
      <ol className="mk-steps">
        <li>Open the .dmg and drag Margin Chat into Applications.</li>
        <li>Open Margin Chat. When macOS says it can’t check the app, choose <b>Done</b>.</li>
        <li>Open <b>System Settings</b>, then <b>Privacy &amp; Security</b>. Scroll down and choose <b>Open Anyway</b> next to Margin Chat, then confirm with your password or Touch ID.</li>
      </ol>
      <div className="mk-settings-sketch" aria-hidden="true">
        <span className="mk-settings-sketch-title">Privacy &amp; Security</span>
        <span className="mk-settings-sketch-row">
          <span>“Margin Chat” was blocked to protect your Mac.</span>
          <span className="mk-settings-sketch-button">Open Anyway</span>
        </span>
      </div>
      <p className="mk-muted">After that it opens normally. On macOS 14 Sonoma or earlier you can instead Control-click Margin Chat in Applications, choose Open, then Open again.</p>
      {homebrew && (
        <div className="mk-homebrew">
          <h3 className="mk-h3">Or install with Homebrew</h3>
          <p className="mk-muted">Paste this in Terminal. Homebrew installs Margin Chat into Applications and it opens without the steps above.</p>
          <div className="mk-homebrew-command">
            <code>{homebrew}</code>
            <button type="button" className="mk-btn mk-btn-ghost" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
          </div>
        </div>
      )}
    </div>
  );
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
  let firstOpen: ReactNode = null;
  const version = links.desktopVersion ? ` Version ${links.desktopVersion}.` : "";
  const installer = (href: string, label: string, tone = "primary") => <a className={`mk-btn mk-btn-${tone} mk-btn-lg`} href={downloadHref(href, "download-page")} onClick={offerDesktopAgain}><DownloadIcon />{label}</a>;
  if (tab === "mac" && links.mac) {
    title = "Margin Chat for macOS";
    body = `Free, with no account. Your vault is a folder of Markdown files on your Mac, and AI runs on your own keys. Apple Silicon and Intel.${version}`;
    actions = <>{installer(links.mac, "Download for Mac")}{webApp("Open in your browser", "ghost")}</>;
    // Not notarized by Apple yet, so Gatekeeper stops the first open.
    firstOpen = <MacFirstOpen homebrew={links.homebrew} />;
  } else if (tab === "mac") {
    title = "Margin Chat for macOS";
    body = "Open Margin Chat, then add it to your Dock so it opens in its own window like any other app."
      + " In Safari, choose File, then Add to Dock. In Chrome, open the ⋮ menu, then Cast, save, and share, then Install page as app.";
    actions = webApp();
  } else if (tab === "windows" && links.windows) {
    title = "Margin Chat for Windows";
    body = `The desktop app keeps your vault on your PC and tells you when an update is ready. For 64-bit Windows 10 and 11.${version}`;
    actions = <>{installer(links.windows, "Download for Windows")}{webApp("Open in your browser", "ghost")}</>;
    firstOpen = <p className="mk-muted">If Windows shows “Windows protected your PC”, choose More info, then Run anyway.</p>;
  } else if (tab === "linux" && (links.linux || links.linuxDeb)) {
    title = "Margin Chat for Linux";
    body = `The AppImage runs on most distributions; the .deb installs on Debian, Ubuntu and ChromeOS Linux. For 64-bit Intel and AMD.${version}`;
    actions = <>
      {links.linux && installer(links.linux, "Download AppImage")}
      {links.linuxDeb && installer(links.linuxDeb, "Download .deb", links.linux ? "ghost" : "primary")}
    </>;
    firstOpen = <p className="mk-muted">Make the AppImage executable (right-click, Properties, or chmod +x) before you run it.</p>;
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
            {firstOpen}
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
