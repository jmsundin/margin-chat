import { apiFetch } from "./apiTransport";
import { isAppUpdateLocked, useAppUpdateGuard } from "./appUpdateSafety";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { AppState, AuthenticatedUser } from "../types";
import { requestAccountExport, type StateUploadProgress } from "./api";
import { GUEST_USER_ID } from "./guestMode";
import { getStateSavedAtStorageKey, getStateStorageKey, loadLastFocusedDocument, saveLastFocusedDocument } from "./appState";
import { createVaultTransport, unreachableKind, VaultUnreachableError, vaultUnreachableMessage } from "./vaultApi";
import { FolderChangingError } from "./fileSnapshot";
import { listTrash, type TrashEntry } from "./vaultTrash";
import { FolderDeletionHeldError, type HeldFolderDeletion } from "./folderDeletionGuard";
import { folderReadingFromBaseline, folderWrite, rememberFolderWrite, takeInFolderScan } from "./vaultFolderSync";
import { BACKUP_REMIND_MS, loadVaultBackup, onlyCopyReminder, saveVaultBackup, vaultFingerprint, type OnlyCopyReminder } from "./vaultBackupReminder";
import { LocalVaultUnavailableError, bytesToBase64, canRecoverWithFreshVaultCopy, createBrowserVaultStore, createVaultStoreWithMemoryFallback, exportVault, importVault, inMemoryVaultNotice, markStrandedVaultCopyMerged, readStrandedVaultCopies, recoverWithFreshVaultCopy,
  startFreshVaultCopy, takeVaultRecoveryNotice, vaultFileBytes } from "./vaultLocal";
import { attachmentPath, MAX_VAULT_MEDIA_BYTES, MAX_VAULT_MEDIA_LABEL, mediaContentType, resolveVaultMediaPath, vaultEmbedMarkdown } from "./documentMedia";
import type { VaultMedia } from "./vaultMedia";
import type { RelatedCloudOptions } from "./relatedDocuments";
import { VaultSync, pendingVaultChanges, type VaultSyncItem } from "./vaultSync";
import { summarizeSyncActivity, type SyncActivityRow } from "./syncActivity";
import { sameVaultFile } from "./vaultTypes";
import { VaultFileUploadError, VaultFileUploadsError, type DirectoryStats, type VaultDownloadProgress, type VaultEntry, type VaultFile, type VaultManifest, type VaultIndex, type VaultIndexEntry, type VaultSearchEvent, type VaultSnapshot, type VaultConflict } from "./vaultTypes";
import { planVaultEviction, preserveDeferredWorkspaceReferences, recentVaultEntries, vaultHydrationClosure } from "./vaultHydration";
import { recordDocumentHistory } from "./documentHistory";
import { WORKING_SET_IDLE_MS, claimWorkingSetCheck, loadOpenedDocuments, recordOpenedDocuments, workspaceReferenceIds } from "./vaultWorkingSet";
import { createVaultFileRenderer, hasSameAuthoredState, normalizeVaultMarkdownIdentities, stateToVaultFiles, vaultFileListings, vaultToState, workspaceFromVault } from "./vaultWorkspace";
import {
  vaultFileDocumentPaths, loadAddedVaultFileDates, recordAddedVaultFileDates, recordCloudVaultFileDates, vaultFileContentType, vaultFileDocumentId, withAddedVaultFileDates,
  withoutUntouchedVaultFileDocuments, type VaultFileListing,
} from "./vaultFileDocuments";
import { describeVaultUpload, planVaultUpload } from "./vaultUpload";
import {
  canSyncWorkspaceToCloud, pickLocalDirectory, connectLocalDirectory, requestLocalDirectoryPermission, clearLocalDirectory, getLocalDirectoryStatus,
  listLocalDirectories, reconnectLocalDirectory, watchLocalDirectory, type RememberedLocalDirectory,
  getLocalWorkspaceFileName, readLocalDirectoryWorkspace, writeLocalDirectory,
  readLocalDirectoryCompanions, listLocalDirectoryFiles, readLocalDirectoryFile,
  localDirectoryAvailability, FolderUnavailableError, LocalDirectoryConflictError, type LocalDirectoryStatus, type ConnectedFolder,
} from "./workspaceStorage";
import { isDesktopApp } from "./platform";
import { createVaultFolder, isVaultFolderPromptSnoozed, saveVaultFolderPromptSnooze, VaultFolderExistsError, vaultFolderName, vaultFolderPrompt } from "./desktopVault";
import { DesktopVaultError, desktopSyncBridge, desktopVaultBridge, desktopVaultFs, unwrap, type DesktopSyncAction, type DesktopSyncStatus } from "./vaultFsDesktop";
import { isVaultFs, toVaultFs } from "./vaultFsAccess";
import type { MarkdownWorkspace } from "./workspaceMarkdown";
import { historyVaultFiles, type HistoryChat, type HistoryImportReceipt } from "./chatHistoryImport";
import { listDocumentVersions } from "./versionHistory";
import { clearUnsavedEdits, createTabId, diffUnsavedEdits, readUnsavedEdits, removeUnsavedEditsKey, writeUnsavedEdits } from "./unsavedEdits";

type StorageMode = "loading" | "fallback" | "local" | "server";

/** How many recently used documents a new device downloads before anything else. */
const RECENT_DOCUMENT_COUNT = 12;
/** Families downloading at once while recent documents stream in. */
const STREAM_WIDTH = 3;
/** New files one folder scan takes in, in bytes; a folder with more is taken in over several scans. */
const FOLDER_SCAN_NEW_BYTES = 160 * 1024 * 1024;
const MANUAL_SYNC_MIN_MS = 800;
/** How long keys typed together wait to be saved on this device as one. */
const LOCAL_SAVE_DELAY_MS = 400;
/** Network failures in a row that sync retries quietly before saying cloud sync is stuck. */
const QUIET_UNREACHABLE_FAILURES = 3;
/** The quiet retries wait this long, then twice as long. */
const QUICK_RETRY_MS = 2_500;

/** A sync that only uploads shows its documents once it has run this long, so a quick save after typing stays quiet. */
const SYNC_SHOW_AFTER_MS = 1_000;
/** How long the finished sync's documents stay listed, so the last ones can be read. */
const SYNC_LINGER_MS = 2_500;

/** How often working in the open document moves it up Recently viewed again. */
const HISTORY_WORK_EVERY_MS = 60_000;

export interface VaultFetchStatus {
  label: string;
  /** Known only for some work, such as reading a folder: how many of how many files are done. */
  done?: number;
  total?: number;
  /** The documents a sync is moving, named, when the sync is what's shown. */
  rows?: SyncActivityRow[];
  /** The sync has finished; its documents stay listed a moment. */
  finished?: boolean;
}

/** How often a hidden desktop window checks the cloud. Every check wakes the database (set to 15 s before 2026-12-30). */
const HIDDEN_DESKTOP_REFRESH_MS = 10 * 60_000;

