import { useRef, useState } from "react";
import type { useMarkdownVault } from "../lib/useMarkdownVault";
import { carriesFiles, describeDroppedFolders, droppedFiles } from "../lib/fileDrop";
import RecentlyDeleted from "./RecentlyDeleted";
import { formatRelativeTime } from "../lib/conversationSearch";
import { isDesktopApp } from "../lib/platform";
import { desktopSyncDetail, desktopSyncLabel } from "../lib/desktopSyncLabel";

export default function VaultPanel({ vault, cloudSyncEnabled }: { vault: ReturnType<typeof useMarkdownVault>; cloudSyncEnabled: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);
  const [uploaded, setUploaded] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  async function run(action: () => Promise<unknown>) {
    setBusy(true); setError(null); setUploaded(null);
    try { await action(); } catch (failure) { setError(failure instanceof Error ? failure.message : "Unable to complete this action."); }
    finally { setBusy(false); }
  }
  function upload(files: File[], folders: string[] = []) {
    const folderNote = describeDroppedFolders(folders);
    if (!files.length) { if (folderNote) setError(folderNote); return; }
    void run(async () => setUploaded([(await vault.uploadFiles(files)).summary, folderNote].filter(Boolean).join(" ")));
  }
  return <>
    <div><p className="eyebrow">Markdown vault</p><h3>Your files, on every device</h3>
      <p className="thread-dialog-copy">Edits save in this browser’s private storage on your device first. No folder connection is needed. Cloud sync exchanges changes with your other devices when Margin Chat is open or resumes.</p></div>
    <div className="profile-storage-status-list">
      <div className="profile-storage-status"><span>Browser storage · this device</span><strong>{vault.localSaveError ? "Save needs attention" : vault.saving ? "Saving in this browser…" : "Saved in this browser"}</strong><small>Markdown files are stored in space reserved for Margin Chat on this device. These files aren’t visible in Finder or Files.</small></div>
      <div className="profile-storage-status"><span>Other devices</span><strong>{!cloudSyncEnabled ? "Local only" : vault.matchesCloud ? "Up to date" : vault.storageMode === "server" ? "Changes waiting to sync" : "Waiting to sync"}</strong>
        <small>{cloudSyncEnabled ? "Open Margin Chat on another device to receive changes." : "Cloud sync requires a paid plan or admin access."}</small></div>
      {!cloudSyncEnabled ? <div className="profile-storage-status"><span>Copy outside this browser</span>
        <strong>{vault.localDirectoryStatus.directoryName ? `Folder “${vault.localDirectoryStatus.directoryName}”`
          : vault.lastDownloadedAt ? `Downloaded ${formatRelativeTime(new Date(vault.lastDownloadedAt).toISOString())}` : "None yet"}</strong>
        <small>{vault.localDirectoryStatus.directoryName ? "Margin Chat keeps this folder up to date with your vault."
          : "If this browser’s site data is cleared, only a downloaded copy or a connected folder is left. Use Download vault or Choose folder below."}</small></div> : null}
    </div>
    {vault.desktopSync ? <div className="profile-storage-directory-card vault-panel-sync" data-state={vault.desktopSync.state}>
      <div><span>Sync</span><strong>{desktopSyncLabel(vault.desktopSync)}</strong>
        <small>{vault.desktopSync.attention?.message ?? vault.desktopSync.message ?? desktopSyncDetail(vault.desktopSync)}</small>
        <small className="vault-panel-sync-path" title={vault.desktopSync.folderPath}>{vault.desktopSync.folderPath}</small>
        <small>The app keeps this folder and your cloud vault in step, also while this window reloads or is in the background.</small></div>
      <div className="profile-storage-directory-actions">
        <button className="thread-dialog-button" disabled={busy} onClick={() => void run(() => vault.revealInFolder ? vault.revealInFolder() : vault.controlDesktopSync("openFolder"))}>Open vault folder</button>
        <button className="thread-dialog-button" disabled={busy} onClick={() => void run(() => vault.controlDesktopSync(vault.desktopSync?.paused ? "resume" : "pause"))}>
          {vault.desktopSync.paused ? "Resume sync" : "Pause sync"}</button>
      </div>
    </div> : null}
    {uploaded ? <p className="thread-dialog-copy" role="status">{uploaded}</p> : null}
    {(error || vault.message) ? <p className="profile-dialog-error" role="alert">{error ?? vault.message}</p> : null}
    {vault.uploadFailure ? <p className="profile-dialog-error" role="alert">{vault.uploadFailure}</p> : null}
    <div className={`profile-storage-directory-actions vault-panel-drop${dropping ? " is-dropping" : ""}`} data-file-drop
      onDragOver={(event) => {
        if (!carriesFiles(event.dataTransfer)) return;
        event.preventDefault(); event.dataTransfer.dropEffect = busy ? "none" : "copy"; setDropping(true);
      }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false); }}
      onDrop={(event) => {
        if (!carriesFiles(event.dataTransfer)) return;
        event.preventDefault(); setDropping(false);
        if (busy) return;
        const { files, folders } = droppedFiles(event.dataTransfer);
        upload(files, folders);
      }}>
      <button className="thread-dialog-button is-primary" disabled={busy || !cloudSyncEnabled} onClick={() => void run(() => vault.syncNow())}>{busy ? "Working…" : "Sync now"}</button>
      <button className="thread-dialog-button" disabled={busy} onClick={() => void run(vault.download)}>Download vault</button>
      <button className="thread-dialog-button" disabled={busy} onClick={() => uploadInput.current?.click()}>Upload files</button>
      <button className="thread-dialog-button" disabled={busy} onClick={() => input.current?.click()}>Import vault</button>
      <input ref={uploadInput} hidden multiple type="file" onChange={(event) => {
        const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = "";
        upload(files);
      }} />
      <input ref={input} hidden type="file" accept=".zip,application/zip" onChange={(event) => {
        const file = event.currentTarget.files?.[0]; event.currentTarget.value = "";
        if (file) void run(() => vault.importArchive(file));
      }} />
      <small className="vault-panel-drop-hint">{dropping ? "Drop to add these files to your vault" : "Or drop files here, or anywhere in the app"}</small>
    </div>
    <div className="profile-storage-directory-card">
      <div><span>{isDesktopApp() ? "Vault folder" : "Optional folder connection"}</span><strong>{vault.localDirectoryStatus.directoryName ?? "No folder connected"}</strong>
        <small>{vault.folderUnavailable
          ? "Margin Chat can’t find or open this folder right now. It may have been moved, renamed or be on a drive that isn’t connected. Edits save in the app until it’s back, or choose it again."
          : vault.folderAccessMessage
          ? `${vault.folderAccessMessage} Until then, edits save in this browser only.`
          : vault.localDirectoryStatus.directoryName
          ? "This folder also holds Markdown files you can open in other apps. Folder edits are checked before saving and when Margin Chat resumes."
          : vault.localDirectoryStatus.supported
            ? "Choose a folder to also keep your Markdown files somewhere you can open in other apps. Saving in this browser works without a connected folder."
            : "Folder connections aren’t available in this browser. Files still save in its private storage. Use Upload files to add notes, PDFs, photos or a zipped vault folder, and Download vault to get a copy you can open in other apps."}</small></div>
      <div className="profile-storage-directory-actions">
        {vault.folderAccessMessage ? <button className="thread-dialog-button is-primary" disabled={busy} onClick={() => void run(vault.allowDirectoryAccess)}>Allow access</button> : null}
        <button className="thread-dialog-button" disabled={busy || !vault.localDirectoryStatus.supported} onClick={() => void run(vault.chooseDirectory)}>Choose folder</button>
        {vault.localDirectoryStatus.directoryName ? <button className="thread-dialog-button" disabled={busy} onClick={() => void run(vault.clearDirectory)}>Disconnect folder</button> : null}
      </div>
    </div>
    {vault.unsyncedFiles?.length ? <details className="profile-storage-directory-card vault-panel-unsynced">
      <summary><span>Files Margin Chat doesn’t sync</span> <small>{vault.unsyncedFiles.length.toLocaleString("en-US")}</small></summary>
      <small>These stay in the folder as they are. Margin Chat reads Markdown notes, PDFs and images.</small>
      <ul>{vault.unsyncedFiles.slice(0, 200).map((path) => <li key={path}>{path}</li>)}</ul>
      {vault.unsyncedFiles.length > 200 ? <small>And {(vault.unsyncedFiles.length - 200).toLocaleString("en-US")} more.</small> : null}
    </details> : null}
    <RecentlyDeleted entries={vault.recentlyDeleted} onRestore={vault.restoreDeleted} />
    <p className="profile-storage-footnote">Clearing Margin Chat’s site data removes the files saved in this browser. Use Download vault to keep an independent copy. Files already synchronized remain in the cloud, and a connected folder’s files stay in that folder.</p>
  </>;
}
