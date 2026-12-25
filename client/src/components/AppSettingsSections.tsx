import { useSyncExternalStore } from "react";
import { dictationShortcutLabel, dictationSupported, readDictationButtonPreference, readHoldSpacePreference, saveDictationButtonPreference, saveHoldSpacePreference, subscribeDictationButtonPreference } from "../lib/dictation";
import { readQuietPage, saveQuietPage, subscribeQuietPage } from "../lib/quietPage";
import { setFeature, useFeature } from "../lib/features";
import { saveRediscoverLevel, type RediscoverLevel } from "../lib/rediscover";
import { useRediscoverLevel } from "./RediscoverCard";
import { DEFAULT_NOTEBOOK_PREFS, readNotebookPrefs, saveNotebookPrefs, subscribeNotebookPrefs } from "../lib/notebookPrefs";
import { JEV_DISCLOSURE, type JevStatus } from "../lib/jevAssistance";
import { resetSwipeTips } from "./PhoneSwipeTips";
import { VAULT_SEARCH_DISCLOSURE, type VaultPassageIndex } from "../lib/useVaultPassageIndex";

function vaultIndexSummary(index: VaultPassageIndex) {
  const { status } = index;
  if (index.error) return `Indexing stopped: ${index.error}`;
  if (!status) return index.indexing ? "Indexing your vault…" : null;
  if (!status.available) return "Vault search isn't set up on this server.";
  const passages = `${status.passages.toLocaleString("en-US")} passage${status.passages === 1 ? "" : "s"} indexed`;
  if (!status.cloudEmbeddings) return `${passages}, searchable by exact words.`;
  const pending = status.passages - status.embedded;
  if (index.warning && pending > 0) return `${passages}. ${index.warning}`;
  if (index.indexing || pending > 0) return `${passages}; ${status.embedded.toLocaleString("en-US")} searchable by meaning so far.`;
  return `${passages}, all searchable by meaning.`;
}

export type ThemeMode = "light" | "dark";

export function useVoiceTypingEnabled() {
  return useSyncExternalStore(subscribeDictationButtonPreference, readDictationButtonPreference, () => true);
}

function OptionGroup<T extends string>({ label, options, value, onChange }: {
  label: string; options: Array<[T, string]>; value: T; onChange: (value: T) => void;
}) {
  return (
    <div aria-label={label} className="app-settings-option-group" role="group">
      {options.map(([option, text]) => (
        <button aria-pressed={value === option} className={value === option ? "app-settings-option is-active" : "app-settings-option"}
          key={option} onClick={() => onChange(option)} type="button">{text}</button>
      ))}
    </div>
  );
}