export function useMarkdownVault(args: {
  user: AuthenticatedUser;
  storageUserId?: string;
  state: AppState;
  setState: Dispatch<SetStateAction<AppState>>;
  legacyHasState: boolean;
}) {
  const { user, setState } = args;
  const storageUserId = args.storageUserId ?? user.id;
  const stateRef = useRef(args.state);
  stateRef.current = args.state;
  const enabled = canSyncWorkspaceToCloud(user);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const [ready, setReady] = useState(false);
  const [storageMode, setStorageMode] = useState<StorageMode>("loading");
  const [matchesCloud, setMatchesCloud] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  /** Which large files couldn't reach the cloud on the last sync, and why; null once every file has. */
  const [uploadFailure, setUploadFailure] = useState<string | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const [conflicts, setVaultConflicts] = useState<VaultConflict[]>([]);
  // Every save reports the conflicts again; the same ones keep their list, so the workspace doesn't draw itself again.
  const setConflicts = (next: VaultConflict[]) => setVaultConflicts((current) =>
    current.length === next.length && current.every((conflict, index) => conflict === next[index]) ? current : next);
  const [saving, setSaving] = useState(false);
  const [localSaveError, setLocalSaveError] = useState<string | null>(null);
  const [localDirectoryStatus, setDirectoryStatus] = useState<LocalDirectoryStatus>({
    directoryName: null, fileName: getLocalWorkspaceFileName(storageUserId), permission: "unselected", supported: false,
  });
  const [localDirectories, setLocalDirectories] = useState<RememberedLocalDirectory[]>([]);
  /** The remembered folder itself can't be opened (moved, deleted, or on a drive that isn't connected). */
  const [folderUnavailable, setFolderUnavailable] = useState(false);
  /** Files in the desktop app's vault folder that Margin Chat leaves alone and doesn't sync. */
  const [unsyncedFiles, setUnsyncedFiles] = useState<string[]>([]);
  const [folderPromptSnoozed, setFolderPromptSnoozed] = useState(() => isVaultFolderPromptSnoozed(storageUserId));
  /** A folder scan that would delete many documents waits here for the user's answer. */
  const [heldFolderDeletion, setHeldFolderDeletion] = useState<HeldFolderDeletion | null>(null);
  const heldDeletionKey = useRef<string | null>(null);
  const folderDeletionChoice = useRef<{ key: string; choice: "restore" | "delete" } | null>(null);
  /** Documents deleted in the last 30 days, newest first. */
  const [recentlyDeleted, setRecentlyDeleted] = useState<TrashEntry[]>([]);
  /** Set while this browser holds the only copy of the vault. */
  const [onlyCopy, setOnlyCopy] = useState<OnlyCopyReminder | null>(null);
  const [lastDownloadedAt, setLastDownloadedAt] = useState(() => loadVaultBackup(storageUserId).downloadedAt ?? null);
  const [backupChecks, setBackupChecks] = useState(0);
  const projectionPending = useRef(false);
  const [vaultIndex, setVaultIndex] = useState<VaultIndex | null>(null);
  const vaultIndexRef = useRef<VaultIndex | null>(null);
  const [deferredPaths, setDeferredPaths] = useState<ReadonlySet<string>>(() => new Set());
  const deferredIds = useRef<Set<string>>(new Set());
  const [downloadProgress, setDownloadProgress] = useState<VaultDownloadProgress | null>(null);
  /** A large file on its way to the cloud, shown beside the sync indicator. */
  const [uploadProgress, setUploadProgress] = useState<{ path: string; percent: number } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [streamingPaths, setStreamingPaths] = useState<ReadonlySet<string>>(() => new Set());
  const [arrivingIds, setArrivingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [openingPath, setOpeningPath] = useState<string | null>(null);
  /** A sync the person asked for (Sync now, or pulling down on a phone) is running. */
  const [manualSyncs, setManualSyncs] = useState(0);
  const manualSyncsRef = useRef(0);
  manualSyncsRef.current = manualSyncs;
  /** Which documents the sync is moving; `shown` once the indicator names them. */
  const [syncActivity, setSyncActivity] = useState<{ items: VaultSyncItem[]; running: boolean; shown: boolean } | null>(null);
  const syncActivityTimers = useRef<{ show?: number; hide?: number }>({});
  /** The vault folder being read in the background just after the workspace opened. */
  const [readingFolder, setReadingFolder] = useState<string | null>(null);
  /** A folder being opened as the vault (copied into, or read for the first time) while the workspace is in use. */
  const [connectingFolder, setConnectingFolder] = useState<string | null>(null);
  /** Why opening the last folder failed, for the folder screen to say once it shows again. */
  const [folderConnectError, setFolderConnectError] = useState<string | null>(null);
  /** How far the folder read that is being shown has got; only reads someone is waiting on report it. */
  const [folderScan, setFolderScan] = useState<{ done: number; total: number; changed: number; stage: "reading" | "adding" | "writing" } | null>(null);
  const reportFolderScan = useRef(false);
  /** New files in the folder left for later scans, so a folder full of large files is taken in a batch at a time. */
  const [folderFilesLeft, setFolderFilesLeft] = useState(0);
  /** Counts syncs that uploaded changes, so search can index them soon. */
  const [uploads, setUploads] = useState(0);
  /** The desktop app's own sync of the vault folder, once the page handed it over; the page then only reads and writes the folder. */
  const [desktopSync, setDesktopSync] = useState<DesktopSyncStatus | null>(null);
  /** The folder the desktop app syncs with the cloud for this page; null while the page syncs the cloud itself. */
  const desktopSyncFolder = useRef<string | null>(null);
  const engineRef = useRef<VaultSync | null>(null);
  const storeRef = useRef<ReturnType<typeof createVaultStoreWithMemoryFallback> | null>(null);
  // When Chrome refuses this site's storage even after a fresh copy, open the cloud vault in memory for this session.
  if (!storeRef.current) storeRef.current = createVaultStoreWithMemoryFallback(createBrowserVaultStore(storageUserId),
    () => !initialized.current && enabledRef.current && !canRecoverWithFreshVaultCopy(storageUserId));
  if (!engineRef.current) engineRef.current = new VaultSync(storeRef.current, createVaultTransport(user.id, (status) => {
    projectionPending.current = status === "pending";
  }, (progress) => {
    if (!mounted.current) return;
    // Whole percents only, so a large upload doesn't redraw the page for every chunk.
    setUploadProgress((current) => {
      if (!progress) return null;
      const percent = progress.total ? Math.floor(progress.loaded / progress.total * 100) : 0;
      return current?.path === progress.path && current.percent === percent ? current : { path: progress.path, percent };
    });
  }, (dates) => recordCloudVaultFileDates(storageUserId, dates)));
  const engine = engineRef.current;
  engine.keepEditVersions = true;
  engine.onDownload = (progress) => {
    if (mounted.current) setDownloadProgress(progress.total ? progress : null);
  };
  engine.onActivity = (items, running) => {
    if (!mounted.current) return;
    const timers = syncActivityTimers.current;
    window.clearTimeout(timers.hide);
    if (running) {
      // Downloads and syncs someone asked for show at once; a save of what was just typed only if it takes a while.
      const now = manualSyncsRef.current > 0 || items.some((item) => item.direction === "down");
      setSyncActivity((current) => ({ items, running, shown: now || !!current?.shown }));
      if (!now && timers.show === undefined) {
        timers.show = window.setTimeout(() => {
          timers.show = undefined;
          if (mounted.current) setSyncActivity((current) => current?.running ? { ...current, shown: true } : current);
        }, SYNC_SHOW_AFTER_MS);
      }
      return;
    }
    window.clearTimeout(timers.show);
    timers.show = undefined;
    // A document that didn't upload stays listed until the next sync or until it is closed, so it can't be missed.
    const failed = items.some((item) => item.state === "failed");
    setSyncActivity((current) => (current?.shown || failed) && items.length ? { items, running: false, shown: true } : null);
    if (!failed) timers.hide = window.setTimeout(() => { if (mounted.current) setSyncActivity(null); }, SYNC_LINGER_MS);
  };
  engine.onUpload = () => {
    if (mounted.current) setUploads((count) => count + 1);
  };
  const [tabId] = useState(createTabId);
  const displayedFiles = useRef<Record<string, VaultFile>>({});
  const displayedState = useRef(args.state);
  const [initialFocus] = useState(() => loadLastFocusedDocument(storageUserId));
  const pendingFocus = useRef(initialFocus);
  const [renderFiles] = useState(createVaultFileRenderer);
  const folder = useRef<MarkdownWorkspace | null>(null);
  const folderId = useRef<string | null>(null);
  const folderCompanions = useRef<Record<string, VaultFile>>({});
  /** The size and date each file in `folder` and `folderCompanions` was read at; a file still the same isn't read again. */
  const folderStats = useRef<DirectoryStats>({});
  /** PDFs and images in the connected folder, including ones too large to sync. */
  const localFiles = useRef<VaultFileListing[]>([]);
  /** Files in the folder the last scan left for the next one; writes to the folder leave them alone. */
  const folderDeferred = useRef<Set<string>>(new Set());
  const mounted = useRef(true);
  const queue = useRef(Promise.resolve());
  const localInFlight = useRef<Promise<VaultSnapshot> | null>(null);
  const automaticRefreshPending = useRef(false);
  const refreshAgain = useRef(false);
  const initialized = useRef(false);
  const hasVaultContent = useRef(false);
  const writing = useRef(false);

  useAppUpdateGuard("vault", {
    check: () => !ready ? "A workspace is still loading. Wait a moment and try again." : null,
    canReload: () => stateRef.current === displayedState.current && !localInFlight.current && !writing.current,
    flush: async () => {
      await queue.current;
      await saveAppState();
    },
  });

  function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const next = queue.current.then(operation);
    queue.current = next.then(() => undefined, () => undefined);
    return next;
  }

  /** Whether this page talks to the cloud vault itself (not when the desktop app syncs the folder for it). */
  function cloudInPage() {
    return enabledRef.current && desktopSyncFolder.current === null;
  }

  function showDesktopSync(status: DesktopSyncStatus) {
    if (!mounted.current || status.folderId !== desktopSyncFolder.current) return;
    setDesktopSync((current) => {
      // Uploads finished: search can index them soon.
      if (current && current.pending > 0 && status.state === "synced" && status.pending === 0) setUploads((count) => count + 1);
      return status;
    });
    if (status.state === "synced" || status.state === "syncing" || status.state === "paused") {
      setStorageMode(status.state === "paused" ? "fallback" : "server");
      setMessage(status.state === "syncing" ? status.message ?? null : null);
    } else if (status.state === "offline" || status.state === "attention") {
      setStorageMode("fallback");
      // Held deletions and a missing folder have their own prompts in the page.
      setMessage(status.attention && ["held", "missing"].includes(status.attention.reason) ? null : status.attention?.message ?? status.message ?? null);
    }
    setMatchesCloud(status.state === "synced" && status.pending === 0 && stateRef.current === displayedState.current);
  }

  /**
   * Has the desktop app keep this folder and the cloud vault in step from now on. Called once the page has
   * synced the folder itself with nothing left to upload, so the app starts from a folder that matches the
   * cloud. Returns whether the app took over; if not (an older app, or it refused), the page keeps syncing.
   */
  async function handOverSync(directoryId: string) {
    const bridge = desktopSyncBridge();
    if (!bridge || !enabledRef.current) return false;
    try {
      const status = await unwrap(bridge.syncStart(user.id, directoryId));
      desktopSyncFolder.current = directoryId;
      showDesktopSync(status);
      return true;
    } catch {
      return false;
    }
  }

  function stopDesktopSync() {
    desktopSyncFolder.current = null;
    if (mounted.current) setDesktopSync(null);
  }

  /** Asks the desktop app's sync to do something now; answers once it has. */
  async function controlDesktopSync(action: DesktopSyncAction) {
    const bridge = desktopSyncBridge();
    const directoryId = desktopSyncFolder.current;
    if (!bridge || !directoryId) return;
    showDesktopSync(await unwrap(bridge.syncControl(user.id, directoryId, action)));
  }

  const unreachableFailures = useRef(0);
  const quickRetryTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(quickRetryTimer.current), []);

  function report(error: unknown) {
    if (!mounted.current) return;
    // A busy connected folder says nothing about the vault or cloud sync.
    if (error instanceof FolderChangingError) { setMessage(error.message); return; }
    // Held folder deletions have their own prompt; the vault and cloud sync are fine.
    if (error instanceof FolderDeletionHeldError) return;
    // So does a folder that can't be opened (folderUnavailable).
    if (error instanceof FolderUnavailableError) return;
    setStorageMode(enabledRef.current ? "fallback" : "local");
    setMatchesCloud(false);
    // Large files that couldn't upload get a notice that stays until they do; everything else synced.
    if (error instanceof VaultFileUploadError || error instanceof VaultFileUploadsError) { setUploadFailure(error.message); return; }
    const detail = error instanceof Error ? error.message : "Your vault could not be synchronized.";
    // Say which it is (offline, the server out of reach, or the server too slow) and what sync was doing.
    const kind = unreachableKind(error);
    if (kind) {
      // A phone app coming back from the background fails its first requests while the network wakes up.
      // Try again soon, and only say sync is stuck once it keeps failing.
      unreachableFailures.current += 1;
      if (unreachableFailures.current < QUIET_UNREACHABLE_FAILURES) {
        window.clearTimeout(quickRetryTimer.current);
        quickRetryTimer.current = window.setTimeout(() => { if (mounted.current) scheduleAutomaticRefresh(); }, QUICK_RETRY_MS * unreachableFailures.current);
        return;
      }
    }
    setMessage(error instanceof VaultUnreachableError ? error.message : kind ? vaultUnreachableMessage(kind, "syncing") : detail);
  }

  function rememberDeferred(snapshot: VaultSnapshot) {
    const deferred = snapshot.deferred ?? {};
    deferredIds.current = new Set(Object.values(deferred).flatMap((entry) => entry.id ? [entry.id] : []));
    if (!mounted.current) return;
    setDeferredPaths((current) => {
      const paths = Object.keys(deferred);
      return paths.length === current.size && paths.every((path) => current.has(path)) ? current : new Set(paths);
    });
  }

  function showTrash(snapshot: VaultSnapshot) {
    if (!mounted.current) return;
    const entries = listTrash(snapshot.files);
    setRecentlyDeleted((current) => current.length === entries.length && current.every((entry, index) => entry.key === entries[index].key)
      ? current : entries);
  }

  function publish(snapshot: VaultSnapshot) {
    rememberDeferred(snapshot);
    showTrash(snapshot);
    const next = vaultToState(snapshot.files, stateRef.current, pendingFocus.current, withAddedVaultFileDates(
      vaultFileListings(snapshot.files, Object.keys(snapshot.deferred ?? {}), localFiles.current), loadAddedVaultFileDates(storageUserId)));
    if (pendingFocus.current === next.activeConversationId) pendingFocus.current = null;
    // Saved files are never changed in place, so the displayed set can share them.
    displayedFiles.current = { ...snapshot.files };
    displayedState.current = next;
    hasVaultContent.current = workspaceFromVault(snapshot.files).manifest.files.length > 0;
    stateRef.current = next;
    if (!mounted.current) return;
    if (!pendingFocus.current) saveLastFocusedDocument(storageUserId, next.activeConversationId);
    setState(next);
    setConflicts(snapshot.conflicts);
    setMatchesCloud(enabledRef.current && pendingVaultChanges(snapshot).length === 0);
  }

  function saveAppState(): Promise<VaultSnapshot> {
    if (localInFlight.current) return localInFlight.current;
    const work = (async () => {
      try {
        let snapshot: VaultSnapshot;
        do { snapshot = await saveLatestAppState(); }
        while (stateRef.current !== displayedState.current);
        // Everything this tab showed is in the vault now; a rescue copy taken while it was saving isn't needed.
        clearUnsavedEdits(storageUserId, tabId);
        if (mounted.current) setLocalSaveError(null);
        return snapshot;
      } catch (error) {
        if (mounted.current) setLocalSaveError(error instanceof Error ? error.message : "This edit could not be saved on your device.");
        throw error;
      }
    })();
    localInFlight.current = work;
    void work.finally(() => { if (localInFlight.current === work) localInFlight.current = null; }).catch(() => undefined);
    return work;
  }

  /** The vault files for what the page shows now, rendered on top of what it last saved. */
  function renderLatestFiles() {
    // Keep settings durable without turning the empty editor into a document,
    // including after the last authored document was deleted on another device.
    const conversations = Object.values(withoutUntouchedVaultFileDocuments(stateRef.current).conversations);
    const pristine = conversations.length === 1 && conversations[0].kind !== "note" && conversations[0].title === "New chat"
      && !conversations[0].messages.length && !conversations[0].notes?.length && !conversations[0].documents?.length
      && !conversations[0].document?.blocks.some((block) => block.content.trim());
    const editingState = stateRef.current;
    const settingsOnly = !hasVaultContent.current && pristine;
    let next = renderFiles(settingsOnly ? { ...editingState, conversations: {} } : editingState, displayedFiles.current);
    if (deferredIds.current.size && next["workspace.json"]) {
      const sidecar = preserveDeferredWorkspaceReferences(next["workspace.json"], displayedFiles.current["workspace.json"], deferredIds.current);
      if (sidecar !== next["workspace.json"]) next = { ...next, "workspace.json": sidecar };
    }
    return { next, editingState, settingsOnly };
  }

  /**
   * The page is going away (reload, close, switching apps): copy what isn't saved yet somewhere synchronous,
   * because the save started at the same moment may not finish. The next start merges it back.
   */
  function rescueUnsavedEdits() {
    if (!initialized.current || stateRef.current === displayedState.current) return;
    try {
      if (hasSameAuthoredState(stateRef.current, displayedState.current)) return;
      const edits = diffUnsavedEdits(renderLatestFiles().next, displayedFiles.current);
      if (edits) writeUnsavedEdits(storageUserId, tabId, edits);
    } catch {
      // Rendering failed; the regular save reports the same problem.
    }
  }

  /** Merges edits a tab copied aside as it closed, before anything else reads the vault. */
  async function recoverUnsavedEdits() {
    let recovered = false;
    for (const { key, edits } of readUnsavedEdits(storageUserId)) {
      try {
        await engine.edit(edits.next, edits.expected);
        recovered = true;
      } catch {
        // Leave it for the next start rather than drop it; the vault itself is unchanged.
        continue;
      }
      removeUnsavedEditsKey(key);
    }
    return recovered;
  }

  /**
   * Edits left in an older copy of the vault on this device (one set aside when the browser couldn't open it)
   * that never reached the cloud are merged into the vault now. Returns how many files came back.
   */
  async function recoverStrandedCopies() {
    let recovered = 0;
    for (const { folder, fingerprint, snapshot } of await readStrandedVaultCopies(storageUserId).catch(() => [])) {
      const next: Record<string, VaultFile> = {};
      const expected: Record<string, VaultFile> = {};
      for (const change of pendingVaultChanges(snapshot)) {
        if (snapshot.files[change.path]) next[change.path] = snapshot.files[change.path];
        const base = snapshot.base[change.path]?.file;
        if (base) expected[change.path] = base;
      }
      const paths = Object.keys({ ...next, ...expected });
      try {
        if (paths.length) await engine.edit(next, expected);
      } catch {
        continue; // Tried again on the next start; the older copy is untouched.
      }
      markStrandedVaultCopyMerged(storageUserId, folder, fingerprint);
      recovered += paths.filter((path) => /\.md$/iu.test(path)).length;
    }
    return recovered;
  }

  async function saveLatestAppState() {
    if (stateRef.current === displayedState.current) return engine.read();
    if (hasSameAuthoredState(stateRef.current, displayedState.current)) {
      displayedState.current = stateRef.current;
      return engine.read();
    }
    const { next, editingState, settingsOnly } = renderLatestFiles();
    const snapshot = await engine.edit(next, displayedFiles.current);
    showTrash(snapshot);
    displayedFiles.current = next;
    displayedState.current = editingState;
    hasVaultContent.current = !settingsOnly;
    if (mounted.current) {
      setConflicts(snapshot.conflicts);
      setMatchesCloud(enabledRef.current && !pendingVaultChanges(snapshot).length);
    }
    return snapshot;
  }

  async function persistAndPublish() {
    let snapshot = await saveAppState();
    // Do not replace keystrokes entered while the last durable file write was closing.
    while (stateRef.current !== displayedState.current) snapshot = await saveAppState();
    publish(snapshot);
    return snapshot;
  }

  async function showDirectoryStatus(status: LocalDirectoryStatus) {
    const directories = await listLocalDirectories(storageUserId).catch(() => []);
    if (!mounted.current) return;
    setDirectoryStatus(status);
    setLocalDirectories(directories);
  }

  function forgetHeldFolderDeletion() {
    folderDeletionChoice.current = null;
    if (heldDeletionKey.current === null) return;
    heldDeletionKey.current = null;
    if (mounted.current) setHeldFolderDeletion(null);
  }

  function showFolderUnavailable(unavailable: boolean) {
    if (mounted.current) setFolderUnavailable(unavailable);
  }

  function forgetFolder() {
    folderId.current = null; folder.current = null; folderCompanions.current = {}; folderStats.current = {}; localFiles.current = []; folderDeferred.current = new Set();
    if (mounted.current) setUnsyncedFiles([]);
  }

  /**
   * Whether the connected folder can be read now: one is chosen, access is allowed, and the folder itself opens.
   * Reads no files, so it can run before the workspace shows. Returns the folder's status when it can be read.
   */
  async function checkFolderAccess() {
    const status = await getLocalDirectoryStatus(storageUserId);
    await showDirectoryStatus(status);
    if (status.permission !== "granted" || !status.directoryId) {
      forgetFolder();
      showFolderUnavailable(false);
      forgetHeldFolderDeletion();
      return null;
    }
    // A folder that can't be opened is not an empty folder: nothing is imported, deleted or written until it is back.
    const availability = await localDirectoryAvailability(storageUserId, status.directoryId);
    showFolderUnavailable(availability !== "available");
    if (availability !== "available") throw new FolderUnavailableError(status.directoryName ?? "your vault folder", availability);
    return { ...status, directoryId: status.directoryId };
  }

  /** Reports a folder read's progress a few times a second, rather than once for every file. */
  function showFolderScan() {
    let shownAt = 0;
    return ({ done, total, changed }: { done: number; total: number; changed: number }) => {
      const now = Date.now();
      if (done < total && done > 0 && now - shownAt < 150) return;
      shownAt = now;
      if (mounted.current) setFolderScan({ done, total, changed, stage: "reading" });
    };
  }

  async function readFolder() {
    const status = await checkFolderAccess();
    if (!status) return;
    if (folderId.current !== status.directoryId) {
      forgetHeldFolderDeletion();
      const reading = folderReadingFromBaseline((await engine.read()).directoryBaselines?.[status.directoryId]);
      folder.current = reading.workspace;
      folderCompanions.current = reading.companions;
      folderStats.current = reading.stats;
      folderId.current = status.directoryId;
    }
    // Files still the size and date they were read at keep the text read then; the rest are read now.
    const incoming = await readLocalDirectoryWorkspace(storageUserId, folder.current?.manifest, folder.current?.files, status.directoryId, folderStats.current,
      reportFolderScan.current ? showFolderScan() : undefined);
    if (!incoming) return;
    // The desktop app's folder also lists the files Margin Chat leaves alone, for Vault settings.
    const unsynced = desktopVaultBridge() ? [] as string[] : undefined;
    const listing = await listLocalDirectoryFiles(storageUserId, status.directoryId, unsynced);
    if (!listing) return;
    if (unsynced && mounted.current) setUnsyncedFiles((current) => current.join("\n") === unsynced.sort().join("\n") ? current : unsynced);
    const read = await readLocalDirectoryCompanions(storageUserId, folderCompanions.current, status.directoryId, listing, folderStats.current,
      // Tests set a smaller batch on the page to see a folder taken in over several scans.
      { maxNewBytes: (globalThis as { MARGIN_FOLDER_SCAN_NEW_BYTES?: number }).MARGIN_FOLDER_SCAN_NEW_BYTES ?? FOLDER_SCAN_NEW_BYTES });
    if (!read) return;
    localFiles.current = listing;
    folderDeferred.current = new Set(read.deferred ?? []);
    if (mounted.current) setFolderFilesLeft(read.deferred?.length ?? 0);
    // A folder with more new files than one scan takes in is read again once this refresh is done.
    if (read.deferred?.length) window.setTimeout(() => { if (mounted.current) scheduleAutomaticRefresh(true); }, 0);
    // Taking a large folder in can take a while after it is read: say so, rather than showing a finished count.
    if (reportFolderScan.current && mounted.current) setFolderScan((current) => current && { ...current, stage: "adding" });
    const reading = await takeInFolderScan(engine, { id: status.directoryId, name: status.directoryName ?? "your vault folder" },
      { workspace: folder.current, companions: folderCompanions.current, stats: folderStats.current },
      { markdown: incoming, listing, companions: read }, {
        choice: (key) => folderDeletionChoice.current?.key === key ? folderDeletionChoice.current.choice : null,
        hold(pending, key) {
          if (heldDeletionKey.current === key) return;
          heldDeletionKey.current = key;
          if (mounted.current) setHeldFolderDeletion(pending);
        },
        release: forgetHeldFolderDeletion,
      });
    folder.current = reading.workspace;
    folderCompanions.current = reading.companions;
    folderStats.current = reading.stats;
  }

  async function writeFolder(snapshot: VaultSnapshot) {
    if (!folder.current || !folderId.current) return;
    const directoryId = folderId.current;
    // A file on disk that hasn't been read yet is left as it is, even if the vault has a copy from elsewhere.
    const deferred = folderDeferred.current;
    const files = deferred.size ? Object.fromEntries(Object.entries(snapshot.files).filter(([path]) => !deferred.has(path))) : snapshot.files;
    const write = folderWrite({ ...snapshot, files }, { workspace: folder.current, companions: folderCompanions.current, stats: folderStats.current });
    let written: Awaited<ReturnType<typeof writeLocalDirectory>>;
    try {
      written = await writeLocalDirectory(storageUserId, write, directoryId);
    } catch (error) {
      // A file that changed under the write is read again next time, whatever its size and date.
      if (error instanceof LocalDirectoryConflictError) {
        const changed = new Set(error.paths);
        folderStats.current = Object.fromEntries(Object.entries(folderStats.current).filter(([path]) => !changed.has(path)));
      }
      throw error;
    }
    if (!written) return;
    const reading = await rememberFolderWrite(engine, directoryId, write, written);
    folder.current = reading.workspace;
    folderCompanions.current = reading.companions;
    folderStats.current = reading.stats;
    if (mounted.current) setDirectoryStatus(written.status);
  }

  async function cacheAttachments() {
    const documents = new Map(Object.values(stateRef.current.conversations).flatMap((conversation) => conversation.documents ?? []).map((document) => [document.id, document]));
    for (const [id, document] of documents) {
      const current = await engine.read();
      const metadataPath = `Attachments/${id}/metadata.json`;
      const existing = current.files[metadataPath];
      if (existing && current.files[JSON.parse(existing.content).path]) continue;
      const url = `/api/documents/${encodeURIComponent(id)}/original`;
      const metadataResponse = await apiFetch(`${url}?metadata=1`, { credentials: "same-origin", headers: { "X-Margin-Vault-User": user.id }, cache: "no-store", signal: AbortSignal.timeout(15_000) });
      if (!metadataResponse.ok) throw new Error(`Connect to download the original attachment “${document.filename}” before exporting the complete vault.`);
      const { attachment } = await metadataResponse.json();
      const response = await apiFetch(url, { credentials: "same-origin", headers: { "X-Margin-Vault-User": user.id }, cache: "no-store", signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error(`The attachment “${document.filename}” could not be saved locally.`);
      const filename = String(attachment.filename).replace(/[\\/\u0000-\u001f%:#?]/gu, "_").slice(0, 180) || "attachment";
      const path = attachment.path ?? `Attachments/${id}/${filename === "metadata.json" ? "original-metadata.json" : filename}`;
      const added = {
        [metadataPath]: { content: JSON.stringify({ ...attachment, path }, null, 2), contentType: "application/json" },
        [path]: { content: bytesToBase64(new Uint8Array(await response.arrayBuffer())), encoding: "base64" as const, contentType: attachment.mimeType ?? "application/octet-stream" },
      };
      await engine.edit(added, {});
    }
  }

  function setIndex(index: VaultIndex | null) {
    vaultIndexRef.current = index;
    if (mounted.current) setVaultIndex(index);
  }

  /** Keep the cloud index current while some documents are only in the cloud. */
  async function refreshIndex(snapshot: VaultSnapshot) {
    if (!snapshot.deferred || !engine.transport.index) return;
    if (vaultIndexRef.current && vaultIndexRef.current.revision >= snapshot.remoteRevision) return;
    // With nothing listed yet, show the newest entries while the rest arrive.
    const showProgress = vaultIndexRef.current ? undefined : (partial: VaultIndex) => { if (mounted.current) setVaultIndex(partial); };
    try { setIndex(await engine.transport.index(showProgress)); }
    catch { /* The documents already on this device stay usable; the index retries on the next sync. */ }
  }

  /**
   * A device without a local vault leaves its documents in the cloud and then
   * streams the most recently used ones in, newest first, each usable the
   * moment it lands. Without an index (an older server, or offline) the whole
   * vault downloads as before.
   */
  async function prepareFreshDevice(): Promise<{ manifest: VaultManifest; families: string[][]; focusId: string | null } | null> {
    if (!engine.transport.index) return null;
    if (mounted.current) setPreparing(true);
    try {
      const [manifest, index] = await Promise.all([engine.transport.manifest(), engine.transport.index().catch(() => null)]);
      if (!index?.entries.length) return null;
      const focused = initialFocus ? index.entries.find((entry) => entry.id === initialFocus) : undefined;
      const recent = recentVaultEntries(index.entries, RECENT_DOCUMENT_COUNT);
      // Each family (a document with its branches, notes and linked documents) arrives as one unit.
      const families: string[][] = [];
      const planned = new Set<string>();
      for (const entry of focused ? [focused, ...recent] : recent) {
        if (planned.has(entry.path)) continue;
        const family = [...vaultHydrationClosure(index.entries, [entry.path])].filter((path) => !planned.has(path));
        for (const path of family) planned.add(path);
        if (family.length) families.push(family);
      }
      if (!await engine.deferFresh(manifest, new Set(), new Map(index.entries.map((entry) => [entry.path, entry.id])))) return null;
      setIndex(index);
      rememberDeferred(await engine.read());
      return { manifest, families, focusId: (focused ?? recent[0])?.id ?? null };
    } catch {
      // Fall back to downloading everything; the regular sync reports any network failure.
      return null;
    } finally {
      if (mounted.current) setPreparing(false);
    }
  }

  /** Publish each family as soon as it is saved on this device, most recent first. */
  async function streamRecentDocuments(plan: { manifest: VaultManifest; families: string[][]; focusId: string | null }) {
    const units: string[][] = [["workspace.json"], ...plan.families];
    if (mounted.current) setStreamingPaths(new Set(plan.families.flat()));
    // Open the most recent document as soon as it arrives, unless the user picks another first.
    if (plan.focusId && !pendingFocus.current) pendingFocus.current = plan.focusId;
    const byPath = new Map((vaultIndexRef.current?.entries ?? []).map((entry) => [entry.path, entry]));
    let publishing = Promise.resolve();
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(STREAM_WIDTH, units.length) }, async () => {
      while (next < units.length) {
        const unit = units[next++];
        try {
          const entries = unit.flatMap((path) => plan.manifest.files[path] ? [[path, plan.manifest.files[path]] as [string, VaultEntry]] : []);
          if (await engine.pull(entries)) {
            // Brought here on purpose, so these stay for a while even if not opened.
            recordOpenedDocuments(storageUserId, unit.flatMap((path) => byPath.get(path)?.id ?? []));
            // Publishing one at a time keeps a later arrival from being replaced by an earlier read.
            publishing = publishing.then(async () => {
              await persistAndPublish();
              const arrived = unit.flatMap((path) => byPath.get(path)?.type === "conversation" ? [byPath.get(path)!.id] : []);
              if (arrived.length && mounted.current) {
                setArrivingIds((current) => new Set([...current, ...arrived]));
                window.setTimeout(() => {
                  if (mounted.current) setArrivingIds((current) => new Set([...current].filter((id) => !arrived.includes(id))));
                }, 1600);
              }
            });
            await publishing;
          }
        } catch {
          // A document that cannot arrive now stays listed in the cloud index and opens on demand.
        } finally {
          if (mounted.current) setStreamingPaths((current) => new Set([...current].filter((path) => !unit.includes(path))));
        }
      }
    }));
    await publishing;
  }

  /** Download deferred documents (with their families) and return whether any were requested. */
  async function hydratePaths(paths: Iterable<string>) {
    const snapshot = await engine.read();
    if (!snapshot.deferred) return false;
    const entries = vaultIndexRef.current?.entries ?? [];
    const closure = entries.length ? vaultHydrationClosure(entries, paths) : new Set(paths);
    const requested = [...closure].filter((path) => snapshot.deferred?.[path]);
    if (!requested.length) return false;
    await engine.hydrate(requested);
    return true;
  }

  /** A document that arrived on its own (created or renamed on another device) brings its family. */
  async function hydrateIncompleteFamilies() {
    const snapshot = await engine.read();
    const entries = vaultIndexRef.current?.entries;
    if (!snapshot.deferred || !entries) return false;
    return hydratePaths(entries.filter((entry) => snapshot.files[entry.path]).map((entry) => entry.path));
  }

  /** Documents open in panes or pinned on another device should be ready here too. */
  async function hydrateWorkspaceReferences() {
    const snapshot = await engine.read();
    const sidecar = snapshot.files["workspace.json"];
    const entries = vaultIndexRef.current?.entries;
    if (!snapshot.deferred || !sidecar || !entries) return false;
    const ids = workspaceReferenceIds(sidecar);
    if (!ids?.size) return false;
    return hydratePaths(entries.filter((entry) => ids.has(entry.id)).map((entry) => entry.path));
  }

  /**
   * Keep a bounded working set: documents not opened here or edited anywhere
   * for months go back to the cloud, listed and searchable, and open on demand.
   * Runs at most daily, only when everything on this device is synchronized.
   */
  async function evictIdleDocuments(snapshot: VaultSnapshot) {
    if (!enabledRef.current || !engine.transport.index || !snapshot.remoteRevision) return;
    if (Object.keys(snapshot.directoryBaselines ?? {}).length || snapshot.conflicts.length || pendingVaultChanges(snapshot).length) return;
    if (stateRef.current !== displayedState.current || localInFlight.current) return;
    const references = workspaceReferenceIds(snapshot.files["workspace.json"]);
    if (!references || !claimWorkingSetCheck(storageUserId)) return;
    let index = vaultIndexRef.current;
    if (!index || index.revision < snapshot.remoteRevision) {
      try { index = await engine.transport.index(); } catch { return; }
      setIndex(index);
    }
    const active = stateRef.current.activeConversationId;
    const paths = planVaultEviction(index.entries, Object.keys(snapshot.files), {
      opened: loadOpenedDocuments(storageUserId), protectedIds: new Set([...references, ...(active ? [active] : [])]),
      now: Date.now(), idleMs: WORKING_SET_IDLE_MS,
    });
    if (!paths.length || stateRef.current !== displayedState.current) return;
    const { evicted } = await engine.evict(paths, new Map(index.entries.map((entry) => [entry.path, entry.id])));
    // Typing that arrived while the files were removed is saved on top, never replaced.
    if (evicted.length) await persistAndPublish();
  }

  /**
   * The files this device holds plus the ones only the cloud vault has, for an account that can read its cloud
   * vault but not sync it. This device's copy wins where both have a file. Nothing in the cloud: just this device's.
   */
  async function withCloudOnlyFiles(files: Record<string, VaultFile>) {
    let manifest;
    try { manifest = await engine.transport.manifest(); } catch { return files; }
    const missing = Object.entries(manifest.files)
      .filter(([path, entry]) => !entry.deleted && !files[path] && !path.startsWith(".margin-chat/history/"));
    const result = { ...files };
    for (let index = 0; index < missing.length; index += 6) {
      await Promise.all(missing.slice(index, index + 6).map(async ([path, entry]) => {
        result[path] = await engine.transport.read(path, entry);
      }));
    }
    return result;
  }

  /** Exports and folder copies must contain the complete vault. */
  async function hydrateEverything() {
    const snapshot = await engine.read();
    if (!snapshot.deferred) return;
    if (!enabledRef.current) throw new Error("Connect to cloud sync to download the rest of your vault first.");
    await engine.hydrate(Object.keys(snapshot.deferred));
    await saveAndRefresh(true);
    if ((await engine.read()).deferred) throw new Error("Some documents are still in the cloud. Connect and try again.");
  }

  async function saveAndRefresh(sync: boolean) {
    if (!initialized.current) return;
    writing.current = true;
    if (mounted.current) setSaving(true);
    try {
      await saveAppState();
      // Cloud sync still runs when the connected folder could not be read; the folder is retried next time.
      const folderError = await readFolder().then(() => null, (error: unknown) => error);
      if (sync && cloudInPage()) {
        try {
          await refreshIndex(await engine.sync());
          if (await hydrateIncompleteFamilies()) await engine.sync();
        } catch (error) {
          // Offline, or the cloud refused: the connected folder still gets this device's edits, so the Markdown
          // files other apps read never fall behind what was typed here. Cloud sync tries again later.
          if (!folderError) await writeFolder(await persistAndPublish()).catch(report);
          throw error;
        }
        unreachableFailures.current = 0;
        if (mounted.current) {
          setUploadFailure(null);
          setStorageMode("server");
          setMessage(projectionPending.current
            ? "Your files are saved in the cloud. Search and attachment features are still updating; sync will retry automatically."
            : null);
        }
      }
      // Do not write to a folder whose current contents were not read.
      if (folderError) throw folderError;
      // Free accounts also retain originals on this device after an online upload.
      if (sync && !enabledRef.current) await cacheAttachments();
      // Capture typing that occurred while a network request or directory read was pending.
      const snapshot = await persistAndPublish();
      // The documents are in the workspace now; what is left is bringing the folder up to date.
      if (reportFolderScan.current && mounted.current) setFolderScan((current) => current && { ...current, stage: "writing" });
      await writeFolder(snapshot);
      // The folder matches the cloud now: the desktop app, when it can, takes over keeping them in step.
      if (sync && cloudInPage() && folderId.current && desktopSyncBridge() && !pendingVaultChanges(snapshot).length) {
        await handOverSync(folderId.current);
      }
      if (sync && cloudInPage()) await evictIdleDocuments(snapshot).catch(() => undefined);
      // Copies of documents deleted over 30 days ago are removed; this syncs on the next save.
      if (await engine.purgeTrash().catch(() => 0)) showTrash(await engine.read());
      if (!enabledRef.current && mounted.current) setStorageMode("local");
    } catch (error) {
      // Even failed sync may have persisted remote revisions/conflicts. Keep later typing first.
      try { await persistAndPublish(); } catch (localError) { report(localError); }
      report(error);
      throw error;
    } finally {
      writing.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  function scheduleAutomaticRefresh(again = false) {
    if (isAppUpdateLocked()) return;
    // A slow/offline request must not accumulate one queued sync per keystroke,
    // focus event, or interval. Local saves remain independent of this queue.
    if (automaticRefreshPending.current) {
      // A folder change seen mid-refresh may have been read too early; look once more after it.
      if (again) refreshAgain.current = true;
      return;
    }
    automaticRefreshPending.current = true;
    void enqueue(() => saveAndRefresh(true))
      .catch(() => undefined)
      .finally(() => {
        automaticRefreshPending.current = false;
        if (refreshAgain.current && mounted.current) { refreshAgain.current = false; scheduleAutomaticRefresh(); }
      });
  }

  useEffect(() => {
    mounted.current = true;
    void enqueue(async () => {
      if (initialized.current) return;
      let strandedNotice: string | null = null;
      try {
        const existing = await engine.read().catch((error: unknown) => {
          // This device's copy can't be opened and the cloud has the vault: switch to a fresh copy right here
          // instead of reloading the page. If that copy fails too, the vault opens in memory from the cloud.
          if (enabledRef.current && error instanceof LocalVaultUnavailableError && recoverWithFreshVaultCopy(storageUserId, error.step)) {
            return engine.read();
          }
          throw error;
        }).then(async (snapshot) => {
          const rescued = await recoverUnsavedEdits();
          const stranded = await recoverStrandedCopies();
          if (stranded) strandedNotice = (`Margin Chat found ${stranded === 1 ? "a document" : `${stranded} documents`} with edits that hadn't reached the cloud in an older copy of your vault on this device, and put ${stranded === 1 ? "it" : "them"} back.`);
          return rescued || stranded ? engine.read() : snapshot;
        });
        const exists = Object.keys(existing.files).length > 0 || existing.remoteRevision > 0;
        let migrated = false;
        if (!exists && args.legacyHasState) {
          const legacy = stateToVaultFiles(stateRef.current, {});
          publish(await engine.edit(legacy, {}));
          migrated = true;
        }
        initialized.current = true;
        // Whether the vault folder can be opened is known before the workspace shows, so a missing folder still gets
        // the launch screen. Its files are read once the workspace is open. A folder that cannot be read right now
        // must not keep the vault from opening or syncing.
        const launchFolder = await checkFolderAccess().catch((error: unknown) => { report(error); return null; });
        // A folder the desktop app already syncs for this account goes on doing so; the page doesn't sync the cloud itself.
        const syncBridge = desktopSyncBridge();
        let handedOver = false;
        let handOverError: unknown;
        try {
          if (launchFolder && syncBridge && enabledRef.current
            && await unwrap(syncBridge.syncStatus(user.id, launchFolder.directoryId)).catch(() => null)) {
            handedOver = true;
            await handOverSync(launchFolder.directoryId);
          }
        } catch (error) {
          handOverError = error;
        }
        // Display durable local files immediately, including when cloud storage is unavailable. The files just read
        // are shown once, together with the workspace becoming ready: turning the whole vault into documents and
        // drawing it twice kept the opening screen up for seconds on a phone.
        if (handedOver || migrated) publish(await engine.read().catch((error: unknown) => {
          // The files read at the start are still good when the hand-over itself failed.
          if (handOverError === undefined || !exists) throw error;
          return existing;
        }));
        else publish(existing);
        if (handOverError !== undefined) throw handOverError;
        if (mounted.current) {
          setReady(true); setStorageMode(enabledRef.current ? "fallback" : "local");
          const recovered = takeVaultRecoveryNotice(storageUserId);
          setRecoveryNotice(storeRef.current?.inMemory() ? inMemoryVaultNotice(storeRef.current.refused()) : recovered ?? strandedNotice);
        }
        void navigator.storage.persist?.().catch(() => false);
        // The old workspace snapshot is migration input only. Future content comes from Markdown.
        localStorage.removeItem(getStateStorageKey(storageUserId));
        localStorage.removeItem(getStateSavedAtStorageKey(storageUserId));
        // What changed in the folder while the app was closed shows as soon as it is read, before cloud sync.
        if (launchFolder) {
          if (mounted.current) setReadingFolder(launchFolder.directoryName ?? "your vault folder");
          reportFolderScan.current = true;
          try {
            // This device has no record of a sync but its folder may hold the vault: files there that are exactly the
            // cloud's are taken as synced before the folder is read, so they are neither downloaded nor merged again.
            if (!exists && !args.legacyHasState && cloudInPage()) {
              const folderId = launchFolder.directoryId;
              await engine.adoptHeld(async (path) => {
                const blob = await readLocalDirectoryFile(storageUserId, path, folderId);
                return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
              }, Object.entries((await engine.transport.manifest()).files)).catch(() => 0);
            }
            await saveAppState();
            await readFolder();
            await persistAndPublish();
          } catch (error) {
            report(error);
          } finally {
            reportFolderScan.current = false;
            if (mounted.current) { setReadingFolder(null); setFolderScan(null); }
          }
        }
        const stream = !exists && !args.legacyHasState && cloudInPage() ? await prepareFreshDevice() : null;
        if (stream) await streamRecentDocuments(stream);
        await saveAndRefresh(true);
        if (await hydrateWorkspaceReferences()) await saveAndRefresh(true);
      } catch (error) {
        // This device's copy can't be opened and the cloud has the vault: start a fresh copy and reload once.
        if (!initialized.current && enabledRef.current && error instanceof LocalVaultUnavailableError
          && recoverWithFreshVaultCopy(storageUserId, error.step)) {
          window.location.reload();
          return;
        }
        report(error);
        if (initialized.current && mounted.current) setReady(true);
      }
    });
    return () => { mounted.current = false; };
  }, [engine, storageUserId]);

  // Opening a document keeps it, and what it links to, on this device.
  useEffect(() => {
    if (ready && args.state.activeConversationId) recordOpenedDocuments(storageUserId, [args.state.activeConversationId]);
  }, [ready, storageUserId, args.state.activeConversationId]);
  // Opening a document, or working in it, puts it first in Recently viewed on every device.
  const activeUpdatedAt = args.state.conversations[args.state.activeConversationId]?.updatedAt;
  const historyRecordedAt = useRef<{ id: string; at: number } | null>(null);
  useEffect(() => {
    const id = args.state.activeConversationId;
    if (!ready || !id || !args.state.conversations[id]) return;
    const now = Date.now();
    const last = historyRecordedAt.current;
    // Typing changes the document every keystroke; once a minute is plenty for the order.
    if (last?.id === id && now - last.at < HISTORY_WORK_EVERY_MS) return;
    historyRecordedAt.current = { id, at: now };
    recordDocumentHistory(storageUserId, [id], now);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, storageUserId, args.state.activeConversationId, activeUpdatedAt]);

  useLayoutEffect(() => {
    if (!ready) return;
    // Keep the startup preference while its document is still arriving from the
    // cloud. A new selection takes precedence over that pending restoration.
    if (args.state.activeConversationId !== displayedState.current.activeConversationId) pendingFocus.current = null;
    if (!pendingFocus.current) saveLastFocusedDocument(storageUserId, args.state.activeConversationId);
  }, [args.state.activeConversationId, ready, storageUserId]);

  // Typing changes the state on every key. Each save writes out the whole workspace, so the keys typed within
  // a moment share one save instead of each waiting behind its own. Putting the app away saves at once.
  const localSaveTimer = useRef<number | undefined>(undefined);
  function saveSoon() {
    if (localSaveTimer.current !== undefined) return;
    if (mounted.current) setSaving(true);
    localSaveTimer.current = window.setTimeout(saveNow, LOCAL_SAVE_DELAY_MS);
  }
  function saveNow() {
    window.clearTimeout(localSaveTimer.current);
    localSaveTimer.current = undefined;
    // Queue the local write without a network dependency. Remote uploads are separately debounced.
    void (async () => {
      if (mounted.current) setSaving(true);
      try { await saveAppState(); } catch (error) { report(error); }
      finally { if (mounted.current && localSaveTimer.current === undefined) setSaving(false); }
    })();
  }
  const saveNowRef = useRef(saveNow);
  saveNowRef.current = saveNow;
  useEffect(() => () => { if (localSaveTimer.current !== undefined) saveNowRef.current(); }, []);

  useEffect(() => {
    if (!ready || args.state === displayedState.current) return;
    // Only when it changes: an update from this effect on every keystroke kept a long page re-rendering
    // in a chain React stops with "Maximum update depth exceeded" (#185) while typing fast.
    if (matchesCloud) setMatchesCloud(false);
    saveSoon();
    const timer = window.setTimeout(scheduleAutomaticRefresh, 900);
    return () => window.clearTimeout(timer);
  }, [args.state, ready]);

  useEffect(() => {
    if (!ready) return;
    let lastHiddenRefresh = Date.now();
    const refresh = () => {
      if (document.visibilityState === "hidden") {
        // A phone may close a hidden app without another event, so keep a copy before saving.
        rescueUnsavedEdits();
        if (localSaveTimer.current !== undefined || stateRef.current !== displayedState.current) saveNow();
        // A browser tab rests while hidden. The desktop app keeps its vault folder and the cloud in step while
        // its window is behind others or minimized, as people edit in the browser or in other apps meanwhile,
        // but only now and then: every check wakes the database, which sleeps after 5 quiet minutes.
        if (!isDesktopApp() || Date.now() - lastHiddenRefresh < HIDDEN_DESKTOP_REFRESH_MS) return;
        lastHiddenRefresh = Date.now();
      }
      scheduleAutomaticRefresh();
    };
    const flush = () => { rescueUnsavedEdits(); saveNow(); };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (localInFlight.current || stateRef.current !== displayedState.current) {
        rescueUnsavedEdits();
        event.preventDefault(); event.returnValue = "";
      }
    };
    const timer = window.setInterval(refresh, 15_000);
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("visibilitychange", refresh);
    // Chrome can freeze, then discard, a background tab without a pagehide.
    document.addEventListener("freeze", flush);
    return () => {
      document.removeEventListener("freeze", flush);
      window.clearInterval(timer);
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [ready, enabled]);

  // The desktop app says how its sync of the folder is going.
  useEffect(() => {
    const bridge = desktopSyncBridge();
    if (!ready || !bridge) return;
    return bridge.onSyncStatus((status) => showDesktopSync(status));
  }, [ready]);

  // Files another app adds to or changes in the connected folder appear within seconds.
  const watchedDirectoryId = localDirectoryStatus.permission === "granted" ? localDirectoryStatus.directoryId : undefined;
  useEffect(() => {
    if (!ready || !watchedDirectoryId) return;
    return watchLocalDirectory(storageUserId, watchedDirectoryId, () => scheduleAutomaticRefresh(true));
  }, [ready, storageUserId, watchedDirectoryId]);

  // Without cloud sync or a folder, the browser's copy is the only one: say so until the vault is downloaded.
  // A folder counts only while Margin Chat can actually write to it.
  // Only the desktop app's own folders can be shown in Finder or Explorer; a browser can't open one.
  const revealFolderId = desktopVaultBridge()?.reveal && localDirectoryStatus.permission === "granted" && !folderUnavailable
    ? localDirectoryStatus.directoryId : undefined;
  const folderChosen = Boolean(localDirectoryStatus.directoryName) && localDirectoryStatus.permission === "granted" && !folderUnavailable;
  useEffect(() => {
    if (!ready) return;
    const check = () => {
      const stored = loadVaultBackup(storageUserId);
      const { reminder, record } = onlyCopyReminder({
        cloudSync: enabled, folderChosen, hasDocuments: hasVaultContent.current, record: stored, files: () => displayedFiles.current,
      });
      if (record !== stored) saveVaultBackup(storageUserId, record);
      if (!mounted.current) return;
      // An unchanged reminder keeps its object, so the prompt doesn't re-render.
      setOnlyCopy((current) => current?.downloadedAt === reminder?.downloadedAt ? current : reminder);
    };
    check();
    const timer = window.setInterval(check, 10 * 60_000);
    document.addEventListener("visibilitychange", check);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, [ready, enabled, folderChosen, storageUserId, backupChecks]);

  function documentPath(id: string) {
    return workspaceFromVault(displayedFiles.current).manifest.files.find((record) => record.id === id)?.path;
  }
  const clashedDocuments = useMemo(() => {
    const byPath = new Map(workspaceFromVault(displayedFiles.current).manifest.files.map((record) => [record.path, record.id]));
    const result: Record<string, string> = {};
    for (const conflict of conflicts) {
      const id = byPath.get(conflict.path);
      if (id && /\.md$/iu.test(conflict.path)) result[id] = conflict.id;
    }
    return result;
  }, [conflicts]);
  const cloudDocuments = useMemo(() => !vaultIndex || !deferredPaths.size ? []
    : recentVaultEntries(vaultIndex.entries.filter((entry) => deferredPaths.has(entry.path))), [vaultIndex, deferredPaths]);
  const openingTitle = openingPath ? vaultIndex?.entries.find((entry) => entry.path === openingPath)?.title : null;
  const folderName = localDirectoryStatus.directoryName ?? "your vault folder";
  /** Reading a folder: how many of its notes are read, then that they are being added, then that the folder is updated. */
  const folderStatus = (name: string, label: string): VaultFetchStatus => !folderScan ? { label }
    : folderScan.stage === "reading" && folderScan.total > 0 ? { label: `Reading “${name}”…`, done: folderScan.done, total: folderScan.total }
    : folderScan.stage === "adding" && folderScan.changed > 0
      ? { label: `Adding ${folderScan.changed.toLocaleString("en-US")} ${folderScan.changed === 1 ? "note" : "notes"} from “${name}”…` }
    : folderScan.stage === "writing" ? { label: `Updating “${name}”…` }
    : { label };
  /** The documents a sync is moving, by the titles people know them by. */
  const syncSummary = syncActivity?.shown ? summarizeSyncActivity(syncActivity.items, syncActivity.running,
    (path) => vaultIndex?.entries.find((entry) => entry.path === path)?.title) : null;
  const syncStatus: VaultFetchStatus | null = syncSummary
    ? { label: syncSummary.label, done: syncSummary.done, total: syncSummary.total, rows: syncSummary.rows, finished: syncSummary.finished }
    : null;
  const fetchStatus: VaultFetchStatus | null = !ready && !message ? { label: "Opening your vault…" }
    : connectingFolder ? (downloadProgress?.total
      ? { label: `Downloading your vault for “${connectingFolder}”…`, done: downloadProgress.done, total: downloadProgress.total }
      : folderStatus(connectingFolder, `Opening “${connectingFolder}”…`))
    : preparing ? { label: "Finding your recent documents…" }
    : streamingPaths.size ? { label: "Bringing in your recent documents…" }
    : openingPath ? { label: `Opening “${openingTitle ?? "document"}”…` }
    : readingFolder ? folderStatus(readingFolder, `Reading “${readingFolder}”…`)
    : folderFilesLeft > 0 ? { label: `Adding files from “${folderName}”… ${folderFilesLeft.toLocaleString("en-US")} left` }
    : uploadProgress ? { label: `Uploading “${uploadProgress.path.split("/").pop()}” to the cloud… ${uploadProgress.percent}%`, rows: syncSummary?.rows }
    : syncStatus ?? (downloadProgress ? { label: "Syncing documents…" }
      : manualSyncs ? { label: "Checking for changes…" }
      : null);

  /**
   * The workspace stays in use while a folder is opened: what is typed meanwhile is saved on this device as usual
   * and goes into the folder with the rest, as with any sync. The progress shows in the corner.
   */
  async function connectDirectory(handle: ConnectedFolder) {
    if (mounted.current) { setConnectingFolder(handle.name); setFolderConnectError(null); }
    try {
      await enqueue(async () => {
        // Another folder: the page syncs it with the cloud first, then hands it over again.
        stopDesktopSync();
        // Files the folder already holds exactly as the cloud has them are taken from the folder; only the rest download.
        if (enabledRef.current) {
          const files = toVaultFs(handle);
          await engine.adoptHeld(async (path) => (await files.read(path))?.bytes ?? null).catch(() => 0);
        }
        await hydrateEverything();
        const status = await connectLocalDirectory(storageUserId, handle);
        showFolderUnavailable(false);
        await showDirectoryStatus(status);
        forgetFolder();
        forgetHeldFolderDeletion();
        if (status.permission !== "granted") return;
        reportFolderScan.current = true;
        try { await saveAndRefresh(false); }
        finally { reportFolderScan.current = false; }
      });
    } catch (error) {
      if (mounted.current) setFolderConnectError(error instanceof Error ? error.message : "Margin Chat couldn’t open that folder.");
      throw error;
    } finally {
      if (mounted.current) { setConnectingFolder(null); setFolderScan(null); }
    }
  }

  // The vault folder screen is for opening the app. Once the workspace shows, a folder that goes missing
  // or loses access (such as an unplugged drive) gets a notice instead of taking the workspace away.
  const [folderPromptSettled, setFolderPromptSettled] = useState(false);
  const folderPrompt = folderPromptSettled ? null : vaultFolderPrompt({
    desktop: isDesktopApp(), ready, snoozed: folderPromptSnoozed, status: localDirectoryStatus, unavailable: folderUnavailable,
  });
  useEffect(() => { if (ready && !folderPrompt) setFolderPromptSettled(true); }, [ready, folderPrompt]);

  const folderAccessMessage = localDirectoryStatus.directoryName && localDirectoryStatus.permission !== "granted"
    ? `Allow access to “${localDirectoryStatus.directoryName}” again so Margin Chat can see the files you add or change there.`
    : null;

  const media = useMemo<VaultMedia>(() => ({
    async read(target) {
      let snapshot = await engine.read();
      const path = resolveVaultMediaPath(target, [...Object.keys(snapshot.files), ...Object.keys(snapshot.deferred ?? {})]);
      if (!path) {
        // A file in the connected folder that the vault doesn't hold (too large to sync, or not taken in yet)
        // opens straight from the folder on this device.
        const local = resolveVaultMediaPath(target, localFiles.current.map((file) => file.path));
        const blob = local && folderId.current ? await readLocalDirectoryFile(storageUserId, local, folderId.current) : null;
        return local && blob ? { path: local, blob } : null;
      }
      const deferred = snapshot.deferred?.[path];
      if (!snapshot.files[path] && deferred) snapshot = await engine.pull([[path, deferred]]) ?? await engine.read();
      const file = snapshot.files[path];
      if (!file) return null;
      const type = file.contentType && file.contentType !== "application/octet-stream" ? file.contentType : vaultFileContentType(path);
      return { path, blob: new Blob([new Uint8Array(vaultFileBytes(file))], { type }), version: file };
    },
    async unchanged(path, version) {
      const file = (await engine.read()).files[path];
      return !!file && !!version && (file === version || sameVaultFile(file, version as VaultFile));
    },
    async save(file) {
      if (file.size > MAX_VAULT_MEDIA_BYTES) {
        throw new Error(`“${file.name}” is larger than ${MAX_VAULT_MEDIA_LABEL}, the most a vault file can sync. Upload a longer video to YouTube or Vimeo and paste its link instead.`);
      }
      const content = bytesToBase64(new Uint8Array(await file.arrayBuffer()));
      const markdown = await enqueue(async () => {
        const snapshot = await engine.read();
        const paths = [...Object.keys(snapshot.files), ...Object.keys(snapshot.deferred ?? {})];
        const path = attachmentPath(file, paths);
        await engine.edit({ [path]: { content, encoding: "base64", contentType: file.type || mediaContentType(path) } }, {});
        return vaultEmbedMarkdown(path, [...paths, path]);
      });
      scheduleAutomaticRefresh();
      return markdown;
    },
    async readText(path) {
      let snapshot = await engine.read();
      const deferred = snapshot.deferred?.[path];
      if (!snapshot.files[path] && deferred && !deferred.deleted) snapshot = await engine.pull([[path, deferred]]) ?? await engine.read();
      const file = snapshot.files[path];
      return file && !file.encoding ? file.content : null;
    },
    async writeText(path, text, contentType = "application/json") {
      await enqueue(async () => {
        const current = (await engine.read()).files[path];
        if (current && !current.encoding && current.content === text) return;
        // Replacing the copy this device holds: the edit is a plain change, not a second version of the file.
        await engine.edit({ [path]: { content: text, contentType } }, current ? { [path]: current } : {});
      });
      scheduleAutomaticRefresh();
    },
  }), [engine]);

  return {
    /** When this device's copy cannot be opened, start a new one for the cloud vault to fill. The old copy is kept. */
    startFreshCopy: enabled && !ready ? () => { if (startFreshVaultCopy(storageUserId)) window.location.reload(); } : undefined,
    /** Shown once after the vault moved to a fresh copy on its own. */
    recoveryNotice, dismissRecoveryNotice: () => setRecoveryNotice(null),
    ready, storageMode, media, folderAccessMessage, cloudDocuments,
    /** On desktop, what to ask before showing the workspace: choose a vault folder, allow it again, or find it. */
    vaultFolderPrompt: folderPrompt,
    /** "Not now": hide the vault folder prompt until the app is opened again. */
    snoozeVaultFolderPrompt() {
      saveVaultFolderPromptSnooze(storageUserId);
      setFolderPromptSnoozed(true);
    },
    /** The remembered folder can't be found or opened; nothing is read from or written to it until it is back. */
    folderUnavailable,
    /** Files in the vault folder Margin Chat leaves alone and doesn't sync (desktop app only). */
    unsyncedFiles,
    /** Cloud documents downloading right now, such as before a folder receives the whole vault. */
    downloadProgress,
    /** Counts syncs that uploaded changes since the workspace opened; search indexes them soon after. */
    uploads,
    /** Documents deleted in the last 30 days, in the app or in a connected folder. */
    recentlyDeleted,
    /** Set while this browser holds the only copy: no cloud sync, no folder, and no recent download. */
    onlyCopyReminder: onlyCopy,
    /** When the vault was last downloaded from this browser. */
    lastDownloadedAt,
    /** "Later": hide the only-copy reminder for a week. */
    snoozeOnlyCopyReminder() {
      saveVaultBackup(storageUserId, { ...loadVaultBackup(storageUserId), snoozedUntil: Date.now() + BACKUP_REMIND_MS });
      setOnlyCopy(null);
    },
    /** Put a recently deleted document back, with its margin notes when they were deleted together. */
    async restoreDeleted(key: string) {
      return enqueue(async () => {
        await saveAppState();
        const { restored } = await engine.restoreDeleted(key);
        await persistAndPublish();
        await saveAndRefresh(true).catch(() => undefined);
        return restored;
      });
    },
    /** Files missing from the connected folder that are not deleted until the user decides (here, or in the desktop app's sync). */
    heldFolderDeletion: heldFolderDeletion ?? (desktopSync?.attention?.reason === "held" ? desktopSync.attention.held ?? null : null),
    /** Answer the held folder scan: write the files back into the folder, or delete them everywhere. */
    async resolveHeldFolderDeletion(choice: "restore" | "delete") {
      const key = heldDeletionKey.current;
      if (key !== null) {
        folderDeletionChoice.current = { key, choice };
        await enqueue(() => saveAndRefresh(true));
      }
      // The desktop app holds the same files back from the cloud until it hears the answer too.
      if (desktopSyncFolder.current) await controlDesktopSync(choice);
    }, fetchStatus, openingPath, streamingPaths, arrivingIds,
    /** Close the finished sync's list, such as one naming documents that didn't upload. */
    dismissSyncActivity: () => setSyncActivity((current) => current?.running ? current : null),
    /** The folder being opened as the vault right now; the workspace stays usable meanwhile. */
    connectingFolder,
    /** Why opening the last folder failed; cleared when another is opened. */
    folderConnectError, clearFolderConnectError: () => setFolderConnectError(null),
    /** Search the whole cloud vault: matching titles first, then passages as the server finds them. */
    // Free accounts have no cloud vault: the server answers 403, so search stays local.
    searchCloud: enabled && engine.transport.search
      ? (query: string, options: { limit?: number; signal?: AbortSignal }, onEvent: (event: VaultSearchEvent) => void) =>
        engine.transport.search!(query, options, onEvent)
      : undefined,
    /** Documents close in meaning to one document, found by the server (paid cloud vault only). */
    relatedCloud: enabled && engine.transport.related
      ? (documentId: string, options?: RelatedCloudOptions) => engine.transport.related!(documentId, options)
      : undefined,
    /** Download documents still only in the cloud, by id, without changing what is shown (a roadmap's steps). */
    async loadCloudDocuments(ids: string[]) {
      const wanted = new Set(ids);
      const listed = vaultIndexRef.current ?? vaultIndex;
      const paths = listed?.entries.filter((entry) => wanted.has(entry.id)).map((entry) => entry.path) ?? [];
      if (!paths.length) return;
      await enqueue(async () => {
        if (!mounted.current) return;
        if (await hydratePaths(paths)) await saveAndRefresh(true);
      });
    },
    /** Download a document that is still only in the cloud, then show it (or, with `focus: false`, only load it). Resolves to its id. */
    async openCloudDocument(path: string, options: { focus?: boolean } = {}): Promise<string | undefined> {
      // While the index is still arriving, the newest entries listed so far can be opened.
      const listed = vaultIndexRef.current ?? vaultIndex;
      const entry = listed?.entries.find((candidate) => candidate.path === path);
      if (!entry) return;
      // A margin note opens with the document it annotates.
      const focusId = entry.type === "note" && entry.parentPath
        ? listed?.entries.find((candidate) => candidate.path === entry.parentPath)?.id ?? entry.id : entry.id;
      setOpeningPath(path);
      try {
        await enqueue(async () => {
          if (!mounted.current) return;
          await hydratePaths([path]);
          if (options.focus !== false) pendingFocus.current = focusId;
          await saveAndRefresh(true);
        });
      } finally {
        if (mounted.current) setOpeningPath((current) => current === path ? null : current);
      }
      return entry.id;
    }, matchesCloud, message: localSaveError ?? message, uploadFailure, conflicts, saving, localSaveError, localDirectoryStatus,
    async flushLocal() { await saveAppState(); },
    /** Copies edits that haven't reached the vault yet aside, synchronously; the next start for this account merges them back. */
    rescueLocal() { rescueUnsavedEdits(); },
    localDirectories,
    async chooseDirectory() {
      // The chooser must run directly in the user gesture, before asynchronous queue work.
      const handle = await pickLocalDirectory();
      if (!handle) return;
      await connectDirectory(handle);
    },
    /** Ask for a folder without connecting it yet, so it can be looked at first. Call from a click. */
    pickFolder: () => pickLocalDirectory(),
    /** Connect a folder the person picked: the whole vault is downloaded first, then copied into it. */
    async connectFolder(handle: ConnectedFolder) {
      await connectDirectory(handle);
    },
    /**
     * Ask where to put a new vault, make a folder named `name` there and copy the vault into it. Call
     * from a click. A folder with that name that already holds files is refused (VaultFolderExistsError).
     */
    async createVault(name: string, onCreated?: (handle: ConnectedFolder) => void) {
      vaultFolderName(name);
      // The desktop app asks where to put it in the system's own dialog, offering Documents first.
      const bridge = desktopVaultBridge();
      let handle: ConnectedFolder;
      if (bridge) {
        const folder = await unwrap(bridge.createVault(name)).catch((error) => {
          if (error instanceof DesktopVaultError && error.name === "VaultFolderExistsError" && error.folder) {
            throw new VaultFolderExistsError(desktopVaultFs(bridge, error.folder));
          }
          throw error;
        });
        if (!folder) return false;
        handle = desktopVaultFs(bridge, folder);
      } else {
        const parent = await pickLocalDirectory();
        if (!parent) return false;
        if (isVaultFs(parent)) throw new Error("Choose a location again.");
        handle = await createVaultFolder(parent, name);
      }
      onCreated?.(handle);
      await connectDirectory(handle);
      return true;
    },
    /** Connect a folder used before on this device again. Call from a click. */
    async switchDirectory(directoryId: string) {
      // The access prompt needs the user's click, so it runs before queued folder work.
      const handle = await reconnectLocalDirectory(storageUserId, directoryId);
      if (!handle) throw new Error("Margin Chat needs access to that folder to open it.");
      await connectDirectory(handle);
    },
    /** Allow a remembered folder again after the browser forgot its access. Returns whether it was allowed. */
    async allowDirectoryAccess() {
      // The permission prompt needs the user's click, so it runs before queued folder work.
      const status = await requestLocalDirectoryPermission(storageUserId);
      await showDirectoryStatus(status);
      if (status.permission !== "granted") return false;
      await enqueue(() => saveAndRefresh(true));
      return true;
    },
    async clearDirectory() {
      await enqueue(async () => {
        await clearLocalDirectory(storageUserId); forgetFolder(); forgetHeldFolderDeletion(); stopDesktopSync();
        showFolderUnavailable(false);
        // Disconnecting on purpose doesn't bring the desktop folder prompt straight back; the next launch asks.
        saveVaultFolderPromptSnooze(storageUserId);
        if (mounted.current) setFolderPromptSnoozed(true);
        await showDirectoryStatus(await getLocalDirectoryStatus(storageUserId));
      });
    },
    /** Look for the connected folder again, such as after its drive is plugged back in. Nothing goes to the cloud. */
    async checkFolder() {
      await enqueue(() => saveAndRefresh(false));
    },
    async syncNow(onProgress?: (progress: StateUploadProgress) => void) {
      onProgress?.({ uploadedBytes: 0, totalBytes: 1 });
      if (mounted.current) setManualSyncs((count) => count + 1);
      // Long enough to read, so a sync with nothing new still shows it happened.
      const shown = new Promise((resolve) => window.setTimeout(resolve, MANUAL_SYNC_MIN_MS));
      try {
        await enqueue(() => saveAndRefresh(true));
        // With the desktop app syncing, the page's part was the folder; the app then takes it to the cloud and back.
        if (desktopSyncFolder.current) {
          await controlDesktopSync("syncNow");
          await enqueue(() => saveAndRefresh(true));
        }
      } finally {
        void shown.then(() => { if (mounted.current) setManualSyncs((count) => count - 1); });
      }
      onProgress?.({ uploadedBytes: 1, totalBytes: 1 });
    },
    /** The desktop app's own sync of the vault folder, when it runs it (Vault settings → Sync). */
    desktopSync,
    /** Pause or resume the desktop app's sync, or open the vault folder in Finder or Explorer. */
    async controlDesktopSync(action: "pause" | "resume" | "openFolder") {
      await controlDesktopSync(action);
    },
    /**
     * In the desktop app with its own vault folder: shows a document's file selected in Finder or Explorer, or
     * opens the vault folder (no document, or one not saved to the folder yet). Undefined everywhere else.
     */
    revealInFolder: revealFolderId ? async (document?: { id: string; vaultFile?: { path: string } }) => {
      const bridge = desktopVaultBridge();
      if (!bridge?.reveal) return;
      const path = document?.vaultFile?.path ?? (document ? documentPath(document.id) : undefined) ?? "";
      await unwrap(bridge.reveal(revealFolderId, path));
    } : undefined,
    /** Whether a document already has its own file in the desktop vault folder, so revealing it can select that file. */
    hasFolderFile: revealFolderId ? (document: { id: string; vaultFile?: { path: string } }) =>
      Boolean(document.vaultFile?.path ?? documentPath(document.id)) : undefined,
    async download() {
      await enqueue(async () => {
        await saveAndRefresh(false);
        // Without cloud sync (a plan that ended), the cloud copy can still be read: anything only it holds
        // goes into the download, so ending a plan never strands documents in the cloud.
        if (enabledRef.current) await hydrateEverything();
        await cacheAttachments();
        const local = await engine.read();
        const snapshot = enabledRef.current ? local : { ...local, files: await withCloudOnlyFiles(local.files) };
        // What the account keeps outside the vault (flashcard reviews, language words, billing history) goes in too.
        const account = user.id === GUEST_USER_ID ? undefined : await requestAccountExport().then(
          (data) => data ?? undefined,
          (error) => ({ schemaVersion: 1, missing: ["all"], error: error instanceof Error && error.message ? error.message : "Your account data couldn't be read; try Download vault again." }),
        );
        const blob = new Blob([new Uint8Array(exportVault(snapshot, account)).buffer], { type: "application/zip" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url; link.download = `margin-chat-vault-${new Date().toISOString().slice(0, 10)}.zip`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        // A fresh download also ends any "Later".
        const record = loadVaultBackup(storageUserId);
        delete record.snoozedUntil;
        const downloadedAt = Date.now();
        saveVaultBackup(storageUserId, { ...record, downloadedAt, fingerprint: vaultFingerprint(snapshot.files) });
        if (mounted.current) { setLastDownloadedAt(downloadedAt); setBackupChecks((count) => count + 1); }
      });
    },
    async importArchive(file: File) {
      const files = normalizeVaultMarkdownIdentities(importVault(new Uint8Array(await file.arrayBuffer())));
      // Validate content before touching the local vault; import adds/preserves files, never replaces the vault wholesale.
      workspaceFromVault(files);
      await enqueue(async () => {
        await saveAppState();
        await engine.import(files);
        await persistAndPublish();
        await saveAndRefresh(true);
      });
    },
    /** Adds files picked on this device, such as notes, PDFs and photos from a phone, then syncs them. */
    async uploadFiles(picked: File[]) {
      const uploads = await Promise.all(picked.map(async (file) => ({
        name: file.name, lastModified: file.lastModified, bytes: new Uint8Array(await file.arrayBuffer()),
      })));
      return enqueue(async () => {
        const snapshot = await engine.read();
        const plan = planVaultUpload(uploads, [...Object.keys(snapshot.files), ...Object.keys(snapshot.deferred ?? {})]);
        let documentIds: string[] = [];
        if (Object.keys(plan.files).length) {
          const files = normalizeVaultMarkdownIdentities(plan.files, plan.createdAtByPath);
          // Validate content before touching the local vault.
          const markdown = workspaceFromVault(files).manifest.files;
          await saveAppState();
          await engine.import(files);
          // What was just added is what the person is looking at, so it leads "Recently viewed".
          recordAddedVaultFileDates(storageUserId, plan.createdAtByPath);
          documentIds = [
            ...markdown.map((record) => record.id),
            ...vaultFileDocumentPaths(Object.keys(files)).map((path) => vaultFileDocumentId(path)),
          ];
          recordOpenedDocuments(storageUserId, documentIds);
          recordDocumentHistory(storageUserId, documentIds);
          await persistAndPublish();
          await saveAndRefresh(true);
        }
        return { added: plan.added, skipped: plan.skipped, documentIds, summary: describeVaultUpload(plan) };
      });
    },
    async importChatHistory(chats: HistoryChat[]) {
      return enqueue(async () => {
        if (!initialized.current || !mounted.current) throw new Error("Wait for your workspace to open before importing.");
        // Imports skip chats already in the vault, so every document must be known first.
        await hydrateEverything();
        await saveAppState();
        if (!mounted.current) throw new Error("Your account changed. Reopen the import in your current account.");
        const receipt = await engine.importChatHistory(historyVaultFiles(chats, stateRef.current));
        await persistAndPublish();
        scheduleAutomaticRefresh();
        return receipt;
      });
    },
    async undoChatHistory(receipt: HistoryImportReceipt) {
      return enqueue(async () => {
        await saveAppState();
        if (!mounted.current) throw new Error("Your account changed. Reopen your current workspace.");
        const result = await engine.undoChatHistory(receipt);
        await persistAndPublish();
        scheduleAutomaticRefresh();
        return result;
      });
    },
    async resolveConflict(id: string, choice: "local" | "remote" | "current") {
      await enqueue(async () => { await saveAppState(); await engine.resolve(id, choice); await persistAndPublish(); await saveAndRefresh(true); });
    },
    /** Documents edited on two devices at the same time whose notice hasn't been dismissed, by document id. */
    clashedDocuments,
    /** Earlier versions of a document, newest first, with where it lives now. */
    documentVersions(id: string) {
      const path = documentPath(id);
      return { path, current: path ? displayedFiles.current[path] ?? null : null, records: listDocumentVersions(displayedFiles.current, id, path) };
    },
    /** A new device keeps saved versions in the cloud until they're asked for; this downloads them. */
    async loadVersionHistory(id: string) {
      const history = (path: string) => path.startsWith(".margin-chat/history/");
      await enqueue(async () => {
        if (!mounted.current) return;
        // First the small descriptors, which say which document each version belongs to.
        let snapshot = await engine.read();
        const descriptors = Object.keys(snapshot.deferred ?? {}).filter((path) => history(path) && path.endsWith("/conflict.json"));
        if (descriptors.length) { await engine.hydrate(descriptors); await saveAndRefresh(true); snapshot = await engine.read(); }
        // Then the saved text of this document's versions only, and of any whose document has since moved.
        const path = documentPath(id);
        const wanted = new Set<string>();
        for (const [descriptorPath, file] of Object.entries(snapshot.files)) {
          const match = /^(\.margin-chat\/history\/[^/]+\/)conflict\.json$/.exec(descriptorPath);
          if (!match || file.encoding) continue;
          let recordPath: unknown;
          try { recordPath = (JSON.parse(file.content) as Record<string, unknown>).path; } catch { continue; }
          if (recordPath === path || (typeof recordPath === "string" && !snapshot.files[recordPath] && !snapshot.deferred?.[recordPath])) wanted.add(match[1]);
        }
        const copies = Object.keys(snapshot.deferred ?? {}).filter((file) => history(file) && [...wanted].some((prefix) => file.startsWith(prefix)));
        if (!copies.length) return;
        await engine.hydrate(copies);
        await saveAndRefresh(true);
      });
    },
    /** Puts an earlier version back; the text it replaces becomes a version too. */
    async restoreVersion(id: string, version: VaultFile) {
      await enqueue(async () => {
        await saveAppState();
        const path = documentPath(id);
        if (!path) throw new Error("This document isn't saved in the vault yet.");
        await engine.restoreVersion(path, version);
        await persistAndPublish();
      });
      scheduleAutomaticRefresh();
    },
  };
}