/** Theme, the page and how the AI joins in. */
export function AppearanceSettings({ onSetTheme, theme }: {
  onSetTheme?: (theme: ThemeMode) => void;
  theme?: ThemeMode;
}) {
  const quietPage = useSyncExternalStore(subscribeQuietPage, readQuietPage, () => true);
  const notebook = useSyncExternalStore(subscribeNotebookPrefs, readNotebookPrefs, () => DEFAULT_NOTEBOOK_PREFS);
  const rediscover = useRediscoverLevel();
  return (
    <div className="app-settings-body">
      {theme && onSetTheme ? <div className="app-settings-section">
        <div className="app-settings-copy">
          <span className="app-settings-label">Theme</span>
          <p className="app-settings-description">Choose the workspace theme, or use the quick toggle in the sidebar footer.</p>
        </div>
        <OptionGroup label="Theme" onChange={onSetTheme} options={[["dark", "Dark"], ["light", "Light"]]} value={theme} />
      </div> : null}

      <div className="app-settings-section app-settings-switch-section">
        <div className="app-settings-copy">
          <label className="app-settings-label" htmlFor="quiet-page">Quiet page</label>
          <p className="app-settings-description" id="quiet-page-disclosure">
            Warm paper and a serif page, one line above the document, no frame around it, and the sidebar closed until you open it (⌘⇧B). View and authorship controls show when you point at them. Turn this off for the full toolbars.
          </p>
        </div>
        <input id="quiet-page" type="checkbox" role="switch" aria-describedby="quiet-page-disclosure"
          checked={quietPage} onChange={(event) => saveQuietPage(event.target.checked)} />
      </div>

      <div className="app-settings-section">
        <div className="app-settings-copy">
          <span className="app-settings-label">Rediscover</span>
          <p className="app-settings-description">
            Brings back older notes of yours. When you open: once a day at most, a small card with a note you haven't seen in a while, or a page you saved from Chrome and haven't been back to. While writing too: when you pause, an older note about the passage you're writing shows quietly in the margin beside it (“You wrote about this in March”), up to three per document. Your answers set when a note comes back. Nothing is sent as a notification. Turn on Connection questions in Features to have the AI ask how two notes connect.
          </p>
        </div>
        <OptionGroup<RediscoverLevel> label="Rediscover" onChange={saveRediscoverLevel}
          options={[["off", "Off"], ["open", "When you open"], ["writing", "While writing too"]]} value={rediscover} />
      </div>

      <div className="app-settings-section">
        <div className="app-settings-copy">
          <span className="app-settings-label">AI behaviour</span>
          <p className="app-settings-description">Thinks with you: press Enter after a line or paragraph and the AI thinks along in the margin (it answers a question you asked, weighs a choice, or adds what a claim leaves out). When you ask: the AI only answers what you ask.</p>
        </div>
        <OptionGroup label="AI behaviour" onChange={(aiBehaviour) => saveNotebookPrefs({ aiBehaviour })}
          options={[["thinks", "Thinks with you"], ["asks", "When you ask"]]} value={notebook.aiBehaviour} />
      </div>

      <div className="app-settings-section">
        <div className="app-settings-copy">
          <span className="app-settings-label">It leans</span>
          <p className="app-settings-description">How the AI's margin questions push: helping your idea, plainly, or as a sceptic.</p>
        </div>
        <OptionGroup label="It leans" onChange={(stance) => saveNotebookPrefs({ stance })}
          options={[["supportive", "Supportive"], ["neutral", "Neutral"], ["antagonistic", "Antagonistic"]]} value={notebook.stance} />
      </div>

      <div className="app-settings-section">
        <div className="app-settings-copy">
          <span className="app-settings-label">Notes and questions appear</span>
          <p className="app-settings-description">As small bubbles with each note's first words, which you click to open, or as full notes in a wide right margin. Phones use bubbles while the quiet page is on.</p>
        </div>
        <OptionGroup label="Notes and questions appear" onChange={(marginMode) => saveNotebookPrefs({ marginMode })}
          options={[["bubbles", "Bubbles"], ["full", "Full notes"]]} value={notebook.marginMode} />
      </div>

      <div className="app-settings-section">
        <div className="app-settings-copy">
          <span className="app-settings-label">Open notes and side documents in the margin</span>
          <p className="app-settings-description">Beside the page, notes and side documents rest as titles and open where you click. They can stay open until you fold them, with the margin scrolling along, or close on their own when you open another.</p>
        </div>
        <OptionGroup label="Open notes and side documents in the margin" onChange={(marginCards) => saveNotebookPrefs({ marginCards })}
          options={[["stay", "Stay open"], ["one", "One at a time"]]} value={notebook.marginCards} />
      </div>

      <div className="app-settings-section">
        <div className="app-settings-copy">
          <span className="app-settings-label">On a phone, notes open from</span>
          <p className="app-settings-description">The bottom, as a sheet you drag to any height, or the side, covering all but a thin strip of the page on the left. Tap the strip to go back to the page.</p>
        </div>
        <OptionGroup label="On a phone, notes open from" onChange={(phoneNotesFrom) => saveNotebookPrefs({ phoneNotesFrom })}
          options={[["bottom", "Bottom"], ["side", "Side"]]} value={notebook.phoneNotesFrom} />
      </div>

      <div className="app-settings-section">
        <div className="app-settings-copy">
          <span className="app-settings-label">Phone swipe tips</span>
          <p className="app-settings-description">On a phone, swipe the title to go between side docs, and swipe the page to bring in its margin notes. The tips that teach this show the first times only.</p>
        </div>
        <button type="button" className="app-settings-option" onClick={resetSwipeTips}>Show tips again</button>
      </div>

    </div>
  );
}

/** The mic button and hold-Space dictation; empty where the browser can't record. */
export function VoiceTypingSettings() {
  const showDictationButton = useVoiceTypingEnabled();
  const holdSpaceToTalk = useSyncExternalStore(subscribeDictationButtonPreference, readHoldSpacePreference, () => true);
  const voice = useFeature("voice");
  if (!dictationSupported()) {
    return <p className="thread-dialog-copy">Voice typing isn&apos;t available in this browser.</p>;
  }
  if (!voice) {
    return <div className="app-settings-body">
      <p className="thread-dialog-copy">Voice typing is off. Turn it on to get a mic in text fields and Hold Space to talk.</p>
      <div className="thread-dialog-actions">
        <button className="thread-dialog-button is-primary" type="button" onClick={() => setFeature("voice", true)}>Turn on voice typing</button>
      </div>
    </div>;
  }
  return (
    <div className="app-settings-body">
      <div className="app-settings-section app-settings-switch-section">
        <div className="app-settings-copy">
          <label className="app-settings-label" htmlFor="dictation-button">Voice typing button</label>
          <p className="app-settings-description" id="dictation-button-disclosure">
            Shows a mic on the text field you&apos;re in, on phones too. Press {dictationShortcutLabel()} to start and again to stop, or hold it while you talk; Esc cancels. Recordings are sent to OpenAI to transcribe, using your OpenAI key when you&apos;ve added one, otherwise your Plus credit.
          </p>
        </div>
        <input id="dictation-button" type="checkbox" role="switch" aria-describedby="dictation-button-disclosure"
          checked={showDictationButton} onChange={(event) => saveDictationButtonPreference(event.target.checked)} />
      </div>

      <div className="app-settings-section app-settings-switch-section">
        <div className="app-settings-copy">
          <label className="app-settings-label" htmlFor="dictation-hold-space">Hold Space to talk</label>
          <p className="app-settings-description" id="dictation-hold-space-disclosure">
            In any text field, hold Space and talk, then let go to type what you said, like Claude Code. A quick tap still types a space, and on an empty document line it still opens AI; holding there talks into the AI box.
          </p>
        </div>
        <input id="dictation-hold-space" type="checkbox" role="switch" aria-describedby="dictation-hold-space-disclosure"
          checked={holdSpaceToTalk} onChange={(event) => saveHoldSpacePreference(event.target.checked)} />
      </div>
    </div>
  );
}

/** Jev and search by meaning, the AI features that read your vault. */
export function AiFeatureSettings({ jevEnabled = false, jevStatus = "off", onSetJevEnabled, vaultIndex }: {
  jevEnabled?: boolean;
  jevStatus?: JevStatus;
  onSetJevEnabled?: (enabled: boolean) => void;
  /** The cloud vault's search index; absent when the workspace isn't stored in the cloud. */
  vaultIndex?: VaultPassageIndex;
}) {
  if (!onSetJevEnabled && !vaultIndex) return null;
  const summary = vaultIndex ? vaultIndexSummary(vaultIndex) : null;
  return (
    <div className="app-settings-body">
      {onSetJevEnabled ? <div className="app-settings-section jev-settings-section">
        <div className="app-settings-copy">
          <label className="app-settings-label" htmlFor="jev-assistance">Jev assistance</label>
          <p className="app-settings-description" id="jev-assistance-disclosure">{JEV_DISCLOSURE}</p>
          <p className="app-settings-description">Improves topic categories, related items, chat context selection, and Auto routing. Saved for this account on this device.</p>
          {jevEnabled && (jevStatus === "unconfigured" || jevStatus === "unavailable") ? <p className="app-settings-description" role="status">{jevStatus === "unconfigured" ? "Jev is not configured on this server." : "Jev is temporarily unavailable."} The usual chat and categories remain available.</p> : null}
        </div>
        <input id="jev-assistance" type="checkbox" role="switch" aria-describedby="jev-assistance-disclosure" checked={jevEnabled} onChange={(event) => onSetJevEnabled(event.target.checked)} />
      </div> : null}

      {vaultIndex ? <div className="app-settings-section app-settings-switch-section">
        <div className="app-settings-copy">
          <label className="app-settings-label" htmlFor="vault-search-meaning">Search by meaning</label>
          <p className="app-settings-description" id="vault-search-meaning-disclosure">{VAULT_SEARCH_DISCLOSURE}</p>
          {summary ? <p className="app-settings-description" role="status">{summary}</p> : null}
        </div>
        <input id="vault-search-meaning" type="checkbox" role="switch" aria-describedby="vault-search-meaning-disclosure"
          checked={vaultIndex.status?.cloudEmbeddings ?? true} disabled={vaultIndex.saving || vaultIndex.status?.available === false}
          onChange={(event) => void vaultIndex.setCloudEmbeddings(event.target.checked)} />
      </div> : null}
    </div>
  );
}
