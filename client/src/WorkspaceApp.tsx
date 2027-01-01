import { PageDots } from "./components/PageDots";
import PhoneSwipeTips, { TITLE_SWIPE_EVENT } from "./components/PhoneSwipeTips";
import { markSideDocPeekSeen, nearestPageIndex, sideDocPeekDirection, sideDocPeekSeen } from "./lib/pageDots";
import { useVisualViewport } from "./lib/useVisualViewport";
import { getGraphPinchZoomFactor } from "./lib/graphInteractions";
import { pinchOutStep, ZOOM_THROUGH_IDLE_MS } from "./lib/zoomThrough";
import { useAppUpdateGuard } from "./lib/appUpdateSafety";
import { MobileKeyboardProvider, MobileComposerViewport, useMobileKeyboard } from "./components/MobileKeyboard";
import MobileAIComposer from "./components/MobileAIComposer";
import { MobileSelectionActions } from "./components/MobileSelectionActions";
import { pdfPageFromSourceId, pdfPageSpotSourceId } from "./lib/vaultFileDocuments";
import { SelectionFormatRow, SelectionToolbarRow } from "./components/SelectionToolbar";
import { CaretActions } from "./components/CaretActions";
import { MobileCreateMenu, type MobileCreateTarget } from "./components/MobileCreateMenu";
import { caretBlockIn, caretParagraphIn } from "./components/LiveDocumentEditor";
import { useMobileDockSlot } from "./lib/mobileDock";
import { startVoiceTyping } from "./components/BackToTopButton";
import { usePhoneHeaderTuck } from "./lib/usePhoneHeaderTuck";
import { useDictationButton } from "./components/DictationButton";
import type { DocumentCaretMenu } from "./components/DocumentPanel";
import { isMarkdownHighlighted, toggleMarkdownHighlight } from "./lib/selectionHighlight";
import { applySelectionFormat, hasSelectionFormat, type SelectionFormat } from "./lib/selectionFormat";
import { isSidebarShortcut, SIDEBAR_ARIA_SHORTCUT, sidebarShortcutLabel } from "./lib/sidebarShortcut";
import { copySelection, hideNativeSelectionMenu, isReselectingSelection } from "./lib/selectionMenu";
import { apiStorageNamespace } from "./lib/apiTransport";
import { openThreadAsChat, useBrowserThreadImports, useBrowserWorkspaceCapture, type BrowserCaptureRequest, type BrowserThreadRequest } from "./lib/browserWorkspace";
import { canMoveToMargin, createMarginDocument, isCompactDocument as isMarginNoteDocument, marginNoteToSideDocument, sideDocumentToMarginNote, isHiddenFromAI } from "@margin-chat/workspace-contracts";
import { getNoteSnap as getNoteSnapFor, loadNotesBeside, saveNotesBeside } from "./lib/notesBeside";
import { getNextTheme, type ThemeMode } from "./lib/appearance";
import "./workspace-improvements.css";
import "./document-workspace.css";
import "./quiet-page.css";
import { getChatPanelLayout, resizeChatPanel } from "./lib/chatPanelLayout";
import { mergeStreamingEdit } from "./lib/streamingEdits";
import { getConversationAnnotationPreview, summarizeAnnotationText } from "./lib/annotationPreview";
import { getAnchorsByMessageId } from "./lib/documentAnchorLinks";
import {
  Fragment,
  lazy,
  startTransition,
  Suspense,
  type Dispatch,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type SetStateAction,
  useCallback,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { flushSync } from "react-dom";
import BranchRail from "./components/BranchRail";
import "./components/FeatureSettings.css";
import { FEATURES, dismissFeatureHint, featureAvailable, featuresFromUsage, hasFeatureChoices, saveFeatures, setFeature, unchosenFeatures, useDismissedFeatureHints, useFeatures, type FeatureId } from "./lib/features";
import { interfaceSettingsLoaded, onInterfaceSettingsLoaded, onSyncedSettingChange, startInterfaceSettingsSync } from "./lib/interfaceSettings";
import { parseDocumentFlashcards } from "./lib/flashcards";
import ServicePickerModal from "./components/ServicePickerModal";
import DocumentPanel from "./components/DocumentPanel";
import FullScreenMarginDivider from "./components/FullScreenMarginDivider";
import VersionHistoryPanel from "./components/VersionHistoryPanel";
import { resolveWikiLinkDocument, wikiLinkSuggestions, type WikiLinkDocument } from "./lib/wikiLinkSuggestions";
import MarginDocumentFrame, { getMarginDocumentSize, type MarginDocumentSize } from "./components/MarginDocumentFrame";
import OpenBesideIcon from "./components/OpenBesideIcon";
import DocumentCreateMenu, { SideDocumentIcon } from "./components/DocumentNewButtons";
import DocumentLinkPicker from "./components/DocumentLinkPicker";
import { SpaceMenuContext, SpaceStartPanel, SpaceSwitcher, SpaceTiles, type SpaceMenuActions } from "./components/Spaces";
import DocumentTabs from "./components/DocumentTabs";
import { DocumentRelatedReading } from "./components/RelatedReading";
import { DocumentCompass, DocumentKeepReading, DocumentMapButton, DocumentNavigationSwitcher, DocumentTopicOutline, type NeighborRelation } from "./components/DocumentNavigator";
import { PAGE_SHEET, SHEET_NARROW_MAP, fitDocumentSheet, getDefaultDocumentSheet, getDocumentSheetStops, getDocumentSheetEdge, getDocumentSheetMapBox, isDocumentSheetMinimized, loadLastDocumentSheet, toggleMinimizedDocumentSheet, saveLastDocumentSheet, settleDocumentSheet, type DocumentSheet, type DocumentSheetEdge } from "./lib/documentSheet";
import { getDocumentNeighbors, loadDocumentNavigationStyle, saveDocumentNavigationStyle, type DocumentNavigationStyle } from "./lib/documentNeighbors";
import { loadDocumentHeaderOpen, saveDocumentHeaderOpen } from "./lib/documentHeader";
import { useFloatingHeaderClearance } from "./lib/floatingHeader";
import { readQuietPage, saveQuietPage, showsQuietTabs, subscribeQuietPage } from "./lib/quietPage";
import { createDocumentLinkResolver, getDocumentGraphEdges } from "./lib/documentRelations";
import { useSessionAutoNames } from "./lib/useSessionAutoNames";
import {
  addDocumentsToSession, applySessionAutoName, createSession, deleteSession, duplicateSession, getActiveSession, getFamilyRootId,
  getSpaceRootIds, isInSpace, orderSpaces, removeDocumentFromSession, renameSession, switchSession,
} from "./lib/workspaceSessions";
import DocumentChildrenMenu from "./components/DocumentChildrenMenu";
import { DOCUMENT_MARGIN_GUTTER, DOCUMENT_MARKS_PHONE_WIDTH, DOCUMENT_MARKS_WIDTH, type DocumentMarginItem } from "./components/DocumentMargin";
import NotebookCustomise from "./components/NotebookCustomise";
import NoteChatPanel, { type AskAnswerInsertion } from "./components/NoteChatPanel";
import type { MapSpotlight } from "./lib/mapSpotlight";
import VaultAnswerPanel, { type VaultAnswerState } from "./components/VaultAnswerPanel";
import AskScopeSwitch from "./components/AskScopeSwitch";
import { askScopeToOpen, readAskScope, writeAskScope, type AskScope } from "./lib/askScope";
import { clampFullScreenMargin, FULL_SCREEN_MARGIN_SETTING, readFullScreenMarginWidth, writeFullScreenMarginWidth } from "./lib/fullScreenMargin";
import { changedAnswerSources, createVaultAnswerDocument, findSavedAnswer, isVaultAnswer, markCitedPassages, updateVaultAnswerDocument, vaultAnswerMessages, vaultAnswerSettings } from "./lib/vaultAnswer";
import { answerSideDocContent, splitTryNext, buildNoteChatMessage, noteCodeSelection, type NoteCodeSelection, buildPlayChatMessage, findNoteChat, SUMMARY_SIDE_DOC_PROMPT, summarySideDocTitle } from "./lib/noteChat";
import { momentNoteContent, readHtmlScreen, screenExcerpt } from "./lib/htmlScreens";
import { decodePlaySources, encodePlaySources, playQuestions, playSourcesPath, setPlayContent } from "./lib/playContent";
import { QUIZ_RUN_FILE_NAME, QUIZ_RUN_HTML } from "./lib/quizRunGame";
import PlaySourcesDialog from "./components/PlaySourcesDialog";
import type { HtmlScreen } from "./lib/htmlDocuments";
import { pickProactivePassage, stanceQuestionPrompt, thinkingThread, THINK_WITH_ME_PROMPT, type EnterCaret } from "./lib/proactiveQuestions";
import { plainNoteLine } from "./lib/noteLabel";
import { applyWorkReply, decisionPageMarkdown, emptyWork, parseWork, serializeWork, workAskPrompt, workKindOf, WORK_IT_OUT_TYPE, type WorkAsk, type WorkItOut, type WorkKind, type WorkStep } from "./lib/workItOut";
import { WorkItOutPanel } from "./components/WorkItOutPanel";
import { emptySteps, NEXT_STEPS_TYPE, parseStepReply, parseSteps, serializeSteps, stepAskPrompt, stepAt, type NextSteps, type StepAsk, type StepPath } from "./lib/nextSteps";
import { NextStepsPanel } from "./components/NextStepsPanel";
import { DEFAULT_NOTEBOOK_PREFS, THINKS_SHORTCUT_LABEL, isThinksShortcut, readNotebookPrefs, saveNotebookPrefs, subscribeNotebookPrefs } from "./lib/notebookPrefs";
import MinimizedChildNodes, { getMinimizedChildNodesWidth, type MinimizedChildNode } from "./components/MinimizedChildNodes";
import DocumentBreadcrumbs from "./components/DocumentBreadcrumbs";
import type { GraphDockControls } from "./components/ConversationGraphView";
import DocumentMenu, { RenameDocumentDialog } from "./components/DocumentMenu";
import { MenuIcon } from "./components/menuIcons";
import DocumentModeSwitch from "./components/DocumentModeSwitch";
import ReadAloudPlayer from "./components/ReadAloudPlayer";
import { DOCUMENT_MODE_LABELS, automaticModeReason, clearDocumentModePick, codeShareOf, documentModeOf, offeredDocumentModes, saveDocumentModePick, useDocumentModePicks, type DocumentMode } from "./lib/documentModes";
import { runAllCells } from "./lib/codeRunner/codeCellScope";
import { restartPython } from "./lib/codeRunner/runner";
import { readDocumentViewMode, subscribeDocumentEditorPreference } from "./lib/documentEditorPreference";
import DocumentViewsMenu from "./components/DocumentViewsMenu";
import WorkspaceModeToggle from "./components/WorkspaceModeToggle";
import { isApplePlatform, viewForShortcut } from "./lib/workspaceViewShortcuts";
import WorkspaceView from "./components/WorkspaceView";
import DocumentDock from "./components/DocumentDock";
import DocumentWorkspaceLayout from "./components/DocumentWorkspaceLayout";
import { addPinnedDocument, listPinnedDocumentIds, removePinnedDocument } from "./lib/documentDock";
import { closeDocument, focusDocument, getDocumentChildrenByParent, getDocumentWidth, getDocumentWorkspace, getMarginHostPath, minimizeDocument, openDocumentBeside, placeDocumentAfterParent, reorderDocument, replaceDocument, setDocumentWidth, showDocument } from "./lib/documentWorkspace";
import { loadDocumentHistory, startDocumentHistorySync } from "./lib/documentHistory";
import { getDocumentBackTarget, getDocumentKind, getPresentedParentId, recordDocumentNavigation, takeDocumentBack, type DocumentHistory } from "./lib/documentBreadcrumbs";
import { joinDocumentBlocks } from "./lib/continuousDocument";
import { defaultSelectionDestination } from "./lib/selectionDestination";
import { getEditableDocument, getEditableDocumentText, insertDocumentBlock, removeDocumentBlock, remapDocumentRange, splitDocumentMarkdown, type EditableDocument, type DocumentGeneration } from "./lib/editableDocument";
import { buildDiagramAIMessage, buildDocumentAIMessage, documentAIInstruction, documentAIInstructionSource, QUESTION_PASSAGE_PROMPT, VISUALIZE_PASSAGE_PROMPT, type DiagramAIRequest, type PageBeside, type DocumentAIRequest } from "./lib/documentAI";
import { findMermaidFences, hasSelectedDiagramInFocus, isMermaidDiagramPassage, mermaidDiagramReply } from "./lib/mermaidDiagrams";
import { stepGridReply } from "./lib/stepGrid";
import { acceptDocumentVersion, undoDocumentInsertion, remapDocumentReplacement, removeDocumentPrompt } from "./lib/documentVersions";
import { remapDocumentAnchor } from "./lib/documentAnchors";
import { collectExpiredEmptyDocuments, EMPTY_DOCUMENT_CLEANUP_CHECK_MS, noteDocumentFocusChange, readLeftEmptyDocuments,
  writeLeftEmptyDocuments, type LeftEmptyDocuments } from "./lib/emptyDocumentCleanup";
import { addDocumentLink, createDocumentLink, getDocumentLinkTarget, remapDocumentLinks, removeDocumentLink } from "./lib/documentLinks";
import { transferDocumentBlock } from "./lib/documentBlockTransfer";
import NotificationToast from "./components/NotificationToast";
import UnansweredAsks from "./components/UnansweredAsks";
import { isEmptyAskDocument, pendingAskOutcome, pendingAsksFromClosedPages, recordPendingAsk, settlePendingAsks, withoutStuckAsk, type PendingAsk } from "./lib/pendingAsks";
import { createTabId } from "./lib/unsavedEdits";
import { loadTextDraft, saveTextDraft } from "./lib/textDrafts";
import { revealInFolderLabel } from "./lib/vaultFsDesktop";
import FolderDeletionPrompt from "./components/FolderDeletionPrompt";
import RediscoverCard from "./components/RediscoverCard";
import RelatedBeside from "./components/RelatedBeside";
import { bestBlockFor, connectionPrompt, noteExcerpt, type ConnectionPair } from "./lib/connections";
import OnlyCopyPrompt from "./components/OnlyCopyPrompt";
import VaultFolderGate from "./components/VaultFolderGate";
import { useDesktopWindowTitle } from "./lib/desktopWindowTitle";
import AIControls from "./components/AIControls";
import { collectAgentInbox, readDismissedAgentItems, saveDismissedAgentItems } from "./lib/agentInbox";
import { dueHeldMessages, readHeldMessages, saveHeldMessages, MAX_HELD_MESSAGES, type HeldMessage } from "./lib/heldMessages";
import StarterCards from "./components/StarterCards";
import { applyPresetSettings, type AIPreset } from "./lib/aiPresets";
import JevRelatedItems from "./components/JevRelatedItems";
import { useJevAssistance, useJevPreference } from "./lib/useJevAssistance";
import { useVaultPassageIndex } from "./lib/useVaultPassageIndex";
import { applyJevCategories, withJevConsent } from "./lib/jevAssistance";
import { applyJevGroupSuggestions } from "./lib/jevGrouping";
import { getThreadCategoryLabel } from "./lib/threadCategories";
import { DOCUMENT_MAX_WIDTH_PX, getDocumentBlockAuthorship, normalizeAIExecution, normalizeAIInstruction, normalizeAISettings, normalizeDocumentDock, type DocumentDockNode } from "@margin-chat/workspace-contracts";
import { prepareAIContext } from "./lib/aiContext";
import ConnectorOverlay from "./components/ConnectorOverlay";
import { buildConnectorOcclusions, buildDocumentConnector, findPassageAnchor, findSideDocumentOrigin, intersectConnectorRects, type ConnectorRect, type DocumentConnectorEndpoint } from "./lib/documentConnectors";
import { fillTopicIntros, keepExploredItems, replaceTopicIntro, topicIntros, topicSummaryIntro } from "./lib/keepExplored";
import type { MapExploration } from "./lib/mapExploration";
import { connectPublicTopics, findSavedPublicTopic, savePublicTopic, wikipediaConnectionKind } from "./lib/publicTopicWorkspace";
import { wikidataStatement, type PublicExpansion } from "./lib/publicKnowledge";
import { getWikipediaSummary, wikipediaArticleUrl } from "./lib/wikipedia";
import type { PrivateAnswer } from "./lib/publicMapApi";
import type { PublicGraphNode } from "./lib/publicGraphApi";
import type { PublicTopic } from "./lib/publicKnowledge";
import { addMapChildNote, createMapNote, getRemovableMapNote, removeMapNote, restoreMapNote, setPersonalMapConnection } from "./lib/graphWorkspaceEdits";
import { getDocumentRelationType, restoreDocumentConnections, setDocumentRelation } from "./lib/documentRelations";
import { plainPreview, applyRoadmapChange, applyRoadmapDraft, roadmapDiveDeeperPrompt, roadmapDraftPrompt, roadmapOutline, roadmapOutlinePrompt, roadmapRevisePrompt, roadmapOutlineProposal, roadmapExplainPrompt, roadmapLanguageFor, roadmapLanguageOf, makeRoadmapDocument, roadmapDraftIds, unmakeRoadmapDocument, newRoadmapId, type RoadmapChange } from "./lib/roadmap";
import { findBoardBlock, isBoardDocument, makeBoardDocument, unmakeBoardDocument } from "./lib/boardDocument";
import { useBoardScreenClearance } from "./lib/boardScreen";
import { searchWikipediaTopics } from "./lib/wikipedia";
import { boardDocumentLink, buildBoardMessage, notesSharingWords, type BoardActions, type BoardAnswer, type BoardAsk, type BoardLink } from "./lib/boardAI";
import RoadmapView from "./components/RoadmapView";
import type { MapPathActions } from "./components/MapPaths";
import { buildMapPath, createMapCourse, createMapPath, isPathDocument, listMapPaths, listRoadmapTiles, pathNameFromGoal } from "./lib/mapPaths";
import { getCurrentDocumentText } from "./lib/documentSources";
import { isStageDocumentId, stageDocumentId } from "./lib/roadmapStageDocument";
import { isPageStandIn, readPageStepId, resolveMapTarget, withPageStepDocuments } from "./lib/roadmapPage";
import { foldRoadmapLessons, makeStepDocument, planRoadmapFold, unfoldRoadmapLessons } from "./lib/roadmapDocuments";
import FlashcardReview from "./components/FlashcardReview";
import { LanguageLibrary } from "./components/LanguageLibrary";
import { scheduleCards, useFlashcards } from "./lib/useFlashcards";
import { useLanguageTerms } from "./lib/languageTerms";
import { studyQueue } from "./lib/languageCourses";
import { downloadBlob, exportAnkiFile, importAnkiFile } from "./lib/ankiFiles";
import MakeCardsDialog, { type MakeCardsRequest } from "./components/MakeCardsDialog";
import ClaimsPanel, { VerdictChip } from "./components/ClaimsPanel";
import { useRatchet } from "./lib/useRatchet";
import { VERDICT_LABELS, type RatchetAsk } from "./lib/ratchet";
import { buildFlashcardAIMessage, parseFlashcardReply, type FlashcardDraft, type FlashcardStyle } from "./lib/flashcardAI";
import { applyFlashcardEdit, flashcardDraftFor, type FlashcardDraft as FlashcardEditDraft } from "./lib/flashcardEdit";
import AIInstructionLine from "./components/AIInstructionLine";
import type { AIRetrievalPassage, DocumentRelationTypeId, RoadmapStatus } from "./types";
import { useTopicExpansion } from "./lib/useTopicExpansion";
import GraphSourceFocus from "./components/GraphSourceFocus";
import { ConversationGroupPickerContext } from "./components/ConversationGroupControls";
import MainChatTileView, { readTileTab, rememberTileTab, type TileTab } from "./components/MainChatTileView";
import SettingsPage, { type SettingsSection } from "./components/SettingsPage";
import ChatHistoryImport from "./components/ChatHistoryImport";
import { LanguageLessonDialog, type LessonRequest } from "./components/LanguageLessonDialog";
import { LESSON_AUDIO_RATE, buildLessonMessages, decodeLessonAudio, lessonMarkdown, pageLessonText, parseLessonReply, transcribeLesson } from "./lib/languageLessons";
import ViewIntro from "./components/ViewIntro";
import AIAccessDialog from "./components/AIAccessDialog";
import GuidedTour, { DESKTOP_TOUR, PHONE_TOUR, TourPill } from "./components/GuidedTour";
import { chatImportReminderDue, finishChatImportReminder } from "./lib/chatImportReminder";
import { NEW_DEVICE_NOTICE, loggedInThisTab } from "./lib/newDeviceNotice";
import { completedStarterTasks, isPristineWorkspace, madeByPerson, seedStarterDocument, tickStarterTasks } from "./lib/starterDocument";
import { loadOnboarding, saveOnboarding, type OnboardingRecord } from "./lib/onboarding";
import { addExampleVault } from "./lib/exampleVault";
import { addTrialTopics, loadTrialTopics } from "./lib/trialTopics";
import CaptureInbox from "./components/CaptureInbox";
import { finishSavedTab, isSavedTabsDocument, readDocumentLink } from "./lib/savedTabs";
import { createCaptureAIRequest, openCaptureAsNote, readCaptureHandoff } from "./lib/captures";
import SearchModal from "./components/SearchModal";
import VaultSearchPalette, { type VaultSearchOpenMode } from "./components/VaultSearchPalette";
import SearchResultsPanel from "./components/SearchResultsPanel";
import { cacheVaultCloudSearch, createVaultSearchProvider, type VaultSearchDocumentHit, type VaultSearchPassageHit, type VaultSearchScope } from "./lib/vaultSearch";
import SearchSourceFocus from "./components/SearchSourceFocus";
import { resolveSearchSource } from "./lib/searchSource";
import type { SearchEvidenceRef } from "./lib/conversationSearch";
import ThreadSidebar from "./components/ThreadSidebar";
import ResizableSidebar from "./components/ResizableSidebar";
import MobileEdgeSwipe from "./components/MobileEdgeSwipe";
import { usePullSyncHint } from "./lib/pullSyncHint";
import CloudVaultIndex, { VaultFetchIndicator } from "./components/CloudVaultIndex";
import VaultSwitcher from "./components/VaultSwitcher";
import VaultFileDrop from "./components/VaultFileDrop";
import {
  SIDEBAR_DOCUMENT_FILTERS_SETTING, SIDEBAR_DOCUMENT_SORT_SETTING, loadSidebarDocumentFilters, loadSidebarDocumentSort,
  saveSidebarDocumentFilters, saveSidebarDocumentSort, type SidebarDocumentFilters, type SidebarDocumentSort,
} from "./lib/sidebarDocumentOrder";
import { useSidebarDocumentOrder } from "./lib/useSidebarDocumentOrder";
import {
  ApiError,
  requestDeleteDocument,
  requestChatReply,
  requestDictationTranscript,
  requestLessonPage,
  requestLanguageLookup,
  requestChatTitle,
  requestDocumentTitle,
  requestUploadDocument,
} from "./lib/api";
import { DOCUMENT_TITLE_IDLE_MS, MAX_DOCUMENT_TITLE_CONTENT_LENGTH, MIN_MARGIN_NOTE_TITLE_CONTENT_LENGTH, getDocumentTitleSource, isPlaceholderDocumentTitle } from "./lib/documentTitle";
import { DocumentTitleSuggestionContext, suggestLocalDocumentTitle, toPlainDocumentTitle, type SuggestDocumentTitle } from "./lib/documentTitleSuggestion";
import {
  getRecentModelSelectionsStorageKey,
  getStateSavedAtStorageKey,
  getStateStorageKey,
  loadRecentModelSelections,
  loadStoredState,
} from "./lib/appState";
import { getConversationRequestPayload } from "./lib/chatContext";
import { buildLookupMessages, defaultLanguagePair, guessTextLanguage, languageName, plainReadingText, rememberLanguagePair, meaningCardLine, parseLookupReply, partialLookupReply, savedMeaningIn, wordsDeckTitle, type DocumentLanguageLearning, type LanguagePair, type LookupAnswer, type LookupRequest, type PartialLookup, type SavedMeaning } from "./lib/languageLearning";
import { loadVaultFileContext, nearestVaultFile } from "./lib/vaultFileContext";
import { useChatStreams } from "./lib/useChatStreams";
import { addAIChildNodes, proposeAIChildNodes, type AIChildNodeProposal } from "./lib/aiChildNodes";
import { pdfNavigationFor, requestPdfPage } from "./lib/pdfNavigation";
import { pdfContentsDraftGoal, pdfOutlineRoadmapProposal, pdfRoadmapTitle, pdfStepPages, type PdfRoadmapSource } from "./lib/pdfRoadmap";
import BookPages from "./components/BookPages";
import { applyTextEdit, canUndoProposal, undoEditArguments, withProposalUpdate } from "./lib/agentProposals";
import { addImportedWebDocuments } from "./lib/webImportDocuments";
import { fetchImportImage, importedImageSources, saveImportedImages, type ImportedImageSource } from "./lib/webImportImages";
import { restoreDeletedThread, addChildConversation, addRootConversation, appendMessage, appendMessageDelta, deleteThread, removeConversationDocument, retractMessageText } from "./lib/workspaceCommands";
import { buildDocumentSummaries, buildSearchResults, buildThreadSummaries } from "./lib/conversationSearch";
import {
  CONVERSATION_GROUP_COLORS,
  assignConversationToGroup,
  getConversationGroupId,
} from "./lib/conversationGroups";
import {
  getSelectionTooltipLayout,
  isNativeSelectionInteraction,
  writeSelectedQuoteToClipboard,
} from "./lib/selectionTooltip";
import {
  getHorizontalWheelDelta,
  isProfileDialogWheelTarget,
} from "./lib/wheelGestures";
import { canSyncWorkspaceToCloud } from "./lib/workspaceStorage";
import { useMarkdownVault } from "./lib/useMarkdownVault";
import { VaultMediaContext } from "./lib/vaultMedia";
import {
  getBackendServiceLabel,
  getBackendServiceModel,
  isBackendServiceId,
  resolveBackendServiceModelId,
  supportsAgentMode,
  type RecentBackendServiceSelection,
  upsertRecentBackendServiceSelection,
} from "./lib/services";
import AgentModeToggle, { type AgentModeControls } from "./components/AgentModeToggle";
import {
  mergeGraphNodeLayouts,
  normalizeGraphLayouts,
} from "./lib/graphLayout";
import {
  buildConversationTitle,
  collectConversationTreeIds,
  excerpt,
  getBranchNavigation,
  getConversationPath,
  getConversationRootId,
} from "./lib/tree";
import { buildEditableDocumentOutline } from "./lib/chatOutline";
import { getConversationSelectionViewMode } from "./lib/conversationNavigation";
import { lockPageZoom } from "./lib/pageZoomLock";
import { askConfirm } from "./components/ConfirmDialog";
import {
  getStandaloneNoteContextMessageId,
  upsertStandaloneNoteContextMessage,
} from "./lib/standaloneNotes";
import {
  DEFAULT_MAIN_CHAT_TITLE,
  DEFAULT_SIDE_CHAT_TITLE,
  createChildConversation,
  createMainConversation,
  createSideConversation,
  createStandaloneNoteConversation,
} from "./initialState";
import type {
  AIExecutionRecord,
  AISettings,
  AppState,
  ApiKeyProvider,
  ApiKeySettings,
  AuthenticatedUser,
  BackendServiceId,
  BillingPlan,
  ConnectionLine,
  ConnectorOcclusionRect,
  Conversation,
  ConversationNote,
  GraphNodeLayout,
  MainViewMode,
  Message,
  MessageAnchorLink,
  SelectionDraft,
} from "./types";

import { MapShowDocumentContext } from "./components/MapSearchButton";
// Map View pulls in the graph canvases and ELK layout; load it on first visit.
const KnowledgeGraphWorkspace = lazy(() => import("./components/KnowledgeGraphWorkspace"));
// Help carries every guide's text; load it the first time it is opened.
const HelpPanel = lazy(() => import("./components/HelpPanel"));
const AgentInbox = lazy(() => import("./components/AgentInbox"));

const EMPTY_SET: ReadonlySet<string> = new Set();

/** Shown greyed under a blank page, so a new page shows a few things it can hold. */
const PAGE_EXAMPLES: ReadonlyArray<string> = [
  "Question :: Answer on a line makes a flashcard",
  "```python starts code you can run",
  "[[ links another page",
];

const pageTexts = new WeakMap<object, { language: string | null; link: boolean }>();
/** What a page's prose says about it for hints: the language it's written in, and whether it is little more than a pasted link. */
function pageTextFacts(blocks: ReadonlyArray<{ kind?: string; content?: string }>) {
  const known = pageTexts.get(blocks);
  if (known) return known;
  const markdown = blocks.filter((block) => block.kind === "markdown" && block.content).map((block) => block.content!).join("\n\n")
    .replace(/```[\s\S]*?(?:```|$)/gu, " ");
  const prose = plainReadingText(markdown.replace(/https?:\/\/\S+/gu, " "));
  const facts = { language: guessTextLanguage(prose), link: /https?:\/\/\S+/u.test(markdown) && prose.length < 280 };
  pageTexts.set(blocks, facts);
  return facts;
}
const pageLanguageOf = (blocks: ReadonlyArray<{ kind?: string; content?: string }>) => pageTextFacts(blocks).language;
const pastedLinkOf = (blocks: ReadonlyArray<{ kind?: string; content?: string }>) => pageTextFacts(blocks).link;
/** Width of the margin when it holds only claim cards. */
const CLAIM_MARGIN_WIDTH = 220;
// How long Log out waits for the latest edit to reach the vault before offering to sign out anyway.
const LOGOUT_SAVE_TIMEOUT_MS = 8_000;
/** How long after an answer ends its question is still kept aside: the workspace saves well inside this. */
const ASK_SAVED_AFTER_MS = 5_000;

function withTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), ms);
    work.then((value) => { window.clearTimeout(timer); resolve(value); }, (error) => { window.clearTimeout(timer); reject(error); });
  });
}
// The left sidebar starts closed each time the app opens (thread "Start with the left sidebar
// closed"). Within one tab or window it is kept in sessionStorage, so a reload leaves it as it was.
const LEFT_SIDEBAR_SESSION_KEY = "margin-chat:left-sidebar-open";
const CHAT_PANEL_WIDTH_STORAGE_KEY = "margin-chat-panel-width";
const HIDDEN_FROM_AI_MESSAGE = "This document is hidden from AI, so nothing in it was sent. To ask AI about it, turn off “Hide from AI” in its menu.";
const BRANCH_PROMPT_PLACEHOLDER = "Ask about the selected text...";
const EXPLAIN_SELECTION_PROMPT = "Explain the selected text.";
/** Explain on code selected in a code cell: the code above it (earlier cells, imports, definitions) is read as context. */
const EXPLAIN_CODE_PROMPT = "Explain what the selected code does, step by step, in plain words. Use the code and text above it (earlier cells, imports, and the variables and functions it relies on) to say where its names and values come from and what it produces. Keep it short.";
/** What Explain asks in the Ask panel about code selected in a document; the selected code follows it. */
const EXPLAIN_CODE_QUESTION = "Explain this code step by step, using the code above it.";
const REWRITE_SELECTION_PROMPT = "Rewrite the selected text for clarity and flow, preserving its meaning and tone. Return only the rewritten passage.";
const SIMPLIFY_DIAGRAM_PROMPT = "Simplify this diagram without losing a step or decision that matters.";
const MATCH_DIAGRAM_PROMPT = "Update this diagram so it matches what the rest of the document says.";
const DIAGRAM_PROMPT_PLACEHOLDER = "Describe the change, e.g. add a step after…";
const TOOLTIP_VIEWPORT_MARGIN = 16;
const CHAT_PANEL_DEFAULT_WIDTH_PX = 760;
const CHAT_PANEL_KEYBOARD_STEP_PX = 24;
/**
 * A saved width's upper bound only. On screen a document may grow to the room its canvas has (less a small
 * inset), so one page on a big screen can be dragged as wide as the window allows.
 */
const CHAT_PANEL_MAX_WIDTH_PX = DOCUMENT_MAX_WIDTH_PX;
const CHAT_PANEL_MIN_WIDTH_PX = 320;
/** A document and its open side document may each narrow this far so both fit on screen. */
const PAIRED_PANEL_MIN_WIDTH_PX = 280;
/** Text narrows to this, and no further, to keep its margin notes in view in a narrow pane. */
const PANEL_TEXT_MIN_BESIDE_NOTES_PX = 230;
const MOBILE_PANEL_RESIZE_BREAKPOINT_PX = 900;

function normalizeWheelDelta(
  delta: number,
  deltaMode: number,
  pageSize: number,
) {
  if (deltaMode === WheelEvent.DOM_DELTA_LINE) {
    return delta * 16;
  }

  if (deltaMode === WheelEvent.DOM_DELTA_PAGE) {
    return delta * pageSize;
  }

  return delta;
}
const FALLBACK_TOOLTIP_SIZE = {
  height: 300,
  width: 360,
};

function SendIcon() {
  return (
    <svg
      aria-hidden="true"
      className="send-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
    >
      <path d="M21 3 10 14" />
      <path d="m21 3-7 18-4-7-7-4 18-7Z" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      aria-hidden="true"
      className="selection-close-icon"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeWidth="1.9"
      viewBox="0 0 24 24"
    >
      <path d="m7 7 10 10" />
      <path d="m17 7-10 10" />
    </svg>
  );
}

function SidebarPanelIcon() {
  return (
    <svg
      aria-hidden="true"
      className="workspace-menu-icon"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
    >
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
    </svg>
  );
}

/** Whether an event inside nested margin notes belongs to this note itself rather than to a note inside it. */
function nearestNoteFrame(target: EventTarget | null, id: string) {
  const frame = target instanceof Element ? target.closest(".margin-document-frame[data-document-id]") : null;
  return !frame || frame.getAttribute("data-document-id") === id;
}

function getIsMobileViewport() {
  if (typeof window === "undefined") {
    return false;
  }

  return window.matchMedia(
    `(max-width: ${MOBILE_PANEL_RESIZE_BREAKPOINT_PX}px)`,
  ).matches;
}

function loadInitialLeftSidebarOpen(): boolean {
  if (typeof window === "undefined") {
    return false;
  }

  if (getIsMobileViewport()) {
    return false;
  }

  try {
    return window.sessionStorage.getItem(LEFT_SIDEBAR_SESSION_KEY) === "true";
  } catch {
    return false;
  }
}

function getChatPanelWidthBounds() {
  // This is the saved desktop preference. The current canvas separately limits
  // the rendered width, so visiting a phone never shrinks the desktop setting.
  return {
    max: CHAT_PANEL_MAX_WIDTH_PX,
    min: CHAT_PANEL_MIN_WIDTH_PX,
  };
}

function loadInitialChatPanelWidth() {
  const bounds = getChatPanelWidthBounds();

  if (typeof window === "undefined") {
    return clamp(
      CHAT_PANEL_DEFAULT_WIDTH_PX,
      bounds.min,
      bounds.max,
    );
  }

  try {
    const rawStoredValue = window.localStorage.getItem(
      CHAT_PANEL_WIDTH_STORAGE_KEY,
    );
    const storedValue =
      rawStoredValue === null ? Number.NaN : Number(rawStoredValue);

    if (Number.isFinite(storedValue)) {
      return clamp(storedValue, bounds.min, bounds.max);
    }
  } catch {
    return clamp(
      CHAT_PANEL_DEFAULT_WIDTH_PX,
      bounds.min,
      bounds.max,
    );
  }

  return clamp(
    CHAT_PANEL_DEFAULT_WIDTH_PX,
    bounds.min,
    bounds.max,
  );
}

function isApiErrorStatus(error: unknown, statusCode: number) {
  return error instanceof ApiError && error.statusCode === statusCode;
}

function isAbortError(error: unknown) {
  return typeof DOMException !== "undefined" && error instanceof DOMException
    ? error.name === "AbortError"
    : error instanceof Error && error.name === "AbortError";
}

function getErrorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

const INITIAL_LEFT_SIDEBAR_OPEN = loadInitialLeftSidebarOpen();
const INITIAL_CHAT_PANEL_WIDTH = loadInitialChatPanelWidth();

interface WorkspaceAppProps {
  storageNamespace?: string;
  browserCaptureRequest?: BrowserCaptureRequest | null;
  onBrowserCaptureHandled?: (id: string) => void;
  browserThreadRequests?: readonly BrowserThreadRequest[] | null;
  onBrowserThreadHandled?: (request: BrowserThreadRequest) => void;
  onOpenWebsiteSettings?: (tab: "account" | "billing" | "api-keys" | "agents") => void;
  /** True inside the browser extension, whose document tabs get their own close buttons. */
  inExtension?: boolean;
  /** The free trial at /try: no account, an example vault, and nothing that needs one. */
  guest?: boolean;
  /** Counts presses of a Take the tour button outside the workspace, such as the trial bar's. */
  tourRequest?: number;
  billingDashboard: import("./types").BillingDashboardData | null;
  billingDashboardLoading: boolean;
  billingDashboardError: string | null;
  billingOpenRequest: number;
  onRefreshBilling: () => void | Promise<void>;
  onAddMoney: (amountCents: number) => void | Promise<void>;
  billingNotice: { kind: "error" | "info" | "success"; message: string } | null;
  onDismissBillingNotice: () => void;
  onAuthExpired: (message?: string) => void;
  onBillingRequired: (message?: string) => void;
  billingErrorMessage: string | null;
  billingSubmitting: boolean;
  onLogout: () => void;
  onManageBilling: () => void | Promise<void>;
  onStartSubscription: (plan?: BillingPlan) => void | Promise<void>;
  onUpgradeToPlus?: () => void | Promise<void>;
  onSetTheme: Dispatch<SetStateAction<ThemeMode>>;
  onUpdateProfile: (args: {
    displayName: string;
    email: string;
    currentPassword?: string;
  }) => Promise<AuthenticatedUser>;
  onChangePassword: (args: { currentPassword: string; password: string }) => Promise<void>;
  onDeleteAccount: (args: { password: string; confirmation: string }) => Promise<void>;
  onUpdateApiKeys: (args: {
    keys: Partial<Record<ApiKeyProvider, string | null>>;
  }) => Promise<ApiKeySettings>;
  theme: ThemeMode;
  user: AuthenticatedUser;
}

function createId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function areGraphLayoutsEqual(
  left: Record<string, GraphNodeLayout>,
  right: Record<string, GraphNodeLayout>,
) {
  const leftIds = Object.keys(left);
  const rightIds = Object.keys(right);

  if (leftIds.length !== rightIds.length) {
    return false;
  }

  return leftIds.every((conversationId) => {
    const leftLayout = left[conversationId];
    const rightLayout = right[conversationId];

    return (
      Boolean(rightLayout) &&
      leftLayout.x === rightLayout.x &&
      leftLayout.y === rightLayout.y &&
      leftLayout.width === rightLayout.width &&
      leftLayout.height === rightLayout.height &&
      Boolean(leftLayout.positioned) === Boolean(rightLayout.positioned) &&
      leftLayout.treeOriginX === rightLayout.treeOriginX &&
      leftLayout.treeOriginY === rightLayout.treeOriginY
    );
  });
}

function buildBackendErrorReply(
  serviceId: BackendServiceId,
  error: unknown,
): string {
  const message =
    error instanceof Error && error.message
      ? error.message
      : "The backend request failed unexpectedly.";

  return `${getBackendServiceLabel(serviceId)} request failed.\n\n${message}`;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

function getElementRect(element: Element | null): DOMRect | null {
  if (!element) {
    return null;
  }

  const rect = element.getBoundingClientRect();

  if (rect.width > 0 && rect.height > 0) {
    return rect;
  }

  return null;
}

function getSelectionSourceElement(node: Node | null): HTMLDivElement | null {
  if (!node) {
    return null;
  }

  const selector =
    "[data-message-bubble='true'], [data-selection-source='standalone-note']";

  if (node instanceof HTMLDivElement) {
    return node.closest(selector);
  }

  if (node instanceof HTMLElement) {
    return node.closest(selector);
  }

  return node.parentElement?.closest(selector) ?? null;
}

function getElementForSelectionNode(node: Node) {
  return node instanceof Element ? node : node.parentElement;
}

function getCodeMirrorSelection(
  sourceElement: HTMLDivElement,
  range: Range,
): { endOffset: number; quote: string; startOffset: number } | null {
  const startElement = getElementForSelectionNode(range.startContainer);
  const endElement = getElementForSelectionNode(range.endContainer);

  if (
    !startElement?.closest(".cm-content") ||
    !endElement?.closest(".cm-content")
  ) {
    return null;
  }

  const startRenderedBlock = startElement.closest<HTMLElement>(
    ".cm-live-rendered-block",
  );
  const endRenderedBlock = endElement.closest<HTMLElement>(
    ".cm-live-rendered-block",
  );

  // Inactive Live Preview lines are CodeMirror replacement widgets, so their
  // native DOM selection does not update EditorState. Map the visible quote
  // back into the widget's Markdown source instead.
  if (startRenderedBlock && startRenderedBlock === endRenderedBlock) {
    const rawQuote = range.toString();
    const quote = rawQuote.trim();
    const source = startRenderedBlock.dataset.sourceValue ?? "";
    const blockStart = Number.parseInt(
      startRenderedBlock.dataset.sourceFrom ?? "",
      10,
    );
    const prefixRange = range.cloneRange();
    prefixRange.selectNodeContents(startRenderedBlock);
    prefixRange.setEnd(range.startContainer, range.startOffset);
    const expectedQuoteStart =
      prefixRange.toString().length +
      (rawQuote.length - rawQuote.trimStart().length);
    let quoteStart = -1;

    if (quote) {
      for (
        let candidate = source.indexOf(quote);
        candidate >= 0;
        candidate = source.indexOf(quote, candidate + 1)
      ) {
        if (
          quoteStart < 0 ||
          Math.abs(candidate - expectedQuoteStart) <
            Math.abs(quoteStart - expectedQuoteStart)
        ) {
          quoteStart = candidate;
        }
      }
    }

    if (quote && Number.isFinite(blockStart) && quoteStart >= 0) {
      return {
        endOffset: blockStart + quoteStart + quote.length,
        quote,
        startOffset: blockStart + quoteStart,
      };
    }
  }

  const startOffset = Number.parseInt(
    sourceElement.dataset.editorSelectionStart ?? "",
    10,
  );
  const endOffset = Number.parseInt(
    sourceElement.dataset.editorSelectionEnd ?? "",
    10,
  );
  const rawQuote = sourceElement.dataset.editorSelectionQuote ?? "";
  const quote = rawQuote.trim();
  const leadingWhitespace = rawQuote.length - rawQuote.trimStart().length;
  const trailingWhitespace = rawQuote.length - rawQuote.trimEnd().length;

  if (
    !quote ||
    !Number.isFinite(startOffset) ||
    !Number.isFinite(endOffset) ||
    endOffset <= startOffset
  ) {
    return null;
  }

  return {
    endOffset: endOffset - trailingWhitespace,
    quote,
    startOffset: startOffset + leadingWhitespace,
  };
}

/** The same passage, re-read after the selection settles or the editor reports it again. */
function isSameSelectedPassage(current: SelectionDraft | null, next: SelectionDraft) {
  return Boolean(current && current.conversationId === next.conversationId && current.messageId === next.messageId
    && current.sourceBlockId === next.sourceBlockId && current.startOffset === next.startOffset && current.endOffset === next.endOffset);
}

function hasOverlappingAnchor(
  conversations: Record<string, Conversation>,
  selectionDraft: SelectionDraft,
): boolean {
  // A zero-length range represents the whole message, without a passage highlight.
  if (selectionDraft.endOffset <= selectionDraft.startOffset) return false;
  return Object.values(conversations).some((conversation) => {
    const anchor = conversation.branchAnchor;

    if (
      !anchor || anchor.endOffset <= anchor.startOffset ||
      anchor.sourceConversationId !== selectionDraft.conversationId ||
      anchor.sourceMessageId !== selectionDraft.messageId
    ) {
      return false;
    }

    return (
      selectionDraft.startOffset < anchor.endOffset &&
      selectionDraft.endOffset > anchor.startOffset
    );
  });
}

const OVERLAP_NOTICE = "Part of that passage already has a note. Select a slightly different phrase.";

export default function WorkspaceApp(props: WorkspaceAppProps) {
  return <MobileKeyboardProvider><WorkspaceAppContent {...props} /></MobileKeyboardProvider>;
}

function WorkspaceAppContent({
  storageNamespace, browserCaptureRequest, onBrowserCaptureHandled, browserThreadRequests, onBrowserThreadHandled, onOpenWebsiteSettings, inExtension = false, guest = false, tourRequest = 0,
  billingDashboard, billingDashboardLoading, billingDashboardError, billingOpenRequest, onRefreshBilling, onAddMoney,
  billingNotice,
  onDismissBillingNotice,
  onAuthExpired,
  onBillingRequired,
  billingErrorMessage,
  billingSubmitting,
  onLogout,
  onManageBilling,
  onStartSubscription,
  onUpgradeToPlus,
  onSetTheme,
  onUpdateProfile,
  onChangePassword,
  onDeleteAccount,
  onUpdateApiKeys,
  theme,
  user,
}: WorkspaceAppProps) {
  const mobileKeyboard = useMobileKeyboard();
  const storageUserId = storageNamespace ?? apiStorageNamespace(user.id);
  const stateStorageKey = getStateStorageKey(storageUserId);
  const stateSavedAtStorageKey = getStateSavedAtStorageKey(storageUserId);
  const recentModelSelectionsStorageKey = getRecentModelSelectionsStorageKey(
    storageUserId,
  );
  const initialStoredStateRef = useRef<ReturnType<typeof loadStoredState> | null>(
    null,
  );

  if (!initialStoredStateRef.current) {
    initialStoredStateRef.current = loadStoredState(
      stateStorageKey,
      stateSavedAtStorageKey,
    );
  }

  const [state, setState] = useState<AppState>(
    () => initialStoredStateRef.current!.state,
  );
  const [scrollingDocumentId, setScrollingDocumentId] = useState(state.activeConversationId);
  // Back history per tab for breadcrumb navigation; it lasts for the session only.
  const [documentHistory, setDocumentHistory] = useState<DocumentHistory>({});
  const [besideRequest, setBesideRequest] = useState<{ id: string; sequence: number } | null>(null);
  /** Built once per change of documents: the connector pass runs on every scroll frame. */
  const linkResolverRef = useRef<{ conversations: AppState["conversations"]; resolve: (target: string) => string | null } | null>(null);
  /**
   * Documents opened from a `[[link]]` that belong to another family: shown right after the document
   * that links to them, as a side document is, until closed. Kept for this visit only.
   */
  const [linkGuests, setLinkGuests] = useState<Array<{ id: string; sourceId: string }>>([]);
  /** A linked document still downloading from the cloud, to open beside its link's document once it arrives. */
  const [pendingWikiLinkOpen, setPendingWikiLinkOpen] = useState<{ sourceId: string; id: string; roadmap?: true } | null>(null);
  /** Links asked for from related notes whose other note is still downloading from the cloud. */
  const [pendingRelatedLinks, setPendingRelatedLinks] = useState<{ sourceId: string; id: string }[]>([]);
  const [recentModelSelections, setRecentModelSelections] = useState<
    RecentBackendServiceSelection[]
  >(() => loadRecentModelSelections(recentModelSelectionsStorageKey));
  const vault = useMarkdownVault({ user, storageUserId, state, setState, legacyHasState: initialStoredStateRef.current.hasStoredState });
  // The vault folder screen stays up while it copies the vault into the chosen folder.
  const [vaultFolderGateBusy, setVaultFolderGateBusy] = useState(false);
  const storageMode = vault.storageMode;
  const cloudBackupMatchesLocal = vault.matchesCloud;
  const localDirectoryStatus = vault.localDirectoryStatus;
  const [mainViewMode, setMainViewMode] = useState<MainViewMode>("chat");
  const [closedMarginNotes, setClosedMarginNotes] = useState<Record<string, boolean>>({});
  /** Notes on notes show indented under the line they answer, open unless folded: the ids of the folded ones. */
  const [foldedNotes, setFoldedNotes] = useState<Record<string, boolean>>({});
  // Notes opened beside the page. A note is one kind of document wherever it shows: in its page's margin,
  // or opened beside the page like any other document. Opening it beside changes how it shows, never its data.
  const [notesBeside, setNotesBeside] = useState<string[]>(() => loadNotesBeside());
  const notesBesideSet = useMemo(() => new Set(notesBeside), [notesBeside]);
  const [noteSnapHint, setNoteSnapHint] = useState<{ id: string; snap: "page" | "margin" } | null>(null);
  useEffect(() => { saveNotesBeside(notesBeside); }, [notesBeside]);
  /** A note that sits in its page's margin now, so not one opened beside the page. */
  const isCompactDocument = (conversation: Conversation | undefined) => isMarginNoteDocument(conversation) && !notesBesideSet.has(conversation!.id);
  // A note on a note chosen elsewhere (sidebar, search, breadcrumbs) unfolds, with every note above it.
  useEffect(() => {
    const note = state.conversations[state.activeConversationId];
    const parent = note?.parentId ? state.conversations[note.parentId] : undefined;
    if (note && isCompactDocument(note) && isCompactDocument(parent)) showNoteOnNote(note.id, parent!.id);
  }, [state.activeConversationId]);
  /** Unfolds a note on a note under its line, and every note on notes above it, so it can be seen. */
  function showNoteOnNote(id: string, parentId: string) {
    setFoldedNotes((current) => {
      const ids = [id];
      for (let note = state.conversations[parentId]; note?.parentId && isCompactDocument(note); note = state.conversations[note.parentId]) ids.push(note.id);
      if (!ids.some((each) => current[each])) return current;
      const next = { ...current };
      for (const each of ids) delete next[each];
      return next;
    });
  }
  /**
   * Notes on notes go deeper than the margin can indent. A top note's margin shows a window two levels deep:
   * the window's note in full, its notes in full under their lines, and their notes as one-line "continue"
   * rows. Opening a deeper note moves the window down to its parent; quiet breadcrumbs above lead back up.
   * Keyed by the top note (the one on the page's own line).
   */
  const [noteWindowRoots, setNoteWindowRoots] = useState<Record<string, string>>({});
  /** Deeper notes opened in place from their one-line "continue" row: shown in full right there, without moving the window. */
  const [expandedDeepNotes, setExpandedDeepNotes] = useState<Record<string, boolean>>({});
  /** Whether a note already shows in full in the window that starts at `root`: under it, or opened in place from a continue row. */
  function showsInWindow(note: Conversation, root: Conversation) {
    if (note.id === root.id) return true;
    let current: Conversation | undefined = note;
    while (current?.parentId && current.parentId !== root.id) {
      if (!expandedDeepNotes[current.id]) return false;
      current = state.conversations[current.parentId];
    }
    return current?.parentId === root.id;
  }
  /** Top notes whose breadcrumbs show the whole path instead of "… › parent". */
  const [expandedNoteCrumbs, setExpandedNoteCrumbs] = useState<Record<string, boolean>>({});
  /** The margin note on the page's own line that a note on notes sits under (the note itself when it is that). */
  function topMarginNote(note: Conversation | undefined) {
    if (!isCompactDocument(note)) return undefined;
    let top = note!;
    for (let parent = top.parentId ? state.conversations[top.parentId] : undefined; isCompactDocument(parent);
      parent = parent!.parentId ? state.conversations[parent!.parentId] : undefined) top = parent!;
    return top;
  }
  /** The note the top note's window starts at: the stored one while it is still under the top note. */
  function noteWindowRoot(top: Conversation) {
    const stored = noteWindowRoots[top.id] ? state.conversations[noteWindowRoots[top.id]] : undefined;
    return stored && stored.id !== top.id && topMarginNote(stored)?.id === top.id ? stored : top;
  }
  // The window follows the note being written in or opened (map, search, a continue row, a breadcrumb), and
  // stays put while it is in view, so typing never moves it.
  useEffect(() => {
    const note = state.conversations[state.activeConversationId];
    const top = topMarginNote(note);
    if (!note || !top) return;
    const root = noteWindowRoot(top);
    if (showsInWindow(note, root)) return;
    const inside = getConversationPath(state.conversations, note.id).some((each) => each.id === root.id);
    // Deeper than the window: it opens at the note's parent, so the note shows in full under its line.
    const next = inside ? note.parentId! : note.id;
    setNoteWindowRoots((current) => {
      const copy = { ...current };
      if (next === top.id) delete copy[top.id]; else copy[top.id] = next;
      return copy;
    });
  }, [state.activeConversationId]);
  // Answering a question one level in gets the next question two levels in: the window moves down with the
  // thought, so the new question shows in full with a place to answer it, never as a line to tap.
  useEffect(() => {
    for (const note of Object.values(state.conversations)) {
      if (!note.document?.marginNote || !note.document.generations.some((generation) => generation.status === "streaming")) continue;
      const parent = note.parentId ? state.conversations[note.parentId] : undefined;
      const top = topMarginNote(note);
      if (!parent || !top || Date.now() - Date.parse(note.createdAt) > 30_000) continue;
      const root = noteWindowRoot(top);
      // Under a deeper note opened in place: the new question opens in place under it too.
      if (parent.parentId !== root.id) { if (parent.id !== root.id && showsInWindow(parent, root) && !expandedDeepNotes[note.id]) setExpandedDeepNotes((current) => ({ ...current, [note.id]: true })); continue; }
      setNoteWindowRoots((current) => ({ ...current, [top.id]: parent.id }));
    }
  }, [state.conversations]);
  function toggleNoteFold(id: string) {
    setFoldedNotes((current) => { const next = { ...current }; if (next[id]) delete next[id]; else next[id] = true; return next; });
  }
  // One document filling the window; everything else stays mounted underneath so restoring is exact.
  const [maximizedDocumentId, setMaximizedDocumentId] = useState<string | null>(null);
  const [marginResizePreviews, setMarginResizePreviews] = useState<Record<string, MarginDocumentSize | undefined>>({});
  const [graphFocusRequest, setGraphFocusRequest] = useState<{
    conversationId: string;
    requestId: number;
    openReader?: boolean;
    neighborhoodDepth?: number;
    preserveMapMode?: boolean;
    keepViewMode?: boolean;
  } | null>(null);
  const graphFocusRequestCounterRef = useRef(0);
  // The document is a sheet lying on the map: the map shows wherever the sheet doesn't cover it (a margin,
  // half, everything but a card) and Document view never switches away to reach it.
  const [sheet, setSheet] = useState<DocumentSheet>(PAGE_SHEET);
  const [sheetDragging, setSheetDragging] = useState(false);
  /** The phone sheet bar's middle, where a roadmap step's controls go while the map shows a roadmap. */
  const [sheetStepSlot, setSheetStepSlot] = useState<HTMLElement | null>(null);
  // The document area's box inside the canvas section, which the map and the sheet's handle are placed in.
  const [sheetArea, setSheetArea] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const sheetRestRef = useRef<DocumentSheet>(PAGE_SHEET);
  /** A roadmap to turn on in the map beside the document. */
  const [pathRequest, setPathRequest] = useState<{ id: string; requestId: number } | null>(null);
  const [tileTab, setTileTabState] = useState<TileTab>(readTileTab);
  const setTileTab = (tab: TileTab) => { setTileTabState(tab); rememberTileTab(tab); };
  const canvasSectionRef = useRef<HTMLElement | null>(null);
  const documentAreaRef = useRef<HTMLDivElement | null>(null);
  const mapUndoRef = useRef<((current: AppState) => AppState) | null>(null);
  const [mapEditMessage, setMapEditMessage] = useState("");
  /** A short notice after Explore adds a topic to the vault. */
  const [vaultAddedNotice, setVaultAddedNotice] = useState<string | null>(null);
  /** The document just deleted, with the workspace as it was, so Undo can put it back. */
  const [deletedNotice, setDeletedNotice] = useState<{ id: string; title: string; before: AppState } | null>(null);
  /** Said in a toast, not the browser's alert, when a passage already has a note on part of it. */
  const [overlapNotice, setOverlapNotice] = useState<string | null>(null);
  const topicExpansion = useTopicExpansion({ state, setState, userId: user.id, onAuthExpired,
    onBillingRefresh: () => { void onRefreshBilling(); },
    onReady: (conversationId) => {
      setGraphFocusRequest({ conversationId, requestId: ++graphFocusRequestCounterRef.current, neighborhoodDepth: 2, preserveMapMode: true });
      mapUndoRef.current = null;
      setMapEditMessage("AI subgraph added. Open any child note to review or edit it.");
    },
  });
  const [leftSidebarOpen, setLeftSidebarOpen] =
    useState(INITIAL_LEFT_SIDEBAR_OPEN);
  // Opening a vault folder shows the sidebar, so its documents can be seen arriving while the app is in use.
  useEffect(() => {
    if (vault.connectingFolder && !getIsMobileViewport()) setLeftSidebarOpen(true);
  }, [vault.connectingFolder]);
  const [graphExplorerContainer, setGraphExplorerContainer] = useState<HTMLDivElement | null>(null);
  const [mapSidebarSection, setMapSidebarSection] = useState<"chats" | "explore">("chats");
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    getIsMobileViewport(),
  );
  const [chatPanelWidth] = useState(INITIAL_CHAT_PANEL_WIDTH);
  const [isResizingChatPanel, setIsResizingChatPanel] = useState(false);
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  /** Where Ask docks on a computer: a pane beside the page, like the sidebar, instead of a sheet over it. */
  const [askPaneHost, setAskPaneHost] = useState<HTMLDivElement | null>(null);
  const [resizingChatPanelConversationId, setResizingChatPanelConversationId] =
    useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  /** The document whose Version history is open. */
  const [versionHistory, setVersionHistory] = useState<{ id: string } | null>(null);
  const [selectionResponseDestination, setSelectionResponseDestination] = useState<"inline" | "side">("side");
  const [selectionReplaceText, setSelectionReplaceText] = useState(false);
  const [documentErrors, setDocumentErrors] = useState<Record<string, string>>({});
  // Roadmaps being drafted with one plain answer (Agent mode off), by document.
  const [plainRoadmapDrafts, setPlainRoadmapDrafts] = useState<Record<string, { controller: AbortController; since: number }>>({});
  const { executions: chatExecutions, pendingConversationIds, agentProgress } = useChatStreams(appendAssistantDelta, saveExecutionDetails, retractAssistantText);
  const [documentUploadByConversationId, setDocumentUploadByConversationId] =
    useState<Record<string, { error: string | null; uploading: boolean }>>({});
  const [typingMessageIds, setTypingMessageIds] = useState<Record<string, boolean>>(
    {},
  );
  const [selectionDraft, setSelectionDraft] = useState<SelectionDraft | null>(
    null,
  );
  const [caretMenu, setCaretMenu] = useState<DocumentCaretMenu | null>(null);
  // The passage the phone's + menu was opened on.
  const createMenuPassage = useRef<SelectionDraft | null>(null);
  const closeCaretMenu = useRef(() => setCaretMenu(null)).current;
  // Selecting text swaps the caret menu for the selection toolbar.
  useEffect(() => { if (selectionDraft) setCaretMenu(null); }, [selectionDraft]);
  const selectionDraftRef = useRef(selectionDraft);
  selectionDraftRef.current = selectionDraft;
  const selectionViewport = useVisualViewport(Boolean(selectionDraft) && !mobileKeyboard.mobile);
  const [selectionActionsExpanded, setSelectionActionsExpanded] = useState(false);
  const [selectionOptionsInitiallyOpen, setSelectionOptionsInitiallyOpen] = useState(false);
  const [selectionIntent, setSelectionIntent] = useState<"actions" | "branch" | "link">("actions");
  // Select All opens Ask AI on its own (thread "Offer Replace text when all text is selected"). A mouse drag that ends on
  // the whole document opens it once the button is let go, so the prompt doesn't take focus mid-drag.
  const wholeSelectionRef = useRef(false);
  const pointerHeldRef = useRef(false);
  useEffect(() => {
    const down = (event: PointerEvent) => { if (event.button === 0) pointerHeldRef.current = true; };
    const up = () => { pointerHeldRef.current = false; };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => { window.removeEventListener("pointerdown", down, true); window.removeEventListener("pointerup", up, true); window.removeEventListener("pointercancel", up, true); };
  }, []);
  function askAboutWholeDocument() {
    const open = () => { if (wholeSelectionRef.current) setSelectionIntent((intent) => intent === "actions" ? "branch" : intent); };
    if (!pointerHeldRef.current) { open(); return; }
    window.addEventListener("pointerup", () => window.setTimeout(open, 0), { once: true, capture: true });
  }
  const [selectionModelOpen, setSelectionModelOpen] = useState(false);
  const [selectionLinkError, setSelectionLinkError] = useState<string | null>(null);
  const [documentLinkNotice, setDocumentLinkNotice] = useState<{ message: string; conversationId?: string; blockId?: string } | null>(null);
  const [uploadNotice, setUploadNotice] = useState<{ message: string; kind: "info" | "success" | "error" } | null>(null);
  const [jevEnabled, setJevEnabled] = useJevPreference(storageUserId);
  const [profileModalOpen, setProfileModalOpen] = useState(() => ["account", "billing", "api-keys", "agents", "appearance", "voice", "storage", "history", "updates"].includes(new URLSearchParams(window.location.search).get("settings") ?? ""));
  const [historyImportOpen, setHistoryImportOpen] = useState(false);
  /** Help: the guides panel beside the workspace. */
  const [helpOpen, setHelpOpen] = useState(false);
  /** The agent inbox: questions, drafts to approve and runs that stopped early, across every document. */
  const [agentInboxOpen, setAgentInboxOpen] = useState(false);
  const [dismissedAgentItems, setDismissedAgentItems] = useState(readDismissedAgentItems);
  /** Hosted AI spending for the AI controls; absent for a guest or until billing has loaded. */
  const aiUsage = useMemo(() => guest || !billingDashboard ? null
    : { usedThisMonthMicros: billingDashboard.usageThisMonthMicros, balanceMicros: billingDashboard.balanceMicros }, [guest, billingDashboard]);
  const [chatImportReminder, setChatImportReminder] = useState(false);
  // The next time the app opens, this picture of the workspace shows while it starts.
  // Days after the first visit, someone who never brought in old chats is offered it once.
  useEffect(() => {
    if (vault.ready && !inExtension && chatImportReminderDue(storageUserId)) setChatImportReminder(true);
  }, [vault.ready, inExtension, storageUserId]);
  const [profileInitialTab, setProfileInitialTab] = useState<SettingsSection | null>(() => {
    const tab = new URLSearchParams(window.location.search).get("settings");
    return tab === "account" || tab === "billing" || tab === "api-keys" || tab === "agents" || tab === "appearance" || tab === "voice" || tab === "storage" || tab === "history" || tab === "updates" ? tab : null;
  });
  const previousPendingChats = useRef(pendingConversationIds);
  /** Roadmap Explain and Dive deeper asks waiting for AI to finish writing in their step's document. */
  const roadmapAIQueueRef = useRef(new Map<string, () => string | null>());
  useEffect(() => {
    for (const [key, run] of [...roadmapAIQueueRef.current]) {
      const docId = key.slice(0, key.lastIndexOf(":"));
      if (pendingConversationIds[docId] || chatExecutions.has(docId)) continue;
      roadmapAIQueueRef.current.delete(key);
      run();
      break;
    }
  }, [pendingConversationIds, chatExecutions]);
  /**
   * Roadmaps AI drafts go straight in, with no approval step: when a run ends, the roadmap it proposed and
   * every other change of that run are made (with an Undo on the map). Roadmap documents are checked too, so a draft left waiting goes in.
   */
  const roadmapDraftChecks = useRef(new Set<string>());
  const roadmapDraftsTried = useRef(new Set<string>());
  const applyFinishedRoadmapDrafts = useEffectEvent(() => {
    const conversations = currentStateRef.current.conversations;
    const ids = new Set(roadmapDraftChecks.current);
    for (const conversation of Object.values(conversations)) if (conversation.nodeType === "roadmap") ids.add(conversation.id);
    for (const id of ids) {
      if (pendingConversationIds[id] || chatExecutions.has(id) || plainRoadmapDrafts[id]) continue;
      roadmapDraftChecks.current.delete(id);
      const conversation = conversations[id];
      if (!conversation) continue;
      for (const message of conversation.messages.slice(-8)) {
        const proposals = message.execution?.agent?.proposals ?? [];
        // A run on a roadmap, or one that drafted a roadmap, makes all its changes (new lesson notes too) with no approval
        // step; they stay listed under the AI's reply. The roadmap goes first, so its steps exist for anything after it.
        const roadmapRun = conversation.nodeType === "roadmap" || proposals.some((proposal) => proposal.kind === "roadmap");
        if (!roadmapRun) continue;
        for (const proposal of [...proposals].sort((a, b) => Number(b.kind === "roadmap") - Number(a.kind === "roadmap"))) {
          if (proposal.status || roadmapDraftsTried.current.has(proposal.id)) continue;
          roadmapDraftsTried.current.add(proposal.id);
          const reason = handleAgentProposal(id, message.id, proposal.id, "approve");
          if (reason) setDocumentErrors((current) => ({ ...current, [id]: reason }));
        }
      }
    }
  });
  useEffect(() => { applyFinishedRoadmapDrafts(); }, [state.conversations, pendingConversationIds, chatExecutions, plainRoadmapDrafts]);
  const refreshBillingAfterChat = useEffectEvent(() => { void onRefreshBilling(); });
  useEffect(() => {
    const finished = Object.keys(previousPendingChats.current).filter((id) => !pendingConversationIds[id]);
    for (const id of finished) roadmapDraftChecks.current.add(id);
    const completed = finished.length > 0;
    previousPendingChats.current = pendingConversationIds;
    if (completed) refreshBillingAfterChat();
  }, [pendingConversationIds]);
  // An account with no plan, credit or admin role gets the ways to turn AI on, not Billing with an error.
  const [aiAccessOpen, setAIAccessOpen] = useState(false);
  useEffect(() => {
    if (!billingOpenRequest) return;
    if (user.billing.accessKind === "none") { setAIAccessOpen(true); return; }
    // No account here, so nothing to bill: AI runs on the person's own keys.
    if (user.billing.accessKind === "local") { setProfileInitialTab("api-keys"); setProfileModalOpen(true); return; }
    setProfileInitialTab("billing");
    setProfileModalOpen(true);
  }, [billingOpenRequest]);
  function openApiKeySettings() {
    if (onOpenWebsiteSettings) { onOpenWebsiteSettings("api-keys"); return; }
    setProfileInitialTab("api-keys");
    setProfileModalOpen(true);
  }
  const [captureHandoff, setCaptureHandoff] = useState(() => readCaptureHandoff(window.location.search));
  const [captureInboxOpen, setCaptureInboxOpen] = useState(() => new URLSearchParams(window.location.search).has("inbox") || !!readCaptureHandoff(window.location.search));
  const [captureAIRequest, setCaptureAIRequest] = useState<{ conversationId: string; prompt: string } | null>(null);
  function closeCaptureInbox() {
    setCaptureInboxOpen(false);
    setCaptureHandoff(null);
    const url = new URL(window.location.href);
    for (const key of ["capture", "intent", "inbox"]) url.searchParams.delete(key);
    window.history.replaceState(window.history.state, "", url);
  }
  const submitCaptureAI = useEffectEvent((conversationId: string, prompt: string) => {
    const source = currentStateRef.current.conversations[conversationId];
    const request = source && createCaptureAIRequest(source, prompt);
    if (request) handleDocumentSubmit(conversationId, request);
  });
  /**
   * Questions sent to AI are written to this device as they are sent, and forgotten once their answer has been
   * saved. One whose page closed first (a phone out of memory, a crash) is shown at the next start to ask again.
   */
  const [askTabId] = useState(createTabId);
  const [sentAsks, setSentAsks] = useState<PendingAsk[]>([]);
  const [unansweredAsks, setUnansweredAsks] = useState<PendingAsk[]>([]);
  function rememberAsk(ask: Omit<PendingAsk, "id" | "tab" | "sentAt">) {
    const entry: PendingAsk = { ...ask, id: createId("ask"), tab: askTabId, sentAt: Date.now() };
    recordPendingAsk(storageUserId, entry);
    setSentAsks((current) => [...current, entry]);
  }
  useEffect(() => {
    const done = sentAsks.filter((ask) => !pendingConversationIds[ask.targetId] && !chatExecutions.has(ask.targetId));
    if (!done.length) return;
    // The answer (or its error) is on screen; it is forgotten here once the workspace has had time to save it.
    const timer = window.setTimeout(() => {
      settlePendingAsks(storageUserId, done.map((ask) => ask.id));
      setSentAsks((current) => current.filter((ask) => !done.includes(ask)));
    }, ASK_SAVED_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [sentAsks, pendingConversationIds, storageUserId]);
  useEffect(() => {
    if (!vault.ready) return;
    let cancelled = false;
    void pendingAsksFromClosedPages(storageUserId, askTabId).then((asks) => {
      if (cancelled || !asks.length) return;
      const state = currentStateRef.current;
      const answered = asks.filter((ask) => pendingAskOutcome(state, ask) === "answered");
      settlePendingAsks(storageUserId, answered.map((ask) => ask.id));
      setUnansweredAsks(asks.filter((ask) => !answered.includes(ask)));
    });
    return () => { cancelled = true; };
  }, [vault.ready, storageUserId, askTabId]);
  /** Words typed into Ask AI about a selected passage and not sent yet, kept per document so a reload doesn't lose them. */
  const selectionPromptKey = (conversationId: string) => `${storageUserId}:ask-selection:${conversationId}`;
  const documentPromptKey = (conversationId: string) => `${storageUserId}:ask-document:${conversationId}`;
  function typeSelectionPrompt(prompt: string) {
    if (selectionDraftRef.current) saveTextDraft(selectionPromptKey(selectionDraftRef.current.conversationId), prompt);
    setSelectionDraft((current) => current ? { ...current, prompt } : current);
  }
  function forgetUnansweredAsk(ask: PendingAsk) {
    settlePendingAsks(storageUserId, [ask.id]);
    setUnansweredAsks((current) => current.filter((item) => item.id !== ask.id));
  }
  /** Sends a question again where it was first asked. False when that place no longer exists. */
  function askAgain(ask: PendingAsk): boolean {
    let state = currentStateRef.current;
    if (!state.conversations[ask.documentId]) return false;
    const outcome = pendingAskOutcome(state, ask);
    if (outcome === "answered") { forgetUnansweredAsk(ask); return true; }
    if (!ask.request && outcome === "stuck") {
      // A chat that was saved with the question in it: only the answer is asked for again.
      const chat = withoutStuckAsk(state, ask).conversations[ask.targetId];
      const question = state.conversations[ask.targetId].messages.find((message) => message.id === ask.messageId);
      if (!question || chatExecutions.has(ask.targetId)) return false;
      const conversation = { ...chat, messages: [...chat.messages, question] };
      const next = { ...state, conversations: { ...state.conversations, [conversation.id]: conversation } };
      currentStateRef.current = next;
      setState((current) => current.conversations[conversation.id] ? { ...current, conversations: { ...current.conversations, [conversation.id]: conversation } } : current);
      rememberAsk({ documentId: ask.documentId, documentTitle: ask.documentTitle, targetId: ask.targetId, messageId: ask.messageId, prompt: ask.prompt, quote: ask.quote, branch: ask.branch });
      startAssistantStream(conversation, conversation.messages);
      handleSelectConversation(conversation.id);
      forgetUnansweredAsk(ask);
      return true;
    }
    if (outcome === "stuck") {
      // The unanswered question comes back out of its document first, so asking again doesn't leave two of it.
      if (isEmptyAskDocument(state, ask)) handleDeleteThread(ask.targetId, { quiet: true });
      else {
        state = withoutStuckAsk(state, ask);
        currentStateRef.current = state;
        setState((current) => withoutStuckAsk(current, ask));
      }
    }
    let sent = false;
    if (ask.request) {
      sent = handleDocumentSubmit(ask.documentId, { ...ask.request, prompt: ask.prompt });
      const last = getEditableDocument(state.conversations[ask.documentId]).blocks.at(-1);
      // The line it was asked on has changed: the answer goes at the end of the document instead.
      if (!sent && last && ask.request.destination === "inline" && !ask.request.replaceSelection) {
        sent = handleDocumentSubmit(ask.documentId, { blockId: last.id, from: last.content.length, to: last.content.length, prompt: ask.prompt, destination: "inline", agent: ask.request.agent });
      }
      if (sent) setDocumentErrors((current) => ({ ...current, [ask.documentId]: "" }));
    } else if (ask.branch) sent = handleCreateBranch(ask.prompt, ask.branch);
    else if (!chatExecutions.has(ask.targetId) && state.conversations[ask.targetId]) { handleSubmit(ask.targetId, ask.prompt, { preserveDraft: true }); sent = true; }
    if (!sent) return false;
    if (ask.request?.destination === "inline" || ask.request?.destination === "margin") handleSelectConversation(ask.documentId);
    forgetUnansweredAsk(ask);
    return true;
  }
  /** Send when…: questions held until a condition is met, then asked once. Kept on this device. */
  const [heldMessages, setHeldMessages] = useState<HeldMessage[]>(() => readHeldMessages(storageUserId));
  const updateHeldMessages = (next: HeldMessage[]) => { setHeldMessages(next); saveHeldMessages(storageUserId, next); };
  const releaseHeldMessages = useEffectEvent(() => {
    if (!heldMessages.length || !vault.ready) return;
    const conversations = currentStateRef.current.conversations;
    const { send, orphaned, keep } = dueHeldMessages(heldMessages, {
      now: Date.now(),
      hasDocument: (id) => Boolean(conversations[id]),
      isBusy: (id) => Boolean(pendingConversationIds[id]) || chatExecutions.has(id),
      synced: cloudSyncEnabled ? cloudBackupMatchesLocal : null,
    });
    if (!send.length && !orphaned.length) return;
    // Forgotten before it is asked: a message that is sent can never be sent a second time.
    updateHeldMessages(keep);
    for (const message of send) submitCaptureAI(message.conversationId, message.prompt);
  });
  useEffect(() => {
    if (!heldMessages.length) return;
    releaseHeldMessages();
    const timer = window.setInterval(releaseHeldMessages, 15_000);
    return () => window.clearInterval(timer);
  }, [heldMessages, pendingConversationIds, cloudBackupMatchesLocal, vault.ready]);
  useEffect(() => {
    if (!captureAIRequest || !state.conversations[captureAIRequest.conversationId]) return;
    setCaptureAIRequest(null);
    submitCaptureAI(captureAIRequest.conversationId, captureAIRequest.prompt);
  }, [captureAIRequest, state.conversations]);
  useBrowserWorkspaceCapture(vault.ready, browserCaptureRequest, (request) => {
    setSelectionDraft(null);
    setMainViewMode("chat");
    setState((current) => {
      const next = openCaptureAsNote(current, request.capture);
      currentStateRef.current = next;
      return next;
    });
    if (request.prompt?.trim()) {
      setCaptureAIRequest({ conversationId: `web-capture-${request.capture.id}`, prompt: request.prompt.trim() });
    }
    if (isMobileViewport) setLeftSidebarOpen(false);
  }, onBrowserCaptureHandled);
  useBrowserThreadImports(vault.ready, browserThreadRequests, (request) => {
    if (request.focus) { setSelectionDraft(null); setMainViewMode("chat"); if (isMobileViewport) setLeftSidebarOpen(false); }
    setState((current) => {
      const next = openThreadAsChat(current, request.thread, request.focus);
      currentStateRef.current = next;
      return next;
    });
  }, onBrowserThreadHandled);
  const [profileSaveError, setProfileSaveError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [logoutProblem, setLogoutProblem] = useState<string | null>(null);
  const [profileSaving, setProfileSaving] = useState(false);
  useAppUpdateGuard("workspace", {
    busy: () => Object.values(pendingConversationIds).some(Boolean) || !!topicExpansion.pendingId || Object.values(documentUploadByConversationId).some((item) => item.uploading) || profileSaving,
    check: () => {
      if (Object.values(pendingConversationIds).some(Boolean) || topicExpansion.pendingId) return "A response is still running in a tab. Let it finish or stop it, then try again.";
      if (Object.values(documentUploadByConversationId).some((item) => item.uploading)) return "An attachment is still uploading in a tab. Wait for it to finish, then try again.";
      if (profileSaving || historyImportOpen || captureInboxOpen) return "Finish the open import, capture, or settings operation in each tab, then try again.";
      if (Object.values(drafts).some((draft) => draft.trim()) || selectionDraft?.prompt.trim()) return "An unsent draft is open in a tab. Send or clear it before restarting.";
      return null;
    },
  });
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  // Cmd+K searches the whole vault; Cmd+O is the title-only switcher that can also make a document.
  const [searchVariant, setSearchVariant] = useState<"search" | "switcher">("search");
  /** The older filters-and-connections view, reached from the search box. */
  const [searchExploreOpen, setSearchExploreOpen] = useState(false);
  /** Search results kept open beside the documents. */
  const [searchPanel, setSearchPanel] = useState<{ query: string; scope: VaultSearchScope } | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchSourceRequest, setSearchSourceRequest] = useState<{ source: SearchEvidenceRef; sequence: number } | null>(null);
  const [activeOutlineItemId, setActiveOutlineItemId] = useState<string | null>(
    null,
  );
  const [toolbarSize, setToolbarSize] = useState(FALLBACK_TOOLTIP_SIZE);
  const [connections, setConnections] = useState<ConnectionLine[]>([]);
  const [connectorOcclusionRects, setConnectorOcclusionRects] = useState<
    ConnectorOcclusionRect[]
  >([]);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [canvasWidth, setCanvasWidth] = useState(0);
  // Keep this session's explicit sizes separate from streamed/synchronized
  // conversation snapshots. Persist them too, but don't discard them on release.
  const [resizedPanelWidths, setResizedPanelWidths] = useState<Record<string, number>>({});
  const toolbarRef = useRef<HTMLFormElement>(null);
  const documentPanelRefs = useRef<Record<string, HTMLElement | null>>({});
  const graphPanelRefs = useRef<Record<string, HTMLElement | null>>({});
  const panelRefs = useRef(documentPanelRefs.current);
  // A map reader and the document workspace may retain the same document.
  // Navigation must always target the panel in the currently visible mode.
  panelRefs.current = mainViewMode === "graph" ? graphPanelRefs.current : documentPanelRefs.current;
  const anchorRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const branchOriginRefs = useRef<Record<string, HTMLElement | null>>({});
  const composerSurfaceRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const panelScrollPositionsRef = useRef<Record<string, number>>({});
  const suppressNextChatAutoCenterRef = useRef(false);
  const [documentFocusSequence, setDocumentFocusSequence] = useState(0);
  const typingProgressByMessageIdRef = useRef<Record<string, number>>({});
  const currentStateRef = useRef(state);
  currentStateRef.current = state;
  const documentTitleTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const documentTitleRequests = useRef(new Set<string>());
  // Prompt excerpts the app used as a stand-in title; a generated title may replace these.
  const provisionalDocumentTitles = useRef(new Map<string, string>());
  useEffect(() => () => { for (const timer of documentTitleTimers.current.values()) clearTimeout(timer); }, []);
  // AI names suggested in rename fields, by document and the text they came from, so reopening doesn't ask again.
  const suggestedDocumentTitles = useRef(new Map<string, { content: string; title: Promise<string> }>());
  const suggestDocumentTitleRef = useRef<SuggestDocumentTitle>(() => null);
  // Stable, so an open rename field isn't refilled when the workspace re-renders.
  const suggestDocumentTitle = useRef<SuggestDocumentTitle>((conversationId) => suggestDocumentTitleRef.current(conversationId)).current;
  const pendingMovedBlockFocus = useRef<{ conversationId: string; blockId: string } | null>(null);
  useLayoutEffect(() => {
    const request = pendingMovedBlockFocus.current;
    if (!request) return;
    pendingMovedBlockFocus.current = null;
    let attempts = 0;
    const focusMovedBlock = () => {
      const panel = panelRefs.current[request.conversationId];
      const block = [...(panel?.querySelectorAll<HTMLElement>("[data-document-block-id]") ?? [])]
        .find((element) => element.dataset.documentBlockId === request.blockId);
      const grip = block?.querySelector<HTMLElement>(".rich-document-grip");
      // A block's controls mount a frame after the editor shows the block.
      if (!grip && attempts++ < 10) { requestAnimationFrame(focusMovedBlock); return; }
      grip?.focus({ preventScroll: true });
      block?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
    };
    focusMovedBlock();
  }, [state]);
  /** The step or stage kept in a roadmap's page that was opened last, while its page is the one being read. */
  const openedPageStepRef = useRef<string | null>(null);
  /** A heading to bring into view once its page is on screen: a roadmap step or stage opened from the map. */
  const pendingBlockReveal = useRef<{ conversationId: string; blockId: string } | null>(null);
  function revealDocumentBlock(conversationId: string, blockId: string) {
    pendingBlockReveal.current = { conversationId, blockId };
    let attempts = 0;
    const reveal = () => {
      const request = pendingBlockReveal.current;
      if (!request || request.conversationId !== conversationId || request.blockId !== blockId) return;
      const element = [panelRefs.current[conversationId], graphPanelRefs.current[conversationId]]
        .flatMap((panel) => [...(panel?.querySelectorAll<HTMLElement>("[data-document-block-id]") ?? [])])
        .find((item) => item.dataset.documentBlockId === blockId && item.getClientRects().length > 0);
      // The page may still be opening: its lines mount a few frames after it is picked.
      if (!element) { if (attempts++ < 60) window.setTimeout(reveal, 50); else pendingBlockReveal.current = null; return; }
      pendingBlockReveal.current = null;
      element.scrollIntoView({ behavior: "smooth", block: "start", inline: "nearest" });
      element.classList.add("is-roadmap-step-shown");
      window.setTimeout(() => element.classList.remove("is-roadmap-step-shown"), 1600);
    };
    window.setTimeout(reveal, 0);
  }
  const selectionSyncFrameRef = useRef(0);
  const panelResizeStateRef = useRef<{
    conversationId: string;
    originWidth: number;
    /** The width the pointer asks for, before it is held between the smallest and largest pane. */
    requestedWidth?: number;
    previousWidthOverride: number | undefined;
    latestWidth: number;
    startClientX: number;
    direction: 1 | -1;
    /** Pixels of width per pixel the pointer moves: 2 while the frame sits centered, so the grabbed edge stays under the pointer. */
    scale: number;
    startScrollLeft: number;
    maxWidth: number;
    pointerId: number;
    handle: HTMLDivElement;
    /** The window width when the drag began: only a change of width (not a toolbar sliding away) cancels it. */
    windowWidth: number;
    previousCursor: string;
    previousUserSelect: string;
  } | null>(null);
  const pendingPanelResizeScroll = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (pendingPanelResizeScroll.current === null) return;
    if (canvasRef.current) canvasRef.current.scrollLeft = pendingPanelResizeScroll.current;
    pendingPanelResizeScroll.current = null;
  }, [resizedPanelWidths, state.conversations]);
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const cloudSyncEnabled = canSyncWorkspaceToCloud(user);
  const showPullSyncHint = usePullSyncHint();
  const cloudBackupSizeBytes = useMemo(
    () => profileModalOpen ? new TextEncoder().encode(JSON.stringify(state)).byteLength : 0,
    [state, profileModalOpen],
  );

  const activeConversation =
    state.conversations[state.activeConversationId] ??
    state.conversations[state.rootId];
  useEffect(() => {
    if (!pendingWikiLinkOpen || !state.conversations[pendingWikiLinkOpen.id]) return;
    setPendingWikiLinkOpen(null);
    // A roadmap made just now (from a PDF's contents) opens in Learn, as a roadmap tile does.
    if (pendingWikiLinkOpen.roadmap) { handleOpenRoadmapFromTiles(pendingWikiLinkOpen.id); return; }
    openLinkedDocumentBeside(state.conversations[pendingWikiLinkOpen.sourceId] ? pendingWikiLinkOpen.sourceId : activeConversation.id, pendingWikiLinkOpen.id);
  }, [pendingWikiLinkOpen, state.conversations]);
  useEffect(() => {
    const ready = pendingRelatedLinks.filter((link) => state.conversations[link.id] && state.conversations[link.sourceId]);
    if (!ready.length) return;
    setPendingRelatedLinks((current) => current.filter((link) => !ready.includes(link)));
    const now = new Date().toISOString();
    setState((current) => ready.reduce((next, link) => setPersonalMapConnection(next, link.sourceId, link.id, true, now), current));
    setMapEditMessage("Connection added to your map.");
  }, [pendingRelatedLinks, state.conversations]);
  // Until a vault folder is open (the first-run folder screen), the window is just the app's.
  useDesktopWindowTitle(vault.vaultFolderPrompt ? null : activeConversation.title || "Untitled document", vault.localDirectoryStatus.directoryName);
  const activeMarginNotesVisible = !closedMarginNotes[activeConversation.id]
    && activeConversation.childIds.some((id) => isCompactDocument(state.conversations[id]));
  const documentAnchorLinks = useMemo(() => {
    const cache = new Map<string, MessageAnchorLink[]>();
    return (conversationId: string) => {
      if (!cache.has(conversationId)) cache.set(conversationId, Object.values(getAnchorsByMessageId(state.conversations, conversationId)).flat());
      return cache.get(conversationId)!;
    };
  }, [state.conversations]);
  // Focusing a linked document shown as a guest keeps the family it's shown with on screen.
  const scrollingFamilyRootId = state.conversations[scrollingDocumentId] ? getFamilyRootId(state.conversations, scrollingDocumentId) : null;
  const isHostedLinkGuest = (id: string) => Boolean(scrollingFamilyRootId) && linkGuests.some((guest) => guest.id === id
    && state.conversations[guest.sourceId] && getFamilyRootId(state.conversations, guest.sourceId) === scrollingFamilyRootId
    && state.conversations[id] && getFamilyRootId(state.conversations, id) !== scrollingFamilyRootId);
  const activeIsLinkGuest = isHostedLinkGuest(activeConversation.id);
  const {
    children: focusedBranches,
    path,
    siblings: siblingBranches,
  } = getBranchNavigation(state.conversations, activeConversation.id);
  const activeRootConversation = (activeIsLinkGuest ? state.conversations[scrollingFamilyRootId!] : undefined) ?? path[0] ?? activeConversation;
  const documentDock = normalizeDocumentDock(state.documentDock, state.conversations);
  const pinnedDocumentIds = listPinnedDocumentIds(documentDock?.tree ?? null);
  const workspaceFocusId = (pinnedDocumentIds.includes(activeConversation.id) || activeIsLinkGuest) && state.conversations[scrollingDocumentId]
    ? scrollingDocumentId : activeConversation.id;
  const documentWorkspace = getDocumentWorkspace(state.conversations, workspaceFocusId);
  const documentChildrenByParent = useMemo(() => getDocumentChildrenByParent(state.conversations), [state.conversations]);
  const minimizedSideDocumentsByParent = useMemo(() => {
    const children = new Map<string, Conversation[]>();
    for (const root of Object.values(state.conversations)) {
      const layout = root.documentLayout;
      if (root.parentId !== null || !layout) continue;
      const minimized = new Set(layout.minimizedIds);
      for (const id of new Set([...layout.order, ...layout.minimizedIds])) {
        const child = state.conversations[id];
        if (!minimized.has(id) || !child?.parentId) continue;
        const siblings = children.get(child.parentId) ?? [];
        siblings.push(child);
        children.set(child.parentId, siblings);
      }
    }
    return children;
  }, [state.conversations]);
  const familyDocumentIds = new Set(documentWorkspace.documents.map((document) => document.id));
  const familyPinnedDocumentIds: string[] = [];
  function collectFamilyPins(node: DocumentDockNode | null) {
    if (!node) return;
    if (node.type === "pane") { if (node.scope === "family") familyPinnedDocumentIds.push(node.documentId); }
    else { collectFamilyPins(node.first); collectFamilyPins(node.second); }
  }
  collectFamilyPins(documentDock?.tree ?? null);
  const visiblePinnedDocumentIds = pinnedDocumentIds.filter((id) => !familyPinnedDocumentIds.includes(id) || familyDocumentIds.has(id));
  const familyScrollingDocuments = documentWorkspace.visibleDocuments.filter((document) => !pinnedDocumentIds.includes(document.id)
    && (!isCompactDocument(document) || !document.parentId));
  const familyLinkGuests = linkGuests.filter((guest) => familyScrollingDocuments.some((document) => document.id === guest.sourceId)
    && state.conversations[guest.id] && !familyDocumentIds.has(guest.id) && !pinnedDocumentIds.includes(guest.id));
  // Each linked guest sits right after the document whose link opened it, newest first, like a side document.
  const scrollingDocuments = familyScrollingDocuments.flatMap((document) => [document,
    ...familyLinkGuests.filter((guest) => guest.sourceId === document.id).map((guest) => state.conversations[guest.id]).reverse()])
    .filter((document, index, list) => list.findIndex((item) => item.id === document.id) === index);
  // When each document was last opened on any device; the path follows the latest child below the focused one.
  const documentOpenedAt = useMemo(() => loadDocumentHistory(storageUserId), [storageUserId, activeConversation.id]);
  const tabDocuments = [
    ...visiblePinnedDocumentIds.filter((id) => !familyDocumentIds.has(id)).map((id) => state.conversations[id]),
    ...documentWorkspace.openDocuments,
    ...familyLinkGuests.map((guest) => state.conversations[guest.id]),
  ];
  // Tabs hold main and side documents only; margin notes and branches stay in the breadcrumbs and navigator.
  const peerTabDocuments = tabDocuments.filter((document) => getPresentedParentId(state.conversations, document.id) === null);
  let activePeerTabId = activeConversation.id;
  for (const seen = new Set<string>(); !seen.has(activePeerTabId);) {
    seen.add(activePeerTabId);
    const parentId = getPresentedParentId(state.conversations, activePeerTabId);
    if (!parentId) break;
    activePeerTabId = parentId;
  }
  // Spaces: documents join only when you add them. Anything else you open in a space is visiting,
  // shown dashed after its own tabs, and closes when you leave.
  const activeSpace = getActiveSession(state);
  const activeRootId = activeRootConversation.id;
  const spaceRootIds = useMemo(() => getSpaceRootIds(activeSpace, state.conversations), [activeSpace, state.conversations]);
  const [spaceVisitors, setSpaceVisitors] = useState<{ spaceId: string | null; ids: string[] }>({ spaceId: null, ids: [] });
  const visitorRootIds = activeSpace && spaceVisitors.spaceId === activeSpace.id
    ? spaceVisitors.ids.filter((id) => state.conversations[id] && !spaceRootIds.includes(id)) : [];
  // The next document you focus joins the space, as "New document" in an empty space does.
  const joinNextFocusRef = useRef(false);
  const lastFocusedRootRef = useRef(activeRootId);
  useEffect(() => {
    if (lastFocusedRootRef.current === activeRootId) return;
    lastFocusedRootRef.current = activeRootId;
    if (!activeSpace) { joinNextFocusRef.current = false; return; }
    if (joinNextFocusRef.current) {
      joinNextFocusRef.current = false;
      setState((current) => current.sessions?.activeId ? addDocumentsToSession(current, current.sessions.activeId, [activeRootId]) : current);
      return;
    }
    if (spaceRootIds.includes(activeRootId)) return;
    setSpaceVisitors((current) => ({ spaceId: activeSpace.id,
      ids: [...(current.spaceId === activeSpace.id ? current.ids.filter((id) => id !== activeRootId) : []), activeRootId] }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRootId]);
  // An empty space, or one whose documents you've closed, asks what goes in it instead of showing what was on screen.
  const showSpaceStart = Boolean(activeSpace && !spaceRootIds.includes(activeRootId) && !visitorRootIds.includes(activeRootId));
  const spaceTabDocuments = (() => {
    if (!activeSpace) return peerTabDocuments;
    const list: Conversation[] = [];
    const seen = new Set<string>();
    const add = (document: Conversation | undefined) => { if (document && !seen.has(document.id)) { seen.add(document.id); list.push(document); } };
    for (const rootId of [...spaceRootIds, ...visitorRootIds]) {
      if (rootId === activeRootId && !showSpaceStart) {
        // The family you're in shows its open side documents beside its main document, as it always has.
        if (!peerTabDocuments.some((document) => document.id === rootId)) add(state.conversations[rootId]);
        for (const document of peerTabDocuments) if (familyDocumentIds.has(document.id)) add(document);
      } else add(state.conversations[rootId]);
    }
    // Pinned panes from other families stay as tabs while they're on screen.
    for (const document of peerTabDocuments) if (!showSpaceStart || !familyDocumentIds.has(document.id)) add(document);
    return list;
  })();
  const visitingTabIds = activeSpace
    ? spaceTabDocuments.filter((document) => !spaceRootIds.includes(getFamilyRootId(state.conversations, document.id))).map((document) => document.id) : [];
  useEffect(() => {
    if (!pinnedDocumentIds.includes(activeConversation.id) && !activeIsLinkGuest) setScrollingDocumentId(activeConversation.id);
  }, [activeConversation.id, pinnedDocumentIds.join("|"), activeIsLinkGuest]);
  useLayoutEffect(() => {
    for (const [id, scrollTop] of Object.entries(panelScrollPositionsRef.current)) {
      const body = panelRefs.current[id]?.querySelector<HTMLElement>(".document-body");
      if (!body) continue;
      body.scrollTop = scrollTop;
      delete panelScrollPositionsRef.current[id];
    }
  });
  const currentChatOutline = useMemo(() => buildEditableDocumentOutline(activeConversation), [activeConversation]);
  const currentChatOutlineKey = currentChatOutline
    .map((item) => item.id)
    .join("|");
  const isTileView = mainViewMode === "tiles";
  const createSlot = useMobileDockSlot("create");
  const voiceTypingShown = useDictationButton();
  usePhoneHeaderTuck(activeConversation.id);
  const isGraphView = mainViewMode === "graph";
  const visibleDocumentIds = new Set([...visiblePinnedDocumentIds, ...scrollingDocuments.map((document) => document.id)]);
  // A margin note read beside its page (tapping its passage selects it) leaves the phone header on that page:
  // its title, mode and ⋯ menu stay the page's, as when the note was opened from the margin.
  const marginNoteHost = isCompactDocument(activeConversation) && activeConversation.parentId && !visibleDocumentIds.has(activeConversation.id)
    && visibleDocumentIds.has(activeConversation.parentId) ? state.conversations[activeConversation.parentId] ?? null : null;
  const headerConversation = marginNoteHost ?? activeConversation;
  // A new document you leave without writing in is removed as soon as you open another (side documents and
  // notes a few minutes later), unless it is still on screen, e.g. opened beside, or you come back to it.
  const cleanupStartedAtRef = useRef(Date.now());
  const leftEmptyDocumentsRef = useRef<LeftEmptyDocuments | null>(null);
  const previousActiveDocumentIdRef = useRef(activeConversation.id);
  const visibleDocumentIdsRef = useRef(visibleDocumentIds);
  visibleDocumentIdsRef.current = visibleDocumentIds;
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const deleteEmptyDocumentRef = useRef<(id: string) => void>(() => undefined);
  deleteEmptyDocumentRef.current = (id) => handleDeleteThread(id, { quiet: true });
  const sweepEmptyDocumentsRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    const previousId = previousActiveDocumentIdRef.current;
    previousActiveDocumentIdRef.current = activeConversation.id;
    if (!vault.ready) return;
    const left = leftEmptyDocumentsRef.current ??= readLeftEmptyDocuments();
    const next = noteDocumentFocusChange(left, currentStateRef.current, previousId, activeConversation.id, {
      createdSince: cleanupStartedAtRef.current - 1_000, now: Date.now(), draft: draftsRef.current[previousId],
    });
    if (next === left) return;
    leftEmptyDocumentsRef.current = next;
    writeLeftEmptyDocuments(next);
    sweepEmptyDocumentsRef.current();
  }, [activeConversation.id]);
  useEffect(() => {
    if (!vault.ready) return;
    const sweep = () => {
      const left = leftEmptyDocumentsRef.current ??= readLeftEmptyDocuments();
      if (!Object.keys(left).length) return;
      const { remove, left: next } = collectExpiredEmptyDocuments(left, currentStateRef.current, {
        now: Date.now(), visibleIds: visibleDocumentIdsRef.current, drafts: draftsRef.current,
      });
      leftEmptyDocumentsRef.current = next;
      writeLeftEmptyDocuments(next);
      for (const id of remove) deleteEmptyDocumentRef.current(id);
    };
    sweepEmptyDocumentsRef.current = sweep;
    sweep();
    const timer = window.setInterval(sweep, EMPTY_DOCUMENT_CLEANUP_CHECK_MS);
    return () => { window.clearInterval(timer); sweepEmptyDocumentsRef.current = () => undefined; };
  }, [vault.ready]);
  const maximizedDocument = !isTileView && !isGraphView && maximizedDocumentId && visibleDocumentIds.has(maximizedDocumentId)
    ? state.conversations[maximizedDocumentId] : undefined;
  const maximizedIsPinned = Boolean(maximizedDocument && pinnedDocumentIds.includes(maximizedDocument.id));
  useEffect(() => {
    if (!maximizedDocumentId) return;
    // Leaving Document view or closing the document ends maximize; opening another
    // full document (a child tab, search) moves maximize to it.
    if (isTileView || isGraphView || !state.conversations[maximizedDocumentId]) { setMaximizedDocumentId(null); return; }
    if (activeConversation.id !== maximizedDocumentId && !isCompactDocument(activeConversation) && visibleDocumentIds.has(activeConversation.id)) {
      setMaximizedDocumentId(activeConversation.id);
    } else if (!visibleDocumentIds.has(maximizedDocumentId)) setMaximizedDocumentId(null);
  });
  // Maximize starts with the side panels tucked away (⌘⇧B and the rail still open them)
  // and reopens the ones that were open before.
  const panelsBeforeMaximize = useRef<{ sidebar: boolean; rail: boolean } | null>(null);
  useEffect(() => {
    if (maximizedDocumentId && !panelsBeforeMaximize.current) {
      panelsBeforeMaximize.current = { sidebar: leftSidebarOpen, rail: state.railOpen };
      setLeftSidebarOpen(false);
      setState((current) => current.railOpen ? { ...current, railOpen: false } : current);
    } else if (!maximizedDocumentId && panelsBeforeMaximize.current) {
      const before = panelsBeforeMaximize.current;
      panelsBeforeMaximize.current = null;
      if (before.sidebar) setLeftSidebarOpen(true);
      if (before.rail) setState((current) => current.railOpen ? current : { ...current, railOpen: true });
    }
  }, [maximizedDocumentId]);
  /** Where a note opened beside its page would go if the drag ended here: the whole page, back to the margin, or nowhere. */
  function getNoteSnap(conversationId: string, requestedWidth: number, pointerX: number, leftEdge: boolean) {
    if (!notesBesideSet.has(conversationId)) return null;
    const box = canvasRef.current?.getBoundingClientRect();
    return getNoteSnapFor({ requestedWidth, pointerX, leftEdge, roomLeft: box?.left ?? 0, roomWidth: box?.width || window.innerWidth });
  }
  const showNoteSnapHint = useEffectEvent((conversationId: string, requestedWidth: number, pointerX: number, leftEdge: boolean) => {
    const snap = getNoteSnap(conversationId, requestedWidth, pointerX, leftEdge);
    setNoteSnapHint((current) => current?.id === conversationId && current.snap === snap ? current : snap ? { id: conversationId, snap } : null);
  });
  const snapResizedNote = useEffectEvent((conversationId: string, requestedWidth: number, pointerX: number, leftEdge: boolean) => {
    const snap = getNoteSnap(conversationId, requestedWidth, pointerX, leftEdge);
    if (snap === "page") {
      setMaximizedDocumentId(conversationId);
      if (state.activeConversationId !== conversationId) handleFocusVisibleDocument(conversationId);
    } else if (snap === "margin") handlePutNoteBack(conversationId);
    return snap !== null;
  });
  /** Leaves a note's full page for the page it belongs to, with the note beside it again. */
  function handleLeaveNotePage(conversationId: string) {
    setMaximizedDocumentId(null);
    const parentId = state.conversations[conversationId]?.parentId;
    if (parentId) handleFocusVisibleDocument(parentId);
  }
  const toggleMaximizedDocument = useEffectEvent((id: string) => {
    setMaximizedDocumentId((current) => current === id ? null : id);
    if (state.activeConversationId !== id) handleFocusVisibleDocument(id);
  });
  useEffect(() => {
    if (!maximizedDocument) return;
    function restoreWithEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      // Escape belongs to whatever popup, dialog or selection composer is open first.
      if (document.querySelector('[role="menu"], [role="dialog"], [aria-modal="true"], .selection-tooltip, .selection-mobile-composer')) return;
      setMaximizedDocumentId(null);
    }
    window.addEventListener("keydown", restoreWithEscape);
    return () => window.removeEventListener("keydown", restoreWithEscape);
  }, [maximizedDocument?.id]);
  // A document opened by zooming through its map card. Pinching out (or Back
  // to map) returns to the map, which kept its place.
  const [mapReturnId, setMapReturnId] = useState<string | null>(null);
  useEffect(() => { if (mainViewMode !== "chat") setMapReturnId(null); }, [mainViewMode]);
  const returnToMap = useEffectEvent(() => handleSetMainViewMode("graph"));
  useEffect(() => {
    if (!mapReturnId || mainViewMode !== "chat") return;
    let pinch: { travel: number; at: number } | null = null;
    // The pinch that opened the document may still be going; it must not zoom the page.
    let quietUntil = performance.now() + ZOOM_THROUGH_IDLE_MS;
    function handleWheel(event: WheelEvent) {
      if (!event.ctrlKey && !event.metaKey) return;
      // Pinching on a board zooms the board, not back out to the map.
      if (event.target instanceof Element && event.target.closest(".excalidraw")) return;
      const now = performance.now();
      const deltaY = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      if (deltaY <= 0) {
        pinch = null;
        if (now < quietUntil) { event.preventDefault(); quietUntil = now + 300; }
        return;
      }
      event.preventDefault();
      pinch = pinchOutStep(pinch, getGraphPinchZoomFactor(deltaY), now);
      if (!pinch) returnToMap();
    }
    window.addEventListener("wheel", handleWheel, { passive: false });
    return () => window.removeEventListener("wheel", handleWheel);
  }, [mapReturnId, mainViewMode]);
  const chatPanelLayout = getChatPanelLayout({
    availableWidth: canvasWidth,
    preferredWidth: chatPanelWidth,
    hasParent: scrollingDocuments.length > 1,
    hasSideItems: scrollingDocuments.length > 1,
    mobile: isMobileViewport,
  });
  const panelMaximumWidth = Math.max(CHAT_PANEL_MIN_WIDTH_PX, Math.min(CHAT_PANEL_MAX_WIDTH_PX, canvasWidth - 48));
  function getRenderedPanelWidth(conversationId: string) {
    if (isMobileViewport) return chatPanelLayout.width;
    // A board is a canvas, not a column of text: alone on screen it takes the room there is, whatever width the page had.
    if (scrollingDocuments.length === 1 && isBoardDocument(state.conversations[conversationId])) return Math.max(panelMaximumWidth, canvasWidth - 48);
    const chosen = resizedPanelWidths[conversationId] ?? getDocumentWidth(state.conversations, conversationId);
    const maximum = getPanelMaximumWidth(conversationId);
    if (chosen !== undefined) return Math.min(chosen, maximum);
    // A document and its side document share the canvas frame by frame: margin notes and
    // minimized side documents beside either one come out of both text columns, so the
    // source isn't pushed off screen when a side document opens.
    if (chatPanelLayout.fitsPair && scrollingDocuments.length === 2 && scrollingDocuments.some((document) => document.id === conversationId)) {
      const lanes = scrollingDocuments.reduce((total, document) => total + getPanelLaneWidth(document), 0);
      const shared = (canvasWidth - 80 - lanes) / 2;
      return Math.min(maximum, Math.max(PAIRED_PANEL_MIN_WIDTH_PX, Math.min(chatPanelLayout.width, shared)));
    }
    return Math.min(chatPanelLayout.width, maximum);
  }
  /**
   * The widest a document's text can be with its margin notes still beside it on the canvas. Without this the
   * notes push the frame past its pane, and the whole page, header included, scrolls sideways.
   */
  function getPanelMaximumWidth(conversationId: string) {
    const conversation = state.conversations[conversationId];
    const lane = conversation ? getPanelLaneWidth(conversation) : 0;
    if (!lane) return panelMaximumWidth;
    return Math.max(PANEL_TEXT_MIN_BESIDE_NOTES_PX, Math.min(CHAT_PANEL_MAX_WIDTH_PX, canvasWidth - 48 - lane));
  }
  /** Width a document's frame adds beside its text: its margin notes and minimized side documents. */
  function getPanelLaneWidth(conversation: Conversation) {
    const nodes = getMinimizedChildNodes(conversation);
    return getDocumentMarginSpace(conversation) + (nodes ? getMinimizedChildNodesWidth(nodes.nodes, nodes.compact) : 0);
  }
  function getPanelResizeInfo(conversation: Conversation) {
    return {
      width: getRenderedPanelWidth(conversation.id),
      maxWidth: getPanelMaximumWidth(conversation.id),
    };
  }
  const summaryMinute = Math.floor(Date.now() / 60_000);
  const jev = useJevAssistance({
    userId: user.id, enabled: jevEnabled, ready: vault.ready,
    conversations: state.conversations, currentId: activeConversation.id,
    groups: state.groups,
    pending: Object.values(pendingConversationIds).some(Boolean),
  });
  const vaultIndex = useVaultPassageIndex({ userId: user.id, active: vault.ready && vault.storageMode === "server", uploads: vault.uploads });
  const jevCategoryKey = JSON.stringify(jev.categories);
  const jevGroupSuggestionKey = JSON.stringify(jev.groupSuggestions);
  useEffect(() => {
    if (jev.status !== "ready") return;
    setState((current) => applyJevGroupSuggestions(current, jev.categories, jev.groupSuggestions));
  }, [jev.status, jevCategoryKey, jevGroupSuggestionKey]);
  const [newDeviceNotice, setNewDeviceNotice] = useState(false);
  const [onboarding, setOnboardingRecord] = useState<OnboardingRecord>(() => loadOnboarding(storageUserId));
  const updateOnboarding = useCallback((change: Partial<OnboardingRecord>) => setOnboardingRecord((current) => {
    const next = { ...current, ...change };
    saveOnboarding(storageUserId, next);
    return next;
  }), [storageUserId]);
  // A brand-new, empty workspace becomes "Start here" and the tour begins, once per device.
  // Waiting for the cloud list keeps a new device from treating a full vault as empty.
  const vaultSettled = vault.ready && !vault.fetchStatus && !(vault.cloudDocuments?.length);
  // The desktop app asks for a vault folder first: a folder that already holds notes must not get the
  // sample documents written into it, so wait until one is open (or "Not now") before deciding.
  const vaultFolderSettled = !vault.vaultFolderPrompt && !vaultFolderGateBusy;
  useEffect(() => {
    if (!vaultSettled || !vaultFolderSettled || inExtension || onboarding.checked) return;
    if (isPristineWorkspace(state)) {
      setState((current) => seedStarterDocument(current));
      // A trial visitor starts working straight away; the trial bar's Tour button starts the tour.
      updateOnboarding({ checked: true, tour: guest ? "done" : "active", step: 0 });
      // An existing Free account on an empty browser has its documents on another device.
      if (!canSyncWorkspaceToCloud(user) && loggedInThisTab(user.id)) setNewDeviceNotice(true);
    } else updateOnboarding({ checked: true });
  }, [vaultSettled, vaultFolderSettled, inExtension, onboarding.checked]);
  // A trial visitor also gets the example vault, once, so the Map and search have something to show.
  // Today's news topics come too when they arrive in time; without them the examples alone are enough.
  useEffect(() => {
    if (!guest || !vaultSettled || onboarding.examples) return;
    updateOnboarding({ examples: true });
    setState((current) => addExampleVault(current));
    void loadTrialTopics().then((topics) => { if (topics) setState((current) => addTrialTopics(current, topics)); });
  }, [guest, vaultSettled, onboarding.examples]);
  function startTour() {
    if (isMobileViewport) setLeftSidebarOpen(false);
    handleSetMainViewMode("chat");
    updateOnboarding({ tour: "active", step: 0 });
  }
  const startTourFromRequest = useEffectEvent(startTour);
  useEffect(() => { if (tourRequest) startTourFromRequest(); }, [tourRequest]);
  const mapShown = isGraphView || (mainViewMode === "chat" && sheet.mode !== "page");
  /** The vault as the map draws it: each step kept in a roadmap's page, and its stage, stands in as a document there. */
  const mapConversations = useMemo(() => withPageStepDocuments(state.conversations), [state.conversations]);
  /** For each document, the roadmaps it is a step in: "Step 7 of Learn Kubernetes". */
  const roadmapSteps = useMemo(() => {
    const steps = new Map<string, { pathId: string; name: string; number: number; total: number }[]>();
    for (const conversation of Object.values(state.conversations)) {
      if (!isPathDocument(conversation)) continue;
      const path = buildMapPath(conversation, state.conversations);
      for (const step of path.steps) {
        const list = steps.get(step.docId) ?? [];
        list.push({ pathId: path.id, name: path.name, number: step.number, total: path.total });
        steps.set(step.docId, list);
      }
    }
    return steps;
  }, [state.conversations]);
  useEffect(() => { if (mapShown && !onboarding.mapSeen) updateOnboarding({ mapSeen: true }); }, [mapShown, onboarding.mapSeen]);
  const starterTasksDone = useMemo(() => completedStarterTasks(state, { map: onboarding.mapSeen, beside: notesBeside.length > 0 }),
    [state.conversations, state.sessions, onboarding.mapSeen, notesBeside.length]);
  const tourSteps = isMobileViewport ? PHONE_TOUR : DESKTOP_TOUR;
  const starterTasksKey = [...starterTasksDone].sort().join(",");
  useEffect(() => {
    if (starterTasksDone.size) setState((current) => tickStarterTasks(current, starterTasksDone));
  }, [starterTasksKey]);
  // A vault this small belongs to someone new, so the views say what they are for.
  const newVault = guest || Object.keys(state.conversations).length <= 8;
  const agentInboxItems = useMemo(() => collectAgentInbox(state.conversations, dismissedAgentItems), [state.conversations, dismissedAgentItems]);
  /** Documents the person made, not the Start here page or the trial's examples. The starter cards go once there is one. */
  const ownDocumentCount = useMemo(() => Object.values(state.conversations)
    .filter((item) => !item.parentId && item.id !== state.rootId && madeByPerson(item.id)).length, [state.conversations, state.rootId]);
  const threadSummaries = useMemo(
    () => applyJevCategories(buildThreadSummaries(state.conversations), jev.categories).map((thread) => ({
        ...thread,
        groupId: getConversationGroupId(state.groups, thread.id),
      })),
    [state.conversations, state.groups, summaryMinute, jevCategoryKey],
  );
  const documentSummaries = useMemo(
    () => buildDocumentSummaries(state.conversations).map((document) => ({
      ...document, groupId: getConversationGroupId(state.groups, document.id),
    })),
    [state.conversations, state.groups, summaryMinute],
  );
  const roadmapTiles = useMemo(() => mainViewMode === "tiles" ? listRoadmapTiles(state.conversations) : [], [state.conversations, mainViewMode]);
  const [documentSort, setDocumentSort] = useState<SidebarDocumentSort>(() => loadSidebarDocumentSort(storageUserId));
  // A sort chosen on another device arrives with the interface settings.
  useEffect(() => onSyncedSettingChange([SIDEBAR_DOCUMENT_SORT_SETTING], () => setDocumentSort(loadSidebarDocumentSort(storageUserId))), [storageUserId]);
  const [documentFilters, setDocumentFilters] = useState<SidebarDocumentFilters>(loadSidebarDocumentFilters);
  useEffect(() => onSyncedSettingChange([SIDEBAR_DOCUMENT_FILTERS_SETTING], () => setDocumentFilters(loadSidebarDocumentFilters())), []);
  const documentOrder = useSidebarDocumentOrder({
    userId: user.id, storageUserId, jevEnabled, cloudSync: canSyncWorkspaceToCloud(user), sort: documentSort, filters: documentFilters,
    threads: documentSummaries, conversations: state.conversations, activeId: state.activeConversationId, ready: vault.ready,
    shown: leftSidebarOpen,
  });
  const threadSummaryById = new Map(
    documentSummaries.map((thread) => [thread.id, thread] as const),
  );
  const sessions = state.sessions;
  const orderedSpaces = useMemo(() => orderSpaces(sessions), [sessions]);
  useSessionAutoNames({ userId: user.id, enabled: jevEnabled, sessions, conversations: state.conversations,
    onName: (sessionId, nameKey, name) => setState((current) => applySessionAutoName(current, sessionId, nameKey, name)) });
  const [navigationStyle, setNavigationStyle] = useState<DocumentNavigationStyle>(loadDocumentNavigationStyle);
  // A computer keeps the path row open unless it was put away; a phone shows one row and drops the rest down on a tap.
  const [desktopHeaderOpen, setDesktopHeaderOpen] = useState(loadDocumentHeaderOpen);
  const quietPage = useSyncExternalStore(subscribeQuietPage, readQuietPage, () => true);
  const notebookPrefs = useSyncExternalStore(subscribeNotebookPrefs, readNotebookPrefs, () => DEFAULT_NOTEBOOK_PREFS);
  /** Marks only in the margin: chosen in Customise, and always on phones with the quiet page. */
  const marginMarks = notebookPrefs.marginMode === "bubbles" || (isMobileViewport && quietPage);
  const marksWidth = isMobileViewport ? DOCUMENT_MARKS_PHONE_WIDTH : DOCUMENT_MARKS_WIDTH;
  const [customiseOpen, setCustomiseOpen] = useState(false);
  const closeCustomise = useCallback(() => setCustomiseOpen(false), []);
  /** The document whose Ask about this note panel is open. */
  const [noteChatFor, setNoteChatFor] = useState<string | null>(null);
  const [htmlHeaderSlot, setHtmlHeaderSlot] = useState<HTMLElement | null>(null);
  const flashcards = useFlashcards({ userId: user.id, conversations: state.conversations, enabled: vault.ready });
  const languageTerms = useLanguageTerms({ userId: user.id, enabled: vault.ready });
  /** The open review: every card, or one document with its notes and side documents. */
  const [languageLibraryOpen, setLanguageLibraryOpen] = useState(false);
  const [languageStudy, setLanguageStudy] = useState<{ documentId: string; nonce: number } | null>(null);
  /** The document Read aloud is reading, with its player floating at the bottom of the screen. */
  const [readAloudId, setReadAloudId] = useState<string | null>(null);
  /** The document whose Rename dialog is open from the pencil beside its title. */
  const [renameDocumentId, setRenameDocumentId] = useState<string | null>(null);
  const [flashcardReview, setFlashcardReview] = useState<{ title: string; docIds?: ReadonlySet<string>; docId?: string } | null>(null);
  const flashcardCountByDoc = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { card } of flashcards.scheduled) counts.set(card.docId, (counts.get(card.docId) ?? 0) + 1);
    return counts;
  }, [flashcards.scheduled]);
  /** Which opt-in features are on (Settings → Features); every device of the account matches. */
  const features = useFeatures();
  /** Write or Read as last picked per document, and the device's page view for documents never picked. */
  const documentModePicks = useDocumentModePicks();
  const deviceDocumentView = useSyncExternalStore(subscribeDocumentEditorPreference, readDocumentViewMode, () => "live" as const);
  const dismissedFeatureHints = useDismissedFeatureHints();
  /**
   * When a page's content could use something the app does (flashcard lines, a roadmap, a pasted link,
   * text in another language, code cells), one quiet line says so and offers it. Only one shows at a
   * time, and dismissing it ends that hint on every device.
   */
  function renderFeatureHint(conversation: Conversation) {
    if (guest) return undefined;
    const hint = featureHintFor(conversation);
    if (!hint) return undefined;
    return <p className="feature-hint" role="status">
      <span>{hint.text}</span>
      <button type="button" onClick={() => { hint.act(); dismissFeatureHint(hint.id); }}>{hint.action}</button>
      <button type="button" className="feature-hint-dismiss" aria-label={`Dismiss: ${hint.dismiss}`} onClick={() => dismissFeatureHint(hint.id)}>×</button>
    </p>;
  }
  function featureHintFor(conversation: Conversation): { id: Parameters<typeof dismissFeatureHint>[0]; text: string; action: string; dismiss: string; act: () => void } | null {
    const turnOn = (id: FeatureId, text: string) => {
      if (!featureAvailable(id)) return null;
      const name = FEATURES.find((feature) => feature.id === id)!.name;
      return { id, text, action: `Turn on ${name}`, dismiss: `keep ${name} off`, act: () => setFeature(id, true) };
    };
    const blocks = getEditableDocument(conversation).blocks;
    const modes = hasDocumentModes(conversation);
    const mode = modes ? documentModeFor(conversation) : null;
    const candidates = [
      () => !features.roadmaps && conversation.nodeType === "roadmap" ? turnOn("roadmaps", "This page is a roadmap. Roadmaps shows its steps on the map and drafts more.") : null,
      () => !features.flashcards && (flashcardCountByDoc.get(conversation.id) ?? 0) > 0 ? turnOn("flashcards", "This page has flashcards (lines like Question :: Answer).") : null,
      () => {
        const cells = mode === "write" ? codeShareOf(blocks).cells : 0;
        return cells && !documentModePicks[conversation.id] ? { id: "mode:code" as const, text: `This page has ${cells === 1 ? "a code cell" : `${cells} code cells`} you can run. Code mode adds Run all, and AI that explains or fixes the code.`,
          action: "Open in Code", dismiss: "stay in Write", act: () => handlePickDocumentMode(conversation, "code") } : null;
      },
      () => {
        if (!modes || conversation.languageLearning || conversation.nodeType === "board") return null;
        const language = pageLanguageOf(blocks);
        const base = defaultLanguagePair().base;
        if (!language || language === base) return null;
        const name = languageName(language);
        if (!features.language) return turnOn("language", `This page looks like ${name}. Language learning lets you tap any word to see what it means.`);
        return { id: "mode:language" as const, text: `This page looks like ${name}. Open it in Language to tap any word for its meaning.`,
          action: "Open in Language", dismiss: "keep it as a page", act: () => {
            rememberLanguagePair({ target: language, base });
            handleLanguageLearningChange(conversation.id, { target: language, base });
            // They chose Language themselves, so "Opened in Language because…" would only cover the page.
            dismissFeatureHint("mode-note:language");
          } };
      },
      () => !features.roadmaps && modes && conversation.nodeType !== "roadmap" && pastedLinkOf(blocks)
        ? turnOn("roadmaps", "This page holds a link. Roadmaps can turn a link into a step-by-step course you learn from.") : null,
    ];
    for (const candidate of candidates) {
      const hint = candidate();
      if (hint && !dismissedFeatureHints.has(hint.id)) return hint;
    }
    return null;
  }
  /** "More features…" at the end of each ⋯ menu: Settings → Features. */
  const openFeatureSettings = () => { setProfileInitialTab("features"); setProfileModalOpen(true); };
  useEffect(() => (guest ? undefined : startInterfaceSettingsSync(user.id)), [guest, user.id]);
  // Recently viewed is the same on the phone, the desktop app and the website.
  useEffect(() => (guest ? undefined : startDocumentHistorySync(storageUserId, user.id)), [guest, storageUserId, user.id]);
  const settingsLoaded = useSyncExternalStore(onInterfaceSettingsLoaded, interfaceSettingsLoaded, () => false);
  // An account from before features existed keeps on what it already uses; new accounts start on Simple.
  const featuresSeededFromUsage = useRef(false);
  // A feature added later (Groups, Spaces…) is decided the same way, once, for accounts that chose before it existed.
  useEffect(() => {
    if (guest || !settingsLoaded || !vault.ready) return;
    const unchosen = unchosenFeatures();
    if (!unchosen.length) return;
    const current = currentStateRef.current;
    const conversations = Object.values(current.conversations);
    if (!hasFeatureChoices()) featuresSeededFromUsage.current = true;
    const usage = featuresFromUsage({
      roadmaps: conversations.some((conversation) => conversation.nodeType === "roadmap"),
      boards: conversations.some((conversation) => conversation.nodeType === "board"),
      flashcards: flashcards.totalCards > 0 || conversations.some((conversation) => !conversation.vaultFile
        && (conversation.document || conversation.kind === "note")
        && parseDocumentFlashcards(conversation.id, getEditableDocument(conversation).blocks).length > 0),
      // The example vault's own group and space don't count; only ones the person made.
      groups: Object.keys(current.groups ?? {}).some((id) => !id.startsWith("example-")),
      spaces: Object.keys(current.sessions?.items ?? {}).some((id) => !id.startsWith("example-")),
      tiles: mainViewMode === "tiles",
      language: conversations.some((conversation) => Boolean(conversation.languageLearning)),
    });
    saveFeatures(Object.fromEntries(unchosen.map((id) => [id, usage[id]])));
  }, [guest, settingsLoaded, vault.ready, flashcards.totalCards]);
  // Card history can arrive from the account a moment after that first look.
  useEffect(() => {
    if (featuresSeededFromUsage.current && flashcards.totalCards > 0 && !features.flashcards) setFeature("flashcards", true);
    if (flashcards.totalCards > 0) featuresSeededFromUsage.current = false;
  }, [flashcards.totalCards, features.flashcards]);
  /**
   * The open "make cards" dialog: for a document (or the passage selected in it), or with
   * docId null, for a deck the person picks or a new document on a topic.
   */
  const [makeCards, setMakeCards] = useState<{
    docId: string | null; passage?: string; afterBlockId?: string; style?: FlashcardStyle; autoStart?: boolean;
    onAdded?: (cardIds: string[]) => void;
  } | null>(null);
  /** The new document a topic's cards will go in, named before the AI is asked so the cards' ids match it. */
  const newDeckRef = useRef<{ id: string; noteId: string; title: string; createdAt: string } | null>(null);
  const flashcardDecks = useMemo(() => [...flashcardCountByDoc.keys()]
    .map((id) => state.conversations[id])
    .filter((conversation): conversation is Conversation => Boolean(conversation && !conversation.vaultFile && !isHiddenFromAI(conversation)))
    .map((conversation) => ({ id: conversation.id, title: conversation.title }))
    .sort((a, b) => a.title.localeCompare(b.title)), [flashcardCountByDoc, state.conversations]);

  /** The AI suggests cards or quiz questions; they come back for the person to choose from. */
  async function handleSuggestFlashcards(target: NonNullable<typeof makeCards>, request: MakeCardsRequest, signal: AbortSignal): Promise<FlashcardDraft[]> {
    const docId = target.docId ?? request.deckId;
    let conversations = currentStateRef.current.conversations;
    let conversation: Conversation | undefined;
    if (docId) {
      conversation = conversations[docId];
      if (!conversation) throw new Error("This document is no longer open.");
      if (isHiddenFromAI(conversation)) throw new Error(HIDDEN_FROM_AI_MESSAGE);
    } else {
      // A new topic: the document is made when the person adds the cards; until then the AI sees it as it will be.
      const title = request.focus.trim().slice(0, 100);
      if (!title) throw new Error("Say what the new questions are about.");
      const deck = { id: createId("note-conversation"), noteId: createId("note"), title, createdAt: new Date().toISOString() };
      const preview = createMapNote(currentStateRef.current, { ...deck, content: "" });
      conversation = preview.conversations[deck.id];
      if (!conversation) throw new Error("A new document couldn't be made just now.");
      conversations = preview.conversations;
      newDeckRef.current = deck;
    }
    const existing = [...flashcards.snapshot.cards.values()].filter((card) => card.docId === conversation.id && !card.removed);
    const what = request.style === "quiz" ? "quiz questions" : "flashcards";
    const prompt: Message = { id: createId("message"), role: "user", createdAt: new Date().toISOString(),
      content: !docId ? `Make ${what} about ${conversation.title}` : request.focus.trim() ? `Make ${what} about: ${request.focus.trim()}` : target.passage ? `Make ${what} from the selected passage` : `Make ${what} from this document` };
    const message = buildFlashcardAIMessage(conversation, prompt, {
      focus: docId ? request.focus : "", style: request.style, passage: target.passage, topic: !docId,
      existingFronts: existing.map((card) => card.front), instruction: docId ? documentAIInstruction(conversations, conversation) : null,
    });
    try {
      const { reply } = await requestChatReply({
        ...prepareAIContext(conversations, conversation, [message]),
        ai: withJevConsent(conversation.ai, jevEnabled), expectedUserId: user.id,
        conversation: await conversationRequestPayload(conversations, conversation), messages: [message],
        modelId: conversation.modelId, serviceId: conversation.serviceId, signal,
      });
      return parseFlashcardReply(reply, conversation.id, new Set(existing.map((card) => card.id)));
    } catch (error) {
      if (isApiErrorStatus(error, 401)) onAuthExpired();
      else if (isApiErrorStatus(error, 402)) onBillingRequired(getErrorText(error, "Add money to continue using hosted AI."));
      throw error;
    } finally {
      void onRefreshBilling();
    }
  }

  /**
   * Chosen cards go into the document as AI-written blocks the person can edit: after the
   * selected passage, at the end, or as a new document on the topic.
   */
  function handleAddFlashcards(target: NonNullable<typeof makeCards>, drafts: FlashcardDraft[], request: MakeCardsRequest) {
    if (!drafts.length) return;
    const now = new Date().toISOString();
    const docId = target.docId ?? request.deckId;
    const deck = docId ? null : newDeckRef.current;
    if (!docId && !deck) return;
    const blockBase = createId("block");
    setState((current) => {
      const base = deck ? createMapNote(current, { ...deck, content: "" }) : current;
      const conversation = base.conversations[docId ?? deck!.id];
      if (!conversation) return current;
      let afterId = deck ? undefined : target.afterBlockId;
      const next = drafts.reduce((document, draft, index) => {
        const id = `${blockBase}:${index}`;
        const after = afterId ? getEditableDocument(document).blocks.find((block) => block.id === afterId) : undefined;
        const inserted = insertDocumentBlock(document, { id, kind: "markdown", content: draft.markdown, createdAt: now, updatedAt: now, authorship: "ai" },
          after ? { blockId: after.id, offset: after.content.length } : undefined, now);
        if (after) afterId = id;
        return inserted;
      }, conversation);
      return { ...base, conversations: { ...base.conversations, [conversation.id]: next } };
    });
    if (deck) newDeckRef.current = null;
    target.onAdded?.(drafts.flatMap((draft) => draft.cards.map((card) => card.id)));
  }

  /** Cards can be written into Markdown documents the AI may read (not PDFs or images). */
  const canMakeCards = (conversation: Conversation) => features.flashcards && !conversation.vaultFile && !isHiddenFromAI(conversation);

  /** Flashcards or quiz questions about the selected passage, from the selection menu. */
  function handleMakeCardsFromSelection(style: FlashcardStyle) {
    const draft = selectionDraft ? joinSelectedLines(selectionDraft) : null;
    if (!draft) return;
    const conversation = state.conversations[draft.conversationId];
    if (!conversation || !canMakeCards(conversation)) return;
    setMakeCards({ docId: draft.conversationId, passage: draft.quote, afterBlockId: draft.sourceBlockId ?? undefined, style, autoStart: true });
    closeSelectionDraft();
  }

  /**
   * A card edited in Review rewrites its text in its document, as the person's own edit,
   * and its review history moves to the card's new id.
   */
  const flashcardEditing = {
    read(cardId: string) {
      const card = flashcards.snapshot.cards.get(cardId);
      const conversation = card && currentStateRef.current.conversations[card.docId];
      return card && conversation ? flashcardDraftFor(card.docId, getEditableDocument(conversation).blocks, cardId) : null;
    },
    save(cardId: string, draft: FlashcardEditDraft) {
      const card = flashcards.snapshot.cards.get(cardId);
      const conversation = card && currentStateRef.current.conversations[card.docId];
      const document = conversation && getEditableDocument(conversation);
      if (!card || !conversation || !document) return { error: "This card's document isn't on this device." };
      const now = new Date().toISOString();
      const result = applyFlashcardEdit(card.docId, document.blocks, cardId, draft, {
        now,
        touch: (block, content) => ({ ...block, content, updatedAt: now,
          authorship: getDocumentBlockAuthorship(block, conversation.messages) === "user" ? "user" as const : "mixed" as const }),
      });
      if ("error" in result) return result;
      handleDocumentChange(card.docId, { ...document, blocks: result.blocks });
      flashcards.store.syncDocument(card.docId, conversation.title || "Untitled", result.cards, now, result.links);
      void flashcards.sync();
      return { renamed: result.renamed };
    },
  };

  /** Each Anki deck becomes a document of cards; its review history comes with it. */
  async function handleImportAnki(file: File, onProgress: (message: string) => void) {
    const result = await importAnkiFile(file, { media: vault.media, createId: () => createId("conversation"), onProgress });
    if (!result.documents.length) return "That deck has no cards Margin Chat can read.";
    const now = new Date().toISOString();
    const documents = result.documents.map((imported) => {
      const conversation = createMainConversation({ createdAt: now, id: imported.id, modelId: state.defaultModelId, serviceId: state.defaultServiceId });
      conversation.title = imported.title;
      const blockBase = createId("block");
      conversation.document = { schemaVersion: 1, prompts: [], generations: [], blocks: splitDocumentMarkdown(imported.markdown).map((content, index) => ({
        id: `${blockBase}:${index}`, kind: "markdown" as const, content, createdAt: now, updatedAt: now, authorship: "user" as const,
        origin: { type: "import" as const, source: "anki", label: "Anki" },
      })) };
      return conversation;
    });
    setState((current) => documents.reduce((next, conversation) => addRootConversation(next, conversation), current));
    // Cards first, then their history, so every answer lands on a card this device knows.
    for (const imported of result.documents) flashcards.store.syncDocument(imported.id, imported.title, imported.cards, now);
    await flashcards.store.importHistory(result.reviews, result.suspended, now);
    void flashcards.sync();
    const cardCount = result.documents.reduce((total, imported) => total + imported.cards.length, 0);
    return [
      `Imported ${cardCount} card${cardCount === 1 ? "" : "s"} into ${documents.length} document${documents.length === 1 ? "" : "s"}, with ${result.reviews.length} past review${result.reviews.length === 1 ? "" : "s"}.`,
      result.skippedNotes ? `${result.skippedNotes} note${result.skippedNotes === 1 ? " had" : "s had"} no front or back and ${result.skippedNotes === 1 ? "was" : "were"} left out.` : "",
      result.mediaFailed ? `${result.mediaFailed} image${result.mediaFailed === 1 ? "" : "s"} couldn't be saved to your vault.` : "",
    ].filter(Boolean).join(" ");
  }

  async function handleExportAnki(docIds?: ReadonlySet<string>, title = "Margin Chat cards") {
    const cards = scheduleCards(flashcards.snapshot, flashcards.settings, docIds, { includeSuspended: true });
    if (!cards.length) return "There are no cards to export.";
    const { blob, missingMedia } = await exportAnkiFile(cards, vault.media);
    downloadBlob(blob, `${title.replace(/[\\/:*?"<>|]+/gu, " ").trim() || "Margin Chat cards"}.apkg`);
    const reviews = cards.reduce((total, entry) => total + entry.reviews.length, 0);
    return `Saved ${cards.length} card${cards.length === 1 ? "" : "s"} and ${reviews} review${reviews === 1 ? "" : "s"} as an Anki deck. Open it in Anki to import.${missingMedia ? ` ${missingMedia} image${missingMedia === 1 ? " wasn't" : "s weren't"} on this device and ${missingMedia === 1 ? "was" : "were"} left out.` : ""}`;
  }

  const documentFamilyIds = useCallback((rootId: string) => {
    const ids = new Set<string>();
    const queue = [rootId];
    while (queue.length) {
      const id = queue.pop()!;
      if (ids.has(id)) continue;
      ids.add(id);
      queue.push(...(currentStateRef.current.conversations[id]?.childIds ?? []));
    }
    return ids;
  }, []);
  /**
   * Play: games load their questions from the vault. For each HTML page, the documents chosen for it
   * (kept in the vault beside what the page saved) and the questions in its own notes become what
   * `marginChat.getQuestions()` answers inside the page.
   */
  const [playSources, setPlaySources] = useState<Record<string, string[]>>({});
  const [playCounts, setPlayCounts] = useState<Record<string, number>>({});
  const [playSourcesFor, setPlaySourcesFor] = useState<string | null>(null);
  /** Documents chosen for a game that was added a moment ago and isn't listed yet. */
  const pendingPlaySources = useRef(new Map<string, string[]>());
  const playPageKey = useMemo(() => Object.values(state.conversations).filter((conversation) => conversation.vaultFile?.kind === "html")
    .map((conversation) => `${conversation.id}\n${conversation.vaultFile!.path}`).sort().join("\n\n"), [state.conversations]);
  const playPages = useMemo(() => playPageKey ? playPageKey.split("\n\n").map((entry) => { const [id, path] = entry.split("\n"); return { id, path }; }) : [], [playPageKey]);
  const vaultMediaRef = useRef(vault.media);
  vaultMediaRef.current = vault.media;
  useEffect(() => {
    let cancelled = false;
    for (const page of playPages) {
      const pending = pendingPlaySources.current.get(page.id);
      if (pending) {
        pendingPlaySources.current.delete(page.id);
        setPlaySources((current) => ({ ...current, [page.id]: pending }));
        void vaultMediaRef.current.writeText?.(playSourcesPath(page.path), encodePlaySources(pending)).catch(() => undefined);
        continue;
      }
      if (playSources[page.id]) continue;
      Promise.resolve(vaultMediaRef.current.readText?.(playSourcesPath(page.path))).then(decodePlaySources, () => [] as string[]).then((ids) => {
        if (!cancelled) setPlaySources((current) => current[page.id] ? current : { ...current, [page.id]: ids });
      });
    }
    return () => { cancelled = true; };
    // Each page's choice is read once; later changes are made here and written through.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playPages]);
  // A small game written in a note (a live HTML block) asks for that note's own questions.
  const playNoteId = activeConversation.vaultFile ? null : activeConversation.id;
  useEffect(() => {
    if (!playNoteId) return;
    const family = new Set(documentFamilyIds(playNoteId));
    setPlayContent(playNoteId, playQuestions(flashcards.scheduled.filter(({ card }) => family.has(card.docId)).map(({ card }) => card),
      (docId) => state.conversations[docId]?.title));
  }, [playNoteId, flashcards.scheduled, state.conversations, documentFamilyIds]);
  useEffect(() => {
    if (!playPages.length) return;
    const counts: Record<string, number> = {};
    for (const page of playPages) {
      const sources = playSources[page.id];
      if (!sources) continue;
      const allowed = new Set<string>();
      for (const root of [page.id, ...sources]) for (const id of documentFamilyIds(root)) allowed.add(id);
      const content = playQuestions(flashcards.scheduled.filter(({ card }) => allowed.has(card.docId)).map(({ card }) => card),
        (docId) => state.conversations[docId]?.title);
      setPlayContent(page.id, content);
      counts[page.id] = content.questions.length;
    }
    // Only when a count changed: this runs on every edit, and a needless update per keystroke chained
    // renders until React stopped them (#185).
    const same = Object.keys(counts).length === Object.keys(playCounts).length && Object.entries(counts).every(([id, count]) => playCounts[id] === count);
    if (!same) setPlayCounts(counts);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playPages, playSources, flashcards.scheduled, state.conversations, documentFamilyIds]);
  const [vaultAnswer, setVaultAnswer] = useState<VaultAnswerState | null>(null);
  const vaultAnswerRef = useRef<VaultAnswerState | null>(null);
  vaultAnswerRef.current = vaultAnswer;
  const closeVaultAnswerRef = useRef<() => void>(() => undefined);
  const [askScope, setAskScope] = useState<AskScope>(readAskScope);
  // The margin's width beside a full screen document, set by dragging its edge; null: as wide as its notes.
  const [fullScreenMarginWidth, setFullScreenMarginWidth] = useState<number | null>(readFullScreenMarginWidth);
  useEffect(() => {
    // Another tab, or the account's settings arriving, changed it.
    const onStorage = (event: StorageEvent) => { if (event.key === FULL_SCREEN_MARGIN_SETTING) setFullScreenMarginWidth(readFullScreenMarginWidth()); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  const [mapSpotlight, setMapSpotlight] = useState<MapSpotlight | null>(null);
  /** Show on Map: lights these documents on the Map, brightest the strongest match. */
  const showOnMap = (label: string, scores: Record<string, number>) => {
    if (!Object.keys(scores).length) return;
    setMapSpotlight((current) => ({ label, scores, requestId: (current?.requestId ?? 0) + 1 }));
    handleSetMainViewMode("graph");
  };
  const vaultAnswerAbortRef = useRef<AbortController | null>(null);
  // Closing Ask closes it whichever way it was asking; the vault's answer stops with it.
  const closeNoteChat = useCallback(() => { setNoteChatFor(null); closeVaultAnswerRef.current(); }, []);
  /**
   * Thinks with you: pressing Enter after a line or paragraph of the user's own sends it, with the
   * rest of the note, and the AI's question lands in the margin beside it. Once per paragraph.
   */
  const proactiveAsked = useRef(new Set<string>());
  const proactiveSessionStart = useRef(new Date().toISOString());
  const proactiveAsk = useRef<(conversationId: string, caret?: EnterCaret) => void>(() => undefined);
  proactiveAsk.current = (conversationId: string, caret?: EnterCaret) => {
    const conversations = currentStateRef.current.conversations;
    const conversation = conversations[conversationId];
    if (!conversation || readNotebookPrefs().aiBehaviour !== "thinks") return;
    if (document.visibilityState !== "visible" || isHiddenFromAI(conversation)) return;
    if (pendingConversationIds[conversationId] || chatExecutions.has(conversationId)) return;
    const noted = conversation.childIds.flatMap((id) => {
      const child = conversations[id], anchor = child?.branchAnchor;
      return child?.document?.marginNote && anchor?.sourceBlockId ? [{ blockId: anchor.sourceBlockId, from: anchor.startOffset, to: anchor.endOffset }] : [];
    });
    const passage = pickProactivePassage(conversation, proactiveAsked.current, noted, caret);
    if (!passage) return;
    const block = getEditableDocument(conversation).blocks.find((item) => item.id === passage.blockId);
    // Only text the user wrote since the page opened; Enter in an old note never questions it.
    if (!block || block.updatedAt < proactiveSessionStart.current) return;
    proactiveAsked.current.add(passage.sectionKey);
    // A choice or a problem: offer to work it out step by step, instead of a one-off answer.
    const kind = features.workItOut ? workKindOf(passage.quote) : null;
    if (kind) { startWorkItOut(conversationId, passage, kind, "offer"); return; }
    handleDocumentSubmit(conversationId, {
      blockId: passage.blockId, from: passage.from, to: passage.to, quote: passage.quote, sourceContent: passage.sourceContent,
      prompt: stanceQuestionPrompt(THINK_WITH_ME_PROMPT, readNotebookPrefs().stance), destination: "margin", replaceSelection: false, background: true,
    });
  };
  /**
   * Work it out (Settings → Features): a choice or a problem worked through in a margin note on its line.
   * The note's text is plain Markdown (lib/workItOut.ts); its margin view is WorkItOutPanel.
   */
  const [workBusy, setWorkBusy] = useState<Record<string, Exclude<WorkAsk, "read"> | null>>({});
  const [workErrors, setWorkErrors] = useState<Record<string, string | null>>({});
  function startWorkItOut(conversationId: string, passage: { blockId: string; from: number; to: number; quote: string }, kind: WorkKind, step: WorkStep) {
    const now = new Date().toISOString();
    const id = createId("document");
    const work = emptyWork(kind, passage.quote, step);
    const note: ConversationNote = { id, content: serializeWork(work), kind: "comment", sourceMessageId: `document:${passage.blockId}`, sourceBlockId: passage.blockId,
      startOffset: passage.from, endOffset: passage.to, quote: passage.quote, createdAt: now, updatedAt: now };
    setState((current) => {
      const original = current.conversations[conversationId];
      if (!original) return current;
      const parent = { ...original, document: getEditableDocument(original), childIds: [...original.childIds, id], updatedAt: now };
      const made = createMarginDocument(parent, note);
      const child: Conversation = { ...made, nodeType: WORK_IT_OUT_TYPE, title: `Work it out: ${passage.quote.replace(/\s+/gu, " ").trim().slice(0, 60)}`,
        document: { ...made.document!, marginNote: { ...made.document!.marginNote!, size: { width: 560, height: 1000 } } } };
      const next = { ...current, conversations: { ...current.conversations, [parent.id]: parent, [id]: child } };
      // An offer appears while the person types; only a step they asked for takes them to it.
      return step === "offer" ? next : focusDocument(next, id);
    });
    setClosedMarginNotes((current) => ({ ...current, [conversationId]: false }));
    return id;
  }
  /** `/` → Work it out: the line it was typed on, or the line above when that line is empty. */
  function handleWorkItOutCommand(conversationId: string, blockId: string) {
    const conversation = currentStateRef.current.conversations[conversationId];
    if (!conversation || isHiddenFromAI(conversation)) return;
    const blocks = getEditableDocument(conversation).blocks;
    let index = blocks.findIndex((block) => block.id === blockId);
    while (index > 0 && !blocks[index].content.trim()) index -= 1;
    const block = blocks[index];
    const quote = block?.content.trim();
    if (!block || !quote) { setDocumentErrors((current) => ({ ...current, [conversationId]: "Write the choice or the problem first, then type /work on the next line." })); return; }
    const from = block.content.indexOf(quote);
    startWorkItOut(conversationId, { blockId: block.id, from, to: from + quote.length, quote }, workKindOf(quote) ?? "decision", "goal");
  }
  function workOf(conversation: Conversation | undefined): WorkItOut | null {
    if (conversation?.nodeType !== WORK_IT_OUT_TYPE) return null;
    return parseWork(getEditableDocument(conversation).blocks.map((block) => block.content).join("\n\n"));
  }
  /** Writes the work back as the note's text: one block, keeping the first block's id. */
  function saveWork(noteId: string, work: WorkItOut) {
    setState((current) => {
      const note = current.conversations[noteId];
      if (!note) return current;
      const document = getEditableDocument(note);
      const now = new Date().toISOString();
      const first = document.blocks[0];
      const block = { id: first?.id ?? createId("block"), kind: "markdown" as const, content: serializeWork(work), createdAt: first?.createdAt ?? now, updatedAt: now, authorship: "user" as const };
      const updated = { ...note, document: { ...document, blocks: [block] }, updatedAt: now };
      const next = replaceDocumentConversation(current, updated);
      currentStateRef.current = next;
      return next;
    });
  }
  async function askWork(noteId: string, ask: Exclude<WorkAsk, "read">, work: WorkItOut) {
    const conversations = currentStateRef.current.conversations;
    const note = conversations[noteId], page = note?.parentId ? conversations[note.parentId] : undefined;
    if (!note || !page) return;
    if (isHiddenFromAI(page)) { setWorkErrors((current) => ({ ...current, [noteId]: HIDDEN_FROM_AI_MESSAGE })); return; }
    setWorkBusy((current) => ({ ...current, [noteId]: ask }));
    setWorkErrors((current) => ({ ...current, [noteId]: null }));
    const label = { options: "List my options", causes: "What could cause this?", fixes: "How could I fix it?", weigh: "Weigh my options", decide: "Draft my decision" }[ask];
    const message: Message = { id: createId("message"), role: "user", createdAt: new Date().toISOString(),
      content: workAskPrompt(ask, work, { title: page.title, text: getEditableDocumentText(page) }) };
    try {
      const { reply } = await requestChatReply({
        ...prepareAIContext(conversations, page, [message]),
        ai: withJevConsent(page.ai, jevEnabled), expectedUserId: user.id,
        conversation: await conversationRequestPayload(conversations, page), messages: [message],
        modelId: page.modelId, serviceId: page.serviceId,
      });
      // Fold the answer into the note as it is now: the person may have kept working while the AI thought.
      const latest = workOf(currentStateRef.current.conversations[noteId]) ?? work;
      const next = applyWorkReply(latest, ask, reply);
      if (next === latest) setWorkErrors((current) => ({ ...current, [noteId]: `The AI's answer couldn't be read (${label.toLowerCase()}). Try again, or fill it in yourself.` }));
      else saveWork(noteId, next);
    } catch (error) {
      if (isApiErrorStatus(error, 401)) onAuthExpired();
      else if (isApiErrorStatus(error, 402)) onBillingRequired(getErrorText(error, "Add money to continue using hosted AI."));
      setWorkErrors((current) => ({ ...current, [noteId]: getErrorText(error, "The AI couldn't answer just now. Try again, or fill it in yourself.") }));
    } finally {
      setWorkBusy((current) => ({ ...current, [noteId]: null }));
      void onRefreshBilling();
    }
  }
  /**
   * Next steps (Settings → Features): a goal broken into the smallest moves, as a document of its own under the
   * note or page it came from, so it sits on the map beside it. Its text is a nested task list (lib/nextSteps.ts).
   */
  function createNextSteps(parentId: string | null, goal: string) {
    const now = new Date().toISOString();
    const parent = parentId ? currentStateRef.current.conversations[parentId] : undefined;
    const plan = emptySteps(goal);
    const block = { id: createId("block"), kind: "markdown" as const, content: serializeSteps(plan), createdAt: now, updatedAt: now, authorship: "user" as const };
    const id = createId("conversation");
    const base = parent
      ? createChildConversation({ createdAt: now, id, parentConversation: parent })
      : createMainConversation({ createdAt: now, id, modelId: state.defaultModelId, serviceId: state.defaultServiceId });
    const made: Conversation = { ...base, nodeType: NEXT_STEPS_TYPE, title: `Next steps: ${plan.goal.slice(0, 80)}`,
      document: { ...getEditableDocument(base), blocks: [block] }, updatedAt: now };
    setState((current) => parent && current.conversations[parent.id] ? addChildConversation(current, made, { activate: true }) : addRootConversation(current, made));
    window.setTimeout(() => handleSelectConversation(id, { nextViewMode: "chat" }), 0);
    return id;
  }
  /** `/` → Next steps: the line it was typed on (or the one above) is the goal. */
  function handleNextStepsCommand(conversationId: string, blockId: string) {
    const conversation = currentStateRef.current.conversations[conversationId];
    if (!conversation) return;
    const blocks = getEditableDocument(conversation).blocks;
    let index = blocks.findIndex((block) => block.id === blockId);
    while (index > 0 && !blocks[index].content.trim()) index -= 1;
    // A block can hold several lines (a soft line break): the goal is the last one written, above the command.
    const line = (blocks[index]?.content ?? "").split("\n").map((text) => text.trim()).filter(Boolean).pop() ?? "";
    const goal = line.replace(/^[#>*+-]+\s*(\[[ xX]\]\s*)?/u, "").trim();
    if (!goal) { setDocumentErrors((current) => ({ ...current, [conversationId]: "Write the goal first, then type /next on the line under it." })); return; }
    createNextSteps(conversationId, goal);
  }
  function stepsOf(conversation: Conversation | undefined): NextSteps | null {
    if (conversation?.nodeType !== NEXT_STEPS_TYPE) return null;
    return parseSteps(getEditableDocumentText(conversation)) ?? emptySteps(conversation.title.replace(/^Next steps:\s*/u, ""));
  }
  function saveSteps(id: string, plan: NextSteps) {
    setState((current) => {
      const conversation = current.conversations[id];
      if (!conversation) return current;
      const document = getEditableDocument(conversation);
      const now = new Date().toISOString();
      const first = document.blocks[0];
      const block = { id: first?.id ?? createId("block"), kind: "markdown" as const, content: serializeSteps(plan), createdAt: first?.createdAt ?? now, updatedAt: now, authorship: "user" as const };
      const title = `Next steps: ${plan.goal.slice(0, 80)}`;
      const updated = { ...conversation, title: conversation.title.startsWith("Next steps:") ? title : conversation.title, document: { ...document, blocks: [block] }, updatedAt: now };
      const next = replaceDocumentConversation(current, updated);
      currentStateRef.current = next;
      return next;
    });
  }
  async function askNextSteps(id: string, ask: StepAsk, plan: NextSteps, path: StepPath, stopping?: string): Promise<string[]> {
    const conversations = currentStateRef.current.conversations;
    const doc = conversations[id];
    if (!doc) return [];
    const page = doc.parentId ? conversations[doc.parentId] : undefined;
    if (isHiddenFromAI(doc) || (page && isHiddenFromAI(page))) throw new Error(HIDDEN_FROM_AI_MESSAGE);
    const message: Message = { id: createId("message"), role: "user", createdAt: new Date().toISOString(),
      content: stepAskPrompt(ask, plan, path, { stopping, page: page ? { title: page.title, text: getEditableDocumentText(page) } : undefined }) };
    try {
      const { reply } = await requestChatReply({
        ...prepareAIContext(conversations, doc, [message]),
        ai: withJevConsent(doc.ai, jevEnabled), expectedUserId: user.id,
        conversation: await conversationRequestPayload(conversations, doc), messages: [message],
        modelId: doc.modelId, serviceId: doc.serviceId,
      });
      const target = stepAt(plan, path);
      return parseStepReply(reply, target ? target.children.map((child) => child.text) : []);
    } catch (error) {
      if (isApiErrorStatus(error, 401)) onAuthExpired();
      else if (isApiErrorStatus(error, 402)) onBillingRequired(getErrorText(error, "Add money to continue using hosted AI."));
      throw new Error(getErrorText(error, "The AI couldn't answer just now. Try again, or add your own step."));
    } finally {
      void onRefreshBilling();
    }
  }
  /** "Just give me your read": the offer goes, and Thinks with you answers the line as it always has. */
  function declineWork(noteId: string) {
    const note = currentStateRef.current.conversations[noteId];
    const anchor = note?.branchAnchor, pageId = note?.parentId;
    const page = pageId ? currentStateRef.current.conversations[pageId] : undefined;
    handleDeleteThread(noteId, { quiet: true });
    const block = page && anchor?.sourceBlockId ? getEditableDocument(page).blocks.find((item) => item.id === anchor.sourceBlockId) : undefined;
    if (!page || !block || !anchor) return;
    const from = anchor.startOffset ?? 0, to = anchor.endOffset ?? block.content.length;
    window.setTimeout(() => handleDocumentSubmit(page.id, {
      blockId: block.id, from, to, quote: block.content.slice(from, to), sourceContent: block.content,
      prompt: stanceQuestionPrompt(THINK_WITH_ME_PROMPT, readNotebookPrefs().stance), destination: "margin", replaceSelection: false, background: true,
    }), 0);
  }
  /** The decision goes into the page under the line it answers, as plain text; written again, it's updated in place. */
  function writeWorkDecision(noteId: string, work: WorkItOut) {
    saveWork(noteId, work);
    const decision = work.decision;
    const note = currentStateRef.current.conversations[noteId];
    const anchorId = note?.branchAnchor?.sourceBlockId, pageId = note?.parentId;
    if (!decision || !pageId) return;
    const content = decisionPageMarkdown(decision);
    const now = new Date().toISOString();
    setState((current) => {
      const page = current.conversations[pageId];
      if (!page) return current;
      const document = getEditableDocument(page);
      const at = document.blocks.findIndex((block) => block.id === anchorId);
      const after = at < 0 ? document.blocks.length - 1 : at;
      // Its earlier copy is the first decision block after the line (the person may have written under it).
      const existing = document.blocks.slice(after + 1, after + 6).find((block) => block.content.startsWith("**Decision · "));
      const updated = existing
        ? { ...page, document: { ...document, blocks: document.blocks.map((block) => block.id === existing.id ? { ...block, content, updatedAt: now } : block) }, updatedAt: now }
        : insertDocumentBlock(page, { id: createId("block"), kind: "markdown", content, createdAt: now, updatedAt: now, authorship: "user" },
          document.blocks[after] ? { blockId: document.blocks[after].id, offset: document.blocks[after].content.length } : undefined, now);
      const next = replaceDocumentConversation(current, updated);
      currentStateRef.current = next;
      return next;
    });
  }
  useEffect(() => {
    if (notebookPrefs.aiBehaviour !== "thinks") return;
    let timer = 0;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
      const target = event.target instanceof Element ? event.target : null;
      const host = target?.closest(".live-document-host");
      // Inside a margin note too: the AI's answer becomes a note on that note, stacked over it in the margin.
      if (!host) return;
      // Enter inside a code cell (or any other editor shown within the document) is a new line of code, not a line of writing to ask about.
      if (target?.closest(".live-document-widget, .code-cell")) return;
      // Enter that picks from the `/` command list or the `[[` list isn't the end of a line of writing.
      // Those lists float over the window, outside the editor.
      if (document.querySelector("body > .wiki-link-menu")) return;
      const id = host.closest<HTMLElement>("[data-block-editor-conversation-id]")?.dataset.blockEditorConversationId;
      if (!id) return;
      // Only the line or list item where Enter was pressed, read before the key moves the caret.
      const caret = caretBlockIn(id, target);
      // The editor saves the line a moment after the key, so read the document once it has.
      window.clearTimeout(timer);
      timer = window.setTimeout(() => proactiveAsk.current(id, caret), 450);
    };
    document.addEventListener("keydown", onKey, true);
    return () => { document.removeEventListener("keydown", onKey, true); window.clearTimeout(timer); };
  }, [notebookPrefs.aiBehaviour]);
  /**
   * Connection questions: the AI asks, in a margin note on a passage, how it connects to an older
   * note of the person's (which it names as a [[link]], so the two are joined on the map too).
   */
  const connectionAsk = useRef<{ ask: (conversationId: string, blockId: string, otherId: string) => void; pair: (pair: ConnectionPair) => void }>({ ask: () => undefined, pair: () => undefined });
  const openLinkedDocumentBesideRef = useRef<(sourceId: string, targetId: string) => void>(() => undefined);
  connectionAsk.current.ask = (conversationId: string, blockId: string, otherId: string) => {
    const conversations = currentStateRef.current.conversations;
    const conversation = conversations[conversationId], other = conversations[otherId];
    if (!conversation || !other || isHiddenFromAI(other)) return;
    const block = getEditableDocument(conversation).blocks.find((item) => item.id === blockId);
    if (!block) return;
    const content = block.content, end = content.trimEnd().length;
    let from = content.length - content.trimStart().length;
    const marks = /^(?:#{1,6}[ \t]+|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|\d+[.)][ \t]+|>[ \t]*)/.exec(content.slice(from));
    if (marks) from += marks[0].length;
    if (end - from > 900) from = end - 900;
    if (end - from < 4) return;
    handleDocumentSubmit(conversationId, {
      blockId, from, to: end, quote: content.slice(from, end), sourceContent: content,
      prompt: connectionPrompt({ title: other.title, excerpt: noteExcerpt(other) }), destination: "margin", replaceSelection: false, background: true,
    });
  };
  connectionAsk.current.pair = ({ a, b, shared }: ConnectionPair) => {
    if (!currentStateRef.current.conversations[a.id] || !currentStateRef.current.conversations[b.id]) return;
    handleNavigateDocumentConnector({ conversationId: a.id });
    // Once the first note is on screen: the second opens beside it, and the question lands in the first's margin.
    window.setTimeout(() => {
      openLinkedDocumentBesideRef.current(a.id, b.id);
      const first = currentStateRef.current.conversations[a.id];
      const blockId = first && bestBlockFor(getEditableDocument(first).blocks, shared);
      if (blockId) connectionAsk.current.ask(a.id, blockId, b.id);
    }, 500);
  };
  /** On a computer the quiet page puts the path, and tabs when there's more than one, on a single line. */
  const quietHeader = quietPage && !isMobileViewport;
  /** The document search's Ask AI talks about: the one being read, when it is a document, note or page. */
  const askableConversation = activeConversation && (activeConversation.document || activeConversation.kind === "note" || isPlayPage(activeConversation)) ? activeConversation : null;
  const [mobileHeaderOpen, setMobileHeaderOpen] = useState(false);
  const headerOpen = isMobileViewport ? mobileHeaderOpen : desktopHeaderOpen;
  const workspaceHeaderRef = useRef<HTMLElement | null>(null);
  const floatingHeader = quietHeader && quietHeaderFloats();
  useFloatingHeaderClearance(workspaceHeaderRef, floatingHeader);
  useEffect(() => { setMobileHeaderOpen(false); }, [state.activeConversationId, isMobileViewport, mainViewMode]);
  // Links in text change as you type; the navigator can catch up a moment later.
  const deferredConversations = useDeferredValue(state.conversations);
  const documentGraphEdges = useMemo(() => getDocumentGraphEdges(deferredConversations), [deferredConversations]);
  const documentNeighbors = useMemo(() => getDocumentNeighbors(state.conversations, state.activeConversationId, documentGraphEdges),
    [state.conversations, state.activeConversationId, documentGraphEdges]);
  const blockMoveTargets = useMemo(
    () => documentSummaries.map(({ id, title }) => ({ id, title: title || "Untitled document" })),
    [documentSummaries],
  );
  const pinnedThreadSummaries = state.pinnedThreadIds
    .map((threadId) => threadSummaryById.get(threadId))
    .filter(
      (thread): thread is (typeof threadSummaries)[number] => Boolean(thread),
    );
  const streamingThreadIds = new Set<string>();

  for (const [conversationId, isStreaming] of Object.entries(
    pendingConversationIds,
  )) {
    if (!isStreaming) {
      continue;
    }

    streamingThreadIds.add(conversationId);
  }
  const nearbyBranchCount = siblingBranches.length + focusedBranches.length;
  const branchNavigationCount =
    nearbyBranchCount + Math.max(path.length - 1, 0);
  const branchAccessEnabled = branchNavigationCount > 0;
  const mobilePanelsOpen =
    isMobileViewport &&
    !isTileView &&
    !isGraphView &&
    leftSidebarOpen;
  const searchResults = searchExploreOpen
    ? buildSearchResults(state.conversations, deferredSearchQuery, threadSummaries)
    : [];
  const searchCloudRef = useRef(vault.searchCloud);
  searchCloudRef.current = vault.searchCloud;
  const canSearchCloud = !!vault.searchCloud;
  const cachedSearchCloud = useMemo(() => canSearchCloud
    ? cacheVaultCloudSearch((query, options, onEvent) => searchCloudRef.current?.(query, options, onEvent) ?? Promise.reject(new Error("Cloud search is unavailable.")))
    : undefined, [canSearchCloud]);
  const vaultSearchProvider = useMemo(() => createVaultSearchProvider(() => ({
    conversations: state.conversations, cloudDocuments: vault.cloudDocuments ?? [], groups: state.groups, categories: jev.categories,
    viewedAt: loadDocumentHistory(storageUserId),
  }), cachedSearchCloud), [state.conversations, vault.cloudDocuments, state.groups, jev.categories, cachedSearchCloud, storageUserId]);

  /**
   * Ratchet's model calls go through Ask AI, so they use the document's model
   * choice and are billed like any other request. They read only what the
   * prompt holds: no workspace context and no agent tools.
   */
  const ratchetAsk = useCallback((conversationId: string): RatchetAsk => async (prompt, { signal }) => {
    const conversation = currentStateRef.current.conversations[conversationId];
    if (!conversation) throw new Error("This document is no longer open.");
    const message: Message = { id: createId("message"), role: "user", content: prompt, createdAt: new Date().toISOString() };
    const ai = { ...withJevConsent(conversation.ai, jevEnabled), contextScope: "conversation" as const, selectedConversationIds: [], agent: false, agentAuto: false as const };
    try {
      const { reply, metadata } = await requestChatReply({
        ai, workspaceContext: [], workspaceContextTruncated: false, expectedUserId: user.id,
        conversation: await conversationRequestPayload(currentStateRef.current.conversations, conversation), messages: [message],
        modelId: conversation.modelId, serviceId: conversation.serviceId, signal,
      });
      return { text: reply, model: metadata?.model ?? conversation.modelId };
    } catch (error) {
      if (isApiErrorStatus(error, 401)) onAuthExpired();
      else if (isApiErrorStatus(error, 402)) onBillingRequired(getErrorText(error, "Add money to continue using hosted AI."));
      throw error;
    } finally {
      void onRefreshBilling();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jevEnabled, user.id]);
  const ratchet = useRatchet({ userId: user.id, conversations: state.conversations, searchCloud: cachedSearchCloud, ask: ratchetAsk });
  const [claimsView, setClaimsView] = useState<{ id: string; focus: string | null } | null>(null);
  const [hiddenClaims, setHiddenClaims] = useState<Record<string, boolean>>({});
  const ratchetLoad = ratchet.load;
  // A document's checked claims load the first time it is the one being read.
  useEffect(() => {
    const conversation = state.conversations[activeConversation.id];
    if (conversation && (conversation.document || conversation.kind === "note")) ratchetLoad(activeConversation.id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConversation.id, ratchetLoad]);

  useEffect(() => {
    const mediaQuery = window.matchMedia(
      `(max-width: ${MOBILE_PANEL_RESIZE_BREAKPOINT_PX}px)`,
    );

    const syncViewport = () => {
      setIsMobileViewport(mediaQuery.matches);
    };

    syncViewport();
    mediaQuery.addEventListener("change", syncViewport);

    return () => {
      mediaQuery.removeEventListener("change", syncViewport);
    };
  }, []);

  useEffect(() => {
    if (!isMobileViewport || storageMode === "loading") {
      return;
    }

    setLeftSidebarOpen(false);
    setState((current) =>
      current.railOpen
        ? {
            ...current,
            railOpen: false,
          }
        : current,
    );
  }, [isMobileViewport, storageMode]);

  useEffect(() => {
    if (!mobilePanelsOpen) {
      return undefined;
    }

    function closeMobilePanels(event: KeyboardEvent) {
      if (event.key !== "Escape") {
        return;
      }

      setLeftSidebarOpen(false);
      setState((current) =>
        current.railOpen ? { ...current, railOpen: false } : current,
      );
    }

    document.addEventListener("keydown", closeMobilePanels);

    return () => {
      document.removeEventListener("keydown", closeMobilePanels);
    };
  }, [mobilePanelsOpen]);

  useEffect(() => {
    if (branchAccessEnabled || !state.railOpen) {
      return;
    }

    setState((current) =>
      current.railOpen ? { ...current, railOpen: false } : current,
    );
  }, [branchAccessEnabled, state.railOpen]);

  useEffect(() => {
    setRecentModelSelections(
      loadRecentModelSelections(recentModelSelectionsStorageKey),
    );
  }, [recentModelSelectionsStorageKey]);

  useEffect(() => {
    window.localStorage.setItem(
      recentModelSelectionsStorageKey,
      JSON.stringify(recentModelSelections),
    );
  }, [recentModelSelections, recentModelSelectionsStorageKey]);

  useEffect(() => {
    // Steps kept in a roadmap's page have a place on the map too, so theirs is kept with the documents'.
    const normalizedGraphLayouts = normalizeGraphLayouts(
      withPageStepDocuments(state.conversations),
      state.graphLayouts,
    );

    if (areGraphLayoutsEqual(state.graphLayouts, normalizedGraphLayouts)) {
      return;
    }

    setState((current) => ({
      ...current,
      graphLayouts: normalizedGraphLayouts,
    }));
  }, [state.conversations, state.graphLayouts]);

  useEffect(() => lockPageZoom(), []);

  // On phones the sidebar sits above everything, so a window opened from it
  // (profile, settings, inbox, import) would open hidden behind it.
  const sidebarModalOpen = profileModalOpen || captureInboxOpen || historyImportOpen;
  useEffect(() => {
    if (!isMobileViewport || !sidebarModalOpen) return;
    setLeftSidebarOpen(false);
    setState((current) => current.railOpen ? { ...current, railOpen: false } : current);
  }, [isMobileViewport, sidebarModalOpen]);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(
        LEFT_SIDEBAR_SESSION_KEY,
        leftSidebarOpen ? "true" : "false",
      );
    } catch {
      return;
    }
  }, [leftSidebarOpen]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        CHAT_PANEL_WIDTH_STORAGE_KEY,
        String(chatPanelWidth),
      );
    } catch {
      return;
    }
  }, [chatPanelWidth]);

  useEffect(() => {
    function stopChatPanelResize(event?: PointerEvent | Event) {
      const resizeState = panelResizeStateRef.current;

      if (!resizeState || (event instanceof PointerEvent && event.pointerId !== resizeState.pointerId)) {
        return;
      }

      const completed = event instanceof PointerEvent && event.type === "pointerup";
      if (completed) handleChatPanelResizePointerMove(event);
      panelResizeStateRef.current = null;
      setNoteSnapHint(null);
      // A note opened beside its page, dragged far enough, becomes the whole page or goes back to the margin.
      const snapped = completed && snapResizedNote(resizeState.conversationId, resizeState.requestedWidth ?? resizeState.latestWidth,
        event.clientX, resizeState.direction === -1);
      if (snapped) restorePanelWidthOverride(resizeState);
      else if (completed && resizeState.latestWidth !== resizeState.originWidth) {
        setState((current) => setDocumentWidth(current, resizeState.conversationId, resizeState.latestWidth));
      }
      if (!completed) pendingPanelResizeScroll.current = resizeState.startScrollLeft;
      if (!completed) restorePanelWidthOverride(resizeState);
      setIsResizingChatPanel(false);
      setResizingChatPanelConversationId(null);
      resizeState.handle.classList.remove("is-dragging");
      if (resizeState.handle.hasPointerCapture?.(resizeState.pointerId)) resizeState.handle.releasePointerCapture(resizeState.pointerId);
      document.body.style.cursor = resizeState.previousCursor;
      document.body.style.userSelect = resizeState.previousUserSelect;

    }

    function handleChatPanelResizePointerMove(event: PointerEvent) {
      const resizeState = panelResizeStateRef.current;

      if (!resizeState || event.pointerId !== resizeState.pointerId) {
        return;
      }

      event.preventDefault();
      const next = resizeChatPanel({
        width: resizeState.originWidth,
        delta: (event.clientX - resizeState.startClientX) * resizeState.direction * resizeState.scale,
        maxWidth: resizeState.maxWidth,
      });
      resizeState.latestWidth = next.width;
      resizeState.requestedWidth = resizeState.originWidth + (event.clientX - resizeState.startClientX) * resizeState.direction * resizeState.scale;
      showNoteSnapHint(resizeState.conversationId, resizeState.requestedWidth, event.clientX, resizeState.direction === -1);
      // In a horizontal flow, compensate scrolling when moving the left edge
      // so the document's opposite edge stays in place where the canvas allows.
      pendingPanelResizeScroll.current = resizeState.startScrollLeft
        + (resizeState.direction === -1 ? next.width - resizeState.originWidth : 0);
      setResizedPanelWidths((current) => ({
        ...current,
        [resizeState.conversationId]: next.width,
      }));
    }

    // A phone or tablet browser resizes the window as its toolbars slide away mid-drag; only a real change of width
    // (the window itself being resized) cancels the drag.
    function stopWhenWindowWidthChanges() {
      const resizeState = panelResizeStateRef.current;
      if (resizeState && Math.abs(window.innerWidth - resizeState.windowWidth) > 1) stopChatPanelResize();
    }

    function cancelWithEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || !panelResizeStateRef.current) return;
      event.preventDefault();
      stopChatPanelResize();
    }

    window.addEventListener("pointermove", handleChatPanelResizePointerMove);
    window.addEventListener("pointerup", stopChatPanelResize);
    window.addEventListener("pointercancel", stopChatPanelResize);
    window.addEventListener("lostpointercapture", stopChatPanelResize);
    window.addEventListener("blur", stopChatPanelResize);
    window.addEventListener("resize", stopWhenWindowWidthChanges);
    window.addEventListener("keydown", cancelWithEscape);

    return () => {
      window.removeEventListener("pointermove", handleChatPanelResizePointerMove);
      window.removeEventListener("pointerup", stopChatPanelResize);
      window.removeEventListener("pointercancel", stopChatPanelResize);
      window.removeEventListener("lostpointercapture", stopChatPanelResize);
      window.removeEventListener("blur", stopChatPanelResize);
      window.removeEventListener("resize", stopWhenWindowWidthChanges);
      window.removeEventListener("keydown", cancelWithEscape);
      const resizing = panelResizeStateRef.current;
      if (resizing) {
        panelResizeStateRef.current = null;
        resizing.handle.classList.remove("is-dragging");
        if (resizing.handle.hasPointerCapture?.(resizing.pointerId)) resizing.handle.releasePointerCapture(resizing.pointerId);
        document.body.style.cursor = resizing.previousCursor;
        document.body.style.userSelect = resizing.previousUserSelect;
      }
    };
  }, []);

  useEffect(() => {
    if (mainViewMode === "chat" || !panelResizeStateRef.current) {
      return;
    }

    const resizing = panelResizeStateRef.current;
    panelResizeStateRef.current = null;
    restorePanelWidthOverride(resizing);
    setIsResizingChatPanel(false);
    setResizingChatPanelConversationId(null);
    resizing.handle.classList.remove("is-dragging");
    if (resizing.handle.hasPointerCapture?.(resizing.pointerId)) resizing.handle.releasePointerCapture(resizing.pointerId);
    document.body.style.cursor = resizing.previousCursor;
    document.body.style.userSelect = resizing.previousUserSelect;
  }, [mainViewMode]);

  const sheetEdge: DocumentSheetEdge = getDocumentSheetEdge(isMobileViewport, window.innerWidth, window.innerHeight);
  // What the sheet is doing right now: as dragged, or as remembered but made to fit this window.
  const shownSheet = sheetDragging || !sheetArea ? sheet : fitDocumentSheet(sheet, sheetEdge, sheetArea.width, sheetArea.height);
  const showMapModal = shownSheet.mode !== "page" && mainViewMode === "chat";
  /** A board alone on a computer screen is the screen: its canvas reaches every edge and the header's buttons float on it. */
  const boardScreen = !isMobileViewport && !showMapModal && scrollingDocuments.length === 1 && !(maximizedDocument && maximizedIsPinned)
    && isBoardDocument(scrollingDocuments[0]);
  useBoardScreenClearance(canvasRef, boardScreen);
  const sheetMapBox = showMapModal && sheetArea ? getDocumentSheetMapBox(shownSheet, sheetEdge, sheetArea.width, sheetArea.height) : null;
  const mapModalBounds: CSSProperties | null = sheetMapBox && sheetArea
    ? { top: sheetArea.top + sheetMapBox.top, left: sheetArea.left + sheetMapBox.left, width: sheetMapBox.width, height: sheetMapBox.height } : null;
  const sheetDocked = showMapModal && shownSheet.mode === "docked";
  const sheetNarrowMap = sheetDocked && sheetEdge === "left" && shownSheet.size < SHEET_NARROW_MAP;

  useEffect(() => {
    if (mainViewMode !== "graph" && !showMapModal) {
      setGraphFocusRequest(null);
    }
  }, [mainViewMode, showMapModal]);

  // The document area sits below a header whose height varies, so its box is measured.
  useLayoutEffect(() => {
    if (mainViewMode !== "chat") return;
    function measure() {
      const section = canvasSectionRef.current?.getBoundingClientRect();
      const area = documentAreaRef.current?.getBoundingClientRect();
      if (!section || !area) return;
      const next = { top: Math.round(area.top - section.top), left: Math.round(area.left - section.left), width: Math.round(area.width), height: Math.round(area.height) };
      setSheetArea((current) => current && current.top === next.top && current.left === next.left && current.width === next.width && current.height === next.height ? current : next);
    }
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (canvasSectionRef.current) observer?.observe(canvasSectionRef.current);
    if (documentAreaRef.current) observer?.observe(documentAreaRef.current);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, [mainViewMode, isMobileViewport]);

  // Opening a roadmap's document shows the roadmap on the map beside it.
  const showOpenedRoadmap = useEffectEvent((id: string) => { if (mainViewMode === "chat" && isPathDocument(state.conversations[id])) showRoadmapOnMap(id); });
  useEffect(() => { showOpenedRoadmap(activeConversation.id); }, [activeConversation.id]);

  // The map follows the document you're reading, wherever you went from.
  const mapFollowIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!showMapModal) { mapFollowIdRef.current = null; return; }
    if (mapFollowIdRef.current === activeConversation.id) return;
    const first = mapFollowIdRef.current === null;
    mapFollowIdRef.current = activeConversation.id;
    // A step kept in this page was just opened from the map: the map stays on the step, not on the page it lives in.
    const step = openedPageStepRef.current;
    const followId = step && resolveMapTarget(step, state.conversations).id === activeConversation.id ? step : activeConversation.id;
    if (!first) setGraphFocusRequest({ conversationId: followId, requestId: ++graphFocusRequestCounterRef.current, keepViewMode: true });
  }, [showMapModal, activeConversation.id]);

  // Escape brings a sheet that was put away back as the page. In the split the map is part of the page
  // and Escape belongs to the document.
  useEffect(() => {
    if (!showMapModal || shownSheet.mode !== "map") return;
    function closeWithEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea, select, [contenteditable='true'], details[open], [role='menu']")) return;
      restSheet(PAGE_SHEET);
    }
    window.addEventListener("keydown", closeWithEscape);
    return () => window.removeEventListener("keydown", closeWithEscape);
  }, [showMapModal, shownSheet.mode]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchVariant("search");
        setSearchModalOpen(true);
      }
    }

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const openSearchFromShortcut = useEffectEvent(() => handleOpenSearch("switcher"));
  useEffect(() => {
    // The desktop app's File menu sends Cmd+O here, since its menu takes the key first.
    const openSwitcher = () => openSearchFromShortcut();
    window.addEventListener("margin:quick-switcher", openSwitcher);
    return () => window.removeEventListener("margin:quick-switcher", openSwitcher);
  }, []);
  useEffect(() => {
    function handleSearchShortcut(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.isComposing || event.key.toLowerCase() !== "o") return;
      // Capture before editor keymaps and suppress the browser's Open File action.
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) openSearchFromShortcut();
    }
    document.addEventListener("keydown", handleSearchShortcut, true);
    return () => document.removeEventListener("keydown", handleSearchShortcut, true);
  }, []);

  // ⌘J opens Ask at the right the way it was last used (this document or the whole vault), or closes it.
  useEffect(() => {
    function handleAskShortcut(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.isComposing || event.key.toLowerCase() !== "j") return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) toggleAskFromShortcut();
    }
    document.addEventListener("keydown", handleAskShortcut, true);
    return () => document.removeEventListener("keydown", handleAskShortcut, true);
  }, []);

  // Ctrl+Alt+arrows walk the graph: up to the parent, down to the first child, sideways to siblings.
  const walkDocumentGraph = useEffectEvent((key: string) => {
    if (mainViewMode !== "chat" || !documentNeighbors) return false;
    const { parent, siblings, index, children } = documentNeighbors;
    const target = key === "ArrowUp" ? parent : key === "ArrowDown" ? children[0]
      : key === "ArrowLeft" ? siblings[index - 1] : key === "ArrowRight" ? siblings[index + 1] : undefined;
    if (!target) return false;
    handleOpenNeighbor(target.id, key === "ArrowUp" ? "parent" : key === "ArrowDown" ? "child" : "sibling");
    return true;
  });
  useEffect(() => {
    function handleGraphWalk(event: KeyboardEvent) {
      if (!event.ctrlKey || !event.altKey || event.metaKey || event.shiftKey || event.isComposing || !event.key.startsWith("Arrow")) return;
      if (walkDocumentGraph(event.key)) { event.preventDefault(); event.stopPropagation(); }
    }
    document.addEventListener("keydown", handleGraphWalk, true);
    return () => document.removeEventListener("keydown", handleGraphWalk, true);
  }, []);

  const setViewFromShortcut = useEffectEvent((mode: MainViewMode) => {
    // Cmd+G shows or hides the map around the document.
    if (mode === "graph") { if (mainViewMode !== "chat") handleSetMainViewMode("graph"); else handleToggleDocumentMap(); return; }
    if (mode === "tiles" && !features.tiles) return;
    if (mode !== mainViewMode) handleSetMainViewMode(mode);
  });
  useEffect(() => {
    function handleViewShortcut(event: KeyboardEvent) {
      const mode = viewForShortcut(event);
      if (!mode) return;
      // Capture before editor keymaps; Cmd+G also stops the browser's Find next.
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) setViewFromShortcut(mode);
    }
    // The desktop app's View menu sends its picks here.
    function handleViewRequest(event: Event) {
      const mode = (event as CustomEvent).detail;
      if (mode === "chat" || mode === "tiles" || mode === "graph") setViewFromShortcut(mode);
    }
    document.addEventListener("keydown", handleViewShortcut, true);
    window.addEventListener("margin:set-view", handleViewRequest);
    return () => {
      document.removeEventListener("keydown", handleViewShortcut, true);
      window.removeEventListener("margin:set-view", handleViewRequest);
    };
  }, []);

  const [revealNotice, setRevealNotice] = useState<string | null>(null);
  /** Desktop app with its own vault folder: show a document's file in Finder or Explorer (none: open the folder). */
  function handleRevealInFolder(id?: string) {
    const conversation = id ? state.conversations[id] : undefined;
    void vault.revealInFolder?.(conversation).catch((error: unknown) => {
      setRevealNotice(error instanceof Error && error.message ? error.message : "The vault folder couldn’t be opened.");
    });
  }
  // The sidebar's ⋯ menu: Reveal in Finder for documents that already have a file in the vault folder.
  const sidebarRevealInFolder = vault.revealInFolder && vault.hasFolderFile ? {
    label: revealInFolderLabel(),
    canReveal: (id: string) => { const conversation = state.conversations[id]; return Boolean(conversation && vault.hasFolderFile?.(conversation)); },
    onReveal: (id: string) => handleRevealInFolder(id),
  } : undefined;
  // The app's File menu: Open Vault Folder, and Show Document in Finder for the document on screen.
  const handleVaultFolderMenu = useEffectEvent((action: unknown) => {
    if (action === "open-folder") handleRevealInFolder();
    else if (action === "reveal-document") handleRevealInFolder(activeConversation.id);
  });
  useEffect(() => {
    const listener = (event: Event) => handleVaultFolderMenu((event as CustomEvent).detail);
    window.addEventListener("margin:vault-folder", listener);
    return () => window.removeEventListener("margin:vault-folder", listener);
  }, []);

  const toggleSidebarFromShortcut = useEffectEvent(() => handleToggleLeftSidebar());
  useEffect(() => {
    function handleSidebarShortcut(event: KeyboardEvent) {
      // ⌘⇧B (Ctrl+Shift+B). Plain ⌘B is left alone, so the editor makes the selection bold.
      if (!isSidebarShortcut(event)) return;
      // Capture before editor keymaps so a document's keyboard handlers never swallow it,
      // and so the browser's own ⌘⇧B (the bookmarks bar) stays out of the way.
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) toggleSidebarFromShortcut();
    }
    document.addEventListener("keydown", handleSidebarShortcut, true);
    return () => document.removeEventListener("keydown", handleSidebarShortcut, true);
  }, []);

  // ⌥⌘T (Ctrl+Alt+T) turns Thinks with you on or off from anywhere, including the editor. The pill's dot shows it.
  useEffect(() => {
    function handleThinksShortcut(event: KeyboardEvent) {
      if (!isThinksShortcut(event)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      const aiBehaviour = readNotebookPrefs().aiBehaviour === "thinks" ? "asks" : "thinks";
      saveNotebookPrefs({ aiBehaviour });
      setUploadNotice({ message: aiBehaviour === "thinks" ? "Thinks with you is on: press Enter after a paragraph and the AI thinks along in the margin." : "Thinks with you is off: the AI only answers what you ask.", kind: "info" });
    }
    document.addEventListener("keydown", handleThinksShortcut, true);
    return () => document.removeEventListener("keydown", handleThinksShortcut, true);
  }, []);

  // F1 opens and closes Help, from anywhere including an editor.
  useEffect(() => {
    function handleHelpShortcut(event: KeyboardEvent) {
      if (event.key !== "F1" || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      if (!event.repeat) setHelpOpen((open) => !open);
    }
    document.addEventListener("keydown", handleHelpShortcut, true);
    return () => document.removeEventListener("keydown", handleHelpShortcut, true);
  }, []);

  // ⌃1–⌃9 go to a space in its listed order, ⌃0 to No space; ⌘D keeps the visiting document in the space you're in.
  const handleSpaceShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (event.altKey || event.shiftKey || event.isComposing) return false;
    if (event.ctrlKey && !event.metaKey && /^[0-9]$/.test(event.key)) {
      const digit = Number(event.key);
      const target = digit === 0 ? null : orderedSpaces[digit - 1]?.id;
      if (target === undefined) return false;
      if (!event.repeat) handleSwitchSession(target);
      return true;
    }
    const isKeep = (event.metaKey || event.ctrlKey) && !(event.metaKey && event.ctrlKey) && event.key.toLowerCase() === "d";
    if (isKeep && activeSpace && visitorRootIds.includes(activeRootId)) {
      if (!event.repeat) handleKeepInSpace(activeRootId);
      return true;
    }
    return false;
  });
  // ⌘⇧M a new margin note, ⌘⇧D a new side document, on the selection or the caret's paragraph of the focused page.
  const handleNewNoteShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (!(event.metaKey || event.ctrlKey) || (event.metaKey && event.ctrlKey) || !event.shiftKey || event.altKey || event.isComposing) return false;
    const key = event.key.toLowerCase();
    if (key !== "m" && key !== "d") return false;
    if (mainViewMode !== "chat" || !activeConversation || activeConversation.nodeType === "board") return false;
    if (!event.repeat) {
      if (key === "m") handleNewMarginNote(activeConversation.id);
      else handleNewSideDocument(activeConversation.id);
    }
    return true;
  });
  useEffect(() => {
    function listener(event: KeyboardEvent) {
      if (handleNewNoteShortcut(event)) { event.preventDefault(); event.stopPropagation(); }
    }
    document.addEventListener("keydown", listener, true);
    return () => document.removeEventListener("keydown", listener, true);
  }, []);
  useEffect(() => {
    function listener(event: KeyboardEvent) {
      // Capture before editor keymaps; a keep or a switch also stops the browser's bookmark and tab shortcuts.
      if (handleSpaceShortcut(event)) { event.preventDefault(); event.stopPropagation(); }
    }
    document.addEventListener("keydown", listener, true);
    return () => document.removeEventListener("keydown", listener, true);
  }, []);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || mainViewMode !== "chat") return;
    const measure = () => setCanvasWidth(canvas.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    // Its padding centers the document, so its content box stays the document's width while the canvas grows around it.
    observer.observe(canvas, { box: "border-box" });
    return () => observer.disconnect();
  }, [mainViewMode, vault.ready]);

  // Phone: which document of the sideways row is in view, for the dots under the title.
  const scrollingDocumentKey = scrollingDocuments.map((document) => document.id).join("|");
  const [phonePage, setPhonePage] = useState({ index: 0, count: 0 });
  const peekingRef = useRef(false);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || mainViewMode !== "chat" || !isMobileViewport) { setPhonePage({ index: 0, count: 0 }); return; }
    let frame = 0;
    let settle = 0;
    const pages = () => Array.from(canvas.querySelectorAll<HTMLElement>(":scope > [data-document-id]"));
    const measure = () => {
      frame = 0;
      const slots = pages();
      const origin = canvas.getBoundingClientRect().left - canvas.scrollLeft;
      const index = nearestPageIndex(slots.map((slot) => {
        const rect = slot.getBoundingClientRect();
        return { left: rect.left - origin, width: rect.width };
      }), canvas.scrollLeft, canvas.clientWidth);
      setPhonePage((current) => current.index === index && current.count === slots.length ? current : { index, count: slots.length });
      return slots[index]?.dataset.documentId;
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(() => { measure(); });
      window.clearTimeout(settle);
      // Once a slide comes to rest on another document, it becomes the focused one, so the title follows.
      settle = window.setTimeout(() => {
        if (peekingRef.current) return;
        const id = measure();
        if (id && id !== currentStateRef.current.activeConversationId && state.conversations[id]) handleFocusVisibleDocument(id);
      }, 180);
    };
    measure();
    canvas.addEventListener("scroll", onScroll, { passive: true });
    return () => { canvas.removeEventListener("scroll", onScroll); cancelAnimationFrame(frame); window.clearTimeout(settle); };
  }, [mainViewMode, isMobileViewport, vault.ready, scrollingDocumentKey, canvasWidth]);

  // Phone: a sideways swipe on the header (the title and its dots) moves between the documents of the row, following
  // the finger, and settles on the next or previous one. A swipe on the page itself brings in its margin notes instead
  // (DocumentMargin), so the page doesn't move the row (touch-action in document-workspace.css).
  const phonePageRef = useRef(phonePage);
  phonePageRef.current = phonePage;
  useEffect(() => {
    if (!isMobileViewport || mainViewMode !== "chat") return;
    let drag: { x: number; y: number; at: number; scroll: number; index: number; sliding: boolean } | null = null;
    const canvas = () => canvasRef.current;
    const slots = () => Array.from(canvas()?.querySelectorAll<HTMLElement>(":scope > [data-document-id]") ?? []);
    const inHeader = (target: EventTarget | null) => target instanceof Element
      && Boolean(target.closest(".document-workspace > .document-workspace-header"))
      && !target.closest("input, textarea, [contenteditable='true'], [role='menu'], [role='dialog'], .document-header-details");
    const down = (event: TouchEvent) => {
      const row = canvas();
      drag = null;
      if (!row || event.touches.length !== 1 || !inHeader(event.target) || phonePageRef.current.count < 2) return;
      drag = { x: event.touches[0].clientX, y: event.touches[0].clientY, at: event.timeStamp, scroll: row.scrollLeft, index: phonePageRef.current.index, sliding: false };
    };
    const move = (event: TouchEvent) => {
      const row = canvas();
      if (!drag || !row) return;
      const dx = event.touches[0].clientX - drag.x, dy = event.touches[0].clientY - drag.y;
      if (!drag.sliding) {
        if (Math.abs(dx) < 10) return;
        if (Math.abs(dx) < Math.abs(dy) * 1.2) { drag = null; return; }
        drag.sliding = true;
        row.style.scrollBehavior = "auto";
        row.style.scrollSnapType = "none";
      }
      row.scrollLeft = drag.scroll - dx;
    };
    const up = (event: TouchEvent) => {
      const row = canvas();
      const was = drag;
      drag = null;
      if (!was?.sliding || !row) return;
      const dx = (event.changedTouches[0]?.clientX ?? was.x) - was.x;
      const quick = event.timeStamp - was.at < 300 && Math.abs(dx) > 24;
      const pages = slots();
      const target = Math.min(pages.length - 1, Math.max(0, was.index + (dx < -60 || (quick && dx < 0) ? 1 : dx > 60 || (quick && dx > 0) ? -1 : 0)));
      const slot = pages[target];
      row.style.removeProperty("scroll-snap-type");
      row.style.removeProperty("scroll-behavior");
      if (slot) row.scrollTo({ left: row.scrollLeft + slot.getBoundingClientRect().left - row.getBoundingClientRect().left, behavior: "smooth" });
      if (target !== was.index) window.dispatchEvent(new Event(TITLE_SWIPE_EVENT));
      // The finger lifted off the title after a swipe: that isn't a tap on it.
      const swallow = (click: MouseEvent) => { click.stopPropagation(); click.preventDefault(); };
      window.addEventListener("click", swallow, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 400);
    };
    document.addEventListener("touchstart", down, { passive: true });
    document.addEventListener("touchmove", move, { passive: true });
    document.addEventListener("touchend", up, { passive: true });
    document.addEventListener("touchcancel", up, { passive: true });
    return () => {
      document.removeEventListener("touchstart", down);
      document.removeEventListener("touchmove", move);
      document.removeEventListener("touchend", up);
      document.removeEventListener("touchcancel", up);
    };
  }, [isMobileViewport, mainViewMode]);

  // The first time a phone shows a document with side documents, the next one peeks in from the edge once.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !isMobileViewport || mainViewMode !== "chat" || phonePage.count < 2 || sideDocPeekSeen()) return;
    const direction = sideDocPeekDirection(phonePage.count, phonePage.index);
    if (!direction) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { markSideDocPeekSeen(); return; }
    // Wait for the row to settle on the opened document, then slide the pages over and back with a CSS animation.
    const peekClass = direction > 0 ? "is-peeking-next" : "is-peeking-previous";
    let done = 0;
    const stop = () => {
      window.clearTimeout(done);
      peekingRef.current = false;
      canvas.classList.remove(peekClass);
      canvas.removeEventListener("touchstart", stop);
    };
    const delay = window.setTimeout(() => {
      markSideDocPeekSeen();
      peekingRef.current = true;
      canvas.style.setProperty("--peek-distance", `${Math.round(Math.min(84, canvas.clientWidth * 0.22))}px`);
      canvas.classList.add(peekClass);
      canvas.addEventListener("touchstart", stop, { passive: true, once: true });
      done = window.setTimeout(stop, 1400);
    }, 900);
    return () => { window.clearTimeout(delay); stop(); };
  }, [isMobileViewport, mainViewMode, phonePage.count > 1]);

  useEffect(() => {
    if (mainViewMode !== "chat" || !vault.ready || panelResizeStateRef.current || isResizingSidebar) return;
    if (suppressNextChatAutoCenterRef.current) {
      suppressNextChatAutoCenterRef.current = false;
      return;
    }
    if (pinnedDocumentIds.includes(state.activeConversationId)) return;

    const panel = panelRefs.current[state.activeConversationId];
    const notes = panel?.closest("[data-document-id]")?.nextElementSibling;
    if (panel && !isCompactDocument(activeConversation) && activeMarginNotesVisible && notes instanceof HTMLElement && notes.dataset.marginNotesFor === activeConversation.id && canvasRef.current) {
      const canvas = canvasRef.current;
      const panelBounds = panel.getBoundingClientRect();
      const groupWidth = notes.getBoundingClientRect().right - panelBounds.left;
      canvas.scrollTo({
        left: canvas.scrollLeft + panelBounds.left - canvas.getBoundingClientRect().left
          - Math.max(0, (canvas.clientWidth - groupWidth) / 2),
        behavior: "smooth",
      });
      return;
    }
    // A side document beside its source: show the pair together, or as much of the source as fits.
    const source = scrollingDocuments.length === 2 && scrollingDocuments[1].id === state.activeConversationId
      ? panelRefs.current[scrollingDocuments[0].id]?.closest<HTMLElement>("[data-document-id]") : null;
    const slot = panel?.closest<HTMLElement>("[data-document-id]");
    if (chatPanelLayout.fitsPair && source && slot && canvasRef.current) {
      const canvas = canvasRef.current;
      const canvasLeft = canvas.getBoundingClientRect().left;
      const left = source.getBoundingClientRect().left;
      const right = slot.getBoundingClientRect().right;
      const offset = right - left <= canvas.clientWidth
        ? left - canvasLeft - (canvas.clientWidth - (right - left)) / 2
        // Too wide for both: keep the source's text uncut and let the side document's edge go first.
        : Math.min(right - canvasLeft - canvas.clientWidth + 24, left - canvasLeft);
      canvas.scrollTo({ left: canvas.scrollLeft + offset, behavior: "smooth" });
      return;
    }
    panel?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
      inline: "center",
    });
  }, [mainViewMode, state.activeConversationId, canvasWidth, chatPanelLayout.width, chatPanelLayout.fitsPair, vault.ready, isResizingSidebar, documentFocusSequence, activeMarginNotesVisible]);

  useEffect(() => {
    if (!besideRequest || mainViewMode !== "chat") return;
    panelRefs.current[besideRequest.id]?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
  }, [besideRequest]);

  useEffect(() => {
    setActiveOutlineItemId((current) =>
      current && currentChatOutline.some((item) => item.id === current)
        ? current
        : currentChatOutline[0]?.id ?? null,
    );
  }, [activeConversation.id, currentChatOutlineKey]);

  const handleConversationCanvasWheel = useEffectEvent((event: WheelEvent) => {
    const canvas = canvasRef.current;
    const target = event.target;

    if (
      !canvas ||
      event.ctrlKey ||
      // A board or drawing pans and zooms itself, like the map: two-finger scrolls
      // carry a little sideways drift, which this listener would otherwise take.
      target instanceof Element && target.closest("select, .document-child-tabs-panel, .excalidraw") ||
      isProfileDialogWheelTarget(target)
    ) {
      return;
    }

    const deltaX = normalizeWheelDelta(
      event.deltaX,
      event.deltaMode,
      canvas.clientWidth,
    );
    const deltaY = normalizeWheelDelta(
      event.deltaY,
      event.deltaMode,
      canvas.clientHeight,
    );
    const horizontalDelta = getHorizontalWheelDelta({
      deltaX,
      deltaY,
      shiftKey: event.shiftKey,
    });

    // A block's own scrolling surface gets first refusal, including at its
    // boundaries. Otherwise the capture listener steals code/table scrolling
    // before the browser or editor can handle it.
    const block = target instanceof Element ? target.closest("[data-document-block-id]") : null;
    let blockSurface = block && target instanceof Element ? target : null;
    while (blockSurface && block?.contains(blockSurface)) {
      if (blockSurface instanceof HTMLElement) {
        const style = window.getComputedStyle(blockSurface);
        const scrollX = /^(auto|scroll|overlay)$/.test(style.overflowX)
          && blockSurface.scrollWidth > blockSurface.clientWidth;
        const scrollY = /^(auto|scroll|overlay)$/.test(style.overflowY)
          && blockSurface.scrollHeight > blockSurface.clientHeight;
        const blockDeltaX = normalizeWheelDelta(event.deltaX, event.deltaMode, blockSurface.clientWidth);
        const blockDeltaY = normalizeWheelDelta(event.deltaY, event.deltaMode, blockSurface.clientHeight);
        const blockHorizontalDelta = getHorizontalWheelDelta({
          deltaX: blockDeltaX,
          deltaY: event.shiftKey ? normalizeWheelDelta(event.deltaY, event.deltaMode, blockSurface.clientWidth) : blockDeltaY,
          shiftKey: event.shiftKey,
        });
        if ((scrollX && Math.abs(blockHorizontalDelta) >= 0.5)
          || (scrollY && !event.shiftKey && Math.abs(blockDeltaY) >= 0.5)) {
          event.preventDefault();
          event.stopPropagation();
          if (scrollX) blockSurface.scrollLeft = clamp(
            blockSurface.scrollLeft + (event.shiftKey ? blockHorizontalDelta : blockDeltaX),
            0, blockSurface.scrollWidth - blockSurface.clientWidth,
          );
          if (scrollY && !event.shiftKey) blockSurface.scrollTop = clamp(
            blockSurface.scrollTop + blockDeltaY, 0, blockSurface.scrollHeight - blockSurface.clientHeight,
          );
          return;
        }
      }
      blockSurface = blockSurface.parentElement;
    }

    if (Math.abs(horizontalDelta) < 0.5) {
      // Let ordinary vertical wheels use native scrolling. For a vertical
      // diagonal, discard X so it cannot chain sideways into the canvas,
      // including when the document has reached its top or bottom.
      if (deltaX === 0 || Math.abs(deltaY) < 0.5) return;
      event.preventDefault();
      event.stopPropagation();
      let element = target instanceof Element ? target : null;
      while (element && element !== canvas) {
        if (element instanceof HTMLElement) {
          const style = window.getComputedStyle(element);
          if (/^(auto|scroll|overlay)$/.test(style.overflowY)) {
            const nextScrollTop = clamp(
              element.scrollTop + normalizeWheelDelta(event.deltaY, event.deltaMode, element.clientHeight),
              0,
              Math.max(0, element.scrollHeight - element.clientHeight),
            );
            if (nextScrollTop !== element.scrollTop) {
              element.scrollTop = nextScrollTop;
              return;
            }
            if (style.overscrollBehaviorY === "contain" || style.overscrollBehaviorY === "none") return;
          }
        }
        element = element.parentElement;
      }
      return;
    }

    // The canvas owns horizontal gestures even when they begin over a chat's
    // vertically scrollable body or composer. Capturing and stopping the event
    // prevents nested surfaces from swallowing the gesture or scrolling
    // sideways independently.
    event.preventDefault();
    event.stopPropagation();

    const maxScrollLeft = Math.max(
      canvas.scrollWidth - canvas.clientWidth,
      0,
    );
    const nextScrollLeft = clamp(
      canvas.scrollLeft + horizontalDelta,
      0,
      maxScrollLeft,
    );

    if (nextScrollLeft === canvas.scrollLeft) {
      return;
    }

    canvas.scrollLeft = nextScrollLeft;
  });

  useEffect(() => {
    const canvas = canvasRef.current;

    if (mainViewMode !== "chat" || !canvas) {
      return undefined;
    }

    const handleWheel = (event: WheelEvent) => {
      handleConversationCanvasWheel(event);
    };

    canvas.addEventListener("wheel", handleWheel, {
      capture: true,
      passive: false,
    });

    return () => {
      canvas.removeEventListener("wheel", handleWheel, true);
    };
  }, [handleConversationCanvasWheel, mainViewMode, vault.ready]);

  useEffect(() => {
    if (!selectionDraft) {
      return undefined;
    }

    const selectedQuote = selectionDraft.quote;

    function handlePointerDown(event: PointerEvent) {
      const target = event.target as HTMLElement;

      if (selectionModelOpen || target.closest?.("[data-mobile-keyboard-toggle]") || toolbarRef.current?.contains(target)) {
        return;
      }

      // Native selection handles can target the text or a surrounding element.
      // Let the browser finish touch selection before deciding whether to clear it.
      if (isNativeSelectionInteraction(event, window.getSelection())) return;
      setSelectionDraft(null);
      window.getSelection()?.removeAllRanges();
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !selectionModelOpen) {
        setSelectionDraft(null);
        window.getSelection()?.removeAllRanges();
      }
    }

    function handleCopy(event: ClipboardEvent) {
      const activeElement = document.activeElement;
      const isEditingText =
        activeElement instanceof HTMLInputElement ||
        activeElement instanceof HTMLTextAreaElement ||
        (activeElement instanceof HTMLElement && activeElement.isContentEditable);

      if (
        writeSelectedQuoteToClipboard({
          clipboardData: event.clipboardData,
          isEditingText,
          quote: selectedQuote,
        })
      ) {
        event.preventDefault();
      }
    }

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("copy", handleCopy);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("copy", handleCopy);
    };
  }, [selectionDraft, selectionModelOpen]);

  useEffect(() => { setSelectionActionsExpanded(false); }, [selectionDraft?.conversationId, selectionDraft?.messageId, selectionDraft?.startOffset, selectionDraft?.endOffset]);

  useLayoutEffect(() => {
    if (!selectionDraft || !toolbarRef.current) {
      return;
    }
    const toolbar = toolbarRef.current;
    function measure() {
      const nextSize = { width: toolbar.offsetWidth, height: toolbar.scrollHeight };
      setToolbarSize((current) => current.width === nextSize.width && current.height === nextSize.height ? current : nextSize);
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, [selectionDraft, selectionIntent, selectionActionsExpanded]);

  useEffect(() => {
    if (mainViewMode !== "chat") {
      setConnections([]);
      setConnectorOcclusionRects([]);
      return;
    }

    let frame = 0;

    const requestUpdate = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        const nextConnections: ConnectionLine[] = [];
        const nextOcclusionRects: ConnectorOcclusionRect[] = [];
        const focusedConversation =
          state.conversations[state.activeConversationId];

        if (!focusedConversation) {
          setConnections(nextConnections);
          setConnectorOcclusionRects(nextOcclusionRects);
          return;
        }

        const layout = canvasRef.current?.closest<HTMLElement>(".document-workspace-layout");
        const layoutRect = getElementRect(layout ?? canvasRef.current);
        if (!layoutRect) return;
        const windowRect = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
        const workspaceRect = intersectConnectorRects(layoutRect, windowRect);
        if (!workspaceRect) return;
        // The overlay is fixed above the workspace. Mask every pixel occupied by
        // the dock, including its headers and gutters, for every dock orientation.
        const dockRects = Array.from(layout?.querySelectorAll(".document-workspace-dock") ?? [])
          .map((element) => getElementRect(element)).filter((rect): rect is DOMRect => Boolean(rect));
        nextOcclusionRects.push(...buildConnectorOcclusions(workspaceRect, dockRects, window.innerWidth, window.innerHeight));

        const panelViewports = new Map<string, ConnectorRect | null>();
        function endpoint(conversation: Conversation, element: Element | null | undefined, target: DocumentConnectorEndpoint["target"]): DocumentConnectorEndpoint {
          const panel = panelRefs.current[conversation.id];
          const panelRect = getElementRect(panel);
          const body = panel?.querySelector<HTMLElement>(".document-body") ?? panel;
          const inHeader = Boolean(element && panel?.contains(element) && !body?.contains(element));
          const viewportKey = `${conversation.id}:${inHeader ? "header" : "body"}`;
          if (!panelViewports.has(viewportKey)) {
            let viewport: ConnectorRect | null = workspaceRect;
            // Each document scrolls independently; a DOM rect alone does not
            // tell us whether its text is clipped by its body or the canvas.
            // Header controls are outside that scroller and remain visible.
            for (let ancestor: Element | null = (inHeader ? panel : body) ?? null; ancestor && viewport; ancestor = ancestor.parentElement) {
              const style = window.getComputedStyle(ancestor);
              const clipX = /(auto|scroll|hidden|clip)/.test(style.overflowX);
              const clipY = /(auto|scroll|hidden|clip)/.test(style.overflowY);
              if (!clipX && !clipY) continue;
              const rect = ancestor.getBoundingClientRect();
              viewport = intersectConnectorRects(viewport, {
                left: clipX ? rect.left : viewport.left,
                right: clipX ? rect.right : viewport.right,
                top: clipY ? rect.top : viewport.top,
                bottom: clipY ? rect.bottom : viewport.bottom,
              });
            }
            panelViewports.set(viewportKey, viewport);
          }
          const viewport = panelViewports.get(viewportKey) ?? null;
          const lineRects = element ? Array.from(element.getClientRects()).filter((rect) => rect.width > 0 && rect.height > 0) : [];
          const anchor = lineRects.filter((rect) => viewport && intersectConnectorRects(rect, viewport)).at(-1)
            ?? lineRects.at(-1) ?? getElementRect(element ?? null);
          const bodyRect = getElementRect(body);
          return { title: conversation.title || "Untitled document", target, panel: panelRect, viewport, anchor,
            markerViewport: viewport && bodyRect ? intersectConnectorRects(viewport, bodyRect) : viewport };
        }

        const passageAnchor = (conversationId: string, anchorId: string) =>
          findPassageAnchor(panelRefs.current[conversationId], anchorRefs.current[anchorId], anchorId);
        const sideDocumentOrigin = (conversationId: string) =>
          findSideDocumentOrigin(panelRefs.current[conversationId], branchOriginRefs.current[conversationId]);

        const minimizedNodeElements = Array.from(canvasRef.current?.querySelectorAll<HTMLElement>("[data-minimized-node-id]") ?? []);
        const activePath = getConversationPath(
          state.conversations,
          focusedConversation.id,
        );
        const activePathIds = new Set(
          activePath.map((conversation) => conversation.id),
        );

        for (const [pathIndex, parentConversation] of activePath.entries()) {
          const expandedChildId = activePath[pathIndex + 1]?.id ?? null;

          for (const childConversationId of parentConversation.childIds) {
            if (expandedChildId && childConversationId !== expandedChildId) {
              continue;
            }

            const childConversation =
              state.conversations[childConversationId];

            if (!childConversation?.branchAnchor) {
              continue;
            }
            // A note in its parent's margin sits beside its passage with its own short link.
            if (isCompactDocument(childConversation) && showsMarginInPanel(parentConversation)) continue;
            // A side document resting in its parent's margin (as a title, or open there) is tied to its passage by the margin.
            if (getMarginSideDocuments(parentConversation)?.resting.some((item) => item.id === childConversation.id)) continue;
            // A minimized child shown as a node beside its document gets its curve below.
            if (minimizedNodeElements.some((node) => node.dataset.minimizedNodeId === childConversation.id)) continue;

            const connection = buildDocumentConnector({
              id: `tree-${childConversation.id}`,
              source: endpoint(parentConversation, passageAnchor(parentConversation.id, childConversation.id), { conversationId: parentConversation.id, anchorId: childConversation.id }),
              target: endpoint(childConversation, sideDocumentOrigin(childConversation.id), { conversationId: childConversation.id }),
              active: activePathIds.has(childConversation.id),
            });
            if (connection) nextConnections.push(connection);
          }
        }

        // Minimized children drawn as nodes beside their document curve to them from their passage,
        // or from the document's header when they have none, like an open side document.
        for (const node of minimizedNodeElements) {
          const child = state.conversations[node.dataset.minimizedNodeId ?? ""];
          const parentConversation = child?.parentId ? state.conversations[child.parentId] : undefined;
          if (!child || !parentConversation) continue;
          const nodeRect = getElementRect(node);
          const listRect = getElementRect(node.closest(".minimized-child-nodes"));
          const viewport = nodeRect && listRect ? intersectConnectorRects(workspaceRect, listRect) : null;
          // A node's own children hang off its right edge, as on the map.
          const parentNode = node.dataset.minimizedNodeParent
            ? minimizedNodeElements.find((element) => element.dataset.minimizedNodeId === node.dataset.minimizedNodeParent) : undefined;
          if (parentNode) {
            const parentRect = getElementRect(parentNode);
            if (parentRect && nodeRect && viewport && intersectConnectorRects(parentRect, viewport) && intersectConnectorRects(nodeRect, viewport)) {
              nextConnections.push({ id: `minimized-${child.id}`, variant: "curve",
                active: node.closest<HTMLElement>("[data-document-id]")?.dataset.documentId === focusedConversation.id,
                start: { x: parentRect.right, y: parentRect.top + parentRect.height / 2 }, end: { x: nodeRect.left, y: nodeRect.top + nodeRect.height / 2 } });
            }
            continue;
          }
          if (node.dataset.minimizedNodeOpen && nodeRect && viewport && intersectConnectorRects(nodeRect, viewport)) {
            // The open side document's bubble joins the page beside it, so the source's curve stops at the bubble.
            const connection = buildDocumentConnector({
              id: `bubble-${child.id}`,
              source: { title: child.title || "Untitled document", target: { conversationId: parentConversation.id, anchorId: child.id }, panel: nodeRect, viewport, anchor: nodeRect, markerViewport: viewport },
              target: endpoint(child, sideDocumentOrigin(child.id), { conversationId: child.id }),
              active: activePathIds.has(child.id),
            });
            if (connection) nextConnections.push(connection);
          }
          const sourceElement = child.branchAnchor ? passageAnchor(parentConversation.id, child.id) : panelRefs.current[parentConversation.id]?.querySelector(".document-header");
          const connection = buildDocumentConnector({
            id: `minimized-${child.id}`,
            source: endpoint(parentConversation, sourceElement, { conversationId: parentConversation.id, anchorId: child.id }),
            target: { title: child.title || "Untitled document", target: { conversationId: child.id }, panel: nodeRect, viewport, anchor: nodeRect, markerViewport: viewport },
            active: parentConversation.id === focusedConversation.id,
          });
          if (connection) nextConnections.push(connection);
        }

        for (const conversation of Object.values(state.conversations)) {
          for (const link of conversation.document?.links ?? []) {
            const linked = getDocumentLinkTarget(link, state.conversations);
            if (!linked || link.sourceBlockId?.startsWith("detached:")) continue;
            const targetPanel = panelRefs.current[linked.conversation.id];
            if (!panelRefs.current[conversation.id] && !targetPanel) continue;
            const targetElement = link.targetBlockId
              ? Array.from(targetPanel?.querySelectorAll<HTMLElement>("[data-document-block-id]") ?? []).find((element) => element.dataset.documentBlockId === link.targetBlockId)
              : targetPanel?.querySelector(".document-header") ?? targetPanel?.querySelector("[data-document-block-id]") ?? targetPanel;
            const targetEndpoint = endpoint(linked.conversation, targetElement, { conversationId: linked.conversation.id, blockId: link.targetBlockId });
            if (linked.block) targetEndpoint.title = `${linked.conversation.title || "Untitled document"} · ${excerpt(linked.block.content.replace(/[#*_`]/g, ""), 48)}`;
            const connection = buildDocumentConnector({
              id: `link-${link.id}`,
              source: endpoint(conversation, passageAnchor(conversation.id, link.id), { conversationId: conversation.id, anchorId: link.id }),
              target: targetEndpoint,
              active: [conversation.id, linked.conversation.id].includes(state.activeConversationId),
            });
            if (connection) nextConnections.push(connection);
          }
        }

        // A [[link]] to a document open beside it curves from the link to that document, like a side document.
        const openPanelIds = Object.keys(panelRefs.current).filter((id) => panelRefs.current[id]?.isConnected && state.conversations[id]);
        if (openPanelIds.length > 1) {
          const resolveLink = linkResolverRef.current?.conversations === state.conversations ? linkResolverRef.current.resolve
            : (linkResolverRef.current = { conversations: state.conversations, resolve: createDocumentLinkResolver(state.conversations) }).resolve;
          const drawn = new Set(nextConnections.map((connection) => connection.id));
          for (const sourceId of openPanelIds) {
            const sourcePanel = panelRefs.current[sourceId]!;
            const seen = new Set<string>();
            for (const element of sourcePanel.querySelectorAll<HTMLElement>(".cm-lp-wikilink[data-note-target], .obsidian-wikilink[data-note-target]")) {
              const targetId = resolveLink(element.dataset.noteTarget ?? "");
              if (!targetId || targetId === sourceId || seen.has(targetId) || !openPanelIds.includes(targetId)) continue;
              // A side document already curves from its passage; one curve per pair.
              const target = state.conversations[targetId];
              if (target.parentId === sourceId && target.branchAnchor && drawn.has(`tree-${targetId}`)) continue;
              seen.add(targetId);
              const targetPanel = panelRefs.current[targetId];
              const connection = buildDocumentConnector({
                id: `wikilink-${sourceId}-${targetId}`,
                source: endpoint(state.conversations[sourceId], element, { conversationId: sourceId }),
                target: endpoint(target, targetPanel?.querySelector(".document-header") ?? targetPanel?.querySelector("[data-document-block-id]") ?? targetPanel, { conversationId: targetId }),
                active: [sourceId, targetId].includes(state.activeConversationId),
              });
              if (connection) nextConnections.push(connection);
            }
          }
        }

        for (const conversation of activePath) {
          const composerSurface = composerSurfaceRefs.current[conversation.id];
          const composerRect = getElementRect(composerSurface);

          if (!composerRect) {
            continue;
          }

          nextOcclusionRects.push({
            id: `composer-${conversation.id}`,
            x: composerRect.left - 2,
            y: composerRect.top - 2,
            width: composerRect.width + 4,
            height: composerRect.height + 4,
            radius: 30,
          });
        }

        setConnections((current) => JSON.stringify(current) === JSON.stringify(nextConnections) ? current : nextConnections);
        setConnectorOcclusionRects((current) => JSON.stringify(current) === JSON.stringify(nextOcclusionRects) ? current : nextOcclusionRects);
      });
    };

    requestUpdate();
    const layout = canvasRef.current?.closest<HTMLElement>(".document-workspace-layout");
    const resizeObserver = new ResizeObserver(requestUpdate);
    if (layout) resizeObserver.observe(layout);
    layout?.querySelectorAll(".document-workspace-dock, .document-workspace-scrolling, .document-body").forEach((element) => resizeObserver.observe(element));
    const mutationObserver = new MutationObserver(requestUpdate);
    if (layout) mutationObserver.observe(layout, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["data-annotation-branches"] });
    window.addEventListener("resize", requestUpdate);
    window.addEventListener("scroll", requestUpdate, true);
    canvasRef.current?.addEventListener("scroll", requestUpdate);

    return () => {
      window.cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener("resize", requestUpdate);
      window.removeEventListener("scroll", requestUpdate, true);
      canvasRef.current?.removeEventListener("scroll", requestUpdate);
    };
  }, [
    chatPanelWidth,
    chatPanelLayout.width,
    resizedPanelWidths,
    isMobileViewport,
    leftSidebarOpen,
    mainViewMode,
    state.activeConversationId,
    state.conversations,
    state.documentDock,
    scrollingDocumentId,
    state.railOpen,
  ]);

  function clearPanelWidthOverride(conversationId: string) {
    setResizedPanelWidths((current) => {
      if (!(conversationId in current)) return current;
      const next = { ...current };
      delete next[conversationId];
      return next;
    });
  }

  function restorePanelWidthOverride(resize: { conversationId: string; previousWidthOverride: number | undefined }) {
    if (resize.previousWidthOverride === undefined) clearPanelWidthOverride(resize.conversationId);
    else setResizedPanelWidths((current) => ({ ...current, [resize.conversationId]: resize.previousWidthOverride! }));
  }

  function handleResetChatPanelWidth(conversation: Conversation) {
    clearPanelWidthOverride(conversation.id);
    setState((current) => setDocumentWidth(current, conversation.id, undefined));
  }

  /**
   * `margin` is the line between the page and its margin: dragging it widens or narrows the page's text, and the
   * margin moves with it, the same as the right edge does.
   */
  function handleChatPanelResizePointerDown(
    conversationId: string,
    edge: "left" | "right" | "margin",
    event: ReactPointerEvent<HTMLDivElement>,
  ) {
    if (
      event.button !== 0 || !event.isPrimary ||
      window.matchMedia(
        `(max-width: ${MOBILE_PANEL_RESIZE_BREAKPOINT_PX}px)`,
      ).matches
    ) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    const conversation = state.conversations[conversationId];
    if (!conversation) return;
    const info = getPanelResizeInfo(conversation);
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Window listeners also cover uncaptured pointers. */ }
    // A frame centered in the canvas grows on both sides, so each edge moves half as far as the width changes.
    const frame = event.currentTarget.closest(".conversation-tree-expanded")?.getBoundingClientRect();
    const canvas = canvasRef.current?.getBoundingClientRect();
    const centered = Boolean(frame && canvas && frame.left - canvas.left > 4 && canvas.right - frame.right > 4
      && Math.abs((frame.left - canvas.left) - (canvas.right - frame.right)) < 4);

    panelResizeStateRef.current = {
      conversationId,
      originWidth: info.width,
      previousWidthOverride: resizedPanelWidths[conversationId],
      latestWidth: info.width,
      startClientX: event.clientX,
      direction: edge === "left" ? -1 : 1,
      scale: centered ? 2 : 1,
      startScrollLeft: canvasRef.current?.scrollLeft ?? 0,
      maxWidth: info.maxWidth,
      pointerId: event.pointerId,
      handle: event.currentTarget,
      windowWidth: window.innerWidth,
      previousCursor: document.body.style.cursor,
      previousUserSelect: document.body.style.userSelect,
    };
    event.currentTarget.classList.add("is-dragging");
    setIsResizingChatPanel(true);
    setResizingChatPanelConversationId(conversationId);
    document.body.style.setProperty("cursor", "col-resize");
    document.body.style.setProperty("user-select", "none");
  }

  function handleChatPanelResizeKeyDown(
    conversation: Conversation,
    edge: "left" | "right" | "margin",
    event: ReactKeyboardEvent<HTMLDivElement>,
  ) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const info = getPanelResizeInfo(conversation);
    const delta = event.key === "Home" ? -info.maxWidth
      : event.key === "End" ? info.maxWidth
        : (event.key === "ArrowRight" ? 1 : -1) * (edge === "left" ? -1 : 1) * CHAT_PANEL_KEYBOARD_STEP_PX;
    const next = resizeChatPanel({ ...info, delta });
    pendingPanelResizeScroll.current = (canvasRef.current?.scrollLeft ?? 0)
      + (edge === "left" ? next.width - info.width : 0);
    setResizedPanelWidths((current) => ({ ...current, [conversation.id]: next.width }));
    setState((current) => setDocumentWidth(current, conversation.id, next.width));
  }

  function handleDraftChange(conversationId: string, value: string) {
    setDrafts((current) => ({
      ...current,
      [conversationId]: value,
    }));
  }

  function appendAssistantMessage(conversationId: string, content: string) {
    const assistantMessage: Message = {
      id: createId("message"),
      role: "assistant",
      content,
      createdAt: new Date().toISOString(),
    };

    typingProgressByMessageIdRef.current[assistantMessage.id] = 0;
    setTypingMessageIds((current) => ({
      ...current,
      [assistantMessage.id]: true,
    }));

    setState((current) => appendMessage(current, conversationId, assistantMessage));
  }

  function appendAssistantDelta(conversationId: string, messageId: string, contentDelta: string, createdAt: string) {
    setState((current) => {
      const next = appendMessageDelta(current, conversationId, messageId, contentDelta, createdAt);
      const conversation = next.conversations[conversationId];
      const generation = conversation?.document?.generations.find((item) => item.messageId === messageId);
      if (!generation?.acceptedAt) return next;
      const blocks = conversation.document!.blocks.map((block) => generation.blockIds.includes(block.id)
        ? { ...block, content: block.content + contentDelta, updatedAt: createdAt } : block);
      return { ...next, conversations: { ...next.conversations, [conversationId]: { ...conversation, document: { ...conversation.document!, blocks } } } };
    });
  }

  function retractAssistantText(conversationId: string, messageId: string, text: string) {
    setState((current) => {
      const next = retractMessageText(current, conversationId, messageId, text);
      const conversation = next.conversations[conversationId];
      const generation = conversation?.document?.generations.find((item) => item.messageId === messageId);
      if (!generation?.acceptedAt) return next;
      const blocks = conversation.document!.blocks.map((block) => generation.blockIds.includes(block.id) && block.content.endsWith(text)
        ? { ...block, content: block.content.slice(0, -text.length) } : block);
      return { ...next, conversations: { ...next.conversations, [conversationId]: { ...conversation, document: { ...conversation.document!, blocks } } } };
    });
  }

  function replaceDocumentConversation(current: AppState, updated: Conversation): AppState {
    const before = current.conversations[updated.id];
    if (!before) return current;
    const keptBlockIds = new Set(updated.document?.blocks.map((item) => item.id));
    const messageIds = new Set(updated.messages.map((message) => message.id));
    const archived = getEditableDocument(before).blocks
      .filter((block) => !block.sourceMessageId && !keptBlockIds.has(block.id)
        && block.content.trim() && !messageIds.has(`document:${block.id}`))
      .map((block) => ({ id: `document:${block.id}`, role: "user" as const, content: block.content, createdAt: block.createdAt }));
    const conversation = remapDocumentLinks(before, { ...updated, messages: [...updated.messages, ...archived] });
    const conversations = { ...current.conversations, [updated.id]: {
      ...conversation,
      notes: conversation.notes?.map((note) => remapDocumentAnchor(note, before, conversation)),
    } };
    for (const child of Object.values(conversations)) {
      if (child.branchAnchor?.sourceConversationId === updated.id) {
        conversations[child.id] = { ...child, branchAnchor: remapDocumentAnchor(child.branchAnchor, before, conversation) };
      }
    }
    return { ...current, conversations };
  }

  function handleDocumentChange(conversationId: string, document: EditableDocument) {
    setState((current) => {
      const conversation = current.conversations[conversationId];
      if (!conversation) return current;
      if (conversation.document) {
        const streaming = new Set(conversation.document.generations.filter((generation)=>generation.status === "streaming" && chatExecutions.has(conversationId)).flatMap((generation)=>generation.blockIds));
        document = {...document,
          links: conversation.document.links,
          // AI text still arriving keeps the person's edits and every word written since the editor last showed it.
          blocks:document.blocks.map((block)=>{
            const stored = streaming.has(block.id) ? conversation.document!.blocks.find((item)=>item.id===block.id) : undefined;
            if (!stored) return block;
            const content = mergeStreamingEdit(block, stored);
            return content === stored.content ? stored : { ...block, content };
          }),
          prompts:conversation.document.prompts,
          generations: conversation.document.generations.map((generation) => ({
            ...remapDocumentReplacement(generation, conversation.document!.blocks, document.blocks),
            blockIds: document.blocks.filter((block) => block.generationId === generation.id).map((block) => block.id),
          })),
        };
      }
      const updated = { ...conversation, document, updatedAt: new Date().toISOString() };
      const next = replaceDocumentConversation(current, updated);
      currentStateRef.current = next;
      return next;
    });
    scheduleDocumentTitle(conversationId);
  }

  suggestDocumentTitleRef.current = (conversationId) => {
    const conversation = currentStateRef.current.conversations[conversationId];
    if (!conversation || !isPlaceholderDocumentTitle(conversation.title)) return null;
    const markdown = getEditableDocumentText(conversation);
    const local = suggestLocalDocumentTitle(markdown);
    if (!local) return null;
    const content = markdown.replace(/\s+/gu, " ").trim().slice(0, MAX_DOCUMENT_TITLE_CONTENT_LENGTH);
    // A few words are their own best name; only longer text is worth asking AI about.
    if (isHiddenFromAI(conversation) || content.length < 40) return { local, ai: null };
    return { local, ai: () => {
      const cached = suggestedDocumentTitles.current.get(conversationId);
      if (cached?.content === content) return cached.title;
      const title = requestDocumentTitle({ ai: normalizeAISettings(conversation.ai), content, expectedUserId: user.id })
        .finally(() => { void onRefreshBilling(); });
      suggestedDocumentTitles.current.set(conversationId, { content, title });
      title.catch(() => { if (suggestedDocumentTitles.current.get(conversationId)?.title === title) suggestedDocumentTitles.current.delete(conversationId); });
      return title;
    } };
  };

  /** A first line this short reads as a title; a longer one is a sentence, kept only until AI names the page. */
  const FIRST_LINE_TITLE_MAX = 60;
  function scheduleDocumentTitle(conversationId: string) {
    if (documentTitleRequests.current.has(conversationId)) return;
    clearTimeout(documentTitleTimers.current.get(conversationId));
    documentTitleTimers.current.set(conversationId, setTimeout(() => {
      documentTitleTimers.current.delete(conversationId);
      let conversation = currentStateRef.current.conversations[conversationId];
      // An untitled page takes its first line as its name while you write, like Notes. A short first line
      // that you've moved on from is the name for good; a long one stands in until AI can name the page.
      if (conversation?.document && !isMarginNoteDocument(conversation)
        && (isPlaceholderDocumentTitle(conversation.title) || provisionalDocumentTitles.current.get(conversationId) === conversation.title)) {
        const firstLine = suggestLocalDocumentTitle(getEditableDocumentText(conversation));
        const movedOn = conversation.document.blocks.filter((block) => block.content.trim()).length > 1;
        if (firstLine && firstLine !== conversation.title) {
          const named = { ...conversation, title: firstLine };
          setState((current) => {
            const target = current.conversations[conversationId];
            if (!target || target.title !== conversation!.title) return current;
            return { ...current, conversations: { ...current.conversations, [conversationId]: { ...target, title: firstLine } } };
          });
          conversation = named;
        }
        if (firstLine && movedOn && firstLine.length <= FIRST_LINE_TITLE_MAX) {
          provisionalDocumentTitles.current.delete(conversationId);
          return;
        }
        if (firstLine) provisionalDocumentTitles.current.set(conversationId, firstLine);
      }
      // A margin note is named from a sentence or two, so its pill and its open view show a real name.
      const content = conversation && getDocumentTitleSource(conversation, provisionalDocumentTitles.current.get(conversationId),
        isMarginNoteDocument(conversation) ? MIN_MARGIN_NOTE_TITLE_CONTENT_LENGTH : undefined);
      if (!conversation || !content) return;
      const placeholderTitle = conversation.title;
      const applyTitle = (title: string) => setState((current) => {
        const target = current.conversations[conversationId];
        // Never replace a title the user typed while the request was running.
        if (!target || target.title !== placeholderTitle) return current;
        const plainTitle = toPlainDocumentTitle(title, 80);
        if (!plainTitle) return current;
        provisionalDocumentTitles.current.delete(conversationId);
        return { ...current, conversations: { ...current.conversations, [conversationId]: { ...target, title: plainTitle } } };
      });
      // Without AI the document still gets a name: its first heading or sentence.
      const applyLocalTitle = () => {
        const latest = currentStateRef.current.conversations[conversationId];
        const local = latest ? suggestLocalDocumentTitle(getEditableDocumentText(latest)) : "";
        if (local) applyTitle(local);
      };
      // One attempt per document per session, so a failing provider is not retried on every keystroke.
      documentTitleRequests.current.add(conversationId);
      const canUseAI = user.role === "admin" || user.billing.hasAccess || user.apiKeys.hasAny;
      if (isHiddenFromAI(conversation) || !canUseAI) {
        applyLocalTitle();
        return;
      }
      void requestDocumentTitle({ ai: normalizeAISettings(conversation.ai), content, expectedUserId: user.id })
        .then(applyTitle, applyLocalTitle)
        .finally(() => { void onRefreshBilling(); });
    }, DOCUMENT_TITLE_IDLE_MS));
  }

  function handleMoveDocumentBlock(sourceId: string, blockId: string, targetId: string, beforeBlockId: string | null) {
    const updatedAt = new Date().toISOString();
    const movedBlockId = createId("block");
    setState((current) => {
      const next = transferDocumentBlock(current, sourceId, blockId, targetId, beforeBlockId, updatedAt, movedBlockId);
      if (next === current) return current;
      const focused = focusDocument(next, targetId);
      pendingMovedBlockFocus.current = { conversationId: targetId, blockId: movedBlockId };
      currentStateRef.current = focused;
      return focused;
    });
    setSelectionDraft((current) => current?.conversationId === sourceId && current.sourceBlockId === blockId ? null : current);
  }

  function handleDocumentSubmit(conversationId: string, request: DocumentAIRequest): boolean {
    const source = currentStateRef.current.conversations[conversationId];
    if (!source || !request.prompt.trim() || chatExecutions.has(conversationId)) return false;
    if (isHiddenFromAI(source)) {
      setDocumentErrors((current) => ({ ...current, [conversationId]: HIDDEN_FROM_AI_MESSAGE }));
      return false;
    }
    const now = new Date().toISOString();
    const originalDocument = getEditableDocument(source);
    const sourceBlock = originalDocument.blocks.find((block) => block.id === request.blockId);
    const rerun = originalDocument.generations.find((generation) => generation.id === request.rerunGenerationId);
    if (!rerun && sourceBlock && request.sourceContent !== undefined && request.sourceContent !== sourceBlock.content) {
      const mapped=remapDocumentRange(request.sourceContent,sourceBlock.content,request.from,request.to);
      if(!mapped){setDocumentErrors((current)=>({...current,[conversationId]:"The passage changed while the prompt was open. Select it again to choose the insertion point."}));return false;}
      request={...request,from:mapped.from,to:mapped.to};
    }
    // A side document about the whole page (Summarize into a side doc) needs no place in it: a PDF has no paragraphs to point at.
    const wholePage = request.destination === "side" && !request.quote?.trim() && !request.blockId;
    if (!rerun && !wholePage && (!sourceBlock || request.from < 0 || request.to < request.from || request.to > sourceBlock.content.length)) {
      setDocumentErrors((current) => ({ ...current, [conversationId]: "That insertion point changed. Place the cursor again and retry." }));
      return false;
    }
    const priorPrompt = rerun && originalDocument.prompts.find((prompt) => prompt.id === rerun.promptId);
    const selectedQuote = request.quote || priorPrompt?.selection?.quote;
    const userMessage: Message = { id: createId("message"), role: "user", content: request.prompt.trim(), createdAt: now };
    const messageId = createId("message");
    const generationId = createId("generation");
    const promptId = createId("prompt");
    const outputBlockId = createId("block");
    let target = source;
    if (request.destination === "margin") {
      // Question this: the reply becomes a margin note beside the passage, as if the user had added a note there.
      if (!sourceBlock || !selectedQuote?.trim() || request.to <= request.from) {
        setDocumentErrors((current) => ({ ...current, [conversationId]: "Select a passage in this document to question it." }));
        return false;
      }
      const noteId = createId("document");
      const note = createMarginDocument({ ...source, document: originalDocument }, { id: noteId, content: "", kind: "comment",
        sourceMessageId: null, sourceBlockId: sourceBlock.id, startOffset: request.from, endOffset: request.to, quote: selectedQuote,
        createdAt: now, updatedAt: now });
      target = { ...note, title: excerpt(selectedQuote.trim().replace(/\s+/g, " "), 52) || note.title,
        document: { ...note.document!, blocks: [] } };
    } else if (request.destination === "side") {
      target = {
        id: createId("conversation"), kind: "chat", title: request.title?.trim() || excerpt(request.prompt.trim(), 52), parentId: source.id,
        serviceId: source.serviceId, modelId: source.modelId, ai: source.ai, documents: [...(source.documents ?? [])],
        branchAnchor: selectedQuote && sourceBlock ? { id: createId("anchor"), sourceConversationId: source.id,
          sourceMessageId: sourceBlock.sourceMessageId ?? `document:${sourceBlock.id}`, sourceBlockId: sourceBlock.id,
          startOffset: request.from, endOffset: request.to, quote: selectedQuote, prompt: userMessage.content, createdAt: now } : null,
        childIds: [], messages: [], notes: [], createdAt: now, updatedAt: now,
        document: {schemaVersion:1,blocks:[],prompts:[],generations:[]},
      };
    }
    const promptRecord = { id: promptId, content: userMessage.content, sourceMessageId: userMessage.id, createdAt: now,
      serviceId: target.serviceId, modelId: target.modelId, ai: target.ai,
      ...(selectedQuote ? { selection: priorPrompt?.selection ?? { blockId: request.blockId, from: request.from, to: request.to, quote: selectedQuote } } : {}) };
    const newDocument = request.destination === "side" || request.destination === "margin";
    // A diagram from Visualize goes under the passage's paragraph, not into the middle of its sentence.
    const insertion = newDocument ? { blockId: null, offset: 0 }
      : request.visualize && sourceBlock ? { blockId: request.blockId, offset: sourceBlock.content.length }
      : { blockId: request.blockId, offset: request.replaceSelection ? request.from : request.to,
        ...(request.replaceSelection ? { replaceTo: request.to } : {}) };
    const generation: DocumentGeneration = { id: generationId, promptId, messageId, createdAt: now,
      serviceId: target.serviceId, modelId: target.modelId, ai: target.ai, status: "streaming", blockIds: rerun ? [] : [outputBlockId],
      ...(rerun ? {alternativeOf: rerun.id} : {acceptedAt: now}), insertion,
      ...(request.replaceSelection && sourceBlock ? {replacement: {blockId:sourceBlock.id,offset:request.from,content:sourceBlock.content.slice(request.from,request.to),authorship:getDocumentBlockAuthorship(sourceBlock,source.messages)}} : {}) };
    let prepared: Conversation = { ...target, messages: [...target.messages, userMessage], updatedAt: now,
      title: isPlaceholderDocumentTitle(target.title) ? excerpt(userMessage.content, 52) : target.title,
      document: { ...getEditableDocument(target), prompts: [...getEditableDocument(target).prompts, promptRecord], generations: [...getEditableDocument(target).generations, generation] } };
    if (!rerun) prepared = insertDocumentBlock(prepared, { id: outputBlockId, kind: "markdown", content: "", authorship: "ai", createdAt: now, updatedAt: now, sourceMessageId: messageId, generationId }, insertion, now);
    const targetId = prepared.id;
    // On the device before anything else happens with it: if the page is closed before the answer is saved, the next start still has the question.
    if (!request.background) { saveTextDraft(selectionPromptKey(source.id), ""); saveTextDraft(documentPromptKey(source.id), ""); }
    if (!request.background) rememberAsk({ documentId: source.id, documentTitle: source.title, targetId, messageId: userMessage.id, prompt: userMessage.content,
      ...(selectedQuote ? { quote: selectedQuote } : {}),
      request: { blockId: request.blockId, from: request.from, to: request.to, quote: request.quote, destination: request.destination,
        replaceSelection: request.replaceSelection, title: request.title, agent: request.agent, visualize: request.visualize } });
    if (request.destination !== "margin" && !request.title && (prepared.title !== target.title || request.destination === "side")) provisionalDocumentTitles.current.set(targetId, prepared.title);
    setDocumentErrors((current) => ({...current,[conversationId]:"",[targetId]:""}));
    setState((current) => {
      const sourceSnapshot = sourceBlock && !sourceBlock.sourceMessageId && sourceBlock.content.trim() && !source.messages.some((message)=>message.id===`document:${sourceBlock.id}`)
        ? [{id:`document:${sourceBlock.id}`,role:"user" as const,content:sourceBlock.content,createdAt:sourceBlock.createdAt}] : [];
      const base = newDocument ? { ...current, conversations: { ...current.conversations, [source.id]: { ...current.conversations[source.id], messages:[...source.messages,...sourceSnapshot], document: originalDocument } } } : current;
      // A question lands in the margin without taking the reader away from the page.
      const next = request.destination === "margin" ? addChildConversation(base, prepared)
        : request.destination === "side" ? addChildConversation(base, prepared, {activate:true})
        : replaceDocumentConversation(current, prepared);
      currentStateRef.current = next;
      return next;
    });
    if (request.destination === "margin") setClosedMarginNotes((current) => ({ ...current, [source.id]: false }));
    if (!request.background) {
      setSelectionDraft(null);
      window.getSelection()?.removeAllRanges();
    }
    // Asked from a note beside a game: the question carries what the game shows at this moment.
    const besideNow = pageBesideNow(source.id);
    const buildRequestMessage = async () => buildDocumentAIMessage(source, userMessage, selectedQuote, { replaceSelection: request.replaceSelection,
      instruction: documentAIInstruction(currentStateRef.current.conversations, source),
      // An answer in a side document is a direct explanation in every AI behaviour; it helps the user think the
      // question through only when they ask for that. Text written into the page gets neither.
      thinkOnRequest: request.destination === "side", beside: await besideNow,
      // A line in a note on a note: the page and the notes above it, so the reply keeps to what the user set out to work out.
      thread: request.destination === "margin" ? thinkingThread(currentStateRef.current.conversations, source) : null,
      roadmap: roadmapOutline(source, currentStateRef.current.conversations) });
    // A diagram the AI rewrites stays one Mermaid fence, whatever words come with it.
    const diagramReply = request.destination === "inline" && (request.visualize || request.replaceSelection && isMermaidDiagramPassage(selectedQuote));
    chatExecutions.start({ conversationId: targetId, messageId, createdAt: now,
      request: async (onDelta, signal, onMetadata, onAgentEvent) => { const requestMessage = await buildRequestMessage(); return requestChatReply({
        ...prepareAIContext(currentStateRef.current.conversations, target, [requestMessage]),
        ai: withJevConsent(request.agent ? { ...normalizeAISettings(target.ai), agent: true } : target.ai, jevEnabled), expectedUserId: user.id,
        conversation: await conversationRequestPayload(currentStateRef.current.conversations, target), messages: [requestMessage],
        modelId: target.modelId, serviceId: target.serviceId, onDelta, onMetadata, signal, acceptsDocuments: true,
        // Agent mode may ask a question or draft changes; both are shown under the reply in this document.
        acceptsQuestions: true, acceptsProposals: true, sourceDocumentId: source.id,
        ...(request.agentAnswer ? { agentAnswer: request.agentAnswer } : {}),
        // Pages agent mode imports become documents beside the one the user asked from.
        onAgentEvent: (event) => {
          if (event.type !== "documents") { onAgentEvent(event); return; }
          let created: ImportedImageSource[] | null = null;
          // The same ids on every run of the updater, so the pictures land in the documents React keeps.
          const ids: string[] = [];
          setState((current) => {
            let used = 0;
            const imported = addImportedWebDocuments(current, source.id, event.documents, { createId: (prefix) => (ids[used++] ??= createId(prefix)) });
            created = importedImageSources(imported.state, imported.createdIds);
            currentStateRef.current = imported.state;
            return imported.state;
          });
          // The pages' pictures are saved into the vault beside their text, once React has created the documents.
          const saveImages = (tries: number) => window.setTimeout(() => {
            if (!created) { if (tries < 40) saveImages(tries + 1); return; }
            if (!created.length) return;
            void saveImportedImages({
              documents: created, media: vault.media,
              fetchImage: (url) => fetchImportImage(url, { expectedUserId: user.id }),
              update: (change) => setState((current) => {
                const next = change(current);
                currentStateRef.current = next;
                return next;
              }),
            }).catch(() => undefined);
          }, tries ? 50 : 0);
          saveImages(0);
        },
      }); },
      onError(error) {
        if (isApiErrorStatus(error,401)) onAuthExpired();
        else if (isApiErrorStatus(error,402)) onBillingRequired(getErrorText(error,"Add money to continue using hosted AI."));
        setDocumentErrors((current) => ({...current,[targetId]:getErrorText(error,"AI could not finish. Open the prompt icon to try again.")}));
      },
      onFinish(status) {
        setState((current) => {
          const conversation = current.conversations[targetId];
          if (!conversation?.document) return current;
          const streamed = conversation.document.blocks.find((block)=>block.id===outputBlockId);
          const output = streamed && diagramReply && status === "complete" && streamed.content.trim()
            // Visualize may answer with a stepped grid; anything else it sends is kept as one Mermaid diagram.
            ? {...streamed,content:(request.visualize && stepGridReply(streamed.content)) || mermaidDiagramReply(streamed.content)} : streamed;
          const parts = output?.content ? splitDocumentMarkdown(output.content) : [];
          const completedBlocks = output && parts.length > 1 ? parts.map((content,index)=>({...output,id:index ? `${outputBlockId}:part:${index}` : outputBlockId,content})) : output ? [output] : [];
          // A margin question is named by the question the AI asked, not by the reader's own passage.
          const question = request.destination === "margin" && status === "complete" && conversation.title === target.title && output?.content
            ? toPlainDocumentTitle(output.content.split("\n").find((line) => line.trim()) ?? "", 80) : "";
          return {...current,conversations:{...current.conversations,[targetId]:{...conversation,...(question ? {title:question} : {}),document:{...conversation.document,
            blocks:completedBlocks.length ? conversation.document.blocks.flatMap((block)=>block.id===outputBlockId?completedBlocks:[block]):conversation.document.blocks,
            generations:conversation.document.generations.map((item)=>item.id===generationId?{...item,status,...(completedBlocks.length ? {blockIds:completedBlocks.map((block)=>block.id)} : {})}:item),
          }}}};
        });
        // Title the document from its prompt and the AI's answer, not just the prompt excerpt.
        if (status === "complete" && request.destination !== "margin") scheduleDocumentTitle(targetId);
        void onRefreshBilling();
      },
    });
    return true;
  }

  /**
   * Asks the AI to change a diagram open in the Edit diagram dialog and returns its new Mermaid text.
   * The dialog shows the result; nothing reaches the document until the user saves the diagram.
   */
  async function handleAskDiagram(conversationId: string, request: DiagramAIRequest): Promise<string> {
    return requestMermaidDiagram(conversationId, request.prompt.trim(), request.signal,
      (conversation, prompt) => buildDiagramAIMessage(conversation, prompt, request, documentAIInstruction(currentStateRef.current.conversations, conversation)));
  }

  /** One question from a board: a note to answer, a diagram to draw again or something about one box. Billed like any Ask AI. */
  async function handleAskBoard(conversationId: string, request: BoardAsk): Promise<BoardAnswer> {
    const conversations = currentStateRef.current.conversations;
    const board = conversations[conversationId];
    if (!board) throw new Error("This document is no longer open.");
    if (isHiddenFromAI(board)) throw new Error(HIDDEN_FROM_AI_MESSAGE);
    const model = request.model ?? { serviceId: board.serviceId, modelId: board.modelId };
    // "Just the note" leaves out the pages this board hangs under; "my vault" searches it as the whole-vault setting does.
    const conversation: Conversation = { ...board, ...model, ...(request.reads === "note" ? { parentId: null } : {}),
      ai: { ...normalizeAISettings(board.ai), agent: false, agentAuto: false,
        ...(request.reads === "note" ? { contextScope: "conversation" as const } : request.reads === "vault" ? { contextScope: "workspace" as const } : {}) } };
    const prompt: Message = { id: createId("message"), role: "user", content: request.note, createdAt: new Date().toISOString() };
    const message = buildBoardMessage(conversation, prompt, request, documentAIInstruction(conversations, board));
    let written = "";
    try {
      const { reply, metadata } = await requestChatReply({
        ...prepareAIContext(conversations, conversation, [message]),
        ai: withJevConsent(conversation.ai, jevEnabled), expectedUserId: user.id,
        conversation: await conversationRequestPayload(conversations, conversation), messages: [message],
        ...model, signal: request.signal, ...(request.onText ? { onDelta: (delta: string) => { written += delta; request.onText!(written); } } : {}),
      });
      const used = metadata?.execution?.model ?? metadata?.model ?? model.modelId;
      const usage = metadata?.execution?.usage;
      const costMicros = usage?.inputCostMicros !== undefined && usage.outputCostMicros !== undefined ? usage.inputCostMicros + usage.outputCostMicros : undefined;
      return { reply, model, ...(costMicros ? { costMicros } : {}),
        modelLabel: getBackendServiceModel(metadata?.resolvedServiceId ?? model.serviceId, used)?.label ?? getBackendServiceModel(model.serviceId, model.modelId)?.label ?? used };
    } catch (error) {
      if (isApiErrorStatus(error, 401)) onAuthExpired();
      else if (isApiErrorStatus(error, 402)) onBillingRequired(getErrorText(error, "Add money to continue using hosted AI."));
      throw error;
    } finally {
      void onRefreshBilling();
    }
  }

  /** Documents about the same thing as some words on a board: by meaning with a cloud vault, else by shared words. */
  async function findBoardNotes(boardId: string, text: string, signal?: AbortSignal): Promise<BoardLink[]> {
    const conversations = currentStateRef.current.conversations;
    const found = new Map<string, string>();
    // A link's title becomes words on the board, which the AI reads, so hidden documents stay out.
    const add = (id: string, title: string) => { if (id !== boardId && !found.has(id) && !(conversations[id] && isHiddenFromAI(conversations[id]))) found.set(id, title || "Untitled"); };
    const passages: Array<{ id: string; title: string }> = [];
    if (cachedSearchCloud) await cachedSearchCloud(text, { limit: 8, signal }, (event) => {
      if (event.type === "found") { for (const item of event.documents) if (!item.hiddenFromAI) add(item.id, conversations[item.id]?.title ?? item.title); }
      else if (event.type === "related") passages.push(...event.results.map((passage) => ({ id: passage.attachedTo ?? passage.id, title: passage.title })));
    }).catch(() => undefined);
    // Only documents on this device: for the others, a passage doesn't say whether they are hidden from AI.
    for (const { id } of passages) if (conversations[id]) add(id, conversations[id].title);
    if (!found.size) for (const note of notesSharingWords(text, Object.values(conversations).filter((item) => !item.noteChat && !isBoardDocument(item) && !isHiddenFromAI(item))
      .map((item) => ({ id: item.id, title: item.title, text: getEditableDocumentText(item) })), 4)) add(note.id, note.title);
    return [...found].slice(0, 4).map(([id, title]) => ({ title, url: boardDocumentLink(id) }));
  }

  function boardActionsFor(conversation: Conversation): BoardActions {
    return {
      boardId: conversation.id,
      readBoard: () => { const board = currentStateRef.current.conversations[conversation.id]; return board ? findBoardBlock(getEditableDocument(board).blocks)?.content ?? null : null; },
      writeBoard: (markdown) => {
        const board = currentStateRef.current.conversations[conversation.id];
        if (!board) return;
        const document = getEditableDocument(board), block = findBoardBlock(document.blocks);
        if (!block) return;
        // At once, so a second answer landing right after this one starts from it.
        flushSync(() => handleDocumentChange(board.id, { ...document, blocks: document.blocks.map((item) => item.id === block.id ? { ...item, content: markdown, updatedAt: new Date().toISOString() } : item) }));
      },
      documentModel: { serviceId: conversation.serviceId, modelId: conversation.modelId }, recentModels: recentModelSelections,
      ask: (request) => handleAskBoard(conversation.id, request),
      findNotes: (text, signal) => findBoardNotes(conversation.id, text, signal),
      findArticles: async (text, signal) => (await searchWikipediaTopics(text, signal)).flatMap((topic) => topic.wikipediaUrl ? [{ title: `${topic.label} (Wikipedia)`, url: topic.wikipediaUrl }] : []),
      openDocument: (id) => openRelatedDocument(id, "beside"),
      askAbout: (question) => {
        // The Ask box reads its unsent text when it opens, so an open one is closed first.
        flushSync(() => { setNoteChatFor(null); setVaultAnswer(null); });
        saveTextDraft(`${storageUserId}:ask-note:${conversation.id}`, question);
        rememberAskScope("note");
        setNoteChatFor(conversation.id);
      },
      instruction: conversation.aiInstruction ?? "",
      onInstruction: (text) => handleSetAIInstruction(conversation.id, text),
    };
  }

  const [lessonDialog, setLessonDialog] = useState<{ fromId: string | null } | null>(null);

  /** Language learning mode: the document's pair of languages is saved on it, so it opens this way next time. */
  function handleLanguageLearningChange(conversationId: string, pair: LanguagePair | null) {
    setState((current) => {
      const conversation = current.conversations[conversationId];
      if (!conversation) return current;
      const same = pair ? conversation.languageLearning?.target === pair.target && conversation.languageLearning?.base === pair.base : !conversation.languageLearning;
      if (same) return current;
      const { languageLearning: _previous, ...rest } = conversation;
      const next = { ...current, conversations: { ...current.conversations, [conversationId]: { ...rest, ...(pair ? { languageLearning: pair } : {}), updatedAt: new Date().toISOString() } } };
      currentStateRef.current = next;
      return next;
    });
  }

  /** What tapped or selected text means: one short model call with only the text and its sentence, nothing else from the vault. */
  /** Asks the AI what a word means. A lesson in the library (no document) uses the open document's model. */
  async function handleLookUpMeaning(conversationId: string | null, request: LookupRequest, signal: AbortSignal, onPartial?: (partial: PartialLookup) => void): Promise<LookupAnswer> {
    const current = currentStateRef.current;
    const conversation = current.conversations[conversationId ?? current.activeConversationId] ?? Object.values(current.conversations)[0];
    if (!conversation) throw new Error("This document is no longer open.");
    if (conversationId && isHiddenFromAI(conversation)) throw new Error(HIDDEN_FROM_AI_MESSAGE);
    let written = "";
    const reply = await askAIOnce(conversation, "Look up a meaning", buildLookupMessages(request, createId), signal, "fast",
      onPartial ? (delta: string) => { written += delta; onPartial(partialLookupReply(written)); } : undefined);
    return parseLookupReply(reply, request.pair);
  }

  /** One AI answer outside any document's history, with the model of `conversation`. */
  async function askAIOnce(conversation: Conversation, title: string, messages: Message[], signal: AbortSignal, mode?: "fast", onDelta?: (delta: string) => void): Promise<string> {
    const asking = createMainConversation({ id: createId("conversation"), createdAt: new Date().toISOString(), serviceId: conversation.serviceId, modelId: conversation.modelId });
    asking.title = title;
    try {
      const settings = normalizeAISettings(conversation.ai);
      const { reply } = await requestChatReply({
        ai: { ...settings, mode: mode ?? settings.mode, contextScope: "conversation", agent: false, agentAuto: false, selectedConversationIds: [] },
        workspaceContext: [], workspaceContextTruncated: false, expectedUserId: user.id,
        conversation: getConversationRequestPayload({}, asking), messages,
        modelId: conversation.modelId, serviceId: conversation.serviceId, signal,
        ...(onDelta ? { onDelta } : {}),
      });
      return reply;
    } catch (error) {
      if (isApiErrorStatus(error, 401)) onAuthExpired();
      else if (isApiErrorStatus(error, 402)) onBillingRequired(getErrorText(error, "Add money to continue using hosted AI."));
      throw error;
    } finally {
      void onRefreshBilling();
    }
  }

  /**
   * Makes a document to read in Language learning mode and opens it: written by the AI, retold from
   * the open document, taken from a web page, or written down from a recording line by line.
   */
  async function handleCreateLesson(fromId: string | null, request: LessonRequest, { signal, onProgress }: { signal: AbortSignal; onProgress: (text: string) => void }) {
    const pair = request.pair;
    let title = "";
    let content = "";
    try {
      if (request.kind === "link") {
        onProgress("Reading the page…");
        const page = await requestLessonPage(request.url, { expectedUserId: user.id, signal });
        title = page.title;
        content = pageLessonText(page);
      } else if (request.kind === "audio") {
        onProgress("Opening the recording…");
        const samples = await decodeLessonAudio(request.file);
        signal.throwIfAborted();
        const segments = await transcribeLesson(samples, LESSON_AUDIO_RATE,
          (wav, pieceSignal) => requestDictationTranscript(new Blob([wav as BlobPart], { type: "audio/wav" }), { expectedUserId: user.id, signal: pieceSignal, language: pair.target }),
          { signal, onProgress: (done, total) => onProgress(`Writing down what it says… ${done} of ${total}`) });
        if (!segments.length) throw new Error("No speech was found in that recording.");
        signal.throwIfAborted();
        onProgress("Saving the recording…");
        // Saved only once it has been written down, so a failed try leaves nothing behind.
        const embed = await vault.media.save(request.file);
        title = request.file.name.replace(/\.[a-z0-9]{2,5}$/iu, "").replace(/[_-]+/gu, " ").trim();
        content = lessonMarkdown(embed, segments);
      } else {
        const from = fromId ? currentStateRef.current.conversations[fromId] : undefined;
        if (request.kind === "document" && (!from || isHiddenFromAI(from))) throw new Error(from ? HIDDEN_FROM_AI_MESSAGE : "That document is no longer open.");
        const settings = from ?? currentStateRef.current.conversations[currentStateRef.current.activeConversationId];
        const serviceId = settings?.serviceId ?? currentStateRef.current.defaultServiceId;
        const modelId = settings?.modelId ?? currentStateRef.current.defaultModelId;
        const ask = createMainConversation({ id: createId("conversation"), createdAt: new Date().toISOString(), serviceId, modelId });
        ask.title = "Write a language lesson";
        onProgress(request.kind === "ai" ? "Writing your lesson…" : "Retelling your document…");
        const { reply } = await requestChatReply({
          ai: { ...normalizeAISettings(settings?.ai), mode: "fast", contextScope: "conversation", agent: false, agentAuto: false, selectedConversationIds: [] },
          workspaceContext: [], workspaceContextTruncated: false, expectedUserId: user.id,
          conversation: getConversationRequestPayload({}, ask), modelId, serviceId, signal,
          messages: buildLessonMessages(request.kind === "ai" ? { kind: "ai", topic: request.topic, level: request.level }
            : { kind: "document", title: from!.title || "Untitled", text: getEditableDocumentText(from!), level: request.level }, pair, createId),
        });
        ({ title, text: content } = parseLessonReply(reply));
      }
    } catch (error) {
      if (isApiErrorStatus(error, 401)) onAuthExpired();
      else if (isApiErrorStatus(error, 402)) onBillingRequired(getErrorText(error, "Add money to continue using hosted AI."));
      throw error;
    } finally {
      if (request.kind !== "link") void onRefreshBilling();
    }
    signal.throwIfAborted();
    rememberLanguagePair(pair);
    const note = { id: createId("note-conversation"), noteId: createId("note"), createdAt: new Date().toISOString(), title: (title || "Lesson").slice(0, 100), content };
    setState((current) => {
      const made = createMapNote(current, note);
      const lesson = made.conversations[note.id];
      if (!lesson) return current;
      const next = { ...made, conversations: { ...made.conversations, [note.id]: { ...lesson, languageLearning: pair } } };
      currentStateRef.current = next;
      return next;
    });
    handleSelectConversation(note.id);
  }

  /** The document a language's saved meanings go in ("Spanish words"), if there is one. */
  function findWordsDeck(conversations: Record<string, Conversation>, target: string): Conversation | null {
    const title = wordsDeckTitle(target);
    return Object.values(conversations).find((conversation) => conversation.title === title && !conversation.vaultFile && !conversation.noteChat) ?? null;
  }

  /** A saved meaning becomes a flashcard line in that language's words document, made the first time. */
  function handleSaveMeaning(saved: SavedMeaning): string {
    const title = wordsDeckTitle(saved.pair.target);
    // The card asks from the language being learned: a line in the reader's own language is turned around.
    const [front, back] = saved.from === saved.pair.base ? [saved.meaning, saved.text] : [saved.text, saved.meaning];
    const line = meaningCardLine(front, back, saved.from === saved.pair.base ? "" : saved.sentence);
    const now = new Date().toISOString();
    const deck = findWordsDeck(currentStateRef.current.conversations, saved.pair.target);
    const fresh = deck ? null : { id: createId("note-conversation"), noteId: createId("note"), title, createdAt: now };
    setState((current) => {
      const existing = findWordsDeck(current.conversations, saved.pair.target);
      // The words document is made beside the lesson without opening it: the reader stays where they are.
      const base = existing || !fresh ? current
        : { ...createMapNote(current, { ...fresh, content: "" }), activeConversationId: current.activeConversationId, rootId: current.rootId };
      const conversation = existing ?? (fresh ? base.conversations[fresh.id] : undefined);
      if (!conversation) return current;
      const blocks = getEditableDocument(conversation).blocks;
      const empty = blocks.length === 1 && !blocks[0].content.trim() ? blocks[0] : null;
      // A meaning saved again for the same text replaces its card instead of adding a second one.
      const wanted = line.slice(0, line.indexOf("**", 2) + 2).toLowerCase();
      const had = blocks.find((item) => item.content.split("\n").some((row) => row.toLowerCase().startsWith(wanted)));
      const block = { id: createId("block"), kind: "markdown" as const, content: line, createdAt: now, updatedAt: now, authorship: "user" as const };
      const withCard = had
        ? { ...conversation, document: { ...getEditableDocument(conversation), blocks: blocks.map((item) => item.id === had.id
          ? { ...item, content: item.content.split("\n").map((row) => row.toLowerCase().startsWith(wanted) ? line : row).join("\n"), updatedAt: now } : item) }, updatedAt: now }
        : empty
        ? { ...conversation, document: { ...getEditableDocument(conversation), blocks: [{ ...empty, content: line, updatedAt: now }] }, updatedAt: now }
        : insertDocumentBlock(conversation, block, undefined, now);
      const next = { ...base, conversations: { ...base.conversations, [conversation.id]: withCard } };
      currentStateRef.current = next;
      return next;
    });
    return title;
  }

  /** Other documents whose text has this word or phrase, for a term's card. */
  /** Writes lesson text with the AI (simplifying a lesson to the learner's level), with the open document's model. */
  async function handleWriteLesson(prompt: string, signal: AbortSignal): Promise<string> {
    const current = currentStateRef.current;
    const conversation = current.conversations[current.activeConversationId] ?? Object.values(current.conversations)[0];
    if (!conversation) throw new Error("Open a document first, so the AI knows which model to use.");
    const now = new Date().toISOString();
    return askAIOnce(conversation, "Write a lesson", [
      { id: createId("message"), role: "system", content: "You rewrite reading lessons for language learners. You answer with the lesson text only.", createdAt: now },
      { id: createId("message"), role: "user", content: prompt, createdAt: now },
    ], signal);
  }

  /** What the reader needs for a lesson in the library: the same lookups, word list and study counts as a document. */
  function lessonLearning(pair: LanguagePair, lessonId: string): DocumentLanguageLearning {
    return {
      pair, onChange: () => undefined,
      lookUp: (request, signal, onPartial) => handleLookUpMeaning(null, request, signal, onPartial),
      dictionary: (request, signal) => requestLanguageLookup({ term: request.term, sentence: request.sentence, src: request.pair.target, tgt: request.pair.base, expectedUserId: user.id, signal }),
      save: handleSaveMeaning, savedMeaning: savedMeaningFor,
      docId: `lesson:${lessonId}`, terms: languageTerms.terms, setTerm: languageTerms.setTerm, setTerms: languageTerms.setTerms,
      recordStudy: (event) => studyQueue(user.id).add({ ...event, lessonId: event.lessonId ?? lessonId, lang: pair.target }),
      aiAllowed: true, mentions: documentsMentioning,
      openDocument: (id) => { setLanguageLibraryOpen(false); handleSelectConversation(id); },
    };
  }

  function documentsMentioning(text: string): Array<{ id: string; title: string }> {
    const wanted = text.trim().toLocaleLowerCase();
    if (wanted.length < 2) return [];
    const found: Array<{ id: string; title: string }> = [];
    for (const conversation of Object.values(currentStateRef.current.conversations)) {
      if (!conversation.document || conversation.noteChat) continue;
      if (!getEditableDocumentText(conversation).toLocaleLowerCase().includes(wanted)) continue;
      found.push({ id: conversation.id, title: conversation.title || "Untitled" });
      if (found.length >= 6) break;
    }
    return found;
  }

  function savedMeaningFor(text: string, pair: LanguagePair): string | null {
    const deck = findWordsDeck(currentStateRef.current.conversations, pair.target);
    return deck ? savedMeaningIn(getEditableDocumentText(deck), text) : null;
  }

  /** One model call that must come back as a Mermaid diagram, billed and checked like any Ask AI. */
  async function requestMermaidDiagram(conversationId: string, text: string, signal: AbortSignal | undefined,
    build: (conversation: Conversation, prompt: Message) => Message): Promise<string> {
    const conversation = currentStateRef.current.conversations[conversationId];
    if (!conversation) throw new Error("This document is no longer open.");
    if (isHiddenFromAI(conversation)) throw new Error(HIDDEN_FROM_AI_MESSAGE);
    const prompt: Message = { id: createId("message"), role: "user", content: text, createdAt: new Date().toISOString() };
    const message = build(conversation, prompt);
    try {
      const { reply } = await requestChatReply({
        ...prepareAIContext(currentStateRef.current.conversations, conversation, [message]),
        ai: withJevConsent(conversation.ai, jevEnabled), expectedUserId: user.id,
        conversation: await conversationRequestPayload(currentStateRef.current.conversations, conversation), messages: [message],
        modelId: conversation.modelId, serviceId: conversation.serviceId, signal,
      });
      const source = findMermaidFences(mermaidDiagramReply(reply))[0]?.source.trim();
      if (!source) throw new Error("The AI didn't send back a diagram. Try asking another way.");
      return source;
    } catch (error) {
      if (isApiErrorStatus(error, 401)) onAuthExpired();
      else if (isApiErrorStatus(error, 402)) onBillingRequired(getErrorText(error, "Add money to continue using hosted AI."));
      throw error;
    } finally {
      void onRefreshBilling();
    }
  }

  function handleAcceptDocumentVersion(conversationId: string, generationId: string) {
    setState((current) => {
      const conversation = current.conversations[conversationId];
      if (!conversation || chatExecutions.has(conversationId)) return current;
      const updated = acceptDocumentVersion(conversation, generationId);
      if (updated === conversation) return current;
      const next = replaceDocumentConversation(current, updated);
      currentStateRef.current = next;
      return next;
    });
  }

  function handleCreateAIChildNodes(conversationId: string, proposals: AIChildNodeProposal[]) {
    setState((current) => {
      const next = addAIChildNodes(current, conversationId, proposals, { createId }).state;
      currentStateRef.current = next;
      return next;
    });
  }

  function handleUndoDocumentInsertion(conversationId: string, generationId: string) {
    setState((current) => {
      const conversation = current.conversations[conversationId];
      if (!conversation || chatExecutions.has(conversationId)) return current;
      const updated = undoDocumentInsertion(conversation, generationId);
      if (updated === conversation) return current;
      const next = replaceDocumentConversation(current, updated);
      currentStateRef.current = next;
      return next;
    });
  }

  function handleDeleteDocumentPrompt(conversationId: string, promptId: string) {
    setState((current) => {
      const conversation = current.conversations[conversationId];
      if (!conversation) return current;
      const updated = removeDocumentPrompt(conversation, promptId);
      if (updated === conversation) return current;
      const next = replaceDocumentConversation(current, updated);
      currentStateRef.current = next;
      return next;
    });
  }

  function saveExecutionDetails(conversationId: string, messageId: string, execution: AIExecutionRecord) {
    setState((current) => {
      const conversation = current.conversations[conversationId];
      if (!conversation?.messages.some((message) => message.id === messageId)) return current;
      return { ...current, conversations: { ...current.conversations, [conversationId]: {
        ...conversation, messages: conversation.messages.map((message) => message.id === messageId ? { ...message, execution } : message),
      } } };
    });
  }

  /**
   * Approve, dismiss or undo one change Agent mode proposed in the reply `messageId`. Returns why it
   * couldn't be done, or null. The decision is saved on the reply, so it shows the same after reload.
   */
  function handleAgentProposal(conversationId: string, messageId: string, proposalId: string, action: "approve" | "dismiss" | "undo"): string | null {
    const execution = currentStateRef.current.conversations[conversationId]?.messages.find((message) => message.id === messageId)?.execution;
    const proposal = execution?.agent?.proposals?.find((candidate) => candidate.id === proposalId);
    if (!execution || !proposal) return "This proposal is no longer available.";
    /** Saves the decision on the reply, in the same state update as the change it decides. */
    const decide = (current: AppState, update: Parameters<typeof withProposalUpdate>[2]): AppState => {
      const conversation = current.conversations[conversationId];
      const message = conversation?.messages.find((candidate) => candidate.id === messageId);
      if (!conversation || !message?.execution) return current;
      return { ...current, conversations: { ...current.conversations, [conversationId]: { ...conversation, updatedAt: new Date().toISOString(),
        messages: conversation.messages.map((candidate) => candidate === message ? { ...candidate, execution: withProposalUpdate(message.execution!, proposalId, update) } : candidate) } } };
    };
    const commit = (change: (current: AppState) => AppState | null, update: Parameters<typeof withProposalUpdate>[2]) => setState((current) => {
      const changed = change(current);
      if (!changed) return current;
      const next = decide(changed, update);
      currentStateRef.current = next;
      return next;
    });
    if (action === "dismiss") { commit((current) => current, { status: "dismissed" }); return null; }
    if (proposal.kind === "edit") {
      if (action === "undo" && !canUndoProposal(proposal)) return "This change can't be undone from here.";
      const target = currentStateRef.current.conversations[proposal.documentId];
      if (!target) return `Open \u201c${proposal.documentTitle || "that document"}\u201d first, then try again.`;
      if (chatExecutions.has(target.id)) return "AI is still writing in that document. Try again when it finishes.";
      const [find, replace] = action === "undo" ? undoEditArguments(proposal) : [proposal.find, proposal.replace];
      const updatedAt = new Date().toISOString();
      const checked = applyTextEdit(target, find, replace, updatedAt);
      if (checked === "missing") return action === "undo" ? "The changed text has been edited since, so it can't be undone automatically." : "That text has changed since the agent read it, so the edit can't be applied.";
      if (checked === "ambiguous") return "That text now appears more than once in the document, so the edit can't tell where to go.";
      // Approving several at once runs each update on the last one's result, so each edit is applied to the latest text.
      commit((current) => {
        const conversation = current.conversations[proposal.documentId];
        const updated = conversation ? applyTextEdit(conversation, find, replace, updatedAt) : "missing";
        return typeof updated === "string" ? null : replaceDocumentConversation(current, updated);
      }, action === "undo" ? {} : { status: "approved" });
      return null;
    }
    if (action === "undo") return "This change can't be undone from here.";
    if (proposal.kind === "roadmap") {
      if (!currentStateRef.current.conversations[proposal.roadmapId]) return `Open \u201c${proposal.roadmapTitle || "the roadmap"}\u201d first, then try again.`;
      const ids = roadmapDraftIds(proposal, createId);
      const cloudIds = new Set((vault.cloudDocuments ?? []).map((entry) => entry.id));
      const updatedAt = new Date().toISOString();
      const before = currentStateRef.current;
      const preview = applyRoadmapDraft(before, proposal, ids, { updatedAt, known: (id) => cloudIds.has(id) });
      if (proposal.revise ? !preview : !preview?.added) return proposal.revise ? "The roadmap has changed since AI read it, so this change can't be applied. Try again."
        : "None of the documents this roadmap cites are in your vault any more.";
      if (!preview) return null;
      commit((current) => applyRoadmapDraft(current, proposal, ids, { updatedAt, known: (id) => cloudIds.has(id) })?.state ?? null, { status: "approved" });
      // The draft goes straight in; Undo takes the whole draft back out, new notes included.
      const changed = Object.keys(preview.state.conversations).filter((id) => preview.state.conversations[id] !== before.conversations[id]);
      mapUndoRef.current = (current) => {
        const at = new Date().toISOString();
        let next = current;
        for (const id of changed) {
          if (before.conversations[id] || !next.conversations[id]) continue;
          next = removeMapNote(next, id, createMainConversation({ id: createId("conversation"), modelId: next.defaultModelId, serviceId: next.defaultServiceId }));
        }
        const conversations = { ...next.conversations };
        for (const id of changed) {
          const old = before.conversations[id];
          if (old && conversations[id]) conversations[id] = { ...old, childIds: conversations[id].childIds.filter((child) => Boolean(conversations[child])), updatedAt: at };
        }
        return { ...next, conversations };
      };
      const steps = proposal.stages.reduce((sum, stage) => sum + stage.steps.length, 0);
      if (proposal.revise) {
        const removed = "removed" in preview ? preview.removed : 0;
        const parts = [preview.added ? `${preview.added} added` : "", removed ? `${removed} taken off` : ""].filter(Boolean);
        setMapEditMessage(`Changed “${proposal.roadmapTitle || "the roadmap"}”${proposal.summary ? `: ${proposal.summary}` : ""}${parts.length ? ` (${parts.join(", ")})` : ""}.`);
        return null;
      }
      setMapEditMessage(`Added “${proposal.roadmapTitle || proposal.goal}”: ${steps} step${steps === 1 ? "" : "s"}${preview.written ? `, ${preview.written} kept in the roadmap's own page` : ""}.`);
      return null;
    }
    if (!currentStateRef.current.conversations[proposal.parentId]) return `Open \u201c${proposal.parentTitle || "the parent document"}\u201d first, then try again.`;
    // IDs are made once, so the state update gives the same document however often it runs.
    const ids: Record<string, string> = { conversation: createId("conversation"), block: createId("block"), anchor: createId("anchor") };
    commit((current) => {
      const created = addAIChildNodes(current, proposal.parentId, [{ id: proposal.id, title: proposal.title, content: proposal.content, blockId: "", from: 0, to: 0 }],
        { createId: (prefix) => ids[prefix] ?? createId(prefix) });
      return created.createdIds.length ? created.state : null;
    }, { status: "approved", createdId: ids.conversation });
    return null;
  }

  function handleAISettingsChange(conversationId: string, ai: AISettings) {
    setState((current) => {
      const conversation = current.conversations[conversationId];
      if (!conversation) return current;
      return { ...current, conversations: { ...current.conversations, [conversationId]: { ...conversation, ai: normalizeAISettings(ai), updatedAt: new Date().toISOString() } } };
    });
  }

  /** A run preset sets the model and the AI settings together; a model this build no longer offers keeps the document's own. */
  function handleApplyAIPreset(conversationId: string, preset: AIPreset) {
    const conversation = currentStateRef.current.conversations[conversationId];
    if (!conversation) return;
    if (isBackendServiceId(preset.serviceId) && (preset.serviceId !== conversation.serviceId || (preset.modelId ?? "") !== (conversation.modelId ?? ""))) {
      handleModelChange(conversationId, preset.serviceId, preset.modelId ?? "");
    }
    handleAISettingsChange(conversationId, applyPresetSettings(preset, conversation.ai));
  }

  function handleAgentModeChange(conversationId: string, next: { enabled: boolean; budgetMicros: number }) {
    const conversation = currentStateRef.current.conversations[conversationId];
    if (!conversation) return;
    const { agent: _agent, agentBudgetMicros: _budget, ...ai } = normalizeAISettings(conversation.ai);
    handleAISettingsChange(conversationId, next.enabled ? { ...ai, agent: true, agentBudgetMicros: next.budgetMicros } : ai);
    // The retired OpenAI Agent choice always runs as an agent; switching off moves it to plain OpenAI.
    if (!next.enabled && conversation.serviceId === "openai-agent") handleModelChange(conversationId, "openai-api", conversation.modelId);
  }

  function agentModeControls(conversation: Conversation): AgentModeControls {
    const ai = normalizeAISettings(conversation.ai);
    return {
      enabled: ai.agent === true || conversation.serviceId === "openai-agent",
      available: supportsAgentMode(conversation.serviceId),
      budgetMicros: ai.agentBudgetMicros,
      showBudget: user.role !== "admin",
      onChange: (next) => handleAgentModeChange(conversation.id, next),
    };
  }

  function stopChatStream(conversationId: string) {
    chatExecutions.stop(conversationId);
  }

  function abortChatStreams(conversationIds: Iterable<string>) {
    chatExecutions.abort(conversationIds);
  }

  function abortAllChatStreams() {
    chatExecutions.abortAll();
  }

  function handleTypewriterProgress(messageId: string, visibleCount: number) {
    typingProgressByMessageIdRef.current[messageId] = visibleCount;
  }

  function handleTypewriterComplete(messageId: string) {
    delete typingProgressByMessageIdRef.current[messageId];
    setTypingMessageIds((current) => {
      if (!current[messageId]) {
        return current;
      }

      const next = { ...current };
      delete next[messageId];
      return next;
    });
  }

  function handleStopTypewriter(conversationId: string) {
    const conversation = state.conversations[conversationId];

    if (!conversation) {
      return;
    }

    const messageIdsToStop = conversation.messages
      .map((message) => message.id)
      .filter((messageId) => typingMessageIds[messageId]);

    if (!messageIdsToStop.length) {
      return;
    }

    for (const messageId of messageIdsToStop) {
      delete typingProgressByMessageIdRef.current[messageId];
    }

    setTypingMessageIds((current) => {
      let changed = false;
      const next = { ...current };

      for (const messageId of messageIdsToStop) {
        if (!next[messageId]) {
          continue;
        }

        delete next[messageId];
        changed = true;
      }

      return changed ? next : current;
    });
  }

  /** The conversation for an AI request, with the PDF or image it is about when there is one. */
  async function conversationRequestPayload(conversations: Record<string, Conversation>, conversation: Conversation) {
    const payload = getConversationRequestPayload(conversations, conversation);
    const found = nearestVaultFile({ ...conversations, [conversation.id]: conversation }, conversation);
    return found ? { ...payload, file: await loadVaultFileContext(vault.media, found) } : payload;
  }

  function startAssistantStream(conversation: Conversation, messages: Message[]) {
    if (isHiddenFromAI(conversation)) {
      appendAssistantMessage(conversation.id, HIDDEN_FROM_AI_MESSAGE);
      return;
    }
    return chatExecutions.start({
      conversationId: conversation.id,
      messageId: createId("message"),
      createdAt: new Date().toISOString(),
      request: async (onDelta, signal, onMetadata, onAgentEvent) => requestChatReply({
        ...prepareAIContext(state.conversations, conversation, messages),
        ai: withJevConsent(conversation.ai, jevEnabled),
        expectedUserId: user.id,
        conversation: await conversationRequestPayload(state.conversations, conversation),
        messages,
        modelId: conversation.modelId,
        onDelta,
        onMetadata,
        onAgentEvent,
        serviceId: conversation.serviceId,
        signal,
      }),
      onError(error) {
        if (isAbortError(error)) return;
        // Signs out only if the session is really gone; the error is still shown beside the request.
        if (isApiErrorStatus(error, 401)) onAuthExpired();
        if (isApiErrorStatus(error, 402)) {
          onBillingRequired(getErrorText(error, "Add money to your prepaid balance to continue using hosted AI."));
          return;
        }
        // A document's text is the user's: a failed request is reported beside it, never written into it.
        if (conversation.document || conversation.kind === "note") setDocumentErrors((current) => ({ ...current, [conversation.id]: buildBackendErrorReply(conversation.serviceId, error).replace(/\n+/gu, " ") }));
        else appendAssistantMessage(conversation.id, buildBackendErrorReply(conversation.serviceId, error));
      },
    });
  }

  function handleSubmit(conversationId: string, value: string, options: { preserveDraft?: boolean } = {}) {
    const trimmed = value.trim();

    if (
      !trimmed ||
      pendingConversationIds[conversationId] ||
      chatExecutions.has(conversationId)
    ) {
      return;
    }

    const conversation = currentStateRef.current.conversations[conversationId];

    if (!conversation) {
      return;
    }

    const isUntitledConversation =
      conversation.messages.length === 0 &&
      (conversation.title === DEFAULT_MAIN_CHAT_TITLE ||
        conversation.title === DEFAULT_SIDE_CHAT_TITLE);
    const nextConversationTitle =
      isUntitledConversation
        ? excerpt(trimmed, 34)
        : conversation.title;
    const shouldGenerateTitle = isUntitledConversation && !isHiddenFromAI(conversation);
    const createdAt = new Date().toISOString();
    const userMessage: Message = {
      id: createId("message"),
      role: "user",
      content: trimmed,
      createdAt,
    };

    if (!options.preserveDraft) {
      setDrafts((current) => ({ ...current, [conversationId]: "" }));
    }
    rememberAsk({ documentId: conversationId, documentTitle: conversation.title, targetId: conversationId, messageId: userMessage.id, prompt: trimmed });

    setState((current) => {
      const currentConversation = current.conversations[conversationId];

      if (!currentConversation) {
        return current;
      }

      return {
        ...current,
        rootId:
          getConversationRootId(current.conversations, conversationId) ??
          current.rootId,
        conversations: {
          ...current.conversations,
          [conversationId]: {
            ...currentConversation,
            messages: [...currentConversation.messages, userMessage],
            title: nextConversationTitle,
            updatedAt: createdAt,
          },
        },
      };
    });

    if (shouldGenerateTitle) {
      void requestChatTitle({
        ai: normalizeAISettings(conversation.ai),
        expectedUserId: user.id,
        modelId: conversation.modelId,
        prompt: trimmed,
        serviceId: conversation.serviceId,
      })
        .then((generatedTitle) => {
          setState((current) => {
            const currentConversation = current.conversations[conversationId];

            if (
              !currentConversation ||
              currentConversation.title !== nextConversationTitle
            ) {
              return current;
            }

            return {
              ...current,
              conversations: {
                ...current.conversations,
                [conversationId]: {
                  ...currentConversation,
                  title: generatedTitle,
                },
              },
            };
          });
        })
        .catch(() => {
          // Keep the prompt excerpt as a useful fallback when title generation fails.
        })
        .finally(() => { void onRefreshBilling(); });
    }

    startAssistantStream(
      {
        ...conversation,
        title: nextConversationTitle,
      },
      [...conversation.messages, userMessage],
    );
  }

  function handleResubmitPrompt(conversationId: string, messageId: string) {
    const message = currentStateRef.current.conversations[conversationId]?.messages.find((item) => item.id === messageId);
    if (message?.role !== "user") return;
    handleSubmit(conversationId, message.content, { preserveDraft: true });
  }

  async function handleUploadDocuments(
    conversationId: string,
    files: File[],
  ) {
    const conversation = currentStateRef.current.conversations[conversationId];
    const availableSlots = Math.max(
      0,
      20 - (conversation?.documents?.length ?? 0),
    );
    const selectedFiles = files.slice(0, availableSlots);

    if (!conversation || !selectedFiles.length) {
      return;
    }

    setDocumentUploadByConversationId((current) => ({
      ...current,
      [conversationId]: { error: null, uploading: true },
    }));

    const uploadNotices: string[] = [];
    try {
      for (const file of selectedFiles) {
        const currentConversation = currentStateRef.current.conversations[conversationId];
        if (!currentConversation) break;
        const document = await requestUploadDocument(file, user.id, normalizeAISettings(currentConversation.ai));
        if (document.error) uploadNotices.push(`${document.filename}: ${document.error}`);

        setState((current) => {
          const currentConversation = current.conversations[conversationId];

          if (
            !currentConversation ||
            currentConversation.documents?.some(
              (candidate) => candidate.id === document.id,
            )
          ) {
            return current;
          }

          return {
            ...current,
            conversations: {
              ...current.conversations,
              [conversationId]: {
                ...currentConversation,
                documents: [
                  ...(currentConversation.documents ?? []),
                  document,
                ],
                updatedAt: new Date().toISOString(),
              },
            },
          };
        });
      }

      setDocumentUploadByConversationId((current) => ({
        ...current,
        [conversationId]: { error: uploadNotices.length ? uploadNotices.join(" ") : null, uploading: false },
      }));
    } catch (error) {
      if (isApiErrorStatus(error, 401)) {
        onAuthExpired();
        return;
      }

      setDocumentUploadByConversationId((current) => ({
        ...current,
        [conversationId]: {
          error: getErrorText(error, "Unable to process that document."),
          uploading: false,
        },
      }));
    } finally {
      void onRefreshBilling();
    }
  }

  async function handleDeleteDocument(documentId: string) {
    try {
      await requestDeleteDocument(documentId, user.id);
      setState((current) => ({
        ...current,
        conversations: Object.fromEntries(
          Object.entries(current.conversations).map(
            ([conversationId, conversation]) => [
              conversationId,
              {
                ...conversation,
                documents: (conversation.documents ?? []).filter(
                  (document) => document.id !== documentId,
                ),
              },
            ],
          ),
        ),
      }));
    } catch (error) {
      if (isApiErrorStatus(error, 401)) {
        onAuthExpired();
        return;
      }

      const conversationId = currentStateRef.current.activeConversationId;
      setDocumentUploadByConversationId((current) => ({
        ...current,
        [conversationId]: {
          error: getErrorText(error, "Unable to delete that document."),
          uploading: false,
        },
      }));
    }
  }

  function handleRemoveDocument(conversationId: string, documentId: string) {
    setState((current) => removeConversationDocument(current, conversationId, documentId, new Date().toISOString()));
  }

  function handleBranchFromMessage(draft: SelectionDraft) {
    if (!mobileKeyboard.mobile) window.getSelection()?.removeAllRanges();
    setSelectionDraft(draft);
    setSelectionIntent("branch");
    if (!mobileKeyboard.mobile) window.requestAnimationFrame(() => document.getElementById("branch-prompt")?.focus());
  }

  function handleModelChange(
    conversationId: string,
    serviceId: BackendServiceId,
    modelId: string,
  ) {
    const nextModelId = resolveBackendServiceModelId(serviceId, modelId);

    const updatedAt = new Date().toISOString();
    function applySelection(current: AppState): AppState {
      const conversation = current.conversations[conversationId];

      if (!conversation) {
        return current;
      }

      const conversationUnchanged =
        conversation.serviceId === serviceId &&
        conversation.modelId === nextModelId;
      const defaultsUnchanged =
        current.defaultServiceId === serviceId &&
        current.defaultModelId === nextModelId;

      if (conversationUnchanged && defaultsUnchanged) {
        return current;
      }

      return {
        ...current,
        defaultModelId: nextModelId,
        defaultServiceId: serviceId,
        conversations: conversationUnchanged
          ? current.conversations
          : {
              ...current.conversations,
              [conversationId]: {
                ...conversation,
                modelId: nextModelId,
                serviceId,
                updatedAt,
              },
            },
      };
    }
    // Submission reads this ref, including before React commits a batched picker update.
    currentStateRef.current = applySelection(currentStateRef.current);
    setState(applySelection);

    setRecentModelSelections((current) =>
      upsertRecentBackendServiceSelection(current, {
        modelId: nextModelId,
        serviceId,
      }),
    );
  }

  function syncSelectionDraft() {
    const selection = window.getSelection();

    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
      return;
    }

    const range = selection.getRangeAt(0);
    // The document editor and the PDF viewer report their own selections.
    if ((range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement)?.closest(".rich-document-editor, .vault-pdf-page, [data-reports-selection]")) return;
    const startBubble = getSelectionSourceElement(range.startContainer);
    const endBubble = getSelectionSourceElement(range.endContainer);

    if (!startBubble || !endBubble || startBubble !== endBubble) {
      setSelectionDraft(null);
      return;
    }

    const conversationId = startBubble.dataset.conversationId;
    const messageId = startBubble.dataset.messageId;
    const sourceKind =
      startBubble.dataset.selectionSource === "standalone-note"
        ? "standalone-note"
        : "message";
    const sourceNoteId = startBubble.dataset.noteId;

    if (!conversationId || !messageId) {
      setSelectionDraft(null);
      return;
    }

    const conversation = state.conversations[conversationId];
    const hasValidSource =
      sourceKind === "standalone-note"
        ? Boolean(
            conversation?.kind === "note" &&
              sourceNoteId &&
              (conversation.notes ?? []).some(
                (note) =>
                  note.id === sourceNoteId && note.kind === "standalone",
              ),
          )
        : Boolean(
            conversation?.messages.some(
              (candidate) => candidate.id === messageId,
            ),
          );

    if (!conversation || !hasValidSource) {
      setSelectionDraft(null);
      return;
    }

    const codeMirrorSelection =
      sourceKind === "standalone-note"
        ? getCodeMirrorSelection(startBubble, range)
        : null;
    const quote = codeMirrorSelection?.quote ?? selection.toString().trim();

    if (!quote) {
      return;
    }

    const startRange = range.cloneRange();
    startRange.selectNodeContents(startBubble);
    startRange.setEnd(range.startContainer, range.startOffset);

    const endRange = range.cloneRange();
    endRange.selectNodeContents(startBubble);
    endRange.setEnd(range.endContainer, range.endOffset);

    const selectionRects = Array.from(range.getClientRects()).filter(
      (candidate) => candidate.width > 0 || candidate.height > 0,
    );
    const rect = selectionRects.at(-1) ?? range.getBoundingClientRect();

    const nextDraft: SelectionDraft = {
      conversationId,
      messageId,
      quote,
      startOffset:
        codeMirrorSelection?.startOffset ?? startRange.toString().length,
      endOffset: codeMirrorSelection?.endOffset ?? endRange.toString().length,
      prompt: loadTextDraft(selectionPromptKey(conversationId)),
      rect: {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
      },
      sourceKind,
      sourceNoteId:
        sourceKind === "standalone-note" ? sourceNoteId : undefined,
    };
    // Re-reading the same passage keeps what the toolbar has open and the prompt typed so far.
    const current = selectionDraftRef.current;
    if (isSameSelectedPassage(current, nextDraft)) {
      setSelectionDraft({ ...nextDraft, prompt: current!.prompt });
      return;
    }
    setSelectionDraft(nextDraft);
    setSelectionIntent("actions");
  }

  // On phones the app's selection bar replaces the system's Cut / Copy / Paste menu.
  useEffect(() => mobileKeyboard.mobile ? hideNativeSelectionMenu() : undefined, [mobileKeyboard.mobile]);

  useEffect(() => {
    function queueSelectionSync() {
      window.cancelAnimationFrame(selectionSyncFrameRef.current);
      selectionSyncFrameRef.current = window.requestAnimationFrame(() => {
        syncSelectionDraft();
      });
    }

    function handleDocumentMouseUp(event: MouseEvent) {
      if (toolbarRef.current?.contains(event.target as Node)) {
        return;
      }

      queueSelectionSync();
    }

    function handleDocumentPointerUp(event: PointerEvent) {
      if (toolbarRef.current?.contains(event.target as Node)) {
        return;
      }

      queueSelectionSync();
    }

    function handleDocumentKeyUp() {
      if (toolbarRef.current?.contains(document.activeElement)) {
        return;
      }

      queueSelectionSync();
    }

    function handleNativeSelectionChange() {
      window.cancelAnimationFrame(selectionSyncFrameRef.current);
      selectionSyncFrameRef.current = window.requestAnimationFrame(() => {
        if (selectionModelOpen || toolbarRef.current?.contains(document.activeElement)) return;
        // The compact prompt owns a saved passage after Ask. Blurring the
        // document to dismiss its keyboard must not discard that context.
        if (mobileKeyboard.mobile && selectionActionsExpanded && selectionIntent === "branch") return;
        // The selection is briefly lifted to dismiss the iOS edit menu; it is coming back.
        if (isReselectingSelection()) return;
        const selection = window.getSelection();
        // A diagram tapped in a document is selected without any text selected; the document clears it when focus moves on.
        if (selection?.isCollapsed && hasSelectedDiagramInFocus()) return;
        if (selection?.isCollapsed) setSelectionDraft(null);
        else syncSelectionDraft();
      });
    }
    document.addEventListener("selectionchange", handleNativeSelectionChange);
    document.addEventListener("mouseup", handleDocumentMouseUp);
    document.addEventListener("pointerup", handleDocumentPointerUp);
    document.addEventListener("keyup", handleDocumentKeyUp);

    return () => {
      window.cancelAnimationFrame(selectionSyncFrameRef.current);
      document.removeEventListener("selectionchange", handleNativeSelectionChange);
      document.removeEventListener("mouseup", handleDocumentMouseUp);
      document.removeEventListener("pointerup", handleDocumentPointerUp);
      document.removeEventListener("keyup", handleDocumentKeyUp);
    };
  }, [isMobileViewport, mobileKeyboard.mobile, selectionActionsExpanded, selectionIntent, selectionModelOpen, state.conversations]);

  function handleUpdateGraphNodeLayouts(
    nextLayouts: Record<string, Partial<GraphNodeLayout>>,
    options?: { replace?: boolean },
  ) {
    setState((current) => {
      const graphLayouts = mergeGraphNodeLayouts(withPageStepDocuments(current.conversations), current.graphLayouts, nextLayouts, options);
      return graphLayouts === current.graphLayouts ? current : { ...current, graphLayouts };
    });
  }

  /**
   * A passage selected across lines is saved in one block, so those lines join
   * before anything points at it. Returns null when the lines changed meanwhile.
   */
  function joinSelectedLines(draft: SelectionDraft): SelectionDraft | null {
    const { sourceBlockId, joinBlockIds } = draft;
    if (!sourceBlockId || !joinBlockIds?.length) return draft;
    const now = new Date().toISOString();
    const join = (current: AppState) => {
      const conversation = current.conversations[draft.conversationId];
      const document = conversation && getEditableDocument(conversation);
      const blocks = document && joinDocumentBlocks(document.blocks, sourceBlockId, joinBlockIds, conversation.messages, now);
      return blocks ? replaceDocumentConversation(current, { ...conversation, updatedAt: now, document: { ...document, blocks } }) : null;
    };
    const joined = join(currentStateRef.current);
    if (!joined || joined.conversations[draft.conversationId].document?.blocks.find((block) => block.id === sourceBlockId)?.content !== draft.sourceContent) {
      setDocumentErrors((current) => ({ ...current, [draft.conversationId]: "The passage changed. Select it again." }));
      setSelectionDraft(null);
      return null;
    }
    currentStateRef.current = joined;
    setState((current) => join(current) ?? current);
    return { ...draft, joinBlockIds: undefined };
  }

  function handleCreateBranch(promptOverride?: string, passage?: PendingAsk["branch"]): boolean {
    // A question brought back after a reload names its own passage; nothing is selected on screen then.
    const draft = passage ? { ...passage, prompt: promptOverride ?? "", rect: { left: 0, top: 0, width: 0, height: 0 } } as SelectionDraft
      : selectionDraft && joinSelectedLines(selectionDraft);

    if (!draft) {
      return false;
    }

    if (draft.sourceBlockId) {
      // A question about selected code is answered in the Ask panel, never written into the middle of the code;
      // only a change that replaces the selection (Replace selection) edits the code itself.
      const intoCode = draft.code && selectionResponseDestination === "inline" && !selectionReplaceText;
      if (intoCode && (promptOverride ?? draft.prompt).trim() && askAboutSelectedCode(draft, promptOverride ?? draft.prompt)) return true;
      return handleDocumentSubmit(draft.conversationId, {blockId:draft.sourceBlockId,from:draft.startOffset,to:draft.endOffset,quote:draft.quote,sourceContent:draft.sourceContent,
        prompt:promptOverride ?? draft.prompt,destination:selectionResponseDestination,replaceSelection:selectionReplaceText});
    }

    if (hasOverlappingAnchor(state.conversations, draft)) {
      setOverlapNotice(OVERLAP_NOTICE);
      return false;
    }

    const parentConversation = currentStateRef.current.conversations[draft.conversationId];

    if (!parentConversation) {
      return false;
    }

    const now = new Date().toISOString();
    const branchId = createId("conversation");
    const prompt = (promptOverride ?? draft.prompt).trim();

    if (!prompt) {
      return false;
    }

    const userMessage: Message = {
      id: createId("message"),
      role: "user",
      content: prompt,
      createdAt: now,
    };
    const branchConversation: Conversation = {
      id: branchId,
      title: buildConversationTitle(draft.quote, prompt),
      parentId: parentConversation.id,
      modelId: parentConversation.modelId,
      serviceId: parentConversation.serviceId,
      ...(parentConversation.ai ? { ai: structuredClone(parentConversation.ai) } : {}),
      branchAnchor: {
        id: createId("anchor"),
        sourceConversationId: draft.conversationId,
        sourceMessageId: draft.messageId,
        startOffset: draft.startOffset,
        endOffset: draft.endOffset,
        quote: draft.quote,
        prompt,
        createdAt: now,
      },
      childIds: [],
      documents: [...(parentConversation.documents ?? [])],
      createdAt: now,
      updatedAt: now,
      messages: [userMessage],
      notes: [],
    };
    saveTextDraft(selectionPromptKey(draft.conversationId), "");
    rememberAsk({ documentId: parentConversation.id, documentTitle: parentConversation.title, targetId: branchId, messageId: userMessage.id, prompt, quote: draft.quote,
      branch: { conversationId: draft.conversationId, messageId: draft.messageId, quote: draft.quote, startOffset: draft.startOffset, endOffset: draft.endOffset,
        sourceKind: draft.sourceKind, sourceNoteId: draft.sourceNoteId } });
    setState((current) => addChildConversation(current, branchConversation, {
      activate: true,
      sourceNoteId: draft.sourceNoteId,
    }));

    setDrafts((current) => ({
      ...current,
      [branchId]: "",
    }));
    setSelectionDraft(null);
    window.getSelection()?.removeAllRanges();

    startAssistantStream(branchConversation, branchConversation.messages);
    return true;
  }

  function handleExplainSelection() {
    if (selectionDraft?.code && selectionDraft.sourceBlockId) { askAboutSelectedCode(selectionDraft, EXPLAIN_CODE_QUESTION); return; }
    handleCreateBranch(selectionDraft?.code ? EXPLAIN_CODE_PROMPT : EXPLAIN_SELECTION_PROMPT);
  }

  /** Explain from the selection menu: selected code is explained in a note beside it, with the code above it as context. */
  function handleExplainFromMenu() {
    if (!selectionDraft) return;
    if (selectionDraft.code && selectionDraft.sourceBlockId) { askAboutSelectedCode(selectionDraft, EXPLAIN_CODE_QUESTION); return; }
    handleSelectionQuickAction(selectionDraft.code ? EXPLAIN_CODE_PROMPT : EXPLAIN_SELECTION_PROMPT);
  }

  function handleSelectionQuickAction(prompt: string, destination: "side" | "margin" = "side") {
    if (!selectionDraft || pendingConversationIds[selectionDraft.conversationId]) return;
    const draft = joinSelectedLines(selectionDraft);
    if (!draft) return;
    // Quick actions generate a reviewable side document, regardless of options
    // left over from an earlier custom request. The selected source stays intact.
    if (draft.sourceBlockId) {
      handleDocumentSubmit(draft.conversationId, {
        blockId: draft.sourceBlockId, from: draft.startOffset, to: draft.endOffset,
        quote: draft.quote, sourceContent: draft.sourceContent, prompt,
        destination, replaceSelection: false,
      });
    } else handleCreateBranch(prompt);
  }

  /** Question this: the AI posts one question about the passage as a margin note beside it, and no answer. */
  function handleQuestionSelection() {
    if (!selectionDraft || pendingConversationIds[selectionDraft.conversationId]) return;
    const draft = joinSelectedLines(selectionDraft);
    if (!draft?.sourceBlockId) return;
    handleDocumentSubmit(draft.conversationId, {
      blockId: draft.sourceBlockId, from: draft.startOffset, to: draft.endOffset,
      quote: draft.quote, sourceContent: draft.sourceContent, prompt: stanceQuestionPrompt(QUESTION_PASSAGE_PROMPT, readNotebookPrefs().stance),
      destination: "margin", replaceSelection: false,
    });
  }

  /**
   * Ask about this note: the question goes into the document's note chat (made on the first
   * question), and the AI answers from the whole current document.
   */
  function handleAskAboutNote(documentId: string, question: string, play?: { screen: HtmlScreen | null }, selection?: NoteCodeSelection | null) {
    const current = currentStateRef.current;
    const source = current.conversations[documentId];
    if (!source || !question.trim()) return;
    const existing = findNoteChat(current.conversations, documentId);
    if (existing && (pendingConversationIds[existing.id] || chatExecutions.has(existing.id))) return;
    const now = new Date().toISOString();
    const userMessage: Message = { id: createId("message"), role: "user", content: question.trim(), createdAt: now };
    const chat: Conversation = existing ?? {
      id: createId("conversation"), kind: "chat", noteChat: true, title: excerpt(`Questions about ${source.title}`, 60), parentId: source.id,
      serviceId: source.serviceId, modelId: source.modelId, ai: source.ai, branchAnchor: null,
      childIds: [], messages: [], notes: [], documents: [], createdAt: now, updatedAt: now,
    };
    const updated: Conversation = { ...chat, messages: [...chat.messages, userMessage], updatedAt: now };
    setState((state) => {
      const next = existing ? appendMessage(state, chat.id, userMessage) : addChildConversation(state, updated);
      currentStateRef.current = next;
      return next;
    });
    if (isHiddenFromAI(source)) { appendAssistantMessage(updated.id, HIDDEN_FROM_AI_MESSAGE); return; }
    const history = chat.messages.filter((message) => message.role === "user" || message.role === "assistant").slice(-10);
    const instruction = documentAIInstruction(currentStateRef.current.conversations, source);
    if (play) { startAssistantStream(updated, [...history, buildPlayChatMessage(source, userMessage, { screen: play.screen, instruction, notes: playNotes(source.id) })]); return; }
    // A note beside a game asks with the game's screen at this moment; any other note asks as before, at once.
    if (!playPageBeside(source.id)) { startAssistantStream(updated, [...history, buildNoteChatMessage(source, userMessage, { instruction, selection })]); return; }
    void pageBesideNow(source.id).then((beside) => startAssistantStream(updated, [...history, buildNoteChatMessage(source, userMessage, { instruction, beside, selection })]));
  }

  /**
   * Code selected in a document's code cell, asked about in the Ask panel (as Code mode's Explain and Fix are):
   * the question shows the selected code, and the AI also gets the document above it, where its names come from.
   */
  function askAboutSelectedCode(draft: SelectionDraft, question: string) {
    const conversation = currentStateRef.current.conversations[draft.conversationId];
    if (!conversation || !draft.sourceBlockId || !draft.code) return false;
    const selection = noteCodeSelection(getEditableDocument(conversation).blocks,
      { blockId: draft.sourceBlockId, from: draft.startOffset, to: draft.endOffset, quote: draft.quote, language: draft.code.language });
    if (!selection) return false;
    setNoteChatFor(conversation.id);
    handleAskAboutNote(conversation.id, `${question.trim()}\n\n${draft.quote}`, undefined, selection);
    setSelectionDraft(null);
    window.getSelection()?.removeAllRanges();
    return true;
  }

  /** The played page a note belongs to (the page itself, or the nearest one above the note), unless it is hidden from AI. */
  function playPageBeside(documentId: string) {
    const current = currentStateRef.current.conversations;
    let at: Conversation | undefined = current[documentId];
    for (let depth = 0; at && depth < 6; depth += 1) {
      if (isPlayPage(at)) return isHiddenFromAI(at) ? null : at;
      at = at.parentId ? current[at.parentId] : undefined;
    }
    return null;
  }

  /** What that page shows right now, when it is open on screen; null for a note that isn't beside a game. */
  async function pageBesideNow(documentId: string): Promise<PageBeside | null> {
    const page = playPageBeside(documentId);
    const screen = page ? await readHtmlScreen(page.id) : null;
    return page && screen ? { page: page.title, screen } : null;
  }

  /** An HTML page is played: games, quizzes and exercises, with notes beside and AI that sees the screen. */
  function isPlayPage(conversation: Conversation | undefined | null) {
    return conversation?.vaultFile?.kind === "html";
  }

  /** The person's own notes on a page, for Play's AI: what they understood and found hard. */
  function playNotes(documentId: string) {
    const current = currentStateRef.current.conversations;
    return (current[documentId]?.childIds ?? []).map((id) => current[id])
      .filter((child): child is Conversation => Boolean(child && child.parentId === documentId && isCompactDocument(child) && !isHiddenFromAI(child)))
      .map((note) => ({ title: note.title, text: excerpt(getEditableDocumentText(note), 2_000) }))
      .filter((note) => note.text.trim())
      .slice(-20);
  }

  /** Summarize into a side doc (Ask panel): the AI writes a summary of the whole page into a new side document beside it. */
  function handleSummarizeIntoSideDocument(documentId: string) {
    const source = currentStateRef.current.conversations[documentId];
    if (!source) return;
    handleDocumentSubmit(documentId, { blockId: "", from: 0, to: 0, prompt: SUMMARY_SIDE_DOC_PROMPT, destination: "side",
      title: summarySideDocTitle(source.title) });
  }

  /** Ask answers saved as side documents this session, by message id, so the button still says Saved after Ask closes and reopens. */
  const savedAskAnswersRef = useRef<Record<string, string>>({});

  /** The side document an Ask answer was saved as: the one saved this session, or one under the page that still holds the answer as written. */
  function savedAskAnswerFor(documentId: string, messageId: string, question: string, answer: string) {
    const current = currentStateRef.current.conversations;
    const known = savedAskAnswersRef.current[messageId];
    if (known && current[known]) return known;
    const content = answerSideDocContent(question, answer).trim();
    if (!content) return undefined;
    return current[documentId]?.childIds.find((id) => {
      const child = current[id];
      return child?.parentId === documentId && child.document?.blocks.some((block) => block.content.trim() === content);
    });
  }

  /** Open (Ask panel): shows the side document an answer was saved as in full, even when it and its page don't both fit beside Ask. */
  function handleOpenAskSavedDocument(id: string) {
    handleSelectConversation(id, { nextViewMode: "chat" });
    // After the usual scroll to the pair, which keeps the page whole and lets the side document's far edge go first.
    window.setTimeout(() => {
      panelRefs.current[id]?.closest<HTMLElement>("[data-document-id]")?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
    }, 450);
  }

  /** Save as side doc (Ask panel): one answer kept as a side document of the page, under the question it answers. */
  function handleSaveAnswerAsSideDocument(documentId: string, question: string, answer: string, messageId?: string) {
    const source = currentStateRef.current.conversations[documentId];
    const sideDocument = source ? answerSideDocument(source, question, answer) : null;
    if (!source || !sideDocument) return null;
    setState((current) => {
      if (!current.conversations[source.id]) return current;
      const next = addChildConversation(current, sideDocument, { activate: true });
      currentStateRef.current = next;
      return next;
    });
    if (messageId) savedAskAnswersRef.current[messageId] = sideDocument.id;
    return sideDocument.id;
  }

  /** One Ask answer as a side document of the page: the question quoted, then the answer, written by AI. */
  function answerSideDocument(source: Conversation, question: string, answer: string): Conversation | null {
    const content = answerSideDocContent(question, answer);
    if (!content.trim()) return null;
    const now = new Date().toISOString();
    return {
      id: createId("conversation"), kind: "chat", title: excerpt(question.replace(/\s+/g, " ").trim(), 52) || "Answer", parentId: source.id,
      serviceId: source.serviceId, modelId: source.modelId, ...(source.ai ? { ai: structuredClone(source.ai) } : {}),
      documents: [...(source.documents ?? [])], branchAnchor: null,
      childIds: [], messages: [], notes: [], createdAt: now, updatedAt: now,
      document: { schemaVersion: 1, prompts: [], generations: [], blocks: [{ id: createId("block"), kind: "markdown", content,
        authorship: "ai", createdAt: now, updatedAt: now }] },
    };
  }

  /**
   * Insert at cursor / Add to end (Ask panel): the answer goes into the page as AI-written text, under the line
   * the caret was last on in that page (before it, when the caret is at the start of a paragraph), or at the end.
   */
  function handleInsertAskAnswer(documentId: string, answer: string, where: "cursor" | "end"): AskAnswerInsertion | null {
    const page = currentStateRef.current.conversations[documentId];
    const content = splitTryNext(answer).body.trim();
    if (!page || !content || page.vaultFile) return null;
    const caret = where === "cursor" ? caretBlockIn(documentId) : undefined;
    const target = caret ? getEditableDocument(page).blocks.find((block) => block.id === caret.blockId) : undefined;
    let location: { blockId: string; offset: number; replaceTo?: number } | undefined;
    if (caret && target) {
      const offset = Math.min(caret.offset, target.content.length);
      if (offset === 0 && target.content.trim()) location = { blockId: target.id, offset: 0 };
      else {
        const lineEnd = target.content.indexOf("\n", offset);
        // Mid-paragraph, the answer goes after the caret's line; the line break there becomes the gap around it.
        location = lineEnd === -1 ? { blockId: target.id, offset: target.content.length } : { blockId: target.id, offset: lineEnd, replaceTo: lineEnd + 1 };
      }
    }
    const now = new Date().toISOString();
    const block = { id: createId("block"), kind: "markdown" as const, content, authorship: "ai" as const, createdAt: now, updatedAt: now };
    const placed = location ? insertDocumentBlock(page, block, location, now) : null;
    const updated = placed && placed !== page ? placed : insertDocumentBlock(page, block, undefined, now);
    if (updated === page) return null;
    setState((current) => {
      if (!current.conversations[documentId]) return current;
      const next = replaceDocumentConversation(current, updated);
      currentStateRef.current = next;
      return next;
    });
    return { blockId: block.id, at: placed && placed !== page ? "cursor" : "end" };
  }

  /** Undo for Insert at cursor / Add to end: takes the inserted answer back out, if it is still there. */
  function handleUndoAskInsert(documentId: string, blockId: string) {
    setState((current) => {
      const page = current.conversations[documentId];
      if (!page) return current;
      const updated = removeDocumentBlock(page, blockId);
      if (updated === page) return current;
      const next = replaceDocumentConversation(current, updated);
      currentStateRef.current = next;
      return next;
    });
  }

  /**
   * Graph (Ask panel): the answer becomes a small network on the Map: a side document of the page holding the answer,
   * with a child document for each of its headings, list items or paragraphs, linked from its passage.
   */
  function handleGraphAskAnswer(documentId: string, messageId: string, question: string, answer: string) {
    const current = currentStateRef.current;
    const source = current.conversations[documentId];
    if (!source) return false;
    const savedId = savedAskAnswerFor(documentId, messageId, question, answer);
    const saved = savedId ? current.conversations[savedId] : undefined;
    const hub = saved ?? answerSideDocument(source, question, answer);
    if (!hub) return false;
    let next = saved ? current : addChildConversation(current, hub, { activate: false });
    let childIds = saved?.childIds ?? [];
    if (!childIds.length) {
      const made = addAIChildNodes(next, hub.id, proposeAIChildNodes(getEditableDocument(next.conversations[hub.id] ?? hub).blocks), { createId });
      next = made.state;
      childIds = made.createdIds;
    }
    savedAskAnswersRef.current[messageId] = hub.id;
    if (next !== current) {
      currentStateRef.current = next;
      // Built from the state as it stands; anything that changed it meanwhile wins, and the graph is skipped.
      setState((latest) => latest === current ? next : latest);
    }
    showOnMap(`Answer: ${excerpt(question.replace(/\s+/g, " ").trim(), 60) || hub.title}`,
      Object.fromEntries([[documentId, 0.6], [hub.id, 1], ...childIds.map((id) => [id, 0.9] as const)]));
    return true;
  }

  /** Asks about a page; on a played page the question carries what its screen shows now. */
  async function handleAskAboutPage(documentId: string, question: string) {
    if (!isPlayPage(currentStateRef.current.conversations[documentId])) { handleAskAboutNote(documentId, question); return; }
    const screen = await readHtmlScreen(documentId);
    handleAskAboutNote(documentId, question, { screen });
  }

  /** A note on this moment of the game: what the screen shows, quoted, and room to write under it. */
  async function handleNoteThisMoment(documentId: string) {
    const screen = await readHtmlScreen(documentId);
    const title = screen ? `Moment: ${screenExcerpt(screen, 48)}` : "Moment";
    handleCreateNote({ conversationId: documentId, sourceMessageId: null, title,
      content: screen ? momentNoteContent(screen) : "" });
  }

  /** Chooses the documents a game asks its questions from, and keeps the choice in the vault. */
  function handleSetPlaySources(pageId: string, documentIds: string[]) {
    const ids = [...new Set(documentIds)].filter((id) => id !== pageId);
    setPlaySources((current) => ({ ...current, [pageId]: ids }));
    const path = currentStateRef.current.conversations[pageId]?.vaultFile?.path;
    if (path) void vault.media.writeText?.(playSourcesPath(path), encodePlaySources(ids)).catch(() => undefined);
    else pendingPlaySources.current.set(pageId, ids);
  }

  /** The note under a game where AI-made questions for it are written; made the first time it is needed. */
  function playQuestionsNote(pageId: string) {
    const current = currentStateRef.current.conversations;
    const page = current[pageId];
    if (!page) return null;
    const title = excerpt(`Questions for ${page.title.replace(/\.html?$/iu, "")}`, 80);
    const existing = page.childIds.map((id) => current[id]).find((child) => child && child.parentId === pageId && child.title === title && !child.noteChat);
    return existing?.id ?? handleCreateNote({ conversationId: pageId, content: "", sourceMessageId: null, title });
  }

  /** AI drafts questions about what the game shows now (or a topic the person names); chosen ones join the game. */
  async function handleMakePlayQuestions(pageId: string) {
    const screen = await readHtmlScreen(pageId);
    const noteId = playQuestionsNote(pageId);
    if (!noteId) return;
    const passage = screen ? (screen.visible || screen.page).slice(0, 4_000).trim() : "";
    setPlaySourcesFor(null);
    setMakeCards({ docId: noteId, style: "quiz", ...(passage ? { passage } : {}) });
  }

  /** Plays a document's questions as a game: Quiz Run is added to the vault once, pointed at the document and opened. */
  function handlePlayAsGame(documentId: string) {
    const game = Object.values(currentStateRef.current.conversations).find((conversation) => conversation.vaultFile?.kind === "html"
      && conversation.vaultFile.path.split("/").pop() === QUIZ_RUN_FILE_NAME);
    if (game) {
      handleSetPlaySources(game.id, [documentId]);
      handleSelectConversation(game.id, { nextViewMode: "chat" });
      return;
    }
    vault.uploadFiles([new File([QUIZ_RUN_HTML], QUIZ_RUN_FILE_NAME, { type: "text/html" })]).then(({ documentIds }) => {
      const id = documentIds[0];
      if (!id) { setUploadNotice({ message: "The game couldn’t be added to your vault. Try again.", kind: "error" }); return; }
      handleSetPlaySources(id, [documentId]);
      handleSelectConversation(id, { nextViewMode: "chat" });
    }, (failure: unknown) => {
      setUploadNotice({ message: failure instanceof Error ? failure.message : "The game couldn’t be added to your vault. Try again.", kind: "error" });
    });
  }

  /** Play's actions on a game, in its Play menu: note the moment, a hint, its questions. Asking about the screen is the app's own Ask. */
  function playActions(conversation: Conversation) {
    return {
      ai: !isHiddenFromAI(conversation),
      questionCount: playCounts[conversation.id] ?? 0,
      onNote: () => void handleNoteThisMoment(conversation.id),
      onAsk: () => setNoteChatFor((current) => current === conversation.id ? null : conversation.id),
      onHint: () => { setNoteChatFor(conversation.id); void handleAskAboutPage(conversation.id, "Give me a hint, not the answer"); },
      onQuestions: () => setPlaySourcesFor(conversation.id),
    };
  }

  /**
   * Answer from my vault: the search answered from the vault's own passages, cited,
   * in a panel. It runs only when the user asks, and nothing is saved until they save it.
   */
  function handleAnswerFromVault(question: string, options: { existingId?: string; followUp?: boolean; retry?: boolean } = {}) {
    const asked = question.trim();
    if (!asked) return;
    rememberAskScope("vault");
    // A follow-up keeps the questions and answers before it, shown above and sent along.
    const shown = vaultAnswerRef.current;
    const before = options.followUp ? shown?.earlier ?? [] : [];
    const earlier = options.followUp && !options.retry && shown?.question && shown.answer.trim()
      ? [...before, { question: shown.question, answer: shown.answer }] : before;
    vaultAnswerAbortRef.current?.abort();
    const controller = new AbortController();
    vaultAnswerAbortRef.current = controller;
    handleCloseSearch();
    setNoteChatFor(null);
    const current = currentStateRef.current;
    const saved = options.existingId ? current.conversations[options.existingId] : findSavedAnswer(current.conversations, asked);
    setVaultAnswer({ question: asked, status: "answering", answer: "", retrieval: null,
      ...(saved ? { existing: { id: saved.id, title: saved.title } } : {}), ...(earlier.length ? { earlier } : {}) });
    const from = current.activeConversationId ? current.conversations[current.activeConversationId] : null;
    const request = createMainConversation({ id: createId("conversation"), createdAt: new Date().toISOString(),
      serviceId: from?.serviceId ?? current.defaultServiceId, modelId: from?.modelId ?? current.defaultModelId });
    request.title = "Answer from my vault";
    request.ai = vaultAnswerSettings(from?.ai);
    const update = (change: (answer: VaultAnswerState) => VaultAnswerState) => setVaultAnswer((answer) =>
      answer && vaultAnswerAbortRef.current === controller ? change(answer) : answer);
    let streamedRetrieval: VaultAnswerState["retrieval"] = null;
    void requestChatReply({
      // Only the server's vault passages, which it cites as [Vault N]; hidden documents never reach them.
      ai: withJevConsent(request.ai, jevEnabled), workspaceContext: [], workspaceContextTruncated: false,
      expectedUserId: user.id, conversation: getConversationRequestPayload({}, request),
      messages: vaultAnswerMessages(asked, undefined, createId, earlier), modelId: request.modelId, serviceId: request.serviceId, signal: controller.signal,
      onDelta: (delta) => update((answer) => ({ ...answer, answer: answer.answer + delta })),
      onMetadata: (metadata) => {
        streamedRetrieval = metadata?.execution?.retrieval ?? streamedRetrieval;
        if (streamedRetrieval) update((answer) => ({ ...answer, retrieval: streamedRetrieval }));
      },
    }).then((result) => update((answer) => {
      const text = answer.answer || result.reply || "";
      return { ...answer, status: "done", answer: text, retrieval: markCitedPassages(result.metadata?.execution?.retrieval ?? streamedRetrieval, text) };
    }), (error) => {
      if (isAbortError(error) || controller.signal.aborted) { update((answer) => ({ ...answer, status: answer.status === "answering" ? "stopped" : answer.status })); return; }
      if (isApiErrorStatus(error, 401)) { onAuthExpired(); return; }
      if (isApiErrorStatus(error, 402)) onBillingRequired(getErrorText(error, "Add money to your prepaid balance to continue using hosted AI."));
      update((answer) => ({ ...answer, status: "failed", error: getErrorText(error, "The answer couldn't be written. Try again.") }));
    });
  }

  function handleSaveVaultAnswer(mode: "new" | "update") {
    const answer = vaultAnswer;
    if (!answer || answer.status !== "done" || !answer.answer.trim() || answer.savedId) return;
    const current = currentStateRef.current;
    const earlier = mode === "update" && answer.existing ? current.conversations[answer.existing.id] : null;
    if (earlier) {
      const updated = updateVaultAnswerDocument(earlier, { answer: answer.answer, retrieval: answer.retrieval, createId });
      setState((state) => {
        if (!state.conversations[updated.id]) return state;
        const next = { ...state, conversations: { ...state.conversations, [updated.id]: updated } };
        currentStateRef.current = next;
        return next;
      });
      setVaultAnswer({ ...answer, savedId: updated.id });
      return;
    }
    const from = current.activeConversationId ? current.conversations[current.activeConversationId] : null;
    const saved = createVaultAnswerDocument({ question: answer.question, answer: answer.answer, retrieval: answer.retrieval, createId,
      serviceId: from?.serviceId ?? current.defaultServiceId, modelId: from?.modelId ?? current.defaultModelId, ai: from?.ai });
    setState((state) => {
      const next = addRootConversation(state, saved);
      currentStateRef.current = next;
      return next;
    });
    setVaultAnswer({ ...answer, savedId: saved.id });
  }

  function handleOpenVaultAnswerSource(passage: AIRetrievalPassage) {
    const conversationId = passage.openId ?? passage.id;
    const evidence: SearchEvidenceRef = passage.blockId && passage.kind === "document"
      ? { conversationId, sourceKind: "document", sourceBlockId: passage.blockId }
      : { conversationId, sourceKind: "conversation" };
    const cloudPath = state.conversations[conversationId] ? undefined : vault.cloudDocuments?.find((entry) => entry.id === conversationId)?.path;
    if (cloudPath) {
      void vault.openCloudDocument(cloudPath).then(() => {
        setMainViewMode("chat");
        setSearchSourceRequest((current) => ({ source: evidence, sequence: (current?.sequence ?? 0) + 1 }));
      }).catch(() => undefined);
      return;
    }
    handleOpenSearchSource(evidence);
  }

  /** On a saved answer: which of its sources changed since, with a way to answer again. */
  function renderAnswerSourcesLine(conversation: Conversation) {
    if (!isVaultAnswer(conversation)) return null;
    const changed = changedAnswerSources(state.conversations, conversation);
    if (!changed.length) return null;
    return <p className="vault-answer-stale" title={changed.map((source) => source.title).join(", ")}>
      <span>{changed.length === 1 ? `“${changed[0].title}” changed` : `${changed.length} sources changed`} since this answer.</span>
      <button type="button" onClick={() => handleAnswerFromVault(conversation.title, { existingId: conversation.id })}>Answer again</button>
    </p>;
  }

  function closeVaultAnswer() {
    vaultAnswerAbortRef.current?.abort();
    vaultAnswerAbortRef.current = null;
    setVaultAnswer(null);
  }
  closeVaultAnswerRef.current = closeVaultAnswer;

  function rememberAskScope(scope: AskScope) {
    setAskScope(scope);
    writeAskScope(scope);
  }

  /** The document Ask can answer about now: the one being read, unless it is hidden from AI. */
  const askNoteTarget = askableConversation && !isHiddenFromAI(askableConversation) ? askableConversation : null;
  const canAskVault = Boolean(vault.searchCloud);

  /**
   * Opens Ask at the right, about the open document or the whole vault. Switching keeps the
   * other side's conversation until Ask is closed, so flipping back finds it where it was.
   */
  function openAsk(scope: AskScope) {
    rememberAskScope(scope);
    if (scope === "note") {
      if (askNoteTarget) setNoteChatFor(askNoteTarget.id);
      return;
    }
    setNoteChatFor(null);
    setVaultAnswer((answer) => answer ?? { question: "", status: "idle", answer: "", retrieval: null });
  }

  const toggleAskFromShortcut = useEffectEvent(() => {
    if (noteChatFor || vaultAnswer) { closeNoteChat(); return; }
    const scope = askScopeToOpen(askScope, { note: Boolean(askNoteTarget), vault: canAskVault });
    if (scope) openAsk(scope);
  });

  function renderAskScopeSwitch(scope: AskScope) {
    return <AskScopeSwitch scope={scope} onChange={openAsk}
      noteUnavailable={askNoteTarget ? undefined : askableConversation ? "This document is hidden from AI" : "Open a document to ask about it"}
      vaultUnavailable={canAskVault ? undefined : "Asking the whole vault needs a Cloud plan"} />;
  }

  /** Visualize: the AI draws the passage as a diagram you step through, placed under its paragraph. */
  function handleVisualizeSelection() {
    if (!selectionDraft || pendingConversationIds[selectionDraft.conversationId]) return;
    const draft = joinSelectedLines(selectionDraft);
    if (!draft?.sourceBlockId) return;
    handleDocumentSubmit(draft.conversationId, {
      blockId: draft.sourceBlockId, from: draft.startOffset, to: draft.endOffset,
      quote: draft.quote, sourceContent: draft.sourceContent, prompt: VISUALIZE_PASSAGE_PROMPT,
      destination: "inline", replaceSelection: false, visualize: true,
    });
  }

  function openMobileSelectionPrompt(showOptions = true) {
    // The prompt opens with the keyboard up: iOS only raises it for a focus made inside the tap.
    flushSync(() => {
      setSelectionIntent("branch");
      setSelectionOptionsInitiallyOpen(showOptions);
      setSelectionActionsExpanded(true);
    });
    const prompt = document.getElementById("branch-prompt");
    if (prompt instanceof HTMLTextAreaElement) prompt.focus();
  }

  function handleCreateDocumentLink(target: { conversationId: string; blockId?: string }) {
    const draft = selectionDraft && joinSelectedLines(selectionDraft);
    if (!draft) return;
    const source = currentStateRef.current.conversations[draft.conversationId];
    const destination = currentStateRef.current.conversations[target.conversationId];
    const link = source && createDocumentLink(source, destination, draft, target.blockId);
    if (!link || !destination) {
      setSelectionLinkError("This passage or destination has changed. Select the text again and choose a current destination.");
      return;
    }
    setState((current) => ({ ...current, conversations: {
      ...current.conversations,
      [source.id]: addDocumentLink(current.conversations[source.id], link),
    } }));
    setDocumentLinkNotice({ message: `Linked to ${destination.title || "Untitled document"}${target.blockId ? " · block" : ""}`,
      conversationId: destination.id, blockId: target.blockId });
    setSelectionDraft(null);
    setSelectionLinkError(null);
    window.getSelection()?.removeAllRanges();
  }

  function handleRemoveDocumentLink(conversationId: string, linkId: string) {
    setState((current) => {
      const source = current.conversations[conversationId];
      if (!source) return current;
      return { ...current, conversations: { ...current.conversations, [source.id]: removeDocumentLink(source, linkId) } };
    });
    setDocumentLinkNotice({ message: "Link removed" });
  }

  function handleNavigateDocumentConnector(target: { conversationId: string; blockId?: string; anchorId?: string }) {
    const conversation = state.conversations[target.conversationId];
    if (!conversation) return;
    const anchor = target.anchorId
      ? conversation.document?.links?.find((link) => link.id === target.anchorId) ?? state.conversations[target.anchorId]?.branchAnchor
      : undefined;
    const blockId = target.blockId ?? anchor?.sourceBlockId;
    if (blockId || anchor) {
      handleOpenSearchSource({ conversationId: conversation.id, sourceKind: blockId ? "document" : "message",
        sourceBlockId: blockId, messageId: anchor?.sourceMessageId,
        quote: anchor?.quote, startOffset: anchor?.startOffset, endOffset: anchor?.endOffset });
    } else handleSelectConversation(conversation.id, { nextViewMode: "chat" });
  }

  function handleOpenDocumentReference(sourceId: string, referenceId: string) {
    const link = state.conversations[sourceId]?.document?.links?.find((item) => item.id === referenceId);
    if (!link) { handleSelectConversation(referenceId); return; }
    const target = getDocumentLinkTarget(link, state.conversations);
    if (target) handleNavigateDocumentConnector({ conversationId: target.conversation.id, blockId: target.block?.id });
  }

  function handleCreateNote(args: {
    content: string;
    conversationId: string;
    endOffset?: number | null;
    kind?: "comment" | "side-chat";
    quote?: string | null;
    sourceMessageId: string | null;
    sourceStandaloneNoteId?: string;
    sourceBlockId?: string;
    startOffset?: number | null;
    title?: string;
  }) {
    const now = new Date().toISOString();
    const id = createId("document");
    const note: ConversationNote = { id, content: args.content, kind: "comment",
      sourceMessageId: args.sourceMessageId, sourceBlockId: args.sourceBlockId,
      startOffset: args.startOffset ?? null, endOffset: args.endOffset ?? null,
      quote: args.quote ?? null, createdAt: now, updatedAt: now };
    setState((current) => {
      const original = current.conversations[args.conversationId];
      if (!original) return current;
      const parent = { ...original, document: getEditableDocument(original),
        childIds: [...original.childIds, id], updatedAt: now };
      const child = { ...createMarginDocument(parent, note), ...(args.title ? { title: args.title } : {}) };
      return focusDocument({ ...current, conversations: { ...current.conversations, [parent.id]: parent, [id]: child } }, id);
    });
    setClosedMarginNotes((current) => ({ ...current, [args.conversationId]: false }));
    // A note written on a note unfolds beside its line in that note's margin (on phones, on top of its stack), ready to type in.
    const source = state.conversations[args.conversationId];
    if (source && isCompactDocument(source)) showNoteOnNote(id, source.id);
    setDocumentFocusSequence((sequence) => sequence + 1);
    return id;
  }

  /** Puts a note opened beside its page back in the page's margin, and goes back to the page. */
  function handlePutNoteBack(conversationId: string) {
    if (!notesBesideSet.has(conversationId)) return false;
    setNotesBeside((current) => current.filter((id) => id !== conversationId));
    const parentId = state.conversations[conversationId]?.parentId;
    if (parentId) setClosedMarginNotes((current) => ({ ...current, [parentId]: false }));
    if (parentId && state.activeConversationId === conversationId) handleFocusVisibleDocument(parentId);
    return true;
  }

  /** A side document goes back into its host's margin: the same document, beside its passage again. */
  function handleMoveSideDocumentToMargin(conversationId: string) {
    const conversation = state.conversations[conversationId];
    if (!canMoveToMargin(conversation, state.conversations)) return;
    setState((current) => {
      const target = current.conversations[conversationId];
      if (!canMoveToMargin(target, current.conversations)) return current;
      return focusDocument({ ...current, conversations: { ...current.conversations,
        [conversationId]: sideDocumentToMarginNote(target) } }, conversationId);
    });
    setClosedMarginNotes((current) => ({ ...current, [conversation.parentId!]: false }));
    setDocumentFocusSequence((sequence) => sequence + 1);
  }

  function handleResizeMarginDocument(conversationId: string, size: MarginDocumentSize) {
    setState((current) => {
      const target = current.conversations[conversationId];
      if (!target?.document?.marginNote) return current;
      return { ...current, conversations: { ...current.conversations, [conversationId]: {
        ...target, updatedAt: new Date().toISOString(), document: { ...target.document,
          marginNote: { ...target.document.marginNote, size } },
      } } };
    });
  }

  /** Puts the cursor at the end of a newly created document once its editor mounts. */
  function focusNewDocumentEditor(documentId: string) {
    const started = performance.now();
    let placed = false;
    const focus = () => {
      const active = document.activeElement;
      // The editor can mount again as the page settles, dropping the caret on the page; it is put back
      // for a moment, but never taken from a field the person has moved to.
      if (!placed || !active || active === document.body) {
        const host = [...document.querySelectorAll<HTMLElement>("[data-document-id]")].find((element) => element.dataset.documentId === documentId);
        const editable = host?.querySelector<HTMLElement>("[contenteditable='true'], textarea");
        if (editable) {
          editable.focus({ preventScroll: true });
          if (editable instanceof HTMLTextAreaElement) editable.setSelectionRange(editable.value.length, editable.value.length);
          else {
            const range = document.createRange();
            range.selectNodeContents(editable);
            range.collapse(false);
            window.getSelection()?.removeAllRanges();
            window.getSelection()?.addRange(range);
          }
          placed = true;
        }
      }
      // Frames until the editor first mounts, then a few light checks while the page settles.
      if (performance.now() - started < 1500) {
        if (placed) window.setTimeout(focus, 120);
        else window.requestAnimationFrame(focus);
      }
    };
    window.requestAnimationFrame(focus);
  }

  /**
   * A new margin note or side document acts on the selection, else the paragraph at the caret, else the whole document.
   * The phone's + menu, the header's Note and Side doc buttons, the ⋮ menu and ⌘⇧M / ⌘⇧D all start here.
   */
  function prepareNewTarget(conversationId: string): MobileCreateTarget {
    if (selectionDraft?.conversationId === conversationId) { createMenuPassage.current = selectionDraft; return "selection"; }
    const paragraph = caretParagraphIn(conversationId);
    createMenuPassage.current = paragraph ? { ...paragraph, prompt: "", sourceKind: "message", sourceContent: paragraph.quote } : null;
    return paragraph ? "paragraph" : "document";
  }
  function prepareCreateMenu(): MobileCreateTarget { return prepareNewTarget(activeConversation.id); }
  /**
   * With nothing selected in an open PDF, a new note or side document belongs to the place being read:
   * the page a third of the way down the view, and how far down that page. Without it they would
   * join the PDF's header, far from the page they are about.
   */
  function pdfReadingPlace(conversationId: string) {
    const conversation = currentStateRef.current.conversations[conversationId];
    const spot = conversation?.vaultFile?.kind === "pdf" ? pdfNavigationFor(conversationId)?.spot() : null;
    if (!spot) return null;
    const startOffset = Math.round(Math.min(1, Math.max(0, spot.down)) * 1000);
    const label = pdfNavigationFor(conversationId)?.labels?.[spot.page - 1];
    return { sourceMessageId: pdfPageSpotSourceId(spot.page, spot.down), startOffset, endOffset: startOffset + 1,
      quote: `Page ${label || spot.page}` };
  }
  function handleCreateMenuSideDocument(conversationId: string = activeConversation.id) {
    if (createMenuPassage.current) { handleCreateSelectionSideDocument(createMenuPassage.current); return; }
    const place = pdfReadingPlace(conversationId);
    const source = currentStateRef.current.conversations[conversationId];
    if (!place || !source) { handleAddSideChat(conversationId); return; }
    const now = new Date().toISOString();
    const id = createId("conversation");
    const sideDocument: Conversation = { ...createSideConversation({ createdAt: now, id, sourceConversation: source }),
      branchAnchor: { id: createId("anchor"), sourceConversationId: source.id, ...place, prompt: "Side document", createdAt: now } };
    setSelectionDraft(null);
    setMainViewMode("chat");
    setState((current) => {
      if (!current.conversations[source.id]) return current;
      const next = addChildConversation(current, sideDocument, { activate: true, groupSourceId: source.id });
      currentStateRef.current = next;
      return next;
    });
    setDocumentFocusSequence((sequence) => sequence + 1);
    focusNewDocumentEditor(id);
  }
  function handleCreateMenuNote(conversationId: string = activeConversation.id) {
    if (createMenuPassage.current) { handleCreateSelectionNote(createMenuPassage.current); return; }
    const place = pdfReadingPlace(conversationId);
    const noteId = handleCreateNote(place ? { conversationId, content: "", title: place.quote, ...place }
      : { conversationId, content: "", sourceMessageId: null });
    // "Page 12" only stands in for a name: once the note has a sentence or two, the AI names it.
    if (place) provisionalDocumentTitles.current.set(noteId, place.quote);
    focusNewDocumentEditor(noteId);
  }
  /** New margin note on the selection, the caret's paragraph, or the document (header Note button, ⋮, ⌘⇧M). */
  function handleNewMarginNote(conversationId: string) {
    prepareNewTarget(conversationId);
    handleCreateMenuNote(conversationId);
  }
  /** New side document from the selection, the caret's paragraph, or the document (header Side doc button, ⋮, ⌘⇧D). */
  function handleNewSideDocument(conversationId: string) {
    prepareNewTarget(conversationId);
    handleCreateMenuSideDocument(conversationId);
  }
  /** Only where Move to margin can bring it back: vault files and public topics stay as they are. */
  function canTurnIntoSideDocument(conversation: Conversation | undefined) {
    return Boolean(conversation && isCompactDocument(conversation) && conversation.parentId && !conversation.vaultFile && !conversation.publicTopic);
  }
  /** A margin note becomes a side document of its own: its own pane, path crumb and map node. Move to margin undoes it. */
  function handleTurnNoteIntoSideDocument(conversationId: string) {
    if (!canTurnIntoSideDocument(state.conversations[conversationId])) return;
    setNotesBeside((current) => current.filter((id) => id !== conversationId));
    setState((current) => {
      const target = current.conversations[conversationId];
      if (!isMarginNoteDocument(target)) return current;
      const next = { ...current, conversations: { ...current.conversations, [conversationId]: marginNoteToSideDocument(target) } };
      return placeDocumentAfterParent(focusDocument(next, conversationId), conversationId);
    });
    suppressNextChatAutoCenterRef.current = false;
    setDocumentFocusSequence((sequence) => sequence + 1);
  }

  /** Files picked from the + menu join the vault; one document opens right away. */
  function handleCreateMenuUpload(files: File[]) {
    setUploadNotice({ message: files.length === 1 ? `Adding “${files[0]!.name}”…` : `Adding ${files.length} files…`, kind: "info" });
    vault.uploadFiles(files).then(({ added, documentIds, summary }) => {
      setUploadNotice({ message: summary || "Nothing was added.", kind: added.length ? "success" : "error" });
      if (documentIds.length === 1) handleSelectConversation(documentIds[0]!, { nextViewMode: "chat" });
    }, (failure: unknown) => {
      setUploadNotice({ message: failure instanceof Error ? failure.message : "Those files couldn’t be added. Try again.", kind: "error" });
    });
  }

  function closeSelectionDraft() {
    setSelectionDraft(null);
    window.getSelection()?.removeAllRanges();
  }

  /** Mark the selected passage with a highlight, or take the mark off when it already has one. */
  function handleToggleSelectionHighlight() {
    if (!selectionDraft?.sourceBlockId) return;
    const draft = joinSelectedLines(selectionDraft);
    if (!draft?.sourceBlockId) return;
    const conversation = currentStateRef.current.conversations[draft.conversationId];
    const document = conversation ? getEditableDocument(conversation) : null;
    const block = document?.blocks.find((item) => item.id === draft.sourceBlockId);
    const content = block && block.content.slice(draft.startOffset, draft.endOffset) === draft.quote
      ? toggleMarkdownHighlight(block.content, draft.startOffset, draft.endOffset) : null;
    if (!conversation || !document || !block || content === null) {
      setDocumentErrors((current) => ({ ...current, [draft.conversationId]: "That passage can't be highlighted. Select plain text within one paragraph." }));
      closeSelectionDraft();
      return;
    }
    const now = new Date().toISOString();
    const updated = { ...conversation, updatedAt: now, document: { ...document,
      blocks: document.blocks.map((item) => item.id === block.id ? { ...item, content, updatedAt: now } : item) } };
    setState((current) => {
      const next = replaceDocumentConversation(current, updated);
      currentStateRef.current = next;
      return next;
    });
    closeSelectionDraft();
  }

  /** Bold, a heading, a list…: the selection toolbar's format row writes the Markdown into the passage's block. */
  function handleFormatSelection(format: SelectionFormat) {
    if (!selectionDraft?.sourceBlockId) return;
    const draft = selectionDraft;
    const conversation = currentStateRef.current.conversations[draft.conversationId];
    const document = conversation ? getEditableDocument(conversation) : null;
    const block = document?.blocks.find((item) => item.id === draft.sourceBlockId);
    const content = block && block.content.slice(draft.startOffset, draft.endOffset) === draft.quote
      ? applySelectionFormat(block.content, draft.startOffset, draft.endOffset, format) : null;
    if (!conversation || !document || !block || content === null) {
      if (!block || block.content.slice(draft.startOffset, draft.endOffset) !== draft.quote) {
        setDocumentErrors((current) => ({ ...current, [draft.conversationId]: "That passage can't be formatted. Select text within one paragraph." }));
      }
      closeSelectionDraft();
      return;
    }
    const now = new Date().toISOString();
    const updated = { ...conversation, updatedAt: now, document: { ...document,
      blocks: document.blocks.map((item) => item.id === block.id ? { ...item, content, updatedAt: now } : item) } };
    setState((current) => {
      const next = replaceDocumentConversation(current, updated);
      currentStateRef.current = next;
      return next;
    });
    closeSelectionDraft();
  }

  /** Search the vault for the selected passage. */
  function handleFindRelatedToSelection(passage: SelectionDraft | null = selectionDraft) {
    if (!passage) return;
    setSearchQuery(passage.quote.replace(/\s+/g, " ").trim().slice(0, 200));
    closeSelectionDraft();
    handleOpenSearch();
  }

  /** A side document about the selected passage, without AI: the passage is quoted at the top and linked back. */
  function handleCreateSelectionSideDocument(passage: SelectionDraft | null = selectionDraft) {
    if (!passage) return;
    const draft = joinSelectedLines(passage);
    if (!draft) return;
    const source = currentStateRef.current.conversations[draft.conversationId];
    if (!source) return;
    const sourceDocument = source.document ? getEditableDocument(source) : null;
    const sourceBlock = draft.sourceBlockId ? sourceDocument?.blocks.find((block) => block.id === draft.sourceBlockId) : undefined;
    if (!sourceBlock && hasOverlappingAnchor(currentStateRef.current.conversations, draft)) {
      setOverlapNotice(OVERLAP_NOTICE);
      return;
    }
    const now = new Date().toISOString();
    const id = createId("conversation");
    const quote = draft.quote.trim();
    const sideDocument: Conversation = {
      id, kind: "chat", title: excerpt(quote.replace(/\s+/g, " "), 52) || "Untitled document", parentId: source.id,
      serviceId: source.serviceId, modelId: source.modelId, ...(source.ai ? { ai: structuredClone(source.ai) } : {}),
      documents: [...(source.documents ?? [])],
      branchAnchor: { id: createId("anchor"), sourceConversationId: source.id,
        sourceMessageId: sourceBlock ? sourceBlock.sourceMessageId ?? `document:${sourceBlock.id}` : draft.messageId,
        ...(sourceBlock ? { sourceBlockId: sourceBlock.id } : {}),
        startOffset: draft.startOffset, endOffset: draft.endOffset, quote: draft.quote, prompt: "Side document", createdAt: now },
      childIds: [], messages: [], notes: [], createdAt: now, updatedAt: now,
      document: { schemaVersion: 1, prompts: [], generations: [], blocks: [{ id: createId("block"), kind: "markdown",
        content: quote.split(/\r?\n/).map((line) => line.trim() ? `> ${line}` : ">").join("\n"), authorship: "user", createdAt: now, updatedAt: now }] },
    };
    setState((current) => {
      const parent = current.conversations[source.id];
      if (!parent) return current;
      // A document block the passage points into is saved as a source message, as the AI path does.
      const snapshot = sourceBlock && !sourceBlock.sourceMessageId && sourceBlock.content.trim() && !parent.messages.some((message) => message.id === `document:${sourceBlock.id}`)
        ? [{ id: `document:${sourceBlock.id}`, role: "user" as const, content: sourceBlock.content, createdAt: sourceBlock.createdAt }] : [];
      const base = snapshot.length ? { ...current, conversations: { ...current.conversations, [parent.id]: { ...parent, messages: [...parent.messages, ...snapshot] } } } : current;
      const next = addChildConversation(base, sideDocument, { activate: true, sourceNoteId: draft.sourceNoteId });
      currentStateRef.current = next;
      return next;
    });
    setSelectionDraft(null);
    window.getSelection()?.removeAllRanges();
    setDocumentFocusSequence((sequence) => sequence + 1);
    focusNewDocumentEditor(id);
  }

  /** An empty margin note on the selected passage, open and ready to write in. */
  function handleCreateSelectionNote(passage: SelectionDraft | null = selectionDraft) {
    if (!passage) return;
    const draft = joinSelectedLines(passage);
    if (!draft) return;
    const stand = excerpt(draft.quote.trim().replace(/\s+/g, " "), 52);
    const noteId = handleCreateNote({
      content: "",
      // An empty note is named after its passage, so it can be told apart in lists.
      title: stand || undefined,
      conversationId: draft.conversationId,
      kind: "comment",
      sourceMessageId: draft.messageId,
      startOffset: draft.startOffset,
      endOffset: draft.endOffset,
      quote: draft.quote,
      sourceStandaloneNoteId: draft.sourceNoteId,
      sourceBlockId: draft.sourceBlockId,
    });
    // The passage's words only stand in for a name: once the note has a sentence or two, the AI names it.
    if (stand) provisionalDocumentTitles.current.set(noteId, stand);
    setSelectionDraft(null);
    window.getSelection()?.removeAllRanges();
    focusNewDocumentEditor(noteId);
  }

  function handleUpdateStandaloneNote(
    conversationId: string,
    noteId: string,
    content: string,
  ) {
    const now = new Date().toISOString();
    setState((current) => {
      const conversation = current.conversations[conversationId];
      if (!conversation || conversation.kind !== "note") return current;

      const notes = (conversation.notes ?? []).map((note) =>
        note.id === noteId && note.kind === "standalone"
          ? { ...note, content, updatedAt: now }
          : note,
      );
      const standaloneNote = notes.find(
        (note) => note.id === noteId && note.kind === "standalone",
      );
      const contextMessageId = getStandaloneNoteContextMessageId(noteId);
      const hasContextMessage = conversation.messages.some(
        (message) => message.id === contextMessageId,
      );

      return {
        ...current,
        conversations: {
          ...current.conversations,
          [conversationId]: {
            ...conversation,
            messages:
              standaloneNote && hasContextMessage
                ? upsertStandaloneNoteContextMessage(
                    conversation.messages,
                    standaloneNote,
                    now,
                  )
                : conversation.messages,
            notes,
            updatedAt: now,
          },
        },
      };
    });
  }

  function handleCreateMainConversation(kind: "document" | "board" = "document", title?: string) {
    const now = new Date().toISOString();
    const conversationId = createId("conversation");
    const created = createMainConversation({
      createdAt: now,
      id: conversationId,
      modelId: state.defaultModelId,
      serviceId: state.defaultServiceId,
    });
    const mainConversation = kind === "board" ? makeBoardDocument(created, now) : created;
    mainConversation.title = title?.trim() || (kind === "board" ? "Untitled board" : "Untitled document");
    setSelectionDraft(null);
    window.getSelection()?.removeAllRanges();
    setSearchModalOpen(false);
    setSearchExploreOpen(false);
    setSearchQuery("");

    if (mainViewMode === "tiles") {
      setMainViewMode("chat");
    }

    startTransition(() => {
      setState((current) => addRootConversation(current, mainConversation));
    });
    setDrafts((current) => ({
      ...current,
      [conversationId]: "",
    }));

    // A new page is for writing: the caret waits in it, as in Notes or Obsidian.
    if (kind === "document") focusNewDocumentEditor(conversationId);

    if (isMobileViewport) {
      setLeftSidebarOpen(false);
      setState((current) =>
        current.railOpen
          ? {
              ...current,
              railOpen: false,
            }
          : current,
      );
    }
  }

  function handleSavePublicTopic(topic: PublicTopic) {
    const existing = findSavedPublicTopic(state.conversations, topic);
    setState((current) => savePublicTopic(current, topic).state);
    mapUndoRef.current = null;
    setMapEditMessage(existing ? `${existing.title} is already in your map.` : `${topic.label} added to your map.`);
  }

  /** A document Explore makes from a Wikipedia passage or answer, under a saved topic note when there is one. */
  /** A Wikipedia article from Keep reading, kept as a note connected to the page it was found under, and opened beside it. */
  function handleKeepWikipediaArticle(sourceId: string, topic: PublicTopic) {
    const id = createId("note-conversation");
    const note = { id, noteId: createId("note"), createdAt: new Date().toISOString(), title: topic.label.slice(0, 100), linkedTo: sourceId,
      content: `${topic.description ? `${topic.description}\n\n` : ""}Source: [${topic.label} on Wikipedia](${topic.wikipediaUrl})\n` };
    setState((current) => createMapNote(current, note));
    setVaultAddedNotice(`“${topic.label}” was added to your vault, connected to this page.`);
    // The new note is its own family, so it opens as a guest beside the page (as openLinkedDocumentBeside does).
    setLinkGuests((current) => [...current.filter((guest) => guest.id !== id), { id, sourceId }]);
    setBesideRequest((current) => ({ id, sequence: (current?.sequence ?? 0) + 1 }));
  }

  function handleCreateExploreDocument({ title, content, parentId }: { title: string; content: string; parentId?: string }): string | null {
    const note = { id: createId("note-conversation"), noteId: createId("note"), createdAt: new Date().toISOString(), title: title.slice(0, 100), content };
    const next = parentId && state.conversations[parentId] ? addMapChildNote(state, { ...note, parentId, activate: false }) : createMapNote(state, note);
    if (!next.conversations[note.id]) return null;
    setState((current) => parentId && current.conversations[parentId] ? addMapChildNote(current, { ...note, parentId, activate: false }) : createMapNote(current, note));
    return note.id;
  }

  /** Turns map previews into notes, each connected to what it was explored from. Returns the note each became. */
  function handleKeepExplored(exploration: MapExploration, ids: string[], detached: string[] = []): Record<string, string> {
    const identities = new Map<string, { id: string; noteId: string }>();
    const options = { createdAt: new Date().toISOString(), detached,
      newNote: (itemId: string) => {
        if (!identities.has(itemId)) identities.set(itemId, { id: createId("note-conversation"), noteId: createId("note") });
        return identities.get(itemId)!;
      } };
    const { kept, state: keptState } = keepExploredItems(state, exploration, ids, options);
    const keptIds = Object.keys(kept);
    if (!keptIds.length) return kept;
    // A kept topic starts with a line saying what it is, so the new document isn't empty.
    const intros = topicIntros(keptState, exploration, kept);
    setState((current) => fillTopicIntros(keepExploredItems(current, exploration, ids, options).state, intros));
    mapUndoRef.current = null;
    // Keeping stays on the map: a short notice, no split pane with the new document.
    setVaultAddedNotice(keptIds.length === 1 ? `“${exploration.items[keptIds[0]]?.label ?? "The topic"}” was added to your vault.` : `${keptIds.length} topics were added to your vault.`);
    // Wikipedia's own summary, when it has one, replaces the one-line intro a moment later (unless it was edited).
    for (const intro of intros) {
      if (!intro.wikipediaUrl) continue;
      void getWikipediaSummary(intro.wikipediaUrl).then((summary) => {
        const text = summary ? topicSummaryIntro(summary.extract, intro) : null;
        if (text) setState((current) => replaceTopicIntro(current, intro.conversationId, intro.content, text));
      }, () => undefined);
    }
    return kept;
  }

  /** Adds a page of Wikipedia connections to a note, adopting the matched article as its topic. */
  function handleAddTopicConnections(conversationId: string, expansion: PublicExpansion): number {
    const createdAt = new Date().toISOString();
    const topics = new Map(expansion.topics.map((topic) => [topic.id, topic]));
    const connections = expansion.relations.flatMap((relation) => relation.sourceId === expansion.topic.id && topics.has(relation.targetId)
      ? [{ topic: topics.get(relation.targetId)!, kind: wikipediaConnectionKind(relation.propertyId), note: `Wikipedia · ${relation.label}${relation.wikidata ? ` · Wikidata: ${wikidataStatement(relation, expansion.topic.label, topics.get(relation.targetId)!.label)}` : ""}` }] : []);
    const apply = (current: AppState) => {
      const conversation = current.conversations[conversationId];
      if (!conversation) return { state: current, added: 0 };
      const withTopic = conversation.publicTopic ? current
        : findSavedPublicTopic(current.conversations, expansion.topic) ? current
        : { ...current, conversations: { ...current.conversations, [conversationId]: { ...conversation, publicTopic: { ...expansion.topic, aliases: [...expansion.topic.aliases] } } } };
      return connectPublicTopics(withTopic, conversationId, connections, { createdAt, origin: "import" });
    };
    const { added } = apply(state);
    if (added) setState((current) => apply(current).state);
    mapUndoRef.current = null;
    setMapEditMessage(added ? `${added} Wikipedia topics connected to ${state.conversations[conversationId]?.title}.` : "Those Wikipedia topics are already connected.");
    return added;
  }

  /** Saves a private AI answer as a child note (or a new note when there is no parent), with its related topics connected to it. */
  function handleSavePrivateAnswer(conversationId: string | null, answer: PrivateAnswer) {
    if (conversationId && !state.conversations[conversationId]) return;
    const id = createId("note-conversation");
    const noteId = createId("note");
    const createdAt = new Date().toISOString();
    const content = `> AI answer to “${answer.question.replace(/\s+/g, " ")}”. Review before relying on it.\n\n${answer.answer}`;
    setState((current) => {
      if (conversationId && !current.conversations[conversationId]) return current;
      const next = conversationId
        ? addMapChildNote(current, { parentId: conversationId, id, noteId, createdAt, title: answer.question.slice(0, 100), content, activate: false })
        : createMapNote(current, { id, noteId, createdAt, title: answer.question.slice(0, 100), content });
      return connectPublicTopics(next, id, answer.related.map((topic) => ({
        topic: { id: topic.id, aliases: [], label: topic.label, description: topic.description, wikidataUrl: `https://www.wikidata.org/wiki/${topic.id}`, wikipediaUrl: wikipediaArticleUrl(topic.label), retrievedAt: createdAt },
        kind: "related" as const, note: topic.relation,
      })), { createdAt, origin: "ai" }).state;
    });
    mapUndoRef.current = null;
    setMapEditMessage(`Answer saved as a note${conversationId ? ` under ${state.conversations[conversationId]?.title}` : ""}${answer.related.length ? ", with its topics connected" : ""}.`);
  }

  function handleCreateMapNote(args: { linkedTo?: string; url?: string; position?: { x: number; y: number } }) {
    const id = createId("note-conversation");
    const createdAt = new Date().toISOString();
    const noteId = createId("note");
    setState((current) => createMapNote(current, { ...args, id, noteId, createdAt }));
    setGraphFocusRequest({ conversationId: id, requestId: ++graphFocusRequestCounterRef.current, openReader: true });
  }

  function handleSetMapConnection(source: string, target: string, connected: boolean) {
    const now = new Date().toISOString();
    if (setPersonalMapConnection(state, source, target, connected, now) === state) return;
    setState((current) => setPersonalMapConnection(current, source, target, connected, now));
    mapUndoRef.current = (current) => setPersonalMapConnection(current, source, target, !connected, new Date().toISOString());
    setMapEditMessage(connected ? "Connection added to your map." : "Connection removed. Both notes are still in your workspace.");
  }

  function handleSetMapRelation(args: { sourceId: string; targetId: string; type: DocumentRelationTypeId | null; previousType: DocumentRelationTypeId | null; remove?: boolean }) {
    const now = new Date().toISOString();
    if (setDocumentRelation(state, { ...args, updatedAt: now }) === state) return;
    const previous = [args.sourceId, args.targetId].flatMap((id) => state.conversations[id] ? [{ id,
      relations: state.conversations[id].relations, linkedConversationIds: state.conversations[id].linkedConversationIds }] : []);
    setState((current) => setDocumentRelation(current, { ...args, updatedAt: now }));
    mapUndoRef.current = (current) => restoreDocumentConnections(current, previous, new Date().toISOString());
    const label = args.type ? getDocumentRelationType(args.type)?.label.toLowerCase() : null;
    setMapEditMessage(args.remove ? "Relation removed. Both documents are still in your workspace."
      : label ? `Saved: ${state.conversations[args.sourceId]?.title} ${label} ${state.conversations[args.targetId]?.title}.` : "Saved as an untyped connection.");
  }

  function handleAddMapChildNote(parentId: string) {
    if (!state.conversations[parentId]) return;
    const id = createId("note-conversation");
    const noteId = createId("note");
    const createdAt = new Date().toISOString();
    setState((current) => addMapChildNote(current, { parentId, id, noteId, createdAt }));
    setGraphFocusRequest({ conversationId: id, requestId: ++graphFocusRequestCounterRef.current, openReader: true });
  }

  function handleRemoveMapNote(id: string) {
    const removed = getRemovableMapNote(state, id);
    if (!removed) return;
    const replacement = createMainConversation({ id: createId("conversation"), modelId: state.defaultModelId, serviceId: state.defaultServiceId });
    setState((current) => removeMapNote(current, id, replacement));
    mapUndoRef.current = (current) => restoreMapNote(current, removed);
    setMapEditMessage(`${removed.conversation.title} removed from your workspace.`);
  }

  function handleUndoMapEdit() {
    const undo = mapUndoRef.current;
    if (!undo) return;
    setState(undo);
    mapUndoRef.current = null;
    setMapEditMessage("Restored your last map edit.");
  }

  function handleCreateStandaloneNote() {
    const now = new Date().toISOString();
    const conversationId = createId("note-conversation");
    const noteConversation = createStandaloneNoteConversation({
      createdAt: now,
      id: conversationId,
      modelId: state.defaultModelId,
      noteId: createId("note"),
      serviceId: state.defaultServiceId,
    });
    setSelectionDraft(null);
    window.getSelection()?.removeAllRanges();
    setSearchModalOpen(false);
    setSearchExploreOpen(false);
    setSearchQuery("");
    setMainViewMode("chat");

    startTransition(() => {
      setState((current) => addRootConversation(current, noteConversation));
    });

    if (isMobileViewport) {
      setLeftSidebarOpen(false);
      setState((current) =>
        current.railOpen ? { ...current, railOpen: false } : current,
      );
    }
  }

  function handleAddSideChat(sourceConversationId: string) {
    if (!state.conversations[sourceConversationId]) {
      return;
    }

    const now = new Date().toISOString();
    const sideConversationId = createId("conversation");

    setSelectionDraft(null);
    window.getSelection()?.removeAllRanges();
    setMainViewMode("chat");

    startTransition(() => {
      setState((current) => {
        const sourceConversation = current.conversations[sourceConversationId];

        if (!sourceConversation) {
          return current;
        }

        const sideConversation = createSideConversation({
          createdAt: now,
          id: sideConversationId,
          sourceConversation,
        });
        return addChildConversation(current, sideConversation, {
          activate: true,
          groupSourceId: sourceConversation.id,
        });
      });
    });

    setDrafts((current) => ({
      ...current,
      [sideConversationId]: "",
    }));

    if (isMobileViewport) {
      setLeftSidebarOpen(false);
    }
  }

  function handleAddGraphChildChat(parentConversationId: string) {
    if (!state.conversations[parentConversationId]) {
      return null;
    }

    const now = new Date().toISOString();
    const childConversationId = createId("conversation");

    setSelectionDraft(null);
    window.getSelection()?.removeAllRanges();

    setState((current) => {
      const parentConversation =
        current.conversations[parentConversationId];

      if (!parentConversation) {
        return current;
      }

      const childConversation = createChildConversation({
        createdAt: now,
        id: childConversationId,
        parentConversation,
      });
      return addChildConversation(current, childConversation);
    });

    setDrafts((current) => ({
      ...current,
      [childConversationId]: "",
    }));

    return childConversationId;
  }

  function handleOpenSearch(variant: "search" | "switcher" = "search") {
    setSearchVariant(variant);
    if (isMobileViewport) {
      setLeftSidebarOpen(false);
      setState((current) =>
        current.railOpen
          ? {
              ...current,
              railOpen: false,
            }
          : current,
      );
    }

    setSearchModalOpen(true);
  }

  function handleCloseSearch() {
    setSearchModalOpen(false);
    setSearchExploreOpen(false);
  }

  /** Without a mode, focus the result as search always has; with one, follow Expand here / Open beside. */
  function openSearchConversation(conversationId: string, mode?: VaultSearchOpenMode) {
    // A margin note picked in search opens as a document of its own: a whole page (with the strip back to
    // its page), or beside its page with ⌘↵. Closing it puts it back in the margin.
    if (isCompactDocument(state.conversations[conversationId])) {
      setNotesBeside((current) => current.includes(conversationId) ? current : [...current, conversationId]);
      handleSelectConversation(conversationId, { nextViewMode: "chat" });
      setMaximizedDocumentId(mode === "beside" ? null : conversationId);
      return;
    }
    if (!mode || mainViewMode !== "chat") handleSelectConversation(conversationId, { nextViewMode: "chat" });
    else if (mode === "beside") openSearchResultBeside(conversationId);
    else handleExpandDocumentHere(conversationId);
  }

  /** Open beside from search: a result from another family joins as a guest beside the document being read, as a [[link]] does,
   * instead of swapping the whole strip over to its own family. */
  function openSearchResultBeside(conversationId: string) {
    // A guest is shown after a document of the scrolling strip, so a pinned pane or a guest hands over to the strip's document.
    const anchorId = familyScrollingDocuments.some((document) => document.id === activeConversation.id) ? activeConversation.id : workspaceFocusId;
    openLinkedDocumentBeside(anchorId, conversationId);
  }

  /** Sidebar ⋯ → Open beside: the document opens next to the one being read, as Open beside from search does. */
  function handleOpenSidebarDocumentBeside(conversationId: string) {
    if (conversationId === activeConversation.id) return;
    if (isMobileViewport) setLeftSidebarOpen(false);
    if (isCompactDocument(state.conversations[conversationId])) { openSearchConversation(conversationId, "beside"); return; }
    if (mainViewMode !== "chat") setMainViewMode("chat");
    openRelatedDocument(conversationId, "beside");
  }

  /**
   * A related note from Keep reading. The server finds notes across the whole vault, so one may still be only in the
   * cloud (not downloaded to this device yet): it is downloaded first, then opened here or beside, as a [[link]] is.
   */
  // A related note found by the server may not be on this device yet; it is downloaded first, then linked.
  function linkRelatedDocument(sourceId: string, conversationId: string) {
    if (state.conversations[conversationId]) { handleSetMapConnection(sourceId, conversationId, true); return; }
    setPendingRelatedLinks((current) => [...current, { sourceId, id: conversationId }]);
    const forget = () => setPendingRelatedLinks((current) => current.filter((link) => link.id !== conversationId || link.sourceId !== sourceId));
    if (!vault.loadCloudDocuments) { forget(); return; }
    vault.loadCloudDocuments([conversationId]).catch((error) => {
      console.warn("The related note couldn't be downloaded to link it", error);
      forget();
    });
  }

  function openRelatedDocument(conversationId: string, mode: "here" | "beside") {
    if (state.conversations[conversationId]) {
      if (mode === "beside") openSearchResultBeside(conversationId);
      else handleSelectConversation(conversationId, { nextViewMode: "chat" });
      return;
    }
    if (mode === "beside") {
      setPendingWikiLinkOpen({ sourceId: activeConversation.id, id: conversationId });
      void vault.loadCloudDocuments?.([conversationId]).catch(() => setPendingWikiLinkOpen(null));
      return;
    }
    const path = vault.cloudDocuments?.find((entry) => entry.id === conversationId)?.path;
    if (!path) return;
    void vault.openCloudDocument(path).then(() => {
      setMainViewMode("chat");
      if (isMobileViewport) setLeftSidebarOpen(false);
    }).catch(() => undefined);
  }

  // Pages saved from Chrome come back from their document, so a device that hasn't downloaded it yet does.
  const savedTabsInCloud = inExtension ? undefined : vault.cloudDocuments?.find((entry) => isSavedTabsDocument(entry.id))?.id;
  useEffect(() => {
    if (savedTabsInCloud) void vault.loadCloudDocuments?.([savedTabsInCloud]).catch(() => undefined);
  }, [savedTabsInCloud]);
  // ?document=<id>, from the extension's Open Saved tabs: downloaded if it is only in the cloud, then shown once it is here.
  const [linkedDocument, setLinkedDocument] = useState(() => readDocumentLink(window.location.search));
  const linkedInCloud = !!linkedDocument && !!vault.cloudDocuments?.some((entry) => entry.id === linkedDocument);
  const linkedHere = !!linkedDocument && !!state.conversations[linkedDocument];
  useEffect(() => {
    if (!linkedDocument || !vault.ready) return;
    if (!linkedHere) {
      if (linkedInCloud) void vault.loadCloudDocuments?.([linkedDocument]).catch(() => undefined);
      return;
    }
    setLinkedDocument(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("document");
    window.history.replaceState(window.history.state, "", url);
    handleSelectConversation(linkedDocument, { nextViewMode: "chat" });
  }, [linkedDocument, vault.ready, linkedInCloud, linkedHere]);

  function handleOpenSearchSource(source: SearchEvidenceRef, mode?: VaultSearchOpenMode) {
    if (source.sourceKind === "annotation" && source.noteId) {
      const migrated = Object.values(state.conversations).find((item) => item.parentId === source.conversationId && item.document?.marginNote?.legacyNoteId === source.noteId);
      if (migrated) {
        handleOpenSearchSource({ ...source, conversationId: migrated.id, sourceKind: "document",
          sourceBlockId: migrated.document!.blocks[0]?.id, noteId: undefined, messageId: undefined }, mode);
        return;
      }
    }
    if (resolveSearchSource(state.conversations, source).status === "missing") return;
    setSearchModalOpen(false);
    setSearchExploreOpen(false);
    openSearchConversation(source.conversationId, mode);
    setSearchSourceRequest((current) => ({ source, sequence: (current?.sequence ?? 0) + 1 }));
  }

  function handleOpenVaultSearchDocument(hit: VaultSearchDocumentHit, mode: VaultSearchOpenMode) {
    const target = hit.target;
    if (target.kind === "cloud") {
      if (mode === "beside" && mainViewMode === "chat") {
        // Still in the cloud: download it without showing it, then open it beside, as a [[link]] to a cloud document does.
        const sourceId = activeConversation.id;
        void vault.openCloudDocument(target.path, { focus: false }).then((id) => {
          handleCloseSearch();
          if (id) setPendingWikiLinkOpen({ sourceId, id });
        }).catch(() => undefined);
        return;
      }
      // Still in the cloud: download it, then show it, as the cloud list does.
      void vault.openCloudDocument(target.path).then(() => {
        handleCloseSearch();
        setMainViewMode("chat");
        if (isMobileViewport) setLeftSidebarOpen(false);
      }).catch(() => undefined);
      return;
    }
    handleCloseSearch();
    openSearchConversation(target.conversationId, mode);
  }

  function handleOpenVaultSearchPassage(hit: VaultSearchPassageHit, mode: VaultSearchOpenMode) {
    if (hit.cloudPath && !state.conversations[hit.conversationId]) {
      if (mode === "beside" && mainViewMode === "chat") {
        const sourceId = activeConversation.id;
        void vault.openCloudDocument(hit.cloudPath, { focus: false }).then((id) => {
          handleCloseSearch();
          if (id) setPendingWikiLinkOpen({ sourceId, id });
          setSearchSourceRequest((current) => ({ source: hit.evidence, sequence: (current?.sequence ?? 0) + 1 }));
        }).catch(() => undefined);
        return;
      }
      // Still in the cloud: download it, then show the passage.
      void vault.openCloudDocument(hit.cloudPath).then(() => {
        handleCloseSearch();
        setMainViewMode("chat");
        if (isMobileViewport) setLeftSidebarOpen(false);
        setSearchSourceRequest((current) => ({ source: hit.evidence, sequence: (current?.sequence ?? 0) + 1 }));
      }).catch(() => undefined);
      return;
    }
    handleOpenSearchSource(hit.evidence, mode);
  }

  function handleSelectSearchResult(conversationId: string) {
    handleCloseSearch();
    handleSelectConversation(conversationId, { nextViewMode: "chat" });
  }

  function handleFocusVisibleDocument(conversationId: string) {
    if (currentStateRef.current.activeConversationId === conversationId) return;
    // Clicking into an already visible editor must not scroll it away from the pointer.
    suppressNextChatAutoCenterRef.current = true;
    setState((current) => focusDocument(current, conversationId, false));
  }

  /** A linked guest closes from beside its link's document without touching its own family's layout. */
  function closeLinkGuest(conversationId: string) {
    const guest = familyLinkGuests.find((item) => item.id === conversationId);
    if (!guest) return false;
    if (selectionDraft?.conversationId === conversationId) setSelectionDraft(null);
    setLinkGuests((current) => current.filter((item) => item.id !== conversationId));
    if (activeConversation.id === conversationId) handleSelectConversation(guest.sourceId, { restorePath: false });
    return true;
  }

  function handleMinimizeDocument(conversationId: string) {
    if (closeLinkGuest(conversationId)) return;
    if (selectionDraft?.conversationId === conversationId) setSelectionDraft(null);
    setState((current) => minimizeDocument(current.documentDock ? {
      ...current, documentDock: { ...current.documentDock, tree: removePinnedDocument(current.documentDock.tree, conversationId) },
    } : current, conversationId));
  }

  function handleCloseDocument(conversationId: string) {
    if (handlePutNoteBack(conversationId)) return;
    if (closeLinkGuest(conversationId)) return;
    if (selectionDraft?.conversationId === conversationId) setSelectionDraft(null);
    setState((current) => closeDocument(current.documentDock ? {
      ...current, documentDock: { ...current.documentDock, tree: removePinnedDocument(current.documentDock.tree, conversationId) },
    } : current, conversationId));
  }

  function handleHideAllDocuments(action: "minimize" | "close") {
    // Snapshot the tabs before changing focus or removing pinned panes.
    const guestIds = new Set(familyLinkGuests.map((guest) => guest.id));
    const ids = tabDocuments.map((document) => document.id).filter((id) => !guestIds.has(id));
    if (guestIds.size) setLinkGuests((current) => current.filter((guest) => !guestIds.has(guest.id)));
    if (!ids.length) return;
    setSelectionDraft(null);
    setScrollingDocumentId(workspaceFocusId);
    setState((current) => {
      const hide = action === "close" ? closeDocument : minimizeDocument;
      let next = current;
      for (const id of ids) {
        if (next.documentDock) next = { ...next, documentDock: { ...next.documentDock,
          tree: removePinnedDocument(next.documentDock.tree, id) } };
        next = hide(next, id);
      }
      // Keep the same document family on screen instead of switching to a closed pin's family.
      const family = getDocumentWorkspace(next.conversations, workspaceFocusId);
      return family.root ? { ...next, activeConversationId: workspaceFocusId, rootId: family.root.id } : next;
    });
  }

  function handleToggleDocumentPin(conversationId: string) {
    setSelectionDraft(null);
    revealMarginAncestors(conversationId);
    const body = panelRefs.current[conversationId]?.querySelector<HTMLElement>(".document-body");
    if (body) panelScrollPositionsRef.current[conversationId] = body.scrollTop;
    setState((current) => {
      if (!current.conversations[conversationId]) return current;
      const dock = normalizeDocumentDock(current.documentDock, current.conversations);
      const tree = dock?.tree ?? null;
      if (listPinnedDocumentIds(tree).includes(conversationId)) {
        return { ...current, documentDock: { ...dock, width: dock?.width ?? 0.4, tree: removePinnedDocument(tree, conversationId) } };
      }
      // Pinning also restores a minimized document, without changing the active editor.
      const restored = focusDocument(current, conversationId, false);
      return { ...restored, activeConversationId: current.activeConversationId, rootId: current.rootId,
        documentDock: { ...dock, width: dock?.width ?? 0.4, tree: addPinnedDocument(tree, conversationId) } };
    });
  }

  function handleToggleDocumentPinScope(conversationId: string) {
    function toggle(node: DocumentDockNode | null): DocumentDockNode | null {
      if (!node) return null;
      if (node.type === "pane") return node.documentId === conversationId
        ? { ...node, scope: node.scope === "family" ? "workspace" : "family" } : node;
      return { ...node, first: toggle(node.first)!, second: toggle(node.second)! };
    }
    setState((current) => {
      const dock = normalizeDocumentDock(current.documentDock, current.conversations);
      if (!dock) return current;
      const next = { ...current, documentDock: { ...dock, tree: toggle(dock.tree) } };
      return current.activeConversationId === conversationId && !familyPinnedDocumentIds.includes(conversationId)
        && !familyDocumentIds.has(conversationId) ? focusDocument(next, workspaceFocusId, false) : next;
    });
  }

  function revealMarginAncestors(conversationId: string) {
    setClosedMarginNotes((current) => {
      const next = { ...current };
      for (const item of getConversationPath(state.conversations, conversationId)) {
        if (item.parentId && isCompactDocument(item)) next[item.parentId] = false;
      }
      return next;
    });
  }

  function handleSelectConversation(
    conversationId: string,
    options: {
      nextViewMode?: MainViewMode;
      preserveRail?: boolean;
      keepSidebarOpen?: boolean;
      /** False focuses only this document (tabs, breadcrumbs) instead of reopening its closed ancestors. */
      restorePath?: boolean;
      /** Expand here: this document takes the replaced document's place, which closes. */
      replaceId?: string;
    } = {},
  ) {
    // A step or stage kept in a roadmap's page opens that page at its heading.
    const pageTarget = resolveMapTarget(conversationId, currentStateRef.current.conversations);
    if (pageTarget.id !== conversationId) {
      handleSelectConversation(pageTarget.id, options);
      openedPageStepRef.current = conversationId;
      if (pageTarget.blockId) revealDocumentBlock(pageTarget.id, pageTarget.blockId);
      return;
    }
    openedPageStepRef.current = null;
    revealMarginAncestors(conversationId);
    suppressNextChatAutoCenterRef.current = false;
    if ((!pinnedDocumentIds.includes(conversationId) || familyPinnedDocumentIds.includes(conversationId)) && !isHostedLinkGuest(conversationId)) {
      setScrollingDocumentId(conversationId);
    }
    setDocumentFocusSequence((sequence) => sequence + 1);
    setSelectionDraft(null);
    // A caret in the editor you're typing in stays (clicking a highlight there opens its document); selected text clears.
    const selection = window.getSelection();
    const active = window.document.activeElement;
    if (!(selection?.isCollapsed && active instanceof HTMLElement && active.isContentEditable && selection.anchorNode && active.contains(selection.anchorNode))) selection?.removeAllRanges();
    setMainViewMode(
      getConversationSelectionViewMode({
        currentViewMode: mainViewMode,
        requestedViewMode: options.nextViewMode,
        targetKind: state.conversations[conversationId]?.kind,
      }),
    );

    startTransition(() => {
      setState((current) => {
        if (!current.conversations[conversationId]) {
          return current;
        }

        return {
          ...(options.replaceId ? replaceDocument(current, options.replaceId, conversationId)
            : options.restorePath === false ? showDocument(current, conversationId)
            : focusDocument(current, conversationId)),
          railOpen: options.preserveRail ? current.railOpen : false,
        };
      });
    });

    if (isMobileViewport && !options.keepSidebarOpen) {
      setLeftSidebarOpen(false);
    }
  }

  /** Leave where you are as it is and go to a space, or to No space for null, where you left it. */
  function handleSwitchSession(sessionId: string | null) {
    const current = currentStateRef.current;
    if ((current.sessions?.activeId ?? null) === sessionId) return;
    const { state: next, documentId } = switchSession(current, sessionId);
    if (next === current) return;
    currentStateRef.current = next;
    setSpaceVisitors({ spaceId: sessionId, ids: [] });
    joinNextFocusRef.current = false;
    setState(next);
    setMaximizedDocumentId(null);
    // An empty space shows its start panel instead of a fresh, empty document.
    if (documentId) handleSelectConversation(documentId, { nextViewMode: "chat" });
    else if (sessionId) setMainViewMode("chat");
  }

  /** A new space, empty or holding `documentIds`, and you go into it. */
  function handleCreateSession(name?: string, documentIds: string[] = []) {
    const { state: next, sessionId } = createSession(currentStateRef.current, undefined, { name, documentIds });
    currentStateRef.current = next;
    setSpaceVisitors({ spaceId: sessionId, ids: [] });
    joinNextFocusRef.current = false;
    setState(next);
    setMaximizedDocumentId(null);
    if (!documentIds.length) setMainViewMode("chat");
  }

  function handleDeleteSession(sessionId: string) {
    const { state: next, wasActive, documentId } = deleteSession(currentStateRef.current, sessionId);
    currentStateRef.current = next;
    setState(next);
    if (!wasActive) return;
    setSpaceVisitors({ spaceId: null, ids: [] });
    if (documentId) handleSelectConversation(documentId, { nextViewMode: "chat" });
  }

  /** Keep a visiting document, with its family, in the space you're in. */
  function handleKeepInSpace(documentId: string) {
    const spaceId = currentStateRef.current.sessions?.activeId;
    if (spaceId) setState((current) => addDocumentsToSession(current, spaceId, [documentId]));
  }

  /** Add a document to a space or take it out, from its menu. The document stays in your vault either way. */
  function handleToggleSpaceDocument(spaceId: string, documentId: string) {
    const current = currentStateRef.current;
    const space = current.sessions?.items[spaceId];
    if (!space) return;
    if (!isInSpace(space, current.conversations, documentId)) { setState((latest) => addDocumentsToSession(latest, spaceId, [documentId])); return; }
    const rootId = getFamilyRootId(current.conversations, documentId);
    // Taken out of the space you're in while it's on screen, it stays open as a visitor.
    if (spaceId === current.sessions?.activeId && rootId === activeRootId) setSpaceVisitors((visitors) => ({ spaceId,
      ids: [...(visitors.spaceId === spaceId ? visitors.ids.filter((id) => id !== rootId) : []), rootId] }));
    setState((latest) => removeDocumentFromSession(latest, spaceId, documentId));
  }

  /**
   * In a space, × on a main document's tab takes it out: a visitor closes and a kept document
   * leaves the space (it stays in your vault). Side documents close as they always have.
   */
  function handleCloseTab(documentId: string) {
    const space = activeSpace;
    const rootId = getFamilyRootId(state.conversations, documentId);
    if (!space || rootId !== documentId || pinnedDocumentIds.includes(documentId)) { handleCloseDocument(documentId); return; }
    const rootTabs = [...spaceRootIds, ...visitorRootIds];
    const index = rootTabs.indexOf(rootId);
    if (visitorRootIds.includes(rootId)) setSpaceVisitors((visitors) => ({ ...visitors, ids: visitors.ids.filter((id) => id !== rootId) }));
    else setState((current) => removeDocumentFromSession(current, space.id, rootId));
    if (rootId !== activeRootId) return;
    const remaining = rootTabs.filter((id) => id !== rootId);
    const next = remaining[Math.min(index, remaining.length - 1)];
    if (next) handleSelectConversation(next, { restorePath: false });
  }

  /** The documents picked on an empty space's start panel join it, and the first opens. */
  function handleStartSpace(documentIds: string[]) {
    const spaceId = currentStateRef.current.sessions?.activeId;
    if (!spaceId || !documentIds.length) return;
    const next = addDocumentsToSession(currentStateRef.current, spaceId, documentIds);
    currentStateRef.current = next;
    setState(next);
    handleSelectConversation(documentIds[0], { nextViewMode: "chat" });
  }

  const spaceMenuActions: SpaceMenuActions = {
    spaces: orderedSpaces,
    isIn: (spaceId, documentId) => isInSpace(state.sessions?.items[spaceId], state.conversations, documentId),
    onToggle: handleToggleSpaceDocument,
    onCreateWith: (documentId, name) => {
      handleCreateSession(name, [documentId]);
      handleSelectConversation(documentId, { nextViewMode: "chat" });
    },
  };

  /** Move to a neighbour the way the navigator offers it: siblings take this pane's place, others focus. */
  function handleOpenNeighbor(conversationId: string, relation: NeighborRelation) {
    // The next lesson may be kept in the roadmap's own page: that opens the page at its heading.
    if (isPageStandIn(conversationId, state.conversations)) { handleSelectConversation(conversationId, { nextViewMode: "chat" }); return; }
    // A sibling already open or minimized comes back in its own place; others take this pane's place.
    const workspace = getDocumentWorkspace(state.conversations, conversationId);
    const open = isDocumentOnScreen(conversationId) || workspace.minimizedIds.includes(conversationId);
    if (relation === "sibling" && !open) handleSwitchDocumentInPlace(activeConversation.id, conversationId);
    else handleSelectConversation(conversationId, { nextViewMode: "chat" });
  }

  function handleChangeNavigationStyle(style: DocumentNavigationStyle) {
    setNavigationStyle(style);
    saveDocumentNavigationStyle(style);
  }

  /** Bring the sheet to rest somewhere, and have the map center on this document in the room it now has. */
  function restSheet(next: DocumentSheet) {
    const from = sheetRestRef.current;
    sheetRestRef.current = next;
    setSheet(next);
    saveLastDocumentSheet(next);
    if (next.mode === "page") return;
    const requestId = ++graphFocusRequestCounterRef.current;
    const conversationId = activeConversation.id;
    // Fresh off the page the map opens on this document's neighborhood; after that it keeps its own view mode.
    const request = from.mode === "page" ? { conversationId, requestId, neighborhoodDepth: 2, preserveMapMode: true } : { conversationId, requestId, keepViewMode: true };
    // The map measures its new box first, so the document is centered in the room that is left.
    window.setTimeout(() => setGraphFocusRequest((current) => current && current.requestId > requestId ? current : request), 80);
  }

  function handleToggleDocumentMap() {
    if (shownSheet.mode !== "page") { restSheet(PAGE_SHEET); return; }
    const width = sheetArea?.width ?? window.innerWidth;
    const height = sheetArea?.height ?? window.innerHeight;
    restSheet(fitDocumentSheet(loadLastDocumentSheet() ?? getDefaultDocumentSheet(sheetEdge, width, height), sheetEdge, width, height));
  }

  /** Drag the sheet's edge: the left edge with a mouse, the top edge on an upright phone. */
  function handleDragSheet(event: ReactPointerEvent<HTMLDivElement>) {
    const area = documentAreaRef.current?.getBoundingClientRect();
    if (!area) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const edge = sheetEdge;
    const limit = edge === "top" ? area.height - 40 : area.width - 120;
    const at = (pointer: { clientX: number; clientY: number }) => Math.max(0, Math.min(limit, edge === "top" ? pointer.clientY - area.top : pointer.clientX - area.left));
    let size = shownSheet.mode === "docked" ? shownSheet.size : 0;
    let moved = false;
    const move = (moveEvent: PointerEvent) => {
      const next = at(moveEvent);
      if (!moved && Math.abs(next - size) < 3) return;
      if (!moved) { moved = true; setSheetDragging(true); }
      size = next;
      setSheet({ mode: "docked", size });
    };
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      if (!moved) return;
      setSheetDragging(false);
      restSheet(settleDocumentSheet(edge, size, area.width, area.height));
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  /** Put away, the document comes back beside the map at the width the split was last left at. */
  /** A phone sheet resting at its peek comes up to the half stop, without moving the map. */
  function raisePeekedSheet() {
    if (sheetEdge !== "top" || shownSheet.mode !== "docked") return;
    const width = sheetArea?.width ?? window.innerWidth;
    const height = sheetArea?.height ?? window.innerHeight;
    const [half, peek] = getDocumentSheetStops("top", width, height);
    if (shownSheet.size < peek - 4) return;
    const next: DocumentSheet = { mode: "docked", size: half };
    sheetRestRef.current = next;
    setSheet(next);
    saveLastDocumentSheet(next);
  }

  /** Counts documents picked from the sidebar while the map shows: each one takes the map out of Explore to My notes. */
  const [mapNotesRequest, setMapNotesRequest] = useState(0);
  /** A topic picked in Settings → History opens in Explore, with the map brought out to show it. */
  const [publicTopicRequest, setPublicTopicRequest] = useState<{ node: PublicGraphNode; requestId: number } | null>(null);
  function handleOpenPublicTopic(node: PublicGraphNode) {
    setProfileSaveError(null);
    setProfileModalOpen(false);
    if (mainViewMode === "chat" && shownSheet.mode === "page") handleToggleDocumentMap();
    setPublicTopicRequest((current) => ({ node, requestId: (current?.requestId ?? 0) + 1 }));
  }

  /** A topic picked in the full search (Explore any topic): the Map shows it in Explore. */
  const [mapTopicRequest, setMapTopicRequest] = useState<{ topic: PublicTopic; via: "wikipedia" | "ai"; requestId: number } | null>(null);
  function handleExploreTopic(topic: PublicTopic, via: "wikipedia" | "ai") {
    handleCloseSearch();
    if (mainViewMode === "tiles") setMainViewMode("graph");
    else if (mainViewMode === "chat" && shownSheet.mode === "page") handleToggleDocumentMap();
    setMapTopicRequest((current) => ({ topic, via, requestId: (current?.requestId ?? 0) + 1 }));
  }

  /** Explore needs room for a topic it was asked to open: on an upright phone the document goes down to its peek, until a note is opened again. */
  function lowerSheetForExplore() {
    if (sheetEdge !== "top" || shownSheet.mode !== "docked") return;
    const width = sheetArea?.width ?? window.innerWidth;
    const height = sheetArea?.height ?? window.innerHeight;
    const peek = getDocumentSheetStops("top", width, height)[1];
    if (shownSheet.size >= peek - 4) return;
    const next: DocumentSheet = { mode: "docked", size: peek };
    sheetRestRef.current = next;
    setSheet(next);
  }

  /** The phone sheet's minimize button: the document drops to its peek, or comes back up from it. The peek isn't remembered. */
  function handleMinimizeSheet() {
    if (sheetEdge !== "top" || shownSheet.mode !== "docked") return;
    const width = sheetArea?.width ?? window.innerWidth;
    const height = sheetArea?.height ?? window.innerHeight;
    const next = toggleMinimizedDocumentSheet(shownSheet, loadLastDocumentSheet(), width, height);
    if (isDocumentSheetMinimized(next, "top", height)) { sheetRestRef.current = next; setSheet(next); return; }
    restSheet(next);
  }

  /** The phone sheet's maximize button: the document takes the whole screen; the header's map button brings the split back at the same height. */
  function handleMaximizeSheet() {
    restSheet(PAGE_SHEET);
  }

  function handleExpandSheet() {
    const width = sheetArea?.width ?? window.innerWidth;
    const height = sheetArea?.height ?? window.innerHeight;
    restSheet(fitDocumentSheet(loadLastDocumentSheet() ?? getDefaultDocumentSheet(sheetEdge, width, height), sheetEdge, width, height));
  }

  /** Scrolling panes, pinned panes and the margin notes shown beside them. */
  function getOnScreenDocumentIds() {
    const ids = new Set([...visiblePinnedDocumentIds, ...scrollingDocuments.map((document) => document.id)]);
    function addNotes(conversation: Conversation) {
      if (closedMarginNotes[conversation.id]) return;
      for (const note of getMarginDocuments(conversation)) { ids.add(note.id); addNotes(note); }
    }
    for (const id of [...ids]) if (state.conversations[id]) addNotes(state.conversations[id]);
    return ids;
  }

  function isDocumentOnScreen(conversationId: string) {
    return getOnScreenDocumentIds().has(conversationId);
  }

  /** Expand here: like a browser tab, the focused document's place goes to the chosen document. */
  function handleExpandDocumentHere(conversationId: string) {
    handleSwitchDocumentInPlace(activeConversation.id, conversationId);
  }

  /** The target document takes `currentId`'s place, as Expand here does for the focused document. */
  function handleSwitchDocumentInPlace(currentId: string, conversationId: string) {
    const target = state.conversations[conversationId];
    if (!target || conversationId === currentId) return;
    // Visible documents, compact notes and pinned panes keep their places; focus moves to them.
    if (isDocumentOnScreen(conversationId) || isCompactDocument(target) || pinnedDocumentIds.includes(currentId)) {
      handleSelectConversation(conversationId, { restorePath: false });
      return;
    }
    setDocumentHistory((history) => recordDocumentNavigation(history, currentId, conversationId));
    handleSelectConversation(conversationId, { replaceId: currentId });
  }

  /** A `[[link]]`'s pop-up, or Cmd/Ctrl and click on it: the linked document opens beside the one it's in. */
  function handleOpenWikiLink(sourceId: string, document: WikiLinkDocument) {
    // A link to a page of a PDF opens it there, once it is on screen.
    if (document.page) requestPdfPage(document.id, document.page);
    // A roadmap stage's index hands over to the lesson it links to, which opens in its place (Back returns).
    if (state.conversations[document.id] && isStageDocumentId(sourceId)) { handleSwitchDocumentInPlace(sourceId, document.id); return; }
    if (state.conversations[document.id]) { openLinkedDocumentBeside(sourceId, document.id); return; }
    if (!document.cloudPath) return;
    // Still in the cloud: download it, then open it beside.
    setPendingWikiLinkOpen({ sourceId, id: document.id });
    void vault.loadCloudDocuments?.([document.id]).catch(() => setPendingWikiLinkOpen(null));
  }

  /** In the same family it opens as Open beside does; from another family it joins as a guest after its link's document. */
  openLinkedDocumentBesideRef.current = openLinkedDocumentBeside;
  function openLinkedDocumentBeside(sourceId: string, targetId: string) {
    if (!state.conversations[targetId] || targetId === sourceId) return;
    const sameFamily = getFamilyRootId(state.conversations, targetId) === getFamilyRootId(state.conversations, sourceId);
    if (sameFamily || isDocumentOnScreen(targetId)) { handleOpenDocumentBeside(targetId, sourceId); return; }
    setLinkGuests((current) => [...current.filter((guest) => guest.id !== targetId), { id: targetId, sourceId }]);
    setBesideRequest((current) => ({ id: targetId, sequence: (current?.sequence ?? 0) + 1 }));
  }

  /** Open beside: show a document next to the focused one (or `anchorId`) while focus stays put. */
  function handleOpenDocumentBeside(conversationId: string, anchorId = activeConversation.id) {
    if (!state.conversations[conversationId] || conversationId === anchorId) return;
    revealMarginAncestors(conversationId);
    if (!isDocumentOnScreen(conversationId)) {
      const anchorPinned = pinnedDocumentIds.includes(anchorId);
      const hostId = getMarginHostPath(state.conversations, conversationId)[0];
      // A pinned document has no place in the scrolling strip, so the strip shows the target's family.
      if (anchorPinned && !pinnedDocumentIds.includes(hostId)) setScrollingDocumentId(hostId);
      setState((current) => openDocumentBeside(current, anchorPinned ? null : anchorId, conversationId));
    }
    setBesideRequest((current) => ({ id: conversationId, sequence: (current?.sequence ?? 0) + 1 }));
  }

  function handleDocumentBack() {
    const currentId = activeConversation.id;
    const previousId = getDocumentBackTarget(documentHistory, currentId, state.conversations);
    if (!previousId) return;
    const replace = !isDocumentOnScreen(previousId) && !pinnedDocumentIds.includes(currentId);
    setDocumentHistory((history) => takeDocumentBack(history, currentId, state.conversations, replace));
    handleSelectConversation(previousId, replace ? { replaceId: currentId } : { restorePath: false });
  }

  /**
   * A document picked from the sidebar (or a list like it) is shown, wherever you are. Beside the map the map leaves
   * Explore for My notes, the document comes back if its pane was closed or lowered, and the map centers on it.
   */
  function handleRevealConversation(conversationId: string, options: { keepSidebarOpen?: boolean } = {}) {
    const onMap = showMapModal || mainViewMode === "graph";
    if (!onMap) { handleSelectConversation(conversationId, options); return; }
    setMapNotesRequest((count) => count + 1);
    handleSelectConversation(conversationId, { ...options, nextViewMode: "chat" });
    if (!showMapModal || shownSheet.mode !== "docked") handleExpandSheet();
    else raisePeekedSheet();
    const requestId = ++graphFocusRequestCounterRef.current;
    // After the map has measured the room the document leaves it.
    window.setTimeout(() => setGraphFocusRequest((current) => current && current.requestId > requestId ? current
      : { conversationId, requestId, keepViewMode: true }), 80);
  }

  function handleSelectOutlineItem(outlineItemId: string) {
    const panel = panelRefs.current[activeConversation.id];
    const target = panel
      ? Array.from(
          panel.querySelectorAll<HTMLElement>("[data-chat-outline-id]"),
        ).find(
          (element) => element.dataset.chatOutlineId === outlineItemId,
        ) ?? null
      : null;

    if (!target) {
      return;
    }

    setActiveOutlineItemId(outlineItemId);
    target.scrollIntoView({
      behavior: "smooth",
      block: "start",
      inline: "nearest",
    });
    target.focus({ preventScroll: true });
    target.classList.remove("is-outline-target");
    window.requestAnimationFrame(() => {
      target.classList.add("is-outline-target");
    });

    if (isMobileViewport) {
      setLeftSidebarOpen(false);
    }
  }

  function handleVisibleOutlineChange(
    conversationId: string,
    outlineItemId: string,
  ) {
    if (conversationId !== activeConversation.id) {
      return;
    }

    const visibleId = currentChatOutline.find((item) => item.id === outlineItemId || item.memberIds?.includes(outlineItemId))?.id;
    if (visibleId) setActiveOutlineItemId((current) => current === visibleId ? current : visibleId);
  }

  function handlePinThread(conversationId: string) {
    setState((current) => {
      const conversation = current.conversations[conversationId];

      if (
        !conversation ||
        current.pinnedThreadIds.includes(conversationId)
      ) {
        return current;
      }

      return {
        ...current,
        pinnedThreadIds: [...current.pinnedThreadIds, conversationId],
      };
    });
  }

  function handleCreateConversationGroup(name: string) {
    const trimmedName = name.trim();

    if (!trimmedName) {
      return;
    }

    const groupId = createId("group");

    setState((current) => ({
      ...current,
      groups: {
        ...current.groups,
        [groupId]: {
          collapsed: false,
          color:
            CONVERSATION_GROUP_COLORS[
              Object.keys(current.groups).length %
                CONVERSATION_GROUP_COLORS.length
            ],
          conversationIds: [],
          id: groupId,
          name: trimmedName,
        },
      },
    }));
  }

  function handleAssignConversationGroup(
    conversationId: string,
    groupId: string | null,
  ) {
    setState((current) => {
      if (
        !current.conversations[conversationId] ||
        (groupId && !current.groups[groupId])
      ) {
        return current;
      }

      const conversationIds = collectConversationTreeIds(
        current.conversations,
        conversationId,
      );
      const groups = conversationIds.reduce(
        (nextGroups, nextConversationId) =>
          assignConversationToGroup(
            nextGroups,
            nextConversationId,
            groupId,
          ),
        current.groups,
      );

      const conversations = { ...current.conversations };
      let changed = groups !== current.groups;
      for (const id of conversationIds) {
        if (conversations[id].grouping === "manual") continue;
        conversations[id] = { ...conversations[id], grouping: "manual" };
        changed = true;
      }
      return changed ? { ...current, groups, conversations } : current;
    });
  }

  function handleCreateAndAssignGroup(conversationId: string, name: string) {
    const nextName = name.trim().slice(0, 48);
    if (!nextName) return;
    const newGroupId = createId("group");
    setState((current) => {
      if (!current.conversations[conversationId]) return current;
      const existing = Object.values(current.groups).find((group) => group.name.toLocaleLowerCase() === nextName.toLocaleLowerCase());
      const groupId = existing?.id ?? newGroupId;
      let groups = existing ? current.groups : {
        ...current.groups,
        [groupId]: { id: groupId, name: nextName, collapsed: false,
          color: CONVERSATION_GROUP_COLORS[Object.keys(current.groups).length % CONVERSATION_GROUP_COLORS.length], conversationIds: [] },
      };
      const conversations = { ...current.conversations };
      for (const id of collectConversationTreeIds(current.conversations, conversationId)) {
        groups = assignConversationToGroup(groups, id, groupId);
        conversations[id] = { ...conversations[id], grouping: "manual" };
      }
      return { ...current, groups, conversations };
    });
  }

  function handleToggleConversationGroup(groupId: string) {
    setState((current) => {
      const group = current.groups[groupId];

      if (!group) {
        return current;
      }

      return {
        ...current,
        groups: {
          ...current.groups,
          [groupId]: {
            ...group,
            collapsed: !group.collapsed,
          },
        },
      };
    });
  }

  function handleUnpinThread(conversationId: string) {
    setState((current) => {
      const nextPinnedThreadIds = current.pinnedThreadIds.filter(
        (threadId) => threadId !== conversationId,
      );

      if (nextPinnedThreadIds.length === current.pinnedThreadIds.length) {
        return current;
      }

      return {
        ...current,
        pinnedThreadIds: nextPinnedThreadIds,
      };
    });
  }

  function handleRenameThread(conversationId: string, title: string) {
    const trimmedTitle = title.trim();

    if (!trimmedTitle) {
      return;
    }

    setState((current) => {
      const conversation = current.conversations[conversationId];

      if (
        !conversation ||
        conversation.title === trimmedTitle
      ) {
        return current;
      }

      return {
        ...current,
        conversations: {
          ...current.conversations,
          [conversationId]: {
            ...conversation,
            title: trimmedTitle,
            updatedAt: new Date().toISOString(),
          },
        },
      };
    });

  }

  /** The user decides which notes and documents AI may read; nothing is hidden by default. */
  /** Apply one roadmap edit; returns why it was refused (a prerequisite loop), or null. */
  function handleRoadmapChange(roadmapId: string, change: RoadmapChange): string | null {
    const now = new Date().toISOString();
    const result = applyRoadmapChange(currentStateRef.current, roadmapId, change, now);
    if (result.error) return result.error;
    setState((current) => applyRoadmapChange(current, roadmapId, change, now).state);
    return null;
  }

  /** A new step made on the roadmap: a heading in its stage in the roadmap's own page, where its notes go. No document is made. */
  function handleCreateRoadmapStep(roadmapId: string, stageId: string, title: string, nodeId: string): string | null {
    if (!currentStateRef.current.conversations[roadmapId]) return "This roadmap isn't open any more.";
    return handleRoadmapChange(roadmapId, { kind: "add-step", stageId, title: title.slice(0, 200), nodeId, blockId: createId("block"), stageBlockId: createId("block"), authorship: "user" });
  }

  /**
   * A step kept in the roadmap's page becomes a document of its own, because the user asked (Make this a
   * document, Explain, Dive deeper): its notes move there and its heading keeps a link. Returns the new
   * document's id, or why it couldn't be made.
   */
  function handleMakeStepDocument(roadmapId: string, stepId: string): { id: string } | { error: string } {
    const step = readPageStepId(stepId);
    if (!step || step.roadmapId !== roadmapId) return currentStateRef.current.conversations[stepId] ? { id: stepId } : { error: "That step isn't on this roadmap any more." };
    const ids = { conversation: createId("conversation"), block: createId("block") };
    const now = new Date().toISOString();
    const made = makeStepDocument(currentStateRef.current, roadmapId, step.nodeId, ids, now);
    if (!made) return { error: "This step couldn't be made a document just now. Try again when AI has finished writing in the roadmap." };
    const before = currentStateRef.current;
    currentStateRef.current = made.state;
    setState((current) => current === before ? made.state : makeStepDocument(current, roadmapId, step.nodeId, ids, now)?.state ?? current);
    return { id: made.documentId };
  }

  /** What Fold lessons back in would do to a roadmap: how many of its lesson documents were never written in. */
  function handlePlanRoadmapFold(roadmapId: string) {
    const plan = planRoadmapFold(currentStateRef.current, roadmapId);
    return { fold: plan.lessons.length, of: plan.documents, stages: plan.stageDocuments.length,
      written: Object.values(plan.kept).filter((reason) => reason === "written").length,
      linked: Object.values(plan.kept).filter((reason) => reason !== "written").length };
  }

  /**
   * Fold a roadmap's lessons that were never written in back into headings in its page, and remove their
   * documents. Only ever run from the roadmap's menu, on this one roadmap. Undo brings every document back.
   */
  function handleFoldRoadmapLessons(roadmapId: string): string | null {
    const before = currentStateRef.current;
    if (chatExecutions.has(roadmapId) || pendingConversationIds[roadmapId] || plainRoadmapDrafts[roadmapId]) return "AI is still writing in this roadmap. Try again when it finishes.";
    const now = new Date().toISOString();
    const folded = foldRoadmapLessons(before, planRoadmapFold(before, roadmapId), now, createId);
    if (!folded) return "Every lesson here has something of yours in it, so they all stay documents.";
    currentStateRef.current = folded.state;
    setState(folded.state);
    mapUndoRef.current = (current) => unfoldRoadmapLessons(current, folded.record, new Date().toISOString());
    const lessons = folded.record.nodes.length, documents = folded.record.documents.length;
    setMapEditMessage(`Folded ${lessons} lesson${lessons === 1 ? "" : "s"} back into “${before.conversations[roadmapId]?.title || "the roadmap"}”. ${documents} document${documents === 1 ? "" : "s"} removed; Undo brings ${documents === 1 ? "it" : "them"} back.`);
    return null;
  }

  /** The Language mode pair a roadmap ask follows: the roadmap's own, else the open document's. */
  function languagePairNow(conversation: Conversation): LanguagePair | null {
    return conversation.languageLearning ?? currentStateRef.current.conversations[currentStateRef.current.activeConversationId]?.languageLearning ?? null;
  }

  /** Ask Agent mode to draft this roadmap from the vault; it comes back as a proposal under the reply. */
  function handleDraftRoadmap(conversationId: string, goal: string, options: { agent?: boolean } = {}): string | null {
    const conversation = currentStateRef.current.conversations[conversationId];
    if (!conversation || !goal.trim()) return null;
    if (isHiddenFromAI(conversation)) return HIDDEN_FROM_AI_MESSAGE;
    if (chatExecutions.has(conversationId) || plainRoadmapDrafts[conversationId]) return "AI is still writing in this document. Try again when it finishes.";
    // A roadmap drafted from a document in Language mode is written in the language being learned.
    const pair = languagePairNow(conversation);
    if (options.agent === false) { void draftRoadmapWithoutAgent(conversationId, goal.trim(), pair); return null; }
    if (!supportsAgentMode(conversation.serviceId)) return "This model can't use Agent mode. Pick another model, or turn Agent mode off to draft from the model's own knowledge.";
    const blocks = getEditableDocument(conversation).blocks;
    const last = blocks.at(-1);
    if (!last) return "This document can't take an AI reply yet. Type something in it, then try again.";
    handleDocumentSubmit(conversationId, { blockId: last.id, from: last.content.length, to: last.content.length, destination: "inline", agent: true,
      prompt: roadmapDraftPrompt(goal, { pair }) });
    return null;
  }

  /** A roadmap step made from a PDF shows the pages it covers, with the notes on them, under its text. */
  function renderBookPages(conversation: Conversation) {
    if (conversation.vaultFile || !conversation.document) return null;
    const blocks = getEditableDocument(conversation).blocks;
    const step = pdfStepPages(blocks.slice(0, 3).map((block) => block.content).join("\n"));
    if (!step) return null;
    const pdfId = createDocumentLinkResolver(state.conversations)(step.target);
    const pdf = pdfId ? state.conversations[pdfId] : null;
    if (!pdf?.vaultFile || pdf.vaultFile.kind !== "pdf") return null;
    return <BookPages key={`${pdf.id}:${step.first}`} pdf={pdf} first={step.first} lastLabel={step.lastLabel} anchors={documentAnchorLinks(pdf.id)}
      onOpenPdf={() => handleOpenWikiLink(conversation.id, { id: pdf.id, title: pdf.title, page: step.first })}
      onOpenBranch={(id) => handleOpenDocumentReference(conversation.id, id)} />;
  }

  /** The roadmap already made from a PDF's contents: a roadmap under the PDF with the name one gets. */
  function pdfRoadmapOf(conversations: AppState["conversations"], pdfId: string): string | null {
    const pdf = conversations[pdfId];
    if (!pdf?.vaultFile || pdf.vaultFile.kind !== "pdf") return null;
    const title = pdfRoadmapTitle(pdf.title).toLowerCase();
    return pdf.childIds.find((id) => conversations[id]?.nodeType === "roadmap" && conversations[id].title.trim().toLowerCase() === title) ?? null;
  }

  /**
   * Make a roadmap from a PDF's contents: a new roadmap document under the PDF, opened beside it, with
   * a step for each part of the contents. A PDF without contents of its own gets Draft with AI instead,
   * reading the table of contents on its first pages; that draft waits on the roadmap for approval.
   */
  function handleMakePdfRoadmap(pdfId: string, source: PdfRoadmapSource) {
    const pdf = currentStateRef.current.conversations[pdfId];
    if (!pdf?.vaultFile) return;
    const existing = pdfRoadmapOf(currentStateRef.current.conversations, pdfId);
    if (existing) {
      if (!features.roadmaps) setFeature("roadmaps", true);
      handleOpenRoadmapFromTiles(existing);
      return;
    }
    const fromContents = source.outline.length > 0;
    if (!fromContents && isHiddenFromAI(pdf)) { setDocumentErrors((current) => ({ ...current, [pdfId]: HIDDEN_FROM_AI_MESSAGE })); return; }
    const title = pdfRoadmapTitle(pdf.title);
    const roadmapId = createId("conversation");
    const blockId = createId("block");
    const now = new Date().toISOString();
    const proposal = fromContents ? pdfOutlineRoadmapProposal(source.outline, { roadmapId, roadmapTitle: title, pdfTitle: pdf.title, pageCount: source.pageCount, labels: source.labels }) : null;
    if (fromContents && !proposal) { setDocumentErrors((current) => ({ ...current, [pdfId]: "This PDF's contents list has nothing to make steps from." })); return; }
    const ids = proposal ? roadmapDraftIds(proposal, createId) : null;
    const intro = fromContents ? `A roadmap for reading [[${pdf.title}]], made from its contents. Each step opens the PDF at its pages.`
      : `A roadmap for reading [[${pdf.title}]].`;
    const made = (current: AppState) => {
      if (!current.conversations[pdfId] || current.conversations[roadmapId]) return current;
      const added = addAIChildNodes(current, pdfId, [{ id: "roadmap", title, content: intro, blockId: "", from: 0, to: 0 }],
        { now, createId: (prefix) => prefix === "conversation" ? roadmapId : blockId });
      if (!added.createdIds.length) return current;
      if (proposal && ids) return applyRoadmapDraft(added.state, proposal, ids, { updatedAt: now })?.state ?? added.state;
      const roadmap = added.state.conversations[roadmapId];
      return { ...added.state, conversations: { ...added.state.conversations, [roadmapId]: makeRoadmapDocument(roadmap, now) } };
    };
    currentStateRef.current = made(currentStateRef.current);
    setState(made);
    // Asking for a roadmap is asking for Roadmaps, which draws it; the feature is off until then.
    if (!features.roadmaps) setFeature("roadmaps", true);
    setPendingWikiLinkOpen({ sourceId: pdfId, id: roadmapId, roadmap: true });
    if (!fromContents) {
      const problem = handleDraftRoadmap(roadmapId, pdfContentsDraftGoal(pdf.title, source.firstPages ?? []), { agent: false });
      if (problem) setDocumentErrors((current) => ({ ...current, [roadmapId]: problem }));
    }
  }

  /**
   * One plain AI answer writing out the table of contents printed in a PDF, for when its text
   * can't be read line by line. Null when the PDF is hidden from AI or the answer fails.
   */
  async function readPdfContentsWithAI(pdfId: string, text: string): Promise<string | null> {
    const pdf = currentStateRef.current.conversations[pdfId];
    if (!pdf || isHiddenFromAI(pdf)) return null;
    const prompt: Message = { id: createId("message"), role: "user", content: text, createdAt: new Date().toISOString() };
    try {
      const { reply } = await requestChatReply({
        ai: withJevConsent({ ...normalizeAISettings(pdf.ai), agent: false }, jevEnabled), expectedUserId: user.id,
        conversation: { id: pdf.id, title: pdf.title, parentId: null, ancestorContext: [], branchAnchor: null, documents: [] }, messages: [prompt], modelId: pdf.modelId, serviceId: pdf.serviceId,
      });
      return reply;
    } catch (error) {
      if (isApiErrorStatus(error, 401)) onAuthExpired();
      else if (isApiErrorStatus(error, 402)) onBillingRequired(getErrorText(error, "Add money to continue using hosted AI."));
      return null;
    } finally {
      void onRefreshBilling();
    }
  }

  /** Ask Agent mode to change this roadmap as the user describes; the change goes in when the run ends, with Undo. */
  function handleReviseRoadmap(conversationId: string, request: string): string | null {
    const conversation = currentStateRef.current.conversations[conversationId];
    if (!conversation || !request.trim()) return null;
    if (conversation.nodeType !== "roadmap") return "This document isn't a roadmap.";
    if (isHiddenFromAI(conversation)) return HIDDEN_FROM_AI_MESSAGE;
    if (chatExecutions.has(conversationId) || plainRoadmapDrafts[conversationId]) return "AI is still writing in this document. Try again when it finishes.";
    if (!supportsAgentMode(conversation.serviceId)) return "Changing a roadmap needs Agent mode. Open the roadmap, choose a model that supports it in Ask AI, then try again.";
    const language = roadmapLanguageFor(conversation, languagePairNow(conversation));
    const last = getEditableDocument(conversation).blocks.at(-1);
    if (!last) return "This document can't take an AI reply yet. Type something in it, then try again.";
    handleDocumentSubmit(conversationId, { blockId: last.id, from: last.content.length, to: last.content.length, destination: "inline", agent: true,
      // The language the roadmap was drafted in carries over, as it does for Explain; in Language mode nothing may stay in the native language.
      prompt: [language, roadmapRevisePrompt(request, { pair: roadmapLanguageOf(language).pair })].filter(Boolean).join("\n\n") });
    return null;
  }

  /** Draft with AI with Agent mode off: one answer as an outline, read into a draft that waits for approval like an agent's. */
  async function draftRoadmapWithoutAgent(conversationId: string, goal: string, pair: LanguagePair | null = null) {
    const conversation = currentStateRef.current.conversations[conversationId];
    if (!conversation) return;
    const controller = new AbortController();
    setPlainRoadmapDrafts((current) => ({ ...current, [conversationId]: { controller, since: Date.now() } }));
    setDocumentErrors(({ [conversationId]: _cleared, ...rest }) => rest);
    const now = new Date().toISOString();
    const prompt: Message = { id: createId("message"), role: "user", content: roadmapOutlinePrompt(goal, { pair }), createdAt: now };
    try {
      const { reply, metadata } = await requestChatReply({
        ...prepareAIContext(currentStateRef.current.conversations, conversation, [prompt]),
        ai: withJevConsent({ ...normalizeAISettings(conversation.ai), agent: false }, jevEnabled), expectedUserId: user.id,
        conversation: await conversationRequestPayload(currentStateRef.current.conversations, conversation), messages: [prompt],
        modelId: conversation.modelId, serviceId: conversation.serviceId, signal: controller.signal,
      });
      const proposal = roadmapOutlineProposal(reply, conversationId, conversation.title, goal);
      if (!proposal) throw new Error("The AI didn't send back a roadmap outline. Try again, or turn Agent mode on.");
      // The draft rides on the reply's execution record, as an agent's does; one is made if the server sent none.
      const execution = normalizeAIExecution({ schemaVersion: 1, model: metadata?.model || conversation.modelId || "unknown", provider: conversation.serviceId,
        ...(metadata?.execution ?? {}), agent: { steps: [], stopReason: "answered", proposals: [proposal] } });
      const answer: Message = { id: createId("message"), role: "assistant", content: `I drafted ${proposal.goal} as ${proposal.stages.length} stages.`, createdAt: new Date().toISOString(),
        ...(execution ? { execution } : {}) };
      setState((current) => {
        const target = current.conversations[conversationId];
        if (!target) return current;
        const next = { ...current, conversations: { ...current.conversations, [conversationId]: { ...target, messages: [...target.messages, prompt, answer], updatedAt: answer.createdAt } } };
        currentStateRef.current = next;
        return next;
      });
    } catch (error) {
      if (isAbortError(error)) return;
      if (isApiErrorStatus(error, 401)) onAuthExpired();
      else if (isApiErrorStatus(error, 402)) onBillingRequired(getErrorText(error, "Add money to continue using hosted AI."));
      setDocumentErrors((current) => ({ ...current, [conversationId]: getErrorText(error, "AI could not draft the roadmap. Try again.") }));
    } finally {
      roadmapDraftChecks.current.add(conversationId);
      setPlainRoadmapDrafts(({ [conversationId]: _done, ...rest }) => rest);
      void onRefreshBilling();
    }
  }

  /** A roadmap step's Explain with AI (an answer written into the step's document) or Dive deeper (its topic as a roadmap of its own). */
  function handleRoadmapStepAI(roadmapId: string, stepId: string, action: "explain" | "deeper", context = ""): string | null {
    // A step kept in the roadmap's page becomes a document first: asking AI about it is choosing to give it one.
    let docId = stepId;
    if (readPageStepId(stepId)) {
      const parent = currentStateRef.current.conversations[roadmapId];
      if (parent && isHiddenFromAI(parent)) return HIDDEN_FROM_AI_MESSAGE;
      if (action === "deeper" && parent && !supportsAgentMode(parent.serviceId)) return "Diving deeper needs Agent mode. Open the roadmap, choose a model that supports it in Ask AI, then try again.";
      const made = handleMakeStepDocument(roadmapId, stepId);
      if ("error" in made) return made.error;
      docId = made.id;
      setGraphFocusRequest({ conversationId: docId, requestId: ++graphFocusRequestCounterRef.current, keepViewMode: true });
    }
    const roadmapDocument = currentStateRef.current.conversations[roadmapId];
    const conversation = currentStateRef.current.conversations[docId];
    if (!conversation) return "Open this step's document first, then try again.";
    if (isHiddenFromAI(conversation)) return HIDDEN_FROM_AI_MESSAGE;
    if (action === "deeper" && !supportsAgentMode(conversation.serviceId)) return "Diving deeper needs Agent mode. Open the step's document, choose a model that supports it in Ask AI, then try again.";
    // Never locked: while AI is still writing in the document, the ask waits its turn and starts when that answer ends.
    if (chatExecutions.has(docId) || pendingConversationIds[docId]) {
      roadmapAIQueueRef.current.set(`${docId}:${action}`, () => handleRoadmapStepAI(roadmapId, docId, action, context));
      return null;
    }
    const last = getEditableDocument(conversation).blocks.at(-1);
    if (!last) return "That document can't take an AI reply yet. Open it and type something, then try again.";
    const topic = conversation.title || "this topic";
    const language = roadmapLanguageFor(roadmapDocument, roadmapDocument ? languagePairNow(roadmapDocument) : null);
    // Explain runs as an agent where the model can, so it can check the vault and search the web for sources.
    const agent = action === "deeper" || supportsAgentMode(conversation.serviceId);
    handleDocumentSubmit(docId, { blockId: last.id, from: last.content.length, to: last.content.length, destination: "inline", background: true,
      ...(agent ? { agent: true as const } : {}),
      // The roadmap's language (what its goal asked for, and any language being learned) carries into its lessons.
      prompt: action === "deeper" ? roadmapDiveDeeperPrompt(topic, roadmapDocument?.title ?? "", language) : roadmapExplainPrompt(topic, roadmapDocument?.title ?? "", context, { web: agent, language }) });
    // The sub-roadmap is proposed under the answer in the step's document, which is open beside the roadmap.
    return null;
  }

  /** A new path on the Map through these documents, in order: a path note (a roadmap document) that stays in the background. */
  function createPathNote(title: string, docIds: string[]) {
    const unique = [...new Set(docIds)];
    const args = { id: createId("note-conversation"), noteId: createId("note"), createdAt: new Date().toISOString(), title: title.trim().slice(0, 100) || "New path",
      docIds: unique, stageId: newRoadmapId("stage"), nodeIds: unique.map(() => newRoadmapId("node")) };
    const next = createMapPath(currentStateRef.current, args);
    if (!next.conversations[args.id]) return null;
    currentStateRef.current = next;
    setState((current) => createMapPath(current, args));
    return args.id;
  }

  function createCourseNote(title: string, stages: { title: string; lessons: { docId?: string; title: string; notes?: string; optional?: boolean; status?: RoadmapStatus }[] }[]) {
    const args = { id: createId("note-conversation"), noteId: createId("note"), createdAt: new Date().toISOString(), title: title.trim().slice(0, 100) || "New roadmap",
      stages: stages.map((stage) => ({ title: stage.title, stageId: newRoadmapId("stage"), blockId: createId("block"),
        lessons: stage.lessons.map((lesson) => ({ ...lesson, nodeId: newRoadmapId("node"), blockId: createId("block") })) })) };
    const before = currentStateRef.current;
    const next = createMapCourse(before, args);
    if (!next.conversations[args.id]) return null;
    currentStateRef.current = next;
    // Adding a roadmap doesn't change the document you're reading.
    setState((current) => ({ ...createMapCourse(current, args), activeConversationId: before.activeConversationId, rootId: before.rootId }));
    return args.id;
  }

  /** Show the map beside the document with this roadmap turned on. */
  function showRoadmapOnMap(pathId: string, learn = false) {
    setPathRequest((current) => ({ id: pathId, requestId: (current?.requestId ?? 0) + 1, learn }));
    if (mainViewMode !== "chat") setMainViewMode("chat");
    // Opened on an upright phone, a roadmap whose page has nothing written on it yet gives the roadmap
    // the screen: the page rests at its peek instead of an empty half under a small Learn pane. With
    // the map already out (a lesson that has its own roadmap, opened from Learn) the sheet stays put.
    const roadmap = state.conversations[pathId];
    if (shownSheet.mode === "page" && sheetEdge === "top" && roadmap && !getCurrentDocumentText(roadmap).trim()) {
      const width = sheetArea?.width ?? window.innerWidth;
      const height = sheetArea?.height ?? window.innerHeight;
      const next: DocumentSheet = { mode: "docked", size: getDocumentSheetStops("top", width, height)[1] };
      sheetRestRef.current = next;
      setSheet(next);
      return;
    }
    if (shownSheet.mode === "page") handleExpandSheet();
  }

  /** Opens a roadmap's document with the roadmap beside it on the Map, in the Roadmap layout. */
  function handleOpenRoadmapFromTiles(pathId: string) {
    if (!state.conversations[pathId]) return;
    handleSelectConversation(pathId, { nextViewMode: "chat" });
    showRoadmapOnMap(pathId, true);
  }


  /** The ⋯ menu's Show on map: a roadmap turns itself on; any other document opens the map around it. */
  function handleShowOnMap(conversationId: string) {
    if (conversationId !== activeConversation.id) handleSelectConversation(conversationId, { nextViewMode: "chat" });
    if (isPathDocument(state.conversations[conversationId])) { showRoadmapOnMap(conversationId); return; }
    if (shownSheet.mode === "page") handleExpandSheet();
  }

  /** The ⋯ menu's Make a roadmap from this: AI drafts a roadmap that builds on this document, and it appears on the map as it fills in. */
  function handleMakeRoadmapFrom(conversationId: string) {
    const conversation = state.conversations[conversationId];
    if (!conversation) return;
    // A PDF open on screen with contents of its own gets its roadmap from them, as its Contents tab's button does.
    const navigation = conversation.vaultFile?.kind === "pdf" ? pdfNavigationFor(conversationId) : null;
    if (navigation?.outline?.length || pdfRoadmapOf(state.conversations, conversationId)) {
      handleMakePdfRoadmap(conversationId, { outline: navigation?.outline ?? [], labels: navigation?.labels ?? null, pageCount: navigation?.pageCount ?? 0, firstPages: null });
      return;
    }
    const title = conversation.title || "this document";
    const made = mapPathActions.onDraftPath(`Learn ${title}, building on my document \u201c${title}\u201d and the notes around it`);
    if ("error" in made) { setRevealNotice(made.error); return; }
    showRoadmapOnMap(made.id);
  }

  /**
   * A roadmap stage opens its heading in the roadmap's own page; the stage gets its heading the first time,
   * and no index document is made. An older roadmap's stage that already has an index document opens that.
   */
  function handleOpenRoadmapStage(pathId: string, stageId: string) {
    const current = currentStateRef.current;
    const roadmap = current.conversations[pathId];
    if (!roadmap || !isPathDocument(roadmap)) return;
    const id = stageDocumentId(pathId, stageId);
    if (current.conversations[id]) { handleSelectConversation(id, { nextViewMode: "chat" }); return; }
    const now = new Date().toISOString();
    const change = { kind: "stage-heading" as const, stageId, blockId: createId("block") };
    const next = applyRoadmapChange(current, pathId, change, now).state;
    if (next !== current) {
      currentStateRef.current = next;
      setState((latest) => applyRoadmapChange(latest, pathId, change, now).state);
    }
    handleSelectConversation(id, { nextViewMode: "chat" });
  }

  const mapPathActions: MapPathActions = {
    onCreatePath: (title, docIds) => {
      if (!docIds.length) return { error: "Click at least one note to make a path." };
      const id = createPathNote(title, docIds);
      return id ? { id } : { error: "Couldn't make the path. Try again." };
    },
    onCreateCourse: (title, stages) => {
      if (!stages.some((stage) => stage.lessons.length)) return { error: "This roadmap has no lessons to add." };
      const id = createCourseNote(title, stages);
      return id ? { id } : { error: "Couldn't add the roadmap. Try again." };
    },
    onDraftPath: (goal) => {
      if (!goal.trim()) return { error: "Say what you want to learn, or paste a link." };
      if (!supportsAgentMode(currentStateRef.current.defaultServiceId)) return { error: "Drafting a path needs Agent mode. Choose a model that supports it in Ask AI, then try again." };
      const id = createPathNote(pathNameFromGoal(goal), []);
      if (!id) return { error: "Couldn't make the path. Try again." };
      const reason = handleDraftRoadmap(id, goal);
      return reason ? { error: reason } : { id };
    },
    onRevisePath: (pathId, request) => handleReviseRoadmap(pathId, request),
    onChange: handleRoadmapChange,
    onStepAI: (pathId, docId, action, context) => handleRoadmapStepAI(pathId, docId, action, context),
    onMakeDocument: (pathId, stepId) => {
      const made = handleMakeStepDocument(pathId, stepId);
      if ("error" in made) return made;
      setGraphFocusRequest({ conversationId: made.id, requestId: ++graphFocusRequestCounterRef.current, keepViewMode: true });
      handleSelectConversation(made.id, { nextViewMode: "chat" });
      return made;
    },
    onPlanFold: handlePlanRoadmapFold,
    onFold: handleFoldRoadmapLessons,
    // Handled after the lesson has opened, so it runs on the state that opened it.
    onOpenStage: handleOpenRoadmapStage,
    onDraftDecision: (pathId, messageId, proposalId, action) => handleAgentProposal(pathId, messageId, proposalId, action),
    onStopDraft: (pathId) => stopChatStream(pathId),
    writingIds: pendingConversationIds,
    progress: agentProgress,
    onLoadDocuments: (ids) => { void vault.loadCloudDocuments?.(ids).catch(() => undefined); },
  };

  function handleToggleRoadmap(conversationId: string) {
    setState((current) => {
      const conversation = current.conversations[conversationId];
      if (!conversation) return current;
      const now = new Date().toISOString();
      return { ...current, conversations: { ...current.conversations,
        [conversationId]: conversation.nodeType === "roadmap" ? unmakeRoadmapDocument(conversation, now) : makeRoadmapDocument(conversation, now) } };
    });
  }

  function handleToggleBoard(conversationId: string) {
    setState((current) => {
      const conversation = current.conversations[conversationId];
      if (!conversation) return current;
      const now = new Date().toISOString();
      return { ...current, conversations: { ...current.conversations,
        [conversationId]: isBoardDocument(conversation) ? unmakeBoardDocument(conversation, now) : makeBoardDocument(conversation, now) } };
    });
  }

  function handleToggleHiddenFromAI(conversationId: string) {
    setState((current) => {
      const conversation = current.conversations[conversationId];
      if (!conversation) return current;
      const { hiddenFromAI, ...rest } = conversation;
      return { ...current, conversations: { ...current.conversations,
        [conversationId]: { ...rest, ...(hiddenFromAI ? {} : { hiddenFromAI: true }), updatedAt: new Date().toISOString() } } };
    });
  }

  /** The document's standing instruction to the AI ("Tell the AI: …"); null removes it. */
  function handleSetAIInstruction(conversationId: string, text: string | null) {
    setState((current) => {
      const conversation = current.conversations[conversationId];
      const next = normalizeAIInstruction(text);
      if (!conversation || (conversation.aiInstruction ?? null) === next) return current;
      const { aiInstruction: _aiInstruction, ...rest } = conversation;
      const updated = { ...current, conversations: { ...current.conversations,
        [conversationId]: { ...rest, ...(next ? { aiInstruction: next } : {}), updatedAt: new Date().toISOString() } } };
      currentStateRef.current = updated;
      return updated;
    });
  }

  /** A side document follows its nearest parent's instruction until it has one of its own. */
  function inheritedAIInstruction(conversation: Conversation) {
    const parent = !conversation.aiInstruction && conversation.parentId ? state.conversations[conversation.parentId] : undefined;
    const source = parent ? documentAIInstructionSource(state.conversations, parent) : null;
    return source ? { text: source.text, from: source.document.title || "Untitled document" } : null;
  }

  /** What connected apps may edit in a document; the app is the only place this changes. */
  function handleSetAgentEdit(conversationId: string, policy: "locked" | "open" | null) {
    setState((current) => {
      const conversation = current.conversations[conversationId];
      if (!conversation || (conversation.agentEdit ?? null) === policy) return current;
      const { agentEdit: _agentEdit, ...rest } = conversation;
      return { ...current, conversations: { ...current.conversations,
        [conversationId]: { ...rest, ...(policy ? { agentEdit: policy } : {}), updatedAt: new Date().toISOString() } } };
    });
  }

  function handleDeleteThread(conversationId: string, { quiet = false }: { quiet?: boolean } = {}) {
    const rootConversation = state.conversations[conversationId];

    if (!rootConversation) {
      return;
    }

    const deletedConversationIds = collectConversationTreeIds(
      state.conversations,
      conversationId,
    );

    if (!deletedConversationIds.length) {
      return;
    }

    const deletedConversationIdSet = new Set(deletedConversationIds);
    const deletedMessageIds = deletedConversationIds.flatMap(
      (deletedConversationId) =>
        state.conversations[deletedConversationId]?.messages.map((message) => message.id) ??
        [],
    );
    const deleteAllThreads =
      deletedConversationIds.length === Object.keys(state.conversations).length;
    const replacementConversation = createMainConversation({
      createdAt: new Date().toISOString(),
      id: createId("conversation"),
      modelId: state.defaultModelId,
      serviceId: state.defaultServiceId,
    });

    abortChatStreams(deletedConversationIds);

    if (
      selectionDraft &&
      deletedConversationIdSet.has(selectionDraft.conversationId)
    ) {
      setSelectionDraft(null);
      window.getSelection()?.removeAllRanges();
    }

    for (const deletedConversationId of deletedConversationIds) {
      delete panelRefs.current[deletedConversationId];
      delete anchorRefs.current[deletedConversationId];
      delete composerSurfaceRefs.current[deletedConversationId];
      delete tabRefs.current[deletedConversationId];
      delete panelScrollPositionsRef.current[deletedConversationId];
    }

    for (const deletedMessageId of deletedMessageIds) {
      delete typingProgressByMessageIdRef.current[deletedMessageId];
    }

    setDrafts((current) => {
      let changed = false;
      const next = { ...current };

      for (const deletedConversationId of deletedConversationIds) {
        if (!Object.hasOwn(next, deletedConversationId)) {
          continue;
        }

        delete next[deletedConversationId];
        changed = true;
      }

      if (deleteAllThreads && next[replacementConversation.id] !== "") {
        next[replacementConversation.id] = "";
        changed = true;
      }

      return changed ? next : current;
    });

    setTypingMessageIds((current) => {
      let changed = false;
      const next = { ...current };

      for (const deletedMessageId of deletedMessageIds) {
        if (!next[deletedMessageId]) {
          continue;
        }

        delete next[deletedMessageId];
        changed = true;
      }

      return changed ? next : current;
    });

    // Delete at once, with Undo; Settings → Vault → Recently deleted keeps the files for longer.
    const before = currentStateRef.current;
    // An empty new document cleared away on leaving goes quietly, as in Apple Notes.
    if (!quiet) setDeletedNotice({ id: conversationId, title: rootConversation.title || "Untitled document", before });
    startTransition(() => {
      setState((current) => deleteThread(current, conversationId, replacementConversation));
    });
  }

  function handleUndoDelete() {
    const notice = deletedNotice;
    if (!notice) return;
    setDeletedNotice(null);
    setState((current) => {
      const next = restoreDeletedThread(current, notice.before, notice.id);
      currentStateRef.current = next;
      return next;
    });
  }

  function handleSetMainViewMode(requestedViewMode: MainViewMode) {
    setSelectionDraft(null);
    window.getSelection()?.removeAllRanges();
    setSearchModalOpen(false);
    setSearchExploreOpen(false);
    setSearchQuery("");
    // The map is not a view of its own any more: asking for it shows the map around the document you're reading,
    // beside the page, in the same view.
    const nextViewMode: MainViewMode = requestedViewMode === "graph" ? "chat" : requestedViewMode;
    setMainViewMode(nextViewMode);
    if (requestedViewMode === "graph" && shownSheet.mode === "page") handleExpandSheet();

    if (isMobileViewport) {
      setLeftSidebarOpen(false);
      setState((current) =>
        current.railOpen ? { ...current, railOpen: false } : current,
      );
    }

    setState((current) =>
      current.railOpen ? { ...current, railOpen: false } : current,
    );
  }

  function handleToggleLeftSidebar() {
    if (isMobileViewport) {
      setState((current) =>
        current.railOpen ? { ...current, railOpen: false } : current,
      );
    }

    startTransition(() => {
      setLeftSidebarOpen((current) => !current);
    });
  }

  function handleToggleRail() {
    if (isMobileViewport) {
      setLeftSidebarOpen(false);
    }

    startTransition(() => {
      setState((current) => ({
        ...current,
        railOpen: !current.railOpen,
      }));
    });
  }

  function handleCloseRail() {
    setState((current) =>
      current.railOpen ? { ...current, railOpen: false } : current,
    );
  }

  async function handleSaveProfile(args: {
    displayName: string;
    email: string;
    currentPassword?: string;
  }) {
    setProfileSaving(true);
    setProfileSaveError(null);

    try {
      await onUpdateProfile(args);
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 401) {
        onAuthExpired();
        return;
      }

      setProfileSaveError(getErrorText(error, "Unable to update your profile."));
    } finally {
      setProfileSaving(false);
    }
  }

  const handleChooseLocalDirectory = vault.chooseDirectory;
  const handleClearLocalDirectory = vault.clearDirectory;
  const handleManualCloudBackup = vault.syncNow;

  async function handleWorkspaceLogout() {
    if (signingOut) return;
    setLogoutProblem(null);
    setSigningOut(true);
    abortAllChatStreams();
    try {
      // A save that never finishes (another tab or a folder holding the vault) must not leave Log out doing nothing.
      await withTimeout(vault.flushLocal(), LOGOUT_SAVE_TIMEOUT_MS, "Your latest edit is still saving.");
      onLogout();
    } catch (error) {
      setSigningOut(false);
      setLogoutProblem(getErrorText(error, "Your latest edit could not be saved."));
    }
  }

  /** Signs out without waiting for the save: unsaved edits are copied aside on this device and come back at the next sign-in. */
  function handleWorkspaceLogoutAnyway() {
    vault.rescueLocal();
    setLogoutProblem(null);
    setSigningOut(true);
    onLogout();
  }

  const selectionConversation = selectionDraft ? state.conversations[selectionDraft.conversationId] : undefined;
  const selectionPending = Boolean(selectionDraft && pendingConversationIds[selectionDraft.conversationId]);
  // A tapped diagram is selected whole; AI changes it in place, and Highlight or Rewrite would break its Mermaid.
  const selectionIsDiagram = Boolean(selectionDraft?.sourceBlockId && isMermaidDiagramPassage(selectionDraft.quote));
  const selectionBlock = selectionDraft?.sourceBlockId && selectionConversation?.document
    ? getEditableDocument(selectionConversation).blocks.find((block) => block.id === selectionDraft.sourceBlockId) : undefined;
  const selectionHighlighted = Boolean(selectionBlock && isMarkdownHighlighted(selectionBlock.content, selectionDraft!.startOffset, selectionDraft!.endOffset));
  useEffect(() => { if (!selectionDraft || selectionIntent !== "branch") setSelectionModelOpen(false); }, [selectionDraft, selectionIntent]);
  const selectionTooltipLayout =
    selectionDraft && typeof window !== "undefined"
      ? getSelectionTooltipLayout({
          rect: selectionDraft.rect,
          tooltipHeight: toolbarSize.height,
          tooltipWidth: toolbarSize.width,
          viewportHeight: selectionViewport.height,
          viewportTop: selectionViewport.top,
          viewportMargin: TOOLTIP_VIEWPORT_MARGIN,
          viewportWidth: window.innerWidth,
        })
      : { left: 0, maxHeight: 0, top: 0 };
  const toolbarStyle = {
    left: `${selectionTooltipLayout.left}px`,
    maxHeight: `${selectionTooltipLayout.maxHeight}px`,
    top: `${selectionTooltipLayout.top}px`,
  } as CSSProperties;
  const conversationCanvasStyle = {
    "--chat-panel-width": `${chatPanelLayout.width}px`,
    // Leading space belongs to the first document group. Changing editor focus
    // must not move a note's controls between pointerdown and click.
    "--document-focus-width": `${getRenderedPanelWidth(scrollingDocuments[0]?.id ?? activeConversation.id)}px`,
    "--document-notes-space": !scrollingDocuments[0] ? "0px"
      : getMinimizedChildNodes(scrollingDocuments[0]) ? `${getMinimizedChildNodesWidth(getMinimizedChildNodes(scrollingDocuments[0])!.nodes, getMinimizedChildNodes(scrollingDocuments[0])!.compact)}px`
      : showsMarginInPanel(scrollingDocuments[0]) ? `${getDocumentMarginSpace(scrollingDocuments[0], false)}px`
      : !closedMarginNotes[scrollingDocuments[0].id] && getMarginDocuments(scrollingDocuments[0]).length ? `${getMarginColumnWidth(scrollingDocuments[0], false) + 32}px` : "0px",
  } as CSSProperties;

  function renderDocumentBreadcrumbs(plain = false) {
    const backId = getDocumentBackTarget(documentHistory, activeConversation.id, state.conversations);
    return <DocumentBreadcrumbs conversations={state.conversations} focusedId={activeConversation.id}
      onScreenIds={getOnScreenDocumentIds()} streamingIds={streamingThreadIds}
      minimizedIds={new Set(getDocumentWorkspace(state.conversations, activeConversation.id).minimizedIds)}
      backTitle={backId ? state.conversations[backId].title || "Untitled document" : null} onBack={handleDocumentBack}
      onExpand={handleExpandDocumentHere} onOpenBeside={handleOpenDocumentBeside} plain={plain} openedAt={documentOpenedAt}
      onRename={setRenameDocumentId}
      // On a computer the compass sits beside the path it continues; phones list the views as tabs below it.
      // The map beside the document (⌘G) shows its neighbours, so the path needs no compass or outline next to it.
      trailing={undefined} />;
  }


  /** The space you're in: a pill at the left of the tabs on a computer, a list at the top of the drop-down on a phone. */
  function renderSpaceSwitcher(inline = false) {
    const openRootIds = [...new Set(spaceTabDocuments.map((document) => getFamilyRootId(state.conversations, document.id)))];
    return <SpaceSwitcher inline={inline} spaces={orderedSpaces} activeId={sessions?.activeId ?? null} conversations={state.conversations}
      openTabCount={showSpaceStart ? 0 : openRootIds.length}
      onSwitch={(id) => { if (inline) setMobileHeaderOpen(false); handleSwitchSession(id); }}
      onNew={(name) => { if (inline) setMobileHeaderOpen(false); handleCreateSession(name); }}
      onNewFromTabs={() => { if (inline) setMobileHeaderOpen(false); handleCreateSession(undefined, openRootIds); }}
      onManage={() => { setMobileHeaderOpen(false); setTileTab("spaces"); handleSetMainViewMode("tiles"); }}
      onDropDocument={handleKeepInSpace} />;
  }

  function renderSessionTabs(vertical = false) {
    if (quietTabsHidden() && !vertical) return null;
    return <>
                    {vertical || (quietHeader && !activeSpace) ? null : renderSpaceSwitcher()}
                    <DocumentTabs vertical={vertical} documents={spaceTabDocuments}
                      visitingDocumentIds={visitingTabIds} onKeep={handleKeepInSpace}
                      groups={state.groups}
                      onAssignGroup={features.groups ? handleAssignConversationGroup : undefined}
                      onRename={handleRenameThread}
                      activeDocumentId={activePeerTabId}
                      minimizedDocumentIds={documentWorkspace.minimizedIds}
                      pinnedDocumentIds={pinnedDocumentIds}
                      familyPinnedDocumentIds={familyPinnedDocumentIds}
                      onTogglePin={handleToggleDocumentPin}
                      onTogglePinScope={handleToggleDocumentPinScope}
                      canReorder={(draggedId, targetId) => familyDocumentIds.has(draggedId) && familyDocumentIds.has(targetId)}
                      onSelect={(id) => handleSelectConversation(id, { restorePath: false })}
                      onMinimize={handleMinimizeDocument}
                      onClose={handleCloseTab}
                      showCloseButtons
                      onNewSideDocument={() => handleAddSideChat(activeConversation.id)}
                      onReorder={(draggedId, targetId) => setState((current) => reorderDocument(current, draggedId, targetId))}
                    />
    </>;
  }

  function renderDocumentViewsMenu() {
    return <DocumentViewsMenu currentDocumentId={activeConversation.id}
                        onMinimizeAll={() => handleHideAllDocuments("minimize")}
                        onCloseAll={() => handleHideAllDocuments("close")}
                        canMinimizeAll={tabDocuments.some((document) => pinnedDocumentIds.includes(document.id) || !documentWorkspace.minimizedIds.includes(document.id))}
                        canCloseAll={tabDocuments.length > 0}
                        relatedItems={jev.status === "ready" ? jev.related.filter((item) => item.id !== activeConversation.id && state.conversations[item.id]).slice(0, 5)
                          .map(({ id }) => ({ id, title: state.conversations[id].title, kind: state.conversations[id].kind })) : []}
                        relatedWarning={jev.warning} onSelectRelated={handleRevealConversation}
                        branchCount={branchNavigationCount} branchesOpen={state.railOpen} branchesEnabled={branchAccessEnabled}
                        onToggleBranches={handleToggleRail} />;
  }

  /** Full screen: the document alone, with the header and side panels put away. The same place in its header leads back out. */
  /**
   * Ask AI, Map, Read aloud and Full screen, always in a page's header (a phone's top row), so the ⋯ menu
   * doesn't hold them. Notes and boards keep them in their ⋯ menu.
   */
  function hasHeaderActions(conversation: Conversation) {
    return !isCompactDocument(conversation) && conversation.nodeType !== "board";
  }
  function renderDocumentHeaderActions(conversation: Conversation) {
    if (!hasHeaderActions(conversation)) return null;
    const title = conversation.title || "Untitled document";
    const canAsk = conversation.document || conversation.kind === "note" || isPlayPage(conversation) && !isHiddenFromAI(conversation);
    const canRead = conversation.document || conversation.kind === "note";
    const reading = readAloudId === conversation.id;
    return <>
      {canAsk ? <button type="button" className="document-header-action" aria-label={`Ask AI about ${title}`} title="Ask AI about this document"
        onClick={() => { rememberAskScope("note"); setNoteChatFor(conversation.id); }}><MenuIcon name="ask" size={16} /></button> : null}
      {/* No Map button here: on a computer the Document | Map switch opens it (and ⌘G); a phone's top row has its own. */}
      {/* A phone's top row keeps its room for the title: Read aloud and Full screen stay in ⋯ there (Stop and Leave stay here while on). */}
      {canRead && (!isMobileViewport || reading) ? <button type="button" className="document-header-action" aria-pressed={reading}
        aria-label={reading ? "Stop reading aloud" : "Read aloud"} title={reading ? "Stop reading aloud" : "Read this document aloud"}
        onClick={() => setReadAloudId((current) => current === conversation.id ? null : conversation.id)}><MenuIcon name="speaker" size={16} /></button> : null}
      {maximizedDocument?.id === conversation.id ? (isMobileViewport ? renderFullScreenButton(conversation) : null) : isMobileViewport ? null : renderFullScreenButton(conversation)}
    </>;
  }

  function renderFullScreenButton(conversation: Conversation = activeConversation) {
    if (isCompactDocument(conversation)) return null;
    if (maximizedDocument?.id === conversation.id) {
      return <button type="button" className="document-exit-full-screen" aria-keyshortcuts="Escape"
        aria-label={`Leave full screen: ${conversation.title || "Untitled document"}`} title="Leave full screen (Esc)"
        onClick={() => setMaximizedDocumentId(null)}>
        <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 3v5H3M12 3v5h5M8 17v-5H3M12 17v-5h5" />
        </svg>
      </button>;
    }
    return <button type="button" className="document-full-screen-button" aria-keyshortcuts="Escape"
      aria-label="Full screen" title="Full screen (Esc to leave)" onClick={() => toggleMaximizedDocument(conversation.id)}>
      <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 8V3h5M17 8V3h-5M3 12v5h5M17 12v5h-5" />
      </svg>
    </button>;
  }

  function toggleDesktopHeader() {
    setDesktopHeaderOpen((open) => { saveDocumentHeaderOpen(!open); return !open; });
  }

  /** The quiet page hides a lone tab, so its document's menu takes over the ×. */
  /** With no tabs to show, the quiet header's buttons float over the top of the page instead of taking a row. */
  function quietHeaderFloats() {
    return quietTabsHidden() && !showSpaceStart && !maximizedDocument;
  }

  function quietTabsHidden() {
    return quietHeader && !showsQuietTabs(spaceTabDocuments.length, Boolean(activeSpace));
  }

  /** Main and side documents have a tab, and close only from its ×. */
  function hasDocumentTab(id: string) {
    return getPresentedParentId(state.conversations, id) === null;
  }

  /** Documents with a page to write in can switch modes; files, margin notes and chats keep their own view. */
  function hasDocumentModes(conversation: Conversation) {
    return !conversation.vaultFile && !isCompactDocument(conversation) && Boolean(conversation.document || conversation.kind === "note");
  }

  function documentModeFor(conversation: Conversation): DocumentMode {
    return documentModeOf(conversation, documentModePicks, deviceDocumentView, codeShareOf(getEditableDocument(conversation).blocks));
  }

  /** Moves a document to another mode, leaving the one it was in: a board stops being a board, Language turns off. */
  function handlePickDocumentMode(conversation: Conversation, mode: DocumentMode) {
    const current = documentModeFor(conversation);
    if (mode === current) return;
    if (current === "board") handleToggleBoard(conversation.id);
    if (current === "language") handleLanguageLearningChange(conversation.id, null);
    if (mode === "write" || mode === "read" || mode === "code") saveDocumentModePick(conversation.id, mode);
    // Someone who picks a mode knows about it: the first-open note for it is not needed.
    if (mode === "code" || mode === "language" || mode === "board") dismissFeatureHint(`mode-note:${mode}`);
    if (mode === "board") handleToggleBoard(conversation.id);
    if (mode === "language") {
      const pair = conversation.languageLearning ?? defaultLanguagePair();
      rememberLanguagePair(pair);
      handleLanguageLearningChange(conversation.id, pair);
    }
  }

  /** Code mode's bar above the page: run every cell, or ask AI about the code in the Ask panel. */
  function renderCodeModeBar(conversation: Conversation) {
    const { cells, python } = codeShareOf(getEditableDocument(conversation).blocks);
    const ask = (question: string) => { setNoteChatFor(conversation.id); handleAskAboutNote(conversation.id, question); };
    const aiOff = isHiddenFromAI(conversation);
    return <div className="code-mode-bar" role="toolbar" aria-label="Code">
      <span className="code-mode-count">{cells} {cells === 1 ? "cell" : "cells"}</span>
      <button type="button" className="is-primary" title="Run every cell, top to bottom"
        onClick={() => runAllCells(conversation.id)}>▶ Run all</button>
      {python && <button type="button" title="Restart Python: forget the variables this document's cells made, as a notebook's kernel restart does"
        onClick={() => { void restartPython(conversation.id).then(() => setVaultAddedNotice("Python restarted. Variables from earlier runs are gone.")); }}>Restart</button>}
      {aiOff ? null : <>
        <button type="button" title="AI explains what the code does, cell by cell" onClick={() => ask("Explain what the code in this document does, cell by cell, in plain words.")}>Explain</button>
        <button type="button" title="AI looks for mistakes in the code and shows the fixed cells" onClick={() => ask("Find the mistakes in this document's code. For each one, say what is wrong and show the fixed cell.")}>Fix</button>
        <button type="button" title="AI writes tests for the code as a new cell" onClick={() => ask("Write tests for the code in this document, as one new code cell in the same language that I can paste in and run.")}>Write tests</button>
      </>}
    </div>;
  }

  function renderDocumentModeSwitch(conversation: Conversation) {
    if (!hasDocumentModes(conversation)) return null;
    const cards = [...documentFamilyIds(conversation.id)].reduce((total, id) => total + (flashcardCountByDoc.get(id) ?? 0), 0);
    // A roadmap, or a step of one, opens as a course: one step at a time beside the page.
    const learnPathId = !features.roadmaps ? null : isPathDocument(conversation) ? conversation.id : roadmapSteps.get(conversation.id)?.[0]?.pathId ?? null;
    const mode = documentModeFor(conversation);
    const code = codeShareOf(getEditableDocument(conversation).blocks);
    const automatic = documentModeOf(conversation, {}, deviceDocumentView, code);
    const reason = automaticModeReason(conversation, documentModePicks, code, conversation.languageLearning ? languageName(conversation.languageLearning.target) : undefined);
    const noteId = reason ? `mode-note:${reason.mode}` as const : null;
    const firstNote = reason && noteId && !guest && reason.mode === mode && conversation.id === activeConversation.id && !dismissedFeatureHints.has(noteId) ? {
      text: `Opened in ${DOCUMENT_MODE_LABELS[reason.mode]} because ${reason.reason}. You can switch modes here anytime.`,
      onDone: () => dismissFeatureHint(noteId),
      onKeepWrite: reason.mode === "code" ? () => { dismissFeatureHint(noteId); handlePickDocumentMode(conversation, "write"); } : undefined,
    } : undefined;
    return <DocumentModeSwitch title={conversation.title} mode={mode} automatic={automatic} firstNote={firstNote}
      onAutomatic={documentModePicks[conversation.id] ? () => clearDocumentModePick(conversation.id) : undefined}
      offered={{ code: codeShareOf(getEditableDocument(conversation).blocks).cells > 0, language: features.language }}
      onPick={(mode) => handlePickDocumentMode(conversation, mode)}
      // Flipped in the moment from the page, and still in Settings → Editor & look. Saved to the account.
      ai={{ behaviour: notebookPrefs.aiBehaviour, stance: notebookPrefs.stance, shortcut: THINKS_SHORTCUT_LABEL,
        onBehaviour: (aiBehaviour) => saveNotebookPrefs({ aiBehaviour }), onStance: (stance) => saveNotebookPrefs({ stance }),
        onSettings: guest ? undefined : () => { setProfileInitialTab("appearance"); setProfileModalOpen(true); } }}
      onLearn={learnPathId ? () => {
        if (conversation.id !== activeConversation.id) handleSelectConversation(conversation.id, { nextViewMode: "chat" });
        showRoadmapOnMap(learnPathId, true);
      } : undefined}
      onPlay={features.flashcards && cards ? () => handlePlayAsGame(conversation.id) : undefined}
      review={features.flashcards && cards ? { count: cards, onOpen: () => setFlashcardReview({ title: conversation.title || "Untitled", docIds: documentFamilyIds(conversation.id), docId: conversation.id }) } : undefined} />;
  }

  function renderDocumentMenu(conversation: Conversation) {
    return <DocumentMenu conversation={conversation}
        className="document-header-menu-trigger"
        pinned={pinnedDocumentIds.includes(conversation.id)} familyPinned={familyPinnedDocumentIds.includes(conversation.id)}
        minimized={documentWorkspace.minimizedIds.includes(conversation.id)}
        onTogglePin={handleToggleDocumentPin} onTogglePinScope={handleToggleDocumentPinScope}
        // Documents with a tab close from its ×; notes and branches have no tab, so their menu keeps Close.
        onMinimize={handleMinimizeDocument}
        onClose={!hasDocumentTab(conversation.id) ? handleCloseDocument : quietTabsHidden() ? handleCloseTab : undefined} onRestore={handleSelectConversation} onRename={handleRenameThread}
        // Pages make notes and side documents from the + in their header (phones: the floating +). Notes and boards have none.
        onNewMarginNote={isCompactDocument(conversation) || conversation.nodeType === "board" ? handleNewMarginNote : undefined}
        onNewSideDocument={isCompactDocument(conversation) || conversation.nodeType === "board" ? handleNewSideDocument : undefined}
        // On a played page this is the phone's way to ask about what the game shows; the question carries its screen.
        onAskAboutNote={conversation.document || conversation.kind === "note" || isPlayPage(conversation) && !isHiddenFromAI(conversation) ? (id) => { rememberAskScope("note"); setNoteChatFor(id); } : undefined}
        onMoveToMargin={canMoveToMargin(conversation, state.conversations) ? handleMoveSideDocumentToMargin : undefined}
        onMoveToSideDocument={canTurnIntoSideDocument(conversation) ? handleTurnNoteIntoSideDocument : undefined}
        onPutBackInMargin={notesBesideSet.has(conversation.id) ? handlePutNoteBack : undefined}
        onToggleHiddenFromAI={handleToggleHiddenFromAI}
        // Board, Language, Read and Review are modes now, switched from the button in the document's header.
        onToggleBoard={hasDocumentModes(conversation) ? undefined : features.boards || conversation.nodeType === "board" ? handleToggleBoard : undefined}
        onMakeRoadmap={features.roadmaps && conversation.nodeType !== "roadmap" && !isHiddenFromAI(conversation) ? handleMakeRoadmapFrom : undefined}
        onShowOnMap={handleShowOnMap}
        flashcardCount={[...documentFamilyIds(conversation.id)].reduce((total, id) => total + (flashcardCountByDoc.get(id) ?? 0), 0)}
        onMakeFlashcards={canMakeCards(conversation) ? (id) => setMakeCards({ docId: id }) : undefined}
        onCheckClaims={features.claims && (conversation.document || conversation.kind === "note") && !conversation.vaultFile && !isHiddenFromAI(conversation)
          ? (id) => { ratchet.load(id); setClaimsView({ id, focus: null }); } : undefined}
        onReviewFlashcards={!features.flashcards || hasDocumentModes(conversation) ? undefined : (id) => setFlashcardReview({ title: state.conversations[id]?.title || "Untitled", docIds: documentFamilyIds(id), docId: id })}
        onSetAgentEdit={(conversation.document || conversation.kind === "note") && !conversation.vaultFile ? handleSetAgentEdit : undefined}
        onRevealInFolder={vault.revealInFolder ? handleRevealInFolder : undefined}
        onMoreFeatures={openFeatureSettings}
        onReadAloud={conversation.document || conversation.kind === "note" ? (id) => setReadAloudId((current) => current === id ? null : id) : undefined}
        readingAloud={readAloudId === conversation.id}
        pageView={quietPage && !conversation.vaultFile && !isCompactDocument(conversation) && conversation.nodeType !== "board"}
        onPickWritingView={hasDocumentModes(conversation) ? () => handlePickDocumentMode(conversation, "write") : undefined}
        // On a phone with the map up, the header's mode button is put away and its modes are listed here.
        viewModes={isMobileViewport && shownSheet.mode !== "page" && hasDocumentModes(conversation) ? (() => {
          const mode = documentModeFor(conversation);
          return { current: mode, offered: offeredDocumentModes(mode, { code: codeShareOf(getEditableDocument(conversation).blocks).cells > 0, language: features.language }),
            onPick: (picked: DocumentMode) => handlePickDocumentMode(conversation, picked) };
        })() : undefined}
        languageLearning={quietPage && !hasDocumentModes(conversation) && !conversation.vaultFile && !isCompactDocument(conversation) && conversation.nodeType !== "board" ? {
          on: Boolean(conversation.languageLearning),
          onToggle: (on) => {
            if (!on) { handleLanguageLearningChange(conversation.id, null); return; }
            const pair = conversation.languageLearning ?? defaultLanguagePair();
            rememberLanguagePair(pair);
            handleLanguageLearningChange(conversation.id, pair);
          },
        } : undefined}
        maximized={maximizedDocument?.id === conversation.id}
        onToggleMaximize={!isCompactDocument(conversation) ? (id) => maximizedDocument?.id === id ? setMaximizedDocumentId(null) : toggleMaximizedDocument(id) : undefined}
        onVersionHistory={conversation.document || conversation.kind === "note" ? (id) => setVersionHistory({ id }) : undefined} revealLabel={revealInFolderLabel()}
        canPublish={canPublishDocument(conversation)}
        groups={state.groups} onAssignGroup={features.groups ? handleAssignConversationGroup : undefined}
        actionsInHeader={hasHeaderActions(conversation)} menuKeepsListen={isMobileViewport}
        onFocusFallback={() => {
          const triggers = [...document.querySelectorAll<HTMLButtonElement>("[data-document-tab-id] .document-tab-menu-trigger")]
            .filter((button) => !button.closest("[hidden]"));
          (triggers.find((button) => button.closest<HTMLElement>("[data-document-tab-id]")?.dataset.documentTabId === conversation.id)
            ?? triggers.find((button) => button.closest<HTMLElement>("[data-document-tab-id]")?.dataset.documentTabId === currentStateRef.current.activeConversationId)
            ?? triggers[0])?.focus();
        }} />;
  }

  function renderDocumentControls(conversation: Conversation, view: "chat" | "graph" = "chat") {
    // No Notes button: the breadcrumb bar lists a document's notes, and going to one reopens its margin.
    const claimCount = view === "chat" ? ratchet.documents[conversation.id]?.claims.length ?? 0 : 0;
    const roadmap = view === "chat" && isPathDocument(conversation) ? buildMapPath(conversation, state.conversations) : null;
    const steps = view === "chat" ? (roadmapSteps.get(conversation.id) ?? []).filter((step) => step.pathId !== conversation.id).slice(0, 2) : [];
    const modeSwitch = view === "chat" && !isMobileViewport ? renderDocumentModeSwitch(conversation) : null;
    // The + menu: add a margin note or side document to this page, or make something new. Phones use their floating + button.
    const newButtons = view === "chat" && !isMobileViewport && !isCompactDocument(conversation) && conversation.nodeType !== "board"
      ? <DocumentCreateMenu onNote={() => handleNewMarginNote(conversation.id)} onSideDocument={() => handleNewSideDocument(conversation.id)}
        onNewDocument={() => handleCreateMainConversation()}
        onNewBoard={features.boards ? () => handleCreateMainConversation("board") : undefined}
        onNewRoadmap={features.roadmaps ? () => {
          setTileTab("roadmaps"); handleSetMainViewMode("tiles");
          window.setTimeout(() => document.getElementById("roadmap-tile-goal")?.focus(), 60);
        } : undefined}
        onNewLesson={features.language || conversation.languageLearning ? () => setLessonDialog({ fromId: conversation.id }) : undefined}
        onUpload={handleCreateMenuUpload} /> : null;
    const actions = view === "chat" && !isMobileViewport ? renderDocumentHeaderActions(conversation) : null;
    if (!claimCount && !roadmap && !steps.length && !modeSwitch && !newButtons && !actions) return null;
    return <>
      {modeSwitch}
      {roadmap ? <button type="button" className="document-roadmap-chip" title="Show this roadmap on the map"
        onClick={() => showRoadmapOnMap(conversation.id)}>Roadmap <span>{roadmap.finished}/{roadmap.total}</span></button> : null}
      {steps.map((step) => <button key={step.pathId} type="button" className="document-roadmap-chip" title={`Show “${step.name}” on the map`}
        onClick={() => showRoadmapOnMap(step.pathId)}>Step {step.number} of <span>{step.name}</span></button>)}
      {claimCount ? <button type="button" className="document-claims-toggle" aria-pressed={!hiddenClaims[conversation.id]}
        aria-label={`${hiddenClaims[conversation.id] ? "Show" : "Hide"} checked claims for ${conversation.title}`}
        title={hiddenClaims[conversation.id] ? "Show checked claims" : "Hide checked claims"}
        onClick={() => setHiddenClaims((current) => ({ ...current, [conversation.id]: !current[conversation.id] }))}>
        Claims <span>{claimCount}</span>
      </button> : null}
      {actions}
      {/* + sits right before ⋯, on the same row. */}
      {newButtons}
    </>;
  }

  /** The roadmap a document is a lesson of, with its lessons in order, so Keep reading goes on to the next lesson. */
  function lessonOf(conversation: Conversation) {
    if (!features.roadmaps) return null;
    const pathId = (roadmapSteps.get(conversation.id) ?? []).find((step) => step.pathId !== conversation.id)?.pathId;
    const roadmap = pathId ? state.conversations[pathId] : undefined;
    if (!roadmap) return null;
    // Lessons kept in the roadmap's own page count too: each stands in as a document that opens the page at its heading.
    const steps = buildMapPath(roadmap, state.conversations).steps
      .filter((step) => !step.drafting).map((step) => mapConversations[step.docId]).filter((document): document is Conversation => Boolean(document));
    return { roadmap, steps };
  }

  /** Tabs keep creation order, so they don't jump when panes are reordered; linked documents follow. */
  function getChildTabDocuments(parent: Conversation) {
    const children = documentChildrenByParent.get(parent.id) ?? [];
    const rank = (document: Conversation) => { const index = parent.childIds.indexOf(document.id); return index < 0 ? Infinity : index; };
    return [...children].sort((a, b) => rank(a) - rank(b));
  }

  function renderChildrenMenu(conversation: Conversation, view: "chat" | "graph", dock?: GraphDockControls) {
    const childDocuments = getChildTabDocuments(conversation);
    if ((isMobileViewport && view === "chat") || !childDocuments.length || isCompactDocument(conversation)) return null;
    return <DocumentChildrenMenu parent={conversation} documents={childDocuments}
      currentDocumentId={activeConversation.id}
      marginNoteIds={showsMarginInPanel(conversation, view) ? getMarginDocuments(conversation).map((note) => note.id) : []}
      openDocumentIds={[...visiblePinnedDocumentIds, ...scrollingDocuments.map((document) => document.id)]}
      minimizedDocumentIds={[...minimizedSideDocumentsByParent.values()].flatMap((documents) => documents.map((document) => document.id))}
      // In Map View's side panel a child replaces its parent in the panel instead of leaving the map.
      onSelect={(id) => dock ? dock.onOpenDocument(id) : handleSelectConversation(id, { nextViewMode: "chat" })} />;
  }

  /** The parents of a document in Map View's side panel; each one opens in the panel. */
  function renderPanelBreadcrumbs(conversation: Conversation, dock: GraphDockControls) {
    const parents = getConversationPath(state.conversations, conversation.id).slice(0, -1);
    if (!parents.length) return null;
    return <nav className="document-panel-breadcrumbs" aria-label={`Parents of ${conversation.title || "Untitled document"}`}><ol>
      {parents.map((parent) => <li key={parent.id}>
        <button type="button" title={`Show ${parent.title || "Untitled document"} in this panel`} onClick={() => dock.onOpenDocument(parent.id)}>{parent.title || "Untitled document"}</button>
      </li>)}
      <li aria-current="page"><span>{conversation.title || "Untitled document"}</span></li>
    </ol></nav>;
  }

  /**
   * Publish to web needs the page in the cloud vault, where a public link can reach it: not a guest,
   * not the desktop app's local mode (its server is this computer), and only pages of text.
   */
  function canPublishDocument(conversation: Conversation) {
    return !guest && !inExtension && vault.storageMode === "server" && user.billing.accessKind !== "local"
      && Boolean(conversation.document || conversation.kind === "note") && !conversation.vaultFile;
  }

  /** Map View's menu: only actions that act on the map, with pin and close driving its split pane. */
  function renderMapDocumentMenu(conversation: Conversation, dock?: GraphDockControls) {
    return <DocumentMenu conversation={conversation} className="document-header-menu-trigger"
      pinned={dock?.pinned} onTogglePin={dock ? () => dock.onTogglePin() : undefined}
      onClose={dock ? () => dock.onClose() : undefined} onRename={handleRenameThread}
      onToggleHiddenFromAI={handleToggleHiddenFromAI}
      onRevealInFolder={vault.revealInFolder ? handleRevealInFolder : undefined}
        onVersionHistory={conversation.document || conversation.kind === "note" ? (id) => setVersionHistory({ id }) : undefined} revealLabel={revealInFolderLabel()}
      groups={state.groups} onAssignGroup={features.groups ? handleAssignConversationGroup : undefined} />;
  }

  /** A document's panel. `embedded`: opened beside a roadmap, so the page's own window controls stay with the roadmap. */
  function renderWorkItOut(conversation: Conversation) {
    const work = workOf(conversation);
    if (!work) return undefined;
    return <WorkItOutPanel work={work} busy={workBusy[conversation.id] ?? null} error={workErrors[conversation.id]}
      onChange={(next) => saveWork(conversation.id, next)} onAsk={(ask, next) => { saveWork(conversation.id, next); void askWork(conversation.id, ask, next); }}
      onDecline={() => declineWork(conversation.id)} onWriteDecision={(next) => writeWorkDecision(conversation.id, next)} />;
  }
  function renderNextSteps(conversation: Conversation) {
    const plan = stepsOf(conversation);
    if (!plan) return undefined;
    return <NextStepsPanel documentId={conversation.id} plan={plan}
      onChange={(next) => saveSteps(conversation.id, next)} onAsk={(ask, current, path, stopping) => askNextSteps(conversation.id, ask, current, path, stopping)} />;
  }
  function renderConversationChatPanel(conversation: Conversation, view: "chat" | "graph" = "chat", dock?: GraphDockControls, embedded = false, inMargin = false) {
    // Until the device's files are read there is only an empty placeholder document, hidden behind the opening
    // screen. Drawing its page and editor cost a phone about a second before the real document could start.
    if (!vault.ready) return null;
    const maximized = !embedded && view === "chat" && maximizedDocument?.id === conversation.id;
    const fullScreenMargin = maximized ? getFullScreenMarginWidth(conversation) : null;
    const dockHeader = !embedded && view === "chat" && !maximized && pinnedDocumentIds.includes(conversation.id);
    // On phones the workspace header names the document and holds its menu, which can minimize and close it.
    const bareHeader = !embedded && view === "chat" && isMobileViewport;
    // A roadmap is drawn on the Map beside its document now; its document reads like any other.
    const roadmapPage = false;
    // Read, Language and Board show only their own controls: the AI instruction line belongs to Write.
    const modes = hasDocumentModes(conversation);
    const mode = modes ? documentModeFor(conversation) : "write";
    const writing = mode === "write";
    // Language and Board are their own screens: no path above, no Keep reading below. A board has no margin
    // either; Language keeps it, because "Ask in margin" from a word puts its note there.
    const ownScreen = mode === "language" || mode === "board" || mode === "code";
    return <DocumentPanel key={embedded ? `roadmap-sheet:${conversation.id}` : conversation.id} conversation={conversation} promptDraftKey={documentPromptKey(conversation.id)}
      compact={isCompactDocument(conversation)} bareHeader={bareHeader}
      onMinimize={!embedded && view === "chat" && !dockHeader && !maximized && !bareHeader ? () => handleMinimizeDocument(conversation.id) : undefined}
      // Every open document has a × right of its ⋯ menu; a main or side document closes like its tab's ×.
      onClose={embedded ? undefined : view === "chat" && !dockHeader && !maximized && !bareHeader
        ? () => hasDocumentTab(conversation.id) ? handleCloseTab(conversation.id) : handleCloseDocument(conversation.id) : dock ? dock.onClose : undefined}
      headerLeading={dock?.leading}
      // On the quiet page the path leaves the header and sits as one line at the top of the page you're on.
      parentBreadcrumbs={embedded || (ownScreen && view === "chat") ? undefined : view === "graph" && dock ? renderPanelBreadcrumbs(conversation, dock)
        // Clicking into one of its margin notes keeps the line, so the page doesn't jump.
        : view === "chat" && quietHeader && !showSpaceStart && !isCompactDocument(conversation)
          && (conversation.id === activeConversation.id || (activeConversation.parentId === conversation.id && isCompactDocument(activeConversation)))
          ? <div className="document-page-path">{renderDocumentBreadcrumbs()}</div> : undefined}
      headerControls={dockHeader ? null : <>
        {renderDocumentControls(conversation, view)}
        {inMargin && view === "chat" && canTurnIntoSideDocument(conversation) ? renderTurnIntoSideDocButton(conversation) : null}
      </>}
      // A note's own notes are listed at the end of its page and drawn on the map beside it, so document view has no Children menu.
      childNavigation={view === "graph" ? renderChildrenMenu(conversation, view, dock) : undefined}
      claimHighlights={view === "chat" ? getClaimHighlights(conversation) : undefined}
      onOpenClaim={(claimId) => setClaimsView({ id: conversation.id, focus: claimId })}
      onFindRelated={(query) => { setSearchQuery(query); handleOpenSearch(); }}
      marginNotes={(mode === "board" || mode === "code") && view === "chat" ? [] : getMarginItems(conversation, view)} marginWidth={fullScreenMargin ?? (marginMarks ? marksWidth : getMarginColumnWidth(conversation) + DOCUMENT_MARGIN_GUTTER + 10)}
      marginDivider={fullScreenMargin !== null ? <FullScreenMarginDivider width={fullScreenMargin} onResize={setFullScreenMarginWidth}
        onCommit={(width) => { setFullScreenMarginWidth(width); writeFullScreenMarginWidth(width); }} /> : undefined}
      marginMarks={marginMarks} marginNoteWidth={Math.min(320, Math.max(220, getMarginColumnWidth(conversation)))}
      activeMarginNoteId={topMarginNote(activeConversation)?.id ?? activeConversation.id} activeMarginNoteKey={activeConversation.id}
      pageMode={modes && (mode === "write" || mode === "read" || mode === "code") ? mode === "code" ? "write" : mode : undefined}
      onPageModeChange={modes ? (next) => handlePickDocumentMode(conversation, next) : undefined}
      emptyExamples={modes && writing && view === "chat" && !embedded && !inMargin && !guest ? PAGE_EXAMPLES : undefined}
      aiInstruction={writing && !conversation.vaultFile && !isCompactDocument(conversation) ? <>{renderAnswerSourcesLine(conversation)}<AIInstructionLine value={conversation.aiInstruction}
        inherited={inheritedAIInstruction(conversation)} onChange={(text) => handleSetAIInstruction(conversation.id, text)} /></> : undefined}
      // The quiet page shows nothing above the text unless it has something to say: Tell the AI and
      // how the AI joins in are set in the Ask panel, and the page view in the document's ⋯ menu.
      quiet={quietPage && !conversation.vaultFile && !isCompactDocument(conversation)}
      pageBar={mode === "code" && view === "chat" ? renderCodeModeBar(conversation) : writing && quietPage && !conversation.vaultFile && !isCompactDocument(conversation) && (renderAnswerSourcesLine(conversation) || conversation.aiInstruction || inheritedAIInstruction(conversation))
        ? <div className="document-page-bar">
        {renderAnswerSourcesLine(conversation)}
        {conversation.aiInstruction || inheritedAIInstruction(conversation) ? <AIInstructionLine compact value={conversation.aiInstruction}
          inherited={inheritedAIInstruction(conversation)} onChange={(text) => handleSetAIInstruction(conversation.id, text)} /> : null}
      </div> : undefined}
      htmlPlay={view === "chat" && isPlayPage(conversation) ? playActions(conversation) : undefined}
      htmlControlsTarget={isMobileViewport && conversation.id === headerConversation.id ? htmlHeaderSlot : undefined}
      customBody={renderNextSteps(conversation) ?? (view === "chat" ? renderWorkItOut(conversation) : undefined)}
      onNextSteps={features.nextSteps && !isCompactDocument(conversation) ? (blockId) => handleNextStepsCommand(conversation.id, blockId) : undefined}
      onWorkItOut={features.workItOut && !isCompactDocument(conversation) ? (blockId) => handleWorkItOutCommand(conversation.id, blockId) : undefined}
      roadmapFill={roadmapPage && view === "chat"}
      roadmap={roadmapPage ? <RoadmapView conversation={conversation} conversations={state.conversations} fill={view === "chat"}
        renderDocument={(docId) => state.conversations[docId] ? renderConversationChatPanel(state.conversations[docId], "chat", undefined, true) : null}
        onCreateStep={handleCreateRoadmapStep}
        drafting={Boolean(pendingConversationIds[conversation.id] || plainRoadmapDrafts[conversation.id])} onDraft={(goal, options) => handleDraftRoadmap(conversation.id, goal, options)}
        model={{ serviceId: conversation.serviceId, modelId: conversation.modelId, recentSelections: recentModelSelections,
          onChange: (serviceId, modelId) => handleModelChange(conversation.id, serviceId, modelId) }}
        progress={agentProgress[conversation.id] ?? (plainRoadmapDrafts[conversation.id] ? { steps: [], label: "Writing the roadmap outline…", since: plainRoadmapDrafts[conversation.id].since } : undefined)} budgetMicros={agentModeControls(conversation)?.showBudget ? agentModeControls(conversation)?.budgetMicros : undefined}
        onStop={() => plainRoadmapDrafts[conversation.id] ? plainRoadmapDrafts[conversation.id].controller.abort() : stopChatStream(conversation.id)}
        onDraftDecision={(messageId, proposalId, action) => handleAgentProposal(conversation.id, messageId, proposalId, action)}
        draftError={documentErrors[conversation.id] ?? null}
        writingIds={pendingConversationIds} onExplain={(docId, context, roadmapId) => handleRoadmapStepAI(roadmapId ?? conversation.id, docId, "explain", context)} onDiveDeeper={(docId, roadmapId) => handleRoadmapStepAI(roadmapId ?? conversation.id, docId, "deeper")}
        cloudDocuments={vault.cloudDocuments} onLoadTargets={(ids) => { void vault.loadCloudDocuments?.(ids).catch(() => undefined); }}
        onChange={(change) => handleRoadmapChange(conversation.id, change)} onChangeRoadmap={handleRoadmapChange}
        onOpen={(target) => handleNavigateDocumentConnector({ conversationId: target.docId, blockId: target.blockId })} /> : undefined}
      notice={view === "chat" && vault.clashedDocuments?.[conversation.id] ? <p className="version-clash-notice" role="status">
        Also changed on another device at the same time.
        <button type="button" onClick={() => setVersionHistory({ id: conversation.id })}>See both versions</button>
        <button type="button" className="version-clash-dismiss" aria-label="Dismiss: keep the document as it is"
          onClick={() => void vault.resolveConflict(vault.clashedDocuments?.[conversation.id], "current").catch(() => undefined)}>×</button>
      </p> : view === "chat" && !embedded && !inMargin ? renderFeatureHint(conversation) : undefined}
      // A note in the margin sits on the page it would point back to, so it has no "Keep reading".
      bodyFooter={!embedded && !inMargin && !ownScreen && view === "chat" && conversation.id === activeConversation.id && documentNeighbors
        ? <>
          <DocumentKeepReading neighbors={{ ...documentNeighbors, children: getChildTabDocuments(conversation) }} lesson={lessonOf(conversation)} onOpen={handleOpenNeighbor} />
          <DocumentRelatedReading conversation={conversation} state={state} relatedCloud={vault.relatedCloud}
            onOpen={(id) => openRelatedDocument(id, "here")} onOpenBeside={(id) => openRelatedDocument(id, "beside")}
            onLink={(id) => linkRelatedDocument(conversation.id, id)} onKeepArticle={(topic) => handleKeepWikipediaArticle(conversation.id, topic)} />
        </> : inMargin && view === "chat" ? renderNotesOnNote(conversation, view, null) : null}
      renderBlockNotes={inMargin && view === "chat" ? (blockId) => renderNotesOnNote(conversation, view, blockId) : undefined}
      // Full screen is in the document's ⋯ menu; the header shows only the way back out.
      fullScreenToggle={!embedded && view === "chat" && !dockHeader && maximized ? renderFullScreenButton(conversation) : undefined}
      documentMenu={dockHeader || bareHeader ? null : view === "graph" ? renderMapDocumentMenu(conversation, dock) : renderDocumentMenu(conversation)}
      minimizedSideDocuments={embedded || (view === "chat" && (getMinimizedChildNodes(conversation) || getMarginSideDocuments(conversation))) ? undefined : minimizedSideDocumentsByParent.get(conversation.id)}
      moveTargets={blockMoveTargets} onMoveBlock={handleMoveDocumentBlock}
      linkSuggestions={(query) => wikiLinkSuggestions({ conversations: state.conversations, cloudDocuments: vault.cloudDocuments, currentId: conversation.id }, query)}
      resolveWikiLink={(target) => resolveWikiLinkDocument(target, state.conversations, vault.cloudDocuments)}
      onOpenWikiLink={(document) => handleOpenWikiLink(conversation.id, document)}
      bookPages={renderBookPages(conversation)}
      pdfRoadmap={conversation.vaultFile?.kind === "pdf" ? { exists: Boolean(pdfRoadmapOf(state.conversations, conversation.id)),
        onMake: (source) => handleMakePdfRoadmap(conversation.id, source), onReadContents: (prompt) => readPdfContentsWithAI(conversation.id, prompt) } : undefined}
      isActive={conversation.id === activeConversation.id} isSubmitting={Boolean(pendingConversationIds[conversation.id])}
      aiControls={<AIControls conversation={conversation} conversations={state.conversations} disabled={Boolean(pendingConversationIds[conversation.id])} onChange={(settings) => handleAISettingsChange(conversation.id, settings)}
        onApplyPreset={(preset) => handleApplyAIPreset(conversation.id, preset)} usage={aiUsage} />}
      agentMode={agentModeControls(conversation)} agentProgress={agentProgress[conversation.id]}
      hideAgentStatus={view === "chat" && conversation.nodeType === "roadmap" && Boolean(agentProgress[conversation.id])}
      recentModelSelections={recentModelSelections} theme={theme} anchors={documentAnchorLinks(conversation.id)}
      error={documentErrors[conversation.id] ?? documentUploadByConversationId[conversation.id]?.error ?? undefined}
      onChange={(document) => handleDocumentChange(conversation.id, document)}
      onRename={(title) => handleRenameThread(conversation.id, title)}
      onSubmit={(request) => handleDocumentSubmit(conversation.id, request)} onStop={() => stopChatStream(conversation.id)}
      onAskDiagram={(request) => handleAskDiagram(conversation.id, request)}
      languageLearning={conversation.vaultFile ? undefined : {
        pair: conversation.languageLearning ?? null,
        onChange: (pair) => handleLanguageLearningChange(conversation.id, pair),
        lookUp: (request, signal, onPartial) => handleLookUpMeaning(conversation.id, request, signal, onPartial),
        // A document hidden from AI sends only the word itself to the dictionary and the translator, never its sentence.
        dictionary: (request, signal) => requestLanguageLookup({ term: request.term, sentence: isHiddenFromAI(conversation) ? "" : request.sentence, src: request.pair.target, tgt: request.pair.base, expectedUserId: user.id, signal }),
        save: handleSaveMeaning, savedMeaning: savedMeaningFor,
        docId: conversation.id, terms: languageTerms.terms, setTerm: languageTerms.setTerm, setTerms: languageTerms.setTerms,
        recordStudy: (event) => { if (conversation.languageLearning) studyQueue(user.id).add({ ...event, lang: conversation.languageLearning.target }); }, aiAllowed: !isHiddenFromAI(conversation),
        mentions: documentsMentioning, openDocument: (id) => handleSelectConversation(id),
        newLesson: () => setLessonDialog({ fromId: conversation.id }),
        studyThis: () => { setLanguageStudy({ documentId: conversation.id, nonce: Date.now() }); setLanguageLibraryOpen(true); },
      }}
      boardActions={isBoardDocument(conversation) ? boardActionsFor(conversation) : undefined}
      onSelection={(selection) => { const same = isSameSelectedPassage(selectionDraft, selection); setSelectionDraft(same && selectionDraft ? { ...selection, prompt: selectionDraft.prompt } : selection); if (same) return; setSelectionIntent("actions"); setSelectionLinkError(null); const diagram = isMermaidDiagramPassage(selection.quote); const whole = !diagram && Boolean(selection.wholeDocument); wholeSelectionRef.current = whole;
        setSelectionResponseDestination(diagram || whole ? "inline" : defaultSelectionDestination(conversation.document ? getEditableDocument(conversation).blocks : [], selection)); setSelectionReplaceText(diagram || whole);
        // Phones keep their selection bar: the keyboard only rises for a tap, and the composer would cover the selection handles.
        if (whole && !mobileKeyboard.mobile) askAboutWholeDocument(); }}
      onCaretMenu={(menu) => { setSelectionDraft(null); setCaretMenu(menu); }}
      onVisibleOutlineChange={handleVisibleOutlineChange}
      onClearSelection={() => { if (!isReselectingSelection()) setSelectionDraft((current) => current?.conversationId === conversation.id ? null : current); }}
      onOpenBranch={(id) => {
        // A passage in a margin note with a note of its own: that note unfolds beside it (on phones, stacks over it).
        const child = state.conversations[id];
        if (child && child.parentId === conversation.id && isCompactDocument(conversation) && isCompactDocument(child)) { showNoteOnNote(id, conversation.id); return; }
        handleOpenDocumentReference(conversation.id, id);
      }}
      onRemoveLink={(id) => handleRemoveDocumentLink(conversation.id, id)}
      onOpenNote={(noteId) => {
        const migrated = Object.values(state.conversations).find((item) => item.parentId === conversation.id && item.document?.marginNote?.legacyNoteId === noteId);
        if (migrated) handleSelectConversation(migrated.id);
      }}
      onModelChange={(serviceId,modelId) => handleModelChange(conversation.id,serviceId,modelId)}
      onUpload={(files) => {void handleUploadDocuments(conversation.id,files);}}
      onRemoveAttachment={(id) => handleRemoveDocument(conversation.id,id)} uploading={documentUploadByConversationId[conversation.id]?.uploading}
      onAcceptVersion={(id) => handleAcceptDocumentVersion(conversation.id,id)} onUndoInsertion={(id) => handleUndoDocumentInsertion(conversation.id,id)}
      onDeletePrompt={(id) => handleDeleteDocumentPrompt(conversation.id,id)}
      onCreateChildNodes={(proposals) => handleCreateAIChildNodes(conversation.id, proposals)}
      onAgentProposal={(messageId, proposalId, action) => handleAgentProposal(conversation.id, messageId, proposalId, action)}
      documentTitle={(id) => state.conversations[id]?.title ?? vault.cloudDocuments?.find((entry) => entry.id === id)?.title}
      registerPanelRef={(element) => {(view === "graph" ? graphPanelRefs : documentPanelRefs).current[conversation.id]=element;}}
      registerAnchorRef={(id,element) => {if (view === "chat") anchorRefs.current[id]=element;}}
      registerBranchOriginRef={(element) => {if (view === "chat") branchOriginRefs.current[conversation.id]=element;}}
    />;
  }

  function getMarginDocuments(conversation: Conversation) {
    return (documentChildrenByParent.get(conversation.id) ?? []).filter((child) => child.parentId === conversation.id
      && isCompactDocument(child) && !getDocumentWorkspace(state.conversations, child.id).closedIds.includes(child.id) && !pinnedDocumentIds.includes(child.id)
      && !(minimizedSideDocumentsByParent.get(conversation.id) ?? []).some((item) => item.id === child.id));
  }

  /**
   * On desktop, a document's minimized side documents and margin notes show as map nodes in the space
   * beside it, shrunk to one-line pills while one of its children is open. Phones, Full screen and
   * pinned panes keep the small restore icons.
   */
  function getMinimizedChildNodes(conversation: Conversation): { nodes: MinimizedChildNode[]; compact: boolean } | null {
    const minimized = minimizedSideDocumentsByParent.get(conversation.id);
    // With the narrow margin, they rest in the margin itself as titles (see getMarginSideDocuments).
    if (!minimized?.length || marginMarks || isMobileViewport || maximizedDocument || isCompactDocument(conversation)
      || pinnedDocumentIds.includes(conversation.id)) return null;
    const openChildren = (documentChildrenByParent.get(conversation.id) ?? []).filter((child) => child.parentId === conversation.id
      && !isCompactDocument(child) && visibleDocumentIds.has(child.id));
    const viewingChild = openChildren.length > 0;
    // The side document open beside it keeps its place in the column, lit, so its curve runs passage → bubble → page.
    const openChild = openChildren.find((child) => !pinnedDocumentIds.includes(child.id));
    const viewingNote = !closedMarginNotes[conversation.id] && getMarginDocuments(conversation).length > 0;
    const compact = viewingChild || viewingNote;
    const closedIds = new Set(getDocumentWorkspace(state.conversations, conversation.id).closedIds);
    const seen = new Set([conversation.id]);
    // A minimized document's own side documents and margin notes stay on its branch, as in Map view,
    // unless they are open on screen or were closed.
    function branch(parent: Conversation, children: Conversation[]): MinimizedChildNode[] {
      return sortInReadingOrder(parent, children.filter((child) => !seen.has(child.id))).map((child) => {
        seen.add(child.id);
        if (child.id === openChild?.id) return { document: child, children: [], open: true };
        const hidden = (documentChildrenByParent.get(child.id) ?? []).filter((grandchild) => grandchild.parentId === child.id
          && !visibleDocumentIds.has(grandchild.id) && !closedIds.has(grandchild.id) && !pinnedDocumentIds.includes(grandchild.id));
        return { document: child, children: branch(child, hidden) };
      });
    }
    return { nodes: branch(conversation, openChild ? [...minimized, openChild] : minimized), compact };
  }

  /**
   * Stack nodes in reading order, so each curve from its passage runs straight across without crossing
   * another. Nodes without a passage join the document's header, so they lead.
   */
  function sortInReadingOrder(parent: Conversation, children: Conversation[]) {
    const blockOrder = new Map(getEditableDocument(parent).blocks.map((block, index) => [block.id, index]));
    // A PDF's passages have no blocks; their page puts them in order.
    const position = (child: Conversation) => !child.branchAnchor ? [-1, 0]
      : [blockOrder.get(child.branchAnchor.sourceBlockId ?? "") ?? pdfPageFromSourceId(child.branchAnchor.sourceMessageId) ?? Number.MAX_SAFE_INTEGER,
        child.branchAnchor.startOffset];
    return [...children].sort((left, right) => {
      const [leftBlock, leftOffset] = position(left);
      const [rightBlock, rightOffset] = position(right);
      return leftBlock - rightBlock || leftOffset - rightOffset;
    });
  }

  function getMarginColumnWidth(conversation: Conversation, includePreview = true): number {
    const notes = getMarginDocuments(conversation);
    // Claim cards need room for a verdict and a source title even when there are no notes.
    const claims = getClaimMarginItems(conversation).length ? CLAIM_MARGIN_WIDTH : 0;
    return 8 + Math.max(claims, ...notes.map((note) => Math.max(
      getMarginDocumentSize(includePreview ? marginResizePreviews[note.id] ?? note.document?.marginNote?.size : note.document?.marginNote?.size).width,
      !closedMarginNotes[note.id] && getMarginDocuments(note).length ? getMarginColumnWidth(note, includePreview) + 21 : 0,
    )));
  }

  /**
   * On wider screens a document's margin notes live inside its frame, each beside its passage,
   * and the frame grows by the margin so the text keeps its width. Phones keep the notes column.
   */
  /**
   * Beside the page (not on phones, in Full screen or in a pinned pane), a document's side documents live in
   * its margin with its notes, in the order of the page: the ones put away rest as titles that open where you
   * click, and the one open as a page beside it keeps its title there, lit.
   */
  function getMarginSideDocuments(conversation: Conversation): { resting: Conversation[]; beside: Conversation | undefined } | null {
    if (!marginMarks || isMobileViewport || maximizedDocument || isCompactDocument(conversation) || pinnedDocumentIds.includes(conversation.id)) return null;
    const resting = minimizedSideDocumentsByParent.get(conversation.id) ?? [];
    if (!resting.length) return null;
    const beside = (documentChildrenByParent.get(conversation.id) ?? []).find((child) => child.parentId === conversation.id
      && !isCompactDocument(child) && visibleDocumentIds.has(child.id) && !pinnedDocumentIds.includes(child.id));
    return { resting, beside };
  }

  function showsMarginInPanel(conversation: Conversation, view: "chat" | "graph" = "chat") {
    return view === "chat" && (!isMobileViewport || marginMarks) && !isCompactDocument(conversation)
      && !closedMarginNotes[conversation.id] && (getMarginDocuments(conversation).length > 0 || getClaimMarginItems(conversation).length > 0
        || Boolean(getMarginSideDocuments(conversation)));
  }
  /**
   * Full screen: how wide the margin beside the page is. Its edge sets it (one width for every full screen
   * document); unset, it is as wide as its notes. Phones leave the margin out of full screen.
   */
  function getFullScreenMarginWidth(conversation: Conversation): number | null {
    if (isMobileViewport || !showsMarginInPanel(conversation)) return null;
    const notesWidth = marginMarks ? Math.min(320, Math.max(220, getMarginColumnWidth(conversation))) + 16
      : getMarginColumnWidth(conversation) + DOCUMENT_MARGIN_GUTTER + 10;
    return clampFullScreenMargin(fullScreenMarginWidth ?? notesWidth, window.innerWidth - 24);
  }
  /** Extra frame width the margin adds, so the text column keeps its width. */
  function getDocumentMarginSpace(conversation: Conversation, includePreview = true) {
    if (!showsMarginInPanel(conversation)) return 0;
    return marginMarks ? marksWidth : getMarginColumnWidth(conversation, includePreview) + DOCUMENT_MARGIN_GUTTER + 10;
  }
  function renderMarginFamily(note: Conversation, view: "chat" | "graph", fitContent = false) {
    // A note's own notes show inside it, indented under the lines they answer (see renderNotesOnNote).
    // Think with me reads like a conversation: the AI's reply sits indented under your paragraph, and you go on
    // writing at your own level, on the line kept after it, rather than inside the reply (which would indent forever).
    return <div className={`margin-document-family${repliedTo(note) ? " is-written-on-here" : ""}`}>
      <MarginDocumentFrame data-document-id={note.id} size={note.document?.marginNote?.size} fitContent={fitContent}
        onResize={(size) => handleResizeMarginDocument(note.id, size)}
        onResizePreview={(size) => setMarginResizePreviews((current) => ({ ...current, [note.id]: size ?? undefined }))}
        onPointerDownCapture={(event) => { if (!nearestNoteFrame(event.target, note.id)) return; handleFocusVisibleDocument(note.id); }}
        onFocusCapture={(event) => { if (!nearestNoteFrame(event.target, note.id)) return; handleFocusVisibleDocument(note.id); }}>
        {renderConversationChatPanel(note, view, undefined, false, true)}
      </MarginDocumentFrame>
    </div>;
  }
  /**
   * A margin note's own notes, indented under the line each one answers, like nested paragraphs. Each opens
   * unfolded; its arrow folds it to one line and back, at any depth. `blockId` null: the notes on no line of
   * the note (or on a line since deleted), shown after its last line.
   */
  function renderNotesOnNote(note: Conversation, view: "chat" | "graph", blockId: string | null) {
    const blockIds = new Set(getEditableDocument(note).blocks.map((block) => block.id));
    const children = getMarginDocuments(note).filter((child) => {
      const anchor = child.branchAnchor?.sourceBlockId;
      return blockId === null ? !anchor || !blockIds.has(anchor) : anchor === blockId;
    });
    if (!children.length) return null;
    // Two levels below the window's note, a note is one line that continues the thought; tapping it opens it in place.
    const top = topMarginNote(note);
    const deep = Boolean(top) && noteWindowRoot(top!).id !== note.id;
    const rows = children.map((child) => {
      if (!deep || expandedDeepNotes[child.id]) return renderNoteChild(child, view, deep);
      const label = plainNoteLine(getEditableDocumentText(child), 160) || child.title || "Note";
      const below = countNotesBelow(child);
      return <button key={child.id} type="button" className="note-child-continue" data-note-child-id={child.id}
          onClick={() => { const reply = awaitsReply(child); if (reply) holdKeyboard();
            setExpandedDeepNotes((current) => ({ ...current, [child.id]: true }));
            if (reply) window.setTimeout(() => writeAtEndOfNote(child.id), 120); }}
          aria-label={`Open here: ${label}`}>
          <span className="note-child-continue-text">{label}</span>
          <span className="note-child-continue-more" aria-hidden="true">{below ? `${below} more ›` : "›"}</span>
        </button>;
    });
    return <div className={`note-children${deep ? " is-deep" : ""}`} role="group" aria-label="Notes on this line">{rows}</div>;
  }
  /** One note on a note, in full under its line: its arrow folds it to one line (a deeper one opened in place goes back to its row). */
  function renderNoteChild(child: Conversation, view: "chat" | "graph", openedInPlace: boolean) {
    const folded = Boolean(foldedNotes[child.id]);
    const pending = Boolean(child.document?.generations.some((generation) => generation.status === "streaming"));
    const label = plainNoteLine(getEditableDocumentText(child), 120) || (pending ? "Thinking…" : child.title || "Note");
    const below = countNotesBelow(child);
    const toggle = () => openedInPlace && !folded
      ? setExpandedDeepNotes((current) => { const next = { ...current }; delete next[child.id]; return next; })
      : toggleNoteFold(child.id);
    return <div key={child.id} className={`note-child${folded ? " is-folded" : ""}${pending ? " is-pending" : ""}${openedInPlace ? " is-opened-in-place" : ""}`} data-note-child-id={child.id}>
      <button type="button" className="note-child-toggle" aria-expanded={!folded} onClick={toggle}
        aria-label={`${folded ? "Unfold" : "Fold"} note: ${label}`} title={folded ? "Unfold" : "Fold"}>
        <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10"><path d="M3 2l4 3-4 3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
      </button>
      {folded ? <button type="button" className="note-child-folded" onClick={() => toggleNoteFold(child.id)} tabIndex={-1} aria-hidden="true">
        <span className="note-child-folded-text">{label}</span>{below ? <span className="note-child-count">{below} more</span> : null}
      </button> : renderMarginFamily(child, view, true)}
    </div>;
  }
  /**
   * A tap on the blank space of a note thread (beside a line, under the last note, in the room kept above the
   * phone keyboard) writes there: in the note whose indent the tap lines up with, the nearest one above it,
   * at the end of that note. How far in you tap is how deep the line goes, and so what it answers.
   */
  function writeWhereTapped(event: ReactMouseEvent<HTMLElement>) {
    const target = event.target as HTMLElement;
    if (target.closest(".cm-line, button, a, input, textarea, select, [role='button'], [role='menu'], .document-header, .note-crumbs")) return;
    if (window.getSelection()?.toString()) return;
    const frames = [...event.currentTarget.querySelectorAll<HTMLElement>(".margin-document-frame[data-document-id]")]
      .filter((frame) => frame.offsetParent && frame.querySelector(".cm-content"));
    let best: { id: string; top: number } | null = null;
    for (const frame of frames) {
      const content = frame.querySelector<HTMLElement>(".cm-content")!.getBoundingClientRect();
      const top = frame.getBoundingClientRect().top;
      // Lined up with this note's text or further in, and below where it starts: the latest such note wins.
      if (event.clientX < content.left - 14 || top > event.clientY) continue;
      if (!best || top >= best.top) best = { id: frame.dataset.documentId!, top };
    }
    if (!best) return;
    const editor = [...document.querySelectorAll<HTMLElement>(`.margin-document-frame[data-document-id="${best.id}"] .cm-editor`)].find((element) => element.offsetParent);
    if (!editor) return;
    // The phone keyboard only comes up for focus taken during the tap itself.
    holdKeyboard();
    writeAtEndOfNote(best.id, editor);
  }
  /**
   * The AI's latest reply to a note's last paragraph, when it waits for the user: the user answers in that note,
   * on its next line (below the reply), so the conversation keeps one level of indent.
   */
  function repliedTo(note: Conversation) {
    const last = getEditableDocument(note).blocks.filter((block) => block.content.trim()).at(-1);
    if (!last || getDocumentBlockAuthorship(last, note.messages) === "ai") return null;
    return getMarginDocuments(note).filter((child) => child.branchAnchor?.sourceBlockId === last.id && awaitsReply(child)).at(-1) ?? null;
  }
  /** A note that ends with the AI's words (its question) waits for an answer, written on the line under it. */
  function awaitsReply(note: Conversation) {
    const last = getEditableDocument(note).blocks.filter((block) => block.content.trim()).at(-1);
    return Boolean(last) && getDocumentBlockAuthorship(last!, note.messages) === "ai";
  }
  /**
   * Holds the phone keyboard up through a tap whose editor only appears after the next render: an off-screen
   * field takes focus during the tap, and gives it to the editor once that editor is there.
   */
  function holdKeyboard() {
    const field = document.createElement("textarea");
    field.setAttribute("aria-hidden", "true");
    field.tabIndex = -1;
    field.style.cssText = "position:fixed;top:30%;left:0;width:1px;height:1px;opacity:0;font-size:16px;pointer-events:none;";
    document.body.appendChild(field);
    field.focus({ preventScroll: true });
    window.setTimeout(() => field.remove(), 1500);
  }
  /** Puts the caret at the end of a note, on a new line of its own, ready for the next thought. */
  function writeAtEndOfNote(noteId: string, editorElement = [...document.querySelectorAll<HTMLElement>(`[data-document-id="${noteId}"] .cm-editor`)]
    .find((element) => element.offsetParent)) { // its own editor comes before its notes' editors
    if (!editorElement) return;
    // CodeMirror is already loaded whenever one of its editors is on the page.
    void import("@codemirror/view").then(({ EditorView }) => {
      const editor = EditorView.findFromDOM(editorElement);
      if (!editor) return;
      const { doc } = editor.state;
      // Its last line is usually the empty one kept for writing next; if not, a new paragraph starts.
      const blank = !doc.line(doc.lines).text.trim();
      editor.dispatch(blank ? { selection: { anchor: doc.length }, scrollIntoView: true }
        : { changes: { from: doc.length, insert: "\n\n" }, selection: { anchor: doc.length + 2 }, scrollIntoView: true, userEvent: "input" });
      editor.focus();
    });
  }
  /** A top margin note as its margin shows it: from its window's note down, with breadcrumbs back up when deeper. */
  function renderMarginWindow(top: Conversation, view: "chat" | "graph") {
    const root = noteWindowRoot(top);
    if (root.id === top.id) return <div className="margin-note-window" onClickCapture={writeWhereTapped}>{renderMarginFamily(top, view, true)}</div>;
    const path = getConversationPath(state.conversations, root.id);
    const above = path.slice(path.findIndex((each) => each.id === top.id), -1);
    const page = top.parentId ? state.conversations[top.parentId] : undefined;
    const crumbs = [...(page ? [page] : []), ...above];
    const open = Boolean(expandedNoteCrumbs[top.id]);
    const shown = open ? crumbs : crumbs.slice(-1);
    const name = (each: Conversation) => each.id === page?.id ? (each.title || "Page")
      : plainNoteLine(getEditableDocumentText(each), 80) || each.title || "Note";
    return <div className="margin-note-window" onClickCapture={writeWhereTapped}>
      <nav className={`note-crumbs${open ? " is-open" : ""}`} aria-label="Where this note sits">
        {!open && crumbs.length > 1 ? <><button type="button" className="note-crumb is-more" aria-label="Show the whole path"
          aria-expanded={false} onClick={() => setExpandedNoteCrumbs((current) => ({ ...current, [top.id]: true }))}>…</button>
          <span className="note-crumb-sep" aria-hidden="true">›</span></> : null}
        {shown.map((each, index) => <Fragment key={each.id}>
          {index ? <span className="note-crumb-sep" aria-hidden="true">›</span> : null}
          <button type="button" className="note-crumb" title={name(each)} style={open ? { paddingLeft: `${index * 8 + 2}px` } : undefined}
            onClick={() => { setExpandedNoteCrumbs((current) => { const copy = { ...current }; delete copy[top.id]; return copy; });
              handleFocusVisibleDocument(each.id === page?.id ? top.id : each.id); }}>{name(each)}</button>
        </Fragment>)}
      </nav>
      {renderMarginFamily(root, view, true)}
    </div>;
  }
  /** How many notes sit under a note, at every depth: what a folded note hides. */
  function countNotesBelow(note: Conversation): number {
    return getMarginDocuments(note).reduce((sum, child) => sum + 1 + countNotesBelow(child), 0);
  }
  /** The note's own "make it a page" button, next to its ⋮ and ×: a note that outgrew the margin becomes a side document. */
  function renderTurnIntoSideDocButton(note: Conversation) {
    return <button type="button" className="document-window-button note-open-beside-button"
      aria-label={`Turn into side document: ${note.title || "Untitled note"}`}
      title="Turn into side document: its own page beside this one (⋮ → Move to margin puts it back)"
      onClick={() => handleTurnNoteIntoSideDocument(note.id)}>
      <SideDocumentIcon size={16} />
    </button>;
  }
  /** "Thinks with you ▾": how the AI joins in, on the page's own row. Opens Customise. */
  function renderNotebookStanceButton() {
    return <button type="button" className={`notebook-stance-button${notebookPrefs.aiBehaviour === "asks" ? " is-asks" : ""}`}
      aria-haspopup="dialog" aria-expanded={customiseOpen} onClick={() => setCustomiseOpen(true)}
      title={notebookPrefs.aiBehaviour === "asks" ? "The AI answers only when you ask. Click to change." : "Press Enter after a line and the AI thinks along in the margin. Click to change."}>
      {notebookPrefs.aiBehaviour === "asks" ? "When you ask" : "Thinks with you"}<span aria-hidden="true">▾</span>
    </button>;
  }

  /** A document's checked claims, as cards beside their words, unless the person put them away. */
  function getClaimMarginItems(conversation: Conversation): DocumentMarginItem[] {
    const checked = ratchet.documents[conversation.id];
    if (!checked?.claims.length || hiddenClaims[conversation.id]) return [];
    return checked.claims.filter((claim) => checked.anchors[claim.id]?.state === "ok" && claim.verdict !== "insufficient-evidence").map((claim) => ({
      id: claim.id, anchored: true, label: VERDICT_LABELS[claim.verdict], ai: true,
      node: <button type="button" className="claim-margin-card" onClick={() => setClaimsView({ id: conversation.id, focus: claim.id })}
        aria-label={`${VERDICT_LABELS[claim.verdict]}: ${claim.claim}. Open the claims view.`}>
        <VerdictChip verdict={claim.verdict}/>
        <span>{claim.evidence[0] ? `${claim.evidence[0].title}${claim.evidence.length > 1 ? ` and ${claim.evidence.length - 1} more` : ""}` : claim.reason}</span>
      </button>,
    }));
  }

  function getClaimHighlights(conversation: Conversation) {
    if (hiddenClaims[conversation.id]) return undefined;
    const highlights = ratchet.highlights(conversation.id);
    const out: Record<string, Array<{ claimId: string; verdict: string; label: string; from: number; to: number }>> = {};
    for (const [blockId, list] of Object.entries(highlights)) out[blockId] = list.map((item) => ({ ...item, label: VERDICT_LABELS[item.verdict] }));
    return Object.keys(out).length ? out : undefined;
  }

  function getMarginItems(conversation: Conversation, view: "chat" | "graph"): DocumentMarginItem[] | undefined {
    if (!showsMarginInPanel(conversation, view)) return undefined;
    const claims = view === "chat" ? getClaimMarginItems(conversation) : [];
    const noteTitle = (note: Conversation) => isPlaceholderDocumentTitle(note.title) || provisionalDocumentTitles.current.get(note.id) === note.title ? undefined : note.title;
    const items = getMarginDocuments(conversation).map((note): DocumentMarginItem => {
      return { id: note.id, anchored: Boolean(note.branchAnchor), node: renderMarginWindow(note, view), foldable: true,
        label: getEditableDocumentText(note).trim().split(/\r?\n/)[0]?.slice(0, 80) || note.title,
        title: noteTitle(note), createdAt: note.createdAt,
        // Dragging the open note's corner sets its own width (shown live while dragging).
        width: (() => { const size = marginResizePreviews[note.id] ?? note.document?.marginNote?.size; return size ? getMarginDocumentSize(size).width : undefined; })(),
        ai: Boolean(note.document?.blocks.length) && note.document!.blocks.every((block) => block.authorship === "ai" || !block.content.trim()),
        pending: Boolean(note.document?.generations.some((generation) => generation.status === "streaming")) };
    });
    const side = view === "chat" ? getMarginSideDocuments(conversation) : null;
    const sideItems = side ? [...side.resting, ...(side.beside ? [side.beside] : [])].map((child): DocumentMarginItem => {
      const note = isCompactDocument(child);
      const open = () => handleOpenDocumentReference(conversation.id, child.id);
      if (child.id === side.beside?.id) return { id: child.id, anchored: Boolean(child.branchAnchor), node: null, kind: "document", beside: true,
        title: child.title || "Untitled document", label: child.title, onOpenBeside: open };
      return { id: child.id, anchored: Boolean(child.branchAnchor), node: renderMarginWindow(child, view), foldable: true,
        ...(note ? {} : { kind: "document" as const, onOpenBeside: open }),
        label: note ? getEditableDocumentText(child).trim().split(/\r?\n/)[0]?.slice(0, 80) || child.title : child.title,
        title: note ? noteTitle(child) : child.title || "Untitled document", createdAt: child.createdAt,
        width: (() => { const size = marginResizePreviews[child.id] ?? child.document?.marginNote?.size; return size ? getMarginDocumentSize(size).width : undefined; })(),
        pending: Boolean(child.document?.generations.some((generation) => generation.status === "streaming")) };
    }) : [];
    return items.length || claims.length || sideItems.length ? [...items, ...sideItems, ...claims] : undefined;
  }

  /** The column of notes beside a document on phones, and beside a margin note for its own notes. */
  function renderDocumentMarginNotes(conversation: Conversation, view: "chat" | "graph" = "chat"): React.ReactNode {
    const notes = getMarginDocuments(conversation);
    if (!notes.length || closedMarginNotes[conversation.id] || showsMarginInPanel(conversation, view)) return null;
    return <aside className={`document-margin-notes${maximizedDocument?.id === conversation.id ? " is-maximized-document" : ""}`}
      aria-label={`Notes for ${conversation.title}`} data-margin-notes-for={conversation.id}
      style={{ "--margin-column-width": `${getMarginColumnWidth(conversation)}px` } as CSSProperties}>
      <header className="document-margin-notes-header">
        <div><strong>Margin notes</strong><span title={conversation.title}>{conversation.title}</span></div>
        <button type="button" aria-label={`Close margin notes for ${conversation.title}`} title="Close margin notes"
          onClick={() => {
            setClosedMarginNotes((current) => ({ ...current, [conversation.id]: true }));
            if (getConversationPath(state.conversations, activeConversation.id).some((item) => item.id === conversation.id)) handleFocusVisibleDocument(conversation.id);
          }}>×</button>
      </header>
      <div className="document-margin-notes-list">
        {notes.map((note) => <Fragment key={note.id}>{renderMarginFamily(note, view)}</Fragment>)}
      </div>
    </aside>;
  }

  function renderDocumentWithMarginNotes(conversation: Conversation, view: "chat" | "graph" = "chat", dock?: GraphDockControls) {
    return <div className="document-with-margin-notes">
      {renderConversationChatPanel(conversation, view, dock)}
      {view === "chat" ? renderDocumentMarginNotes(conversation, view) : null}
    </div>;
  }

  function renderExpandedTreeConversation(conversation: Conversation) {
    const resizeInfo = getPanelResizeInfo(conversation);
    const minimizedNodes = getMinimizedChildNodes(conversation);
    const nodesWidth = minimizedNodes ? getMinimizedChildNodesWidth(minimizedNodes.nodes, minimizedNodes.compact) : 0;
    const marginSpace = getDocumentMarginSpace(conversation);
    const resizeMinimum = resizeChatPanel({ ...resizeInfo, delta: -resizeInfo.maxWidth }).width;
    const resizeMaximum = resizeChatPanel({ ...resizeInfo, delta: resizeInfo.maxWidth }).width;
    const isResizing =
      conversation.id === resizingChatPanelConversationId &&
      isResizingChatPanel;

    return (
      <div
        className={`conversation-tree-expanded panel-slot is-resizable is-split-context${isResizing ? " is-resizing" : ""}${
          maximizedDocument?.id === conversation.id ? " is-maximized-document" : ""}${minimizedNodes ? " has-minimized-child-nodes" : ""}`}
        data-expanded-conversation-id={conversation.id}
        data-document-id={conversation.id}
        onPointerDownCapture={() => handleFocusVisibleDocument(conversation.id)}
        onFocusCapture={() => handleFocusVisibleDocument(conversation.id)}
        key={conversation.id}
        style={{ "--chat-panel-width": `${resizeInfo.width + marginSpace + nodesWidth}px`,
          ...(minimizedNodes ? { "--minimized-child-nodes-width": `${nodesWidth}px` } : {}) } as CSSProperties}
      >
        {renderConversationChatPanel(conversation)}
        {noteSnapHint?.id === conversation.id ? <div className={`note-snap-hint is-${noteSnapHint.snap}`} role="status">
          {noteSnapHint.snap === "page" ? "Let go to open the note as the whole page" : "Let go to put the note back in the margin"}
        </div> : null}
        {maximizedDocument?.id === conversation.id && notesBesideSet.has(conversation.id) && conversation.parentId && state.conversations[conversation.parentId]
          ? <button type="button" className="note-page-strip" onClick={() => handleLeaveNotePage(conversation.id)}
            aria-label={`Back to ${state.conversations[conversation.parentId].title || "Untitled document"}`}
            title={`Back to ${state.conversations[conversation.parentId].title || "Untitled document"} (Esc)`}>
            <span>{state.conversations[conversation.parentId].title || "Untitled document"}</span>
          </button> : null}
        {minimizedNodes ? <MinimizedChildNodes nodes={minimizedNodes.nodes} compact={minimizedNodes.compact}
          onOpen={(id) => handleOpenDocumentReference(conversation.id, id)} /> : null}
        {(["left", "right"] as const).map((edge) => <div
          key={edge}
          data-resize-edge={edge}
          aria-label={`Resize ${conversation.title} document from ${edge}`}
          aria-orientation="vertical"
          aria-valuemax={resizeMaximum}
          aria-valuemin={resizeMinimum}
          aria-valuenow={Math.round(resizeInfo.width)}
          aria-valuetext={`${Math.round(resizeInfo.width)} pixels wide`}
          className={`panel-resize-handle is-visible${edge === "left" ? " is-left-edge" : ""}`}
          onDoubleClick={() => handleResetChatPanelWidth(conversation)}
          onKeyDown={(event) => handleChatPanelResizeKeyDown(conversation, edge, event)}
          onPointerDown={(event) =>
            handleChatPanelResizePointerDown(conversation.id, edge, event)
          }
          role="separator"
          tabIndex={0}
          title={`Drag the ${edge} edge to resize ${conversation.title}. Double-click to reset this document.`}
        />)}
        {marginSpace > 0 && maximizedDocument?.id !== conversation.id ? <div
          data-resize-edge="margin"
          aria-label={`Resize ${conversation.title} page against its margin`}
          aria-orientation="vertical"
          aria-valuemax={resizeMaximum}
          aria-valuemin={resizeMinimum}
          aria-valuenow={Math.round(resizeInfo.width)}
          aria-valuetext={`Page text ${Math.round(resizeInfo.width)} pixels wide`}
          className="panel-margin-divider"
          style={{ right: marginSpace + nodesWidth - 6 } as CSSProperties}
          onDoubleClick={() => handleResetChatPanelWidth(conversation)}
          onKeyDown={(event) => handleChatPanelResizeKeyDown(conversation, "margin", event)}
          onPointerDown={(event) => handleChatPanelResizePointerDown(conversation.id, "margin", event)}
          role="separator"
          tabIndex={0}
          title="Drag to make the page wider or narrower beside its margin. Double-click to reset."
        /> : null}
      </div>
    );
  }

  // Tile view's Roadmaps filter: there with Roadmaps on, or once there is a roadmap to find.
  const showRoadmapTiles = features.roadmaps || roadmapTiles.length > 0;

  /** The sidebar's toggle and the view switch. The app's name shows in the sidebar only, so a view's own bar stays as short as the map's. */
  function renderWorkspaceBrand({ named = true }: { named?: boolean } = {}) {
    return (
      <div className={named ? "workspace-session-brand" : "workspace-session-brand is-unnamed"}>
        <button
          aria-label={leftSidebarOpen ? "Close chat sidebar" : "Open chat sidebar"}
          aria-pressed={leftSidebarOpen}
          aria-keyshortcuts={SIDEBAR_ARIA_SHORTCUT}
          title={`Toggle chat sidebar (${sidebarShortcutLabel()})`}
          className="workspace-menu-button"
          onClick={handleToggleLeftSidebar}
          type="button"
        >
          <SidebarPanelIcon />
        </button>
        {named ? <h1>Margin Chat</h1> : null}
        {renderViewToggle()}
      </div>
    );
  }

  /** Document, Tile and Map: beside the sidebar's toggle, in the sidebar or (when it is closed) at the start of the document's bar. */
  function renderViewToggle() {
    const tiles = features.tiles || features.roadmaps;
    // A phone keeps its map button by the title, so its toggle is only Document and Tile, and only with Tile view on.
    if (isMobileViewport && !tiles && !isTileView) return null;
    const mapOpen = !isMobileViewport && !isTileView && shownSheet.mode !== "page";
    return <WorkspaceModeToggle mainViewMode={mainViewMode} mapOpen={mapOpen} showTiles={tiles} showMap={!isMobileViewport} onSetMainViewMode={(mode) => {
      if (mode === "graph") { if (!mapOpen) handleSetMainViewMode("graph"); return; }
      // Document puts the map away; from Tiles it comes back to the document as it was.
      if (mode === "chat" && mapOpen) { handleToggleDocumentMap(); return; }
      handleSetMainViewMode(mode);
    }} />;
  }

  function renderRelatedItems() {
    return <JevRelatedItems status={jev.status} related={jev.related} warning={jev.warning}
      conversations={state.conversations} currentId={activeConversation.id} onSelect={handleRevealConversation} />;
  }

  // While the files saved on this device are read, the workspace already shows; it only waits on a screen when they can't be opened.
  if (!vault.ready && vault.message) {
    return <div className="auth-shell"><section className="thread-dialog" role="status">
      <h2>Opening your Markdown vault</h2>
      <p>{vault.message}</p>
      <button className="thread-dialog-button" onClick={() => window.location.reload()}>Try again</button>
      {vault.startFreshCopy ? <button className="thread-dialog-button" onClick={() => {
        void askConfirm({ title: "Download a fresh copy?", message: "Your vault is downloaded from the cloud into a new copy on this device. The copy that can't be opened is kept, but edits in it that never reached the cloud won't appear.",
          confirmLabel: "Download fresh copy" }).then((yes) => { if (yes) vault.startFreshCopy?.(); });
      }}>Download a fresh copy from the cloud</button> : null}
    </section></div>;
  }

  // A folder being opened doesn't hold up the workspace: it shows at once, with the progress in the top right corner.
  if ((vault.vaultFolderPrompt && !vault.connectingFolder) || vaultFolderGateBusy) return <VaultFolderGate vault={vault} onBusyChange={setVaultFolderGateBusy} />;

  /** Ask is open, for this document or the whole vault; on a computer it docks beside the page instead of covering it. */
  const askDocked = !isMobileViewport && Boolean((noteChatFor && state.conversations[noteChatFor]) || vaultAnswer);
  const askContainer = askDocked ? askPaneHost : undefined;

  return (
    <VaultMediaContext.Provider value={vault.media}>
    <DocumentTitleSuggestionContext.Provider value={suggestDocumentTitle}>
    <SpaceMenuContext.Provider value={features.spaces ? spaceMenuActions : null}>
    <ConversationGroupPickerContext.Provider value={{
      getSuggestion: (conversationId) => {
        const match = jev.groupSuggestions[conversationId];
        if (match && state.groups[match.groupId]) return { name: state.groups[match.groupId].name, groupId: match.groupId };
        const category = jev.categories[conversationId];
        return category ? { name: getThreadCategoryLabel(category) } : null;
      },
      isSuggesting: jev.status === "checking" || jev.status === "loading",
      status: jev.status,
      onCreateAndAssign: handleCreateAndAssignGroup,
    }}>
    {/* Until the vault is read the workspace can't be edited, so nothing typed is replaced when the documents arrive. */}
    <div className={`app-shell${quietPage ? " is-quiet-page" : ""}${maximizedDocument ? " is-document-maximized" : ""}${vault.ready ? "" : " is-vault-opening"}`}
      aria-busy={!vault.ready || undefined} inert={!vault.ready || undefined}>
      <div className="app-chrome">
        {/* On a computer, loading and syncing is only a small ring in the top right corner; pointing at it names the documents. */}
        {!isMobileViewport ? <VaultFetchIndicator status={vault.fetchStatus ?? null} corner onDismiss={vault.dismissSyncActivity} /> : null}
        <div className="workspace-notifications">
          {/* On a phone with the sidebar open its own line at the top of the list says what is syncing. */}
          {isMobileViewport && !leftSidebarOpen ? <VaultFetchIndicator status={vault.fetchStatus ?? null} compact onDismiss={vault.dismissSyncActivity} /> : null}
          <NotificationToast message={documentLinkNotice?.message ?? null} kind="success"
            onDismiss={() => setDocumentLinkNotice(null)}
            action={documentLinkNotice?.conversationId ? { label: "Open link", onClick: () => handleNavigateDocumentConnector({
              conversationId: documentLinkNotice.conversationId!, blockId: documentLinkNotice.blockId,
            }) } : undefined} />
          <NotificationToast
            message={billingNotice?.message ?? null}
            kind={billingNotice?.kind}
            onDismiss={onDismissBillingNotice}
          />
          <NotificationToast
            message={vault.folderAccessMessage}
            action={{ label: "Allow access", onClick: () => vault.allowDirectoryAccess().then(() => undefined, () => {
              setProfileInitialTab("storage"); setProfileModalOpen(true);
            }) }}
          />
          <NotificationToast
            message={vault.folderUnavailable ? `Margin Chat can’t find or open the folder “${vault.localDirectoryStatus.directoryName}”. Your edits are saved in the app and nothing in the folder is changed until it’s back.` : null}
            action={{ label: "Vault settings", onClick: () => { setProfileInitialTab("storage"); setProfileModalOpen(true); } }}
          />
          <NotificationToast message={vault.recoveryNotice} onDismiss={vault.dismissRecoveryNotice} duration={120000} />
          <UnansweredAsks asks={unansweredAsks} documentTitle={(ask) => state.conversations[ask.documentId]?.title ?? null}
            onAskAgain={askAgain} onOpen={(ask) => handleSelectConversation(ask.documentId)} onDismiss={forgetUnansweredAsk} />
          {/* Opening a folder failed after the folder screen closed; when it can't show again, the reason shows here. */}
          <NotificationToast message={vault.folderConnectError && !vault.vaultFolderPrompt ? vault.folderConnectError : null} kind="error"
            duration={20000} onDismiss={vault.clearFolderConnectError} />
          <NotificationToast message={revealNotice} kind="error" onDismiss={() => setRevealNotice(null)} />
          <NotificationToast message={vaultAddedNotice} kind="success" duration={3500} onDismiss={() => setVaultAddedNotice(null)} />
          <NotificationToast message={overlapNotice} kind="error" duration={6000} onDismiss={() => setOverlapNotice(null)} />
          <NotificationToast message={deletedNotice ? `Deleted “${deletedNotice.title}”.` : null} duration={10000}
            onDismiss={() => setDeletedNotice(null)} action={deletedNotice ? { label: "Undo", onClick: handleUndoDelete } : undefined} />
          <NotificationToast
            message={chatImportReminder ? "Have chats in ChatGPT? Bring them into Margin Chat to keep working on them here." : null}
            duration={30000}
            onDismiss={() => { finishChatImportReminder(storageUserId); setChatImportReminder(false); }}
            action={{ label: "Bring your chat history", onClick: () => {
              finishChatImportReminder(storageUserId); setChatImportReminder(false); setHistoryImportOpen(true);
            } }}
          />
          <NotificationToast
            message={newDeviceNotice ? NEW_DEVICE_NOTICE : null}
            duration={60000}
            onDismiss={() => setNewDeviceNotice(false)}
            action={{ label: "Vault settings", onClick: () => { setNewDeviceNotice(false); setProfileInitialTab("storage"); setProfileModalOpen(true); } }}
          />
          <FolderDeletionPrompt held={vault.heldFolderDeletion} onResolve={vault.resolveHeldFolderDeletion} />
          <OnlyCopyPrompt reminder={vault.onlyCopyReminder} folderSupported={vault.localDirectoryStatus.supported}
            onDownload={vault.download} onChooseFolder={vault.chooseDirectory} onLater={vault.snoozeOnlyCopyReminder} />
          <VaultFileDrop vault={vault} />
          <NotificationToast message={uploadNotice?.message ?? null} kind={uploadNotice?.kind}
            duration={uploadNotice?.kind === "info" ? 120000 : 10000} onDismiss={() => setUploadNotice(null)} />
          <NotificationToast
            message={vault.message}
            action={{ label: "Vault settings", onClick: () => { setProfileInitialTab("storage"); setProfileModalOpen(true); } }}
          />
          {/* Stays up: a large file that didn't reach the cloud is easy to miss in an 8-second notice. */}
          <NotificationToast
            message={vault.message ? null : vault.uploadFailure ?? null}
            kind="error"
            duration={30 * 60_000}
            action={{ label: "Vault settings", onClick: () => { setProfileInitialTab("storage"); setProfileModalOpen(true); } }}
          />
        </div>
        {!inExtension && !activeIsLinkGuest ? <RediscoverCard ready={vault.ready} state={state} activeId={activeConversation.id}
          onOpen={(conversationId, blockId) => handleNavigateDocumentConnector({ conversationId, blockId })}
          onConnectPair={(pair) => connectionAsk.current.pair(pair)}
          onFinishTab={(conversationId, url) => setState((current) => {
            const conversation = current.conversations[conversationId];
            const finished = conversation && finishSavedTab(conversation, url);
            return !finished || finished === conversation ? current : { ...current, conversations: { ...current.conversations, [conversationId]: finished } };
          })} /> : null}
        {!inExtension && !activeIsLinkGuest && vault.ready ? <RelatedBeside state={state} active={activeConversation}
          onOpenBeside={(conversationId) => openLinkedDocumentBeside(activeConversation.id, conversationId)}
          onConnect={(conversationId, blockId, otherId) => connectionAsk.current.ask(conversationId, blockId, otherId)} /> : null}
        <div className="workspace-shell">


          {mobilePanelsOpen ? (
            <button
              aria-label="Close mobile navigation panels"
              className="workspace-mobile-backdrop"
              onClick={() => {
                setLeftSidebarOpen(false);
                setState((current) =>
                  current.railOpen
                    ? {
                        ...current,
                        railOpen: false,
                      }
                    : current,
                );
              }}
              type="button"
            />
          ) : null}

          {isMobileViewport && mainViewMode === "chat" ? <MobileEdgeSwipe
            canSync={cloudSyncEnabled && vault.ready}
            disabled={searchModalOpen}
            sidebarOpen={leftSidebarOpen}
            onCloseSidebar={() => setLeftSidebarOpen(false)}
            onOpenSidebar={() => {
              setState((current) => current.railOpen ? { ...current, railOpen: false } : current);
              setLeftSidebarOpen(true);
            }}
            /* The vault shows its own notice if the sync fails. */
            onSync={() => void vault.syncNow().catch(() => undefined)}
          /> : null}

          <main className="workspace">
            <ResizableSidebar collapsed={!leftSidebarOpen} mobile={isMobileViewport} onResizingChange={setIsResizingSidebar}>
            {!isMobileViewport && renderWorkspaceBrand()}
            <ThreadSidebar
              header={isMobileViewport ? renderWorkspaceBrand() : undefined}
              vaultSwitcher={<VaultSwitcher vault={vault} cloudSync={cloudSyncEnabled && user.billing.accessKind !== "local"}
                onOpenSettings={() => { setProfileInitialTab("storage"); setProfileModalOpen(true); }} />}
              documentOrder={documentOrder}
              groupsEnabled={features.groups} outlineEnabled={features.outline} onMoreFeatures={openFeatureSettings}
              documentSort={documentSort}
              onDocumentSortChange={(sort) => { setDocumentSort(sort); saveSidebarDocumentSort(sort); }}
              documentFilters={documentFilters}
              onDocumentFiltersChange={(filters) => { setDocumentFilters(filters); saveSidebarDocumentFilters(filters); }}
              mapExplorerRef={setGraphExplorerContainer}
              mapExplorerActive={mapSidebarSection === "explore"}
              onSelectSidebarSection={setMapSidebarSection}
              activeOutlineItemId={activeOutlineItemId}
              activeThreadId={activeConversation.id}
              collapsed={!leftSidebarOpen}
              currentChatOutline={currentChatOutline}
              currentChatTitle={activeConversation.title}
              groups={state.groups}
              mainViewMode={showMapModal ? "graph" : mainViewMode}
              onAssignGroup={handleAssignConversationGroup}
              onCreateGroup={handleCreateConversationGroup}
              onDeleteThread={handleDeleteThread}
              onNewChat={() => handleCreateMainConversation()} onNewBoard={features.boards ? () => handleCreateMainConversation("board") : undefined}
              onNewNote={handleCreateStandaloneNote}
              onOpenInbox={guest ? undefined : () => setCaptureInboxOpen(true)}
              onImportChatHistory={() => setHistoryImportOpen(true)}
              agentInboxCount={agentInboxItems.length}
              onOpenAgentInbox={() => { setAgentInboxOpen(true); if (isMobileViewport) setLeftSidebarOpen(false); }}
              onTakeTour={inExtension ? undefined : startTour}
              onOpenHelp={() => { setHelpOpen(true); if (isMobileViewport) setLeftSidebarOpen(false); }}
              onOpenProfile={() => {
                setProfileSaveError(null);
                setProfileInitialTab(null);
                setProfileModalOpen(true);
              }}
              onOpenSearch={() => handleOpenSearch()}
              flashcardsDue={flashcards.totalCards ? flashcards.dueCount : null}
              onOpenFlashcards={!features.flashcards ? undefined : () => { setFlashcardReview({ title: "All cards" }); if (isMobileViewport) setLeftSidebarOpen(false); }}
              onOpenLanguages={!features.language ? undefined : () => { setLanguageLibraryOpen(true); if (isMobileViewport) setLeftSidebarOpen(false); }}
              onPinThread={handlePinThread}
              onRenameThread={handleRenameThread}
              revealInFolder={sidebarRevealInFolder}
              onSelectOutlineItem={handleSelectOutlineItem}
              onOutlineNavigated={() => { if (isMobileViewport) setLeftSidebarOpen(false); }}
              onSelectThread={handleRevealConversation}
              onOpenThreadBeside={handleOpenSidebarDocumentBeside}
              onToggleGroup={handleToggleConversationGroup}
              onToggleTheme={() =>
                onSetTheme((current) => getNextTheme(current))
              }
              onUnpinThread={handleUnpinThread}
              pinnedThreads={pinnedThreadSummaries}
              streamingThreadIds={streamingThreadIds}
              theme={theme}
              threads={documentSummaries}
              fetchIndicator={isMobileViewport ? <VaultFetchIndicator status={vault.fetchStatus ?? null} onDismiss={vault.dismissSyncActivity} /> : null}
              pullSyncHint={isMobileViewport && cloudSyncEnabled && vault.ready && !vault.fetchStatus && showPullSyncHint}
              arrivingThreadIds={vault.arrivingIds}
              cloudIndex={<CloudVaultIndex documents={vault.cloudDocuments ?? []} openingPath={vault.openingPath ?? null}
                arrivingPaths={vault.streamingPaths ?? EMPTY_SET}
                onOpen={(path) => {
                  void vault.openCloudDocument(path).then(() => {
                    setMainViewMode("chat");
                    if (isMobileViewport) setLeftSidebarOpen(false);
                  }).catch(() => undefined);
                }} />}
            />
            </ResizableSidebar>

            <div className="workspace-main-pane">
              {isTileView && (!leftSidebarOpen || isMobileViewport) && (
                <header className="workspace-session-bar workspace-content-toolbar">
                  {renderWorkspaceBrand({ named: false })}
                </header>
              )}
              <div className="workspace-content">

            <section
              ref={canvasSectionRef}
              className={
                isTileView
                  ? "canvas-section is-thread-tile-view"
                  : isGraphView
                    ? "canvas-section is-graph-view"
                    : showMapModal ? "canvas-section has-map-modal" : "canvas-section"
              }
            >
              {isTileView ? (
                <div className="canvas-head">
                  <div className="canvas-view-intro">
                    <p className="eyebrow">Tiles</p>
                    {showRoadmapTiles && tileTab === "roadmaps" ? <>
                      <h2>Your roadmaps</h2>
                      <p className="canvas-hint">Every roadmap as a card. Open one to learn it in order, or start a new one.</p>
                    </> : features.groups && tileTab === "groups" ? <>
                      <h2>Your groups</h2>
                      <p className="canvas-hint">A group is a label, like a tag: it sorts documents by topic, and each document sits in one group. Nothing opens or closes when you use one.</p>
                    </> : features.spaces && tileTab === "spaces" ? <>
                      <h2>Your spaces</h2>
                      <p className="canvas-hint">A space is a workspace you&apos;re actively working in: it keeps one project&apos;s documents open as tabs, so you can switch to it and pick up where you left off.</p>
                    </> : <>
                      <h2>Your documents</h2>
                      <p className="canvas-hint">
                        Every main document as a card. Search, or open one to keep working.
                      </p>
                    </>}
                    {newVault ? <ViewIntro id="tiles" className="is-tiles" title="What Tiles shows">
                      Each main document gets a card here, with its side documents and notes counted on it.
                    </ViewIntro> : null}
                  </div>
                  {renderRelatedItems()}
                </div>
              ) : null}

              <WorkspaceView mode="tiles" active={isTileView}>
                <MainChatTileView
                  activeThreadId={activeRootConversation.id}
                  groups={state.groups}
                  onAssignGroup={handleAssignConversationGroup}
                  onCreateGroup={handleCreateConversationGroup}
                  onOpenThread={handleSelectConversation}
                  onToggleGroup={handleToggleConversationGroup}
                  threads={threadSummaries}
                  tab={tileTab} onTab={setTileTab}
                  roadmaps={!showRoadmapTiles ? undefined : {
                    tiles: roadmapTiles.map((tile) => pendingConversationIds[tile.id] || plainRoadmapDrafts[tile.id] ? { ...tile, drafting: true } : tile),
                    onOpen: (id) => {
                      if (!features.roadmaps) setFeature("roadmaps", true);
                      handleOpenRoadmapFromTiles(id);
                    },
                    onDraft: (goal) => {
                      const made = mapPathActions.onDraftPath(goal);
                      if ("error" in made) return made.error;
                      if (!features.roadmaps) setFeature("roadmaps", true);
                      setPendingWikiLinkOpen({ sourceId: activeConversation.id, id: made.id, roadmap: true });
                      return null;
                    } }}
                  groupsEnabled={features.groups}
                  spaces={!features.spaces ? undefined : { count: orderedSpaces.length, content: <SpaceTiles spaces={orderedSpaces}
                    activeId={sessions?.activeId ?? null} conversations={state.conversations}
                    onOpen={(sessionId) => {
                      if ((currentStateRef.current.sessions?.activeId ?? null) === sessionId) setMainViewMode("chat");
                      else handleSwitchSession(sessionId);
                    }}
                    onRename={(sessionId, name) => setState((current) => renameSession(current, sessionId, name))}
                    onDuplicate={(sessionId) => setState((current) => duplicateSession(current, sessionId))}
                    onDelete={handleDeleteSession} onNew={(name) => handleCreateSession(name)}
                    onOpenDocument={(sessionId, documentId) => {
                      if ((currentStateRef.current.sessions?.activeId ?? null) !== sessionId) handleSwitchSession(sessionId);
                      handleSelectConversation(documentId, { nextViewMode: "chat" });
                    }}
                    onRemoveDocument={handleToggleSpaceDocument} /> }}
                />
              </WorkspaceView>
              {/* The sheet's edge: always there on a computer, so the page itself can be dragged aside to show the map. */}
              {mainViewMode === "chat" && sheetArea && !showSpaceStart && shownSheet.mode !== "map" && (sheetEdge === "left" ? !isMobileViewport || sheetDocked : sheetDocked)
                ? <div className={`document-sheet-handle is-${sheetEdge}${sheetDragging ? " is-dragging" : ""}${sheetDocked ? "" : " is-page"}${isDocumentSheetMinimized(shownSheet, sheetEdge, sheetArea.height) ? " is-minimized" : ""}`} role="separator"
                  aria-orientation={sheetEdge === "top" ? "horizontal" : "vertical"} aria-label="Drag to show more or less of the map"
                  title={sheetDocked ? (sheetEdge === "left" ? "Drag to resize the map and document (double-click to split evenly)" : "Drag to show more or less of the map") : "Drag to show the map"}
                  style={sheetEdge === "top"
                    ? { top: sheetArea.top + (sheetDocked ? shownSheet.size : 0), left: sheetArea.left, width: sheetArea.width }
                    : { left: sheetArea.left + (sheetDocked ? shownSheet.size : 0), top: sheetArea.top, height: sheetArea.height }}
                  onPointerDown={handleDragSheet}
                  onDoubleClick={sheetDocked && sheetEdge === "left" ? () => restSheet(getDefaultDocumentSheet(sheetEdge, sheetArea.width, sheetArea.height)) : undefined}>
                  {/* On a phone the bar carries minimize (left) and maximize (right), as the margin note sheet does. */}
                  {sheetEdge === "top" ? (() => {
                    const minimized = isDocumentSheetMinimized(shownSheet, "top", sheetArea.height);
                    return <>
                      <button type="button" className="document-sheet-size is-min-button" onPointerDown={(event) => event.stopPropagation()}
                        aria-label={minimized ? "Restore the document" : "Minimize the document"} title={minimized ? "Restore" : "Minimize"} onClick={handleMinimizeSheet}>
                        <svg viewBox="0 0 16 16" aria-hidden="true">{minimized ? <path d="M4 10l4-4 4 4" /> : <path d="M4 8h8" />}</svg>
                      </button>
                      {/* A roadmap shown on the map puts its step's controls here, beside the page they belong to. */}
                      <span className="document-sheet-step-slot" ref={setSheetStepSlot} />
                      <button type="button" className="document-sheet-size is-max-button" onPointerDown={(event) => event.stopPropagation()}
                        aria-label="Maximize the document" title="Maximize" onClick={handleMaximizeSheet}>
                        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6V3h3M13 6V3h-3M3 10v3h3M13 10v3h-3" /></svg>
                      </button>
                    </>;
                  })() : null}
                </div> : null}
              {/* Closing the document beside the map leaves the map alone; the map's bar then has a button to bring it back.
                  It sits at the pane's own top left corner, by the divider, clear of the document's header buttons (which have their own ×). */}
              {mainViewMode === "chat" && sheetArea && sheetDocked && sheetEdge === "left" && !isMobileViewport
                ? <button type="button" className="document-sheet-close" aria-label="Close document, show only the map" title="Close document, show only the map"
                  style={{ top: sheetArea.top + 18, left: sheetArea.left + shownSheet.size + 10 }}
                  onClick={() => restSheet({ mode: "map", size: 0 })}>
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></svg>
                </button> : null}
              <WorkspaceView mode="graph" active={isGraphView || showMapModal}
                modal={showMapModal ? { label: "Map around this document", style: mapModalBounds ?? undefined, docked: true, narrow: sheetNarrowMap } : undefined}>
                {isGraphView && newVault ? <ViewIntro id="map" className="is-map" title="What Map View shows">
                  Every document is a dot. Notes and links you add become lines, so you can see how your ideas connect. Click a dot to open it.
                </ViewIntro> : null}
                <Suspense fallback={<div className="workspace-view-loading" role="status">Opening Map View…</div>}>
                  <MapShowDocumentContext.Provider value={showMapModal && shownSheet.mode === "map" && sheetEdge === "left" ? handleExpandSheet : null}>
                  <KnowledgeGraphWorkspace
                    onMoreFeatures={openFeatureSettings}
                    isVisible={isGraphView || showMapModal}
                    resizing={sheetDragging}
                    onToggleSidebar={handleToggleLeftSidebar}
                    sidebarOpen={leftSidebarOpen}
                    onAddChildNote={handleAddMapChildNote}
                    onPlanNextSteps={features.nextSteps ? (conversationId) => { const note = state.conversations[conversationId]; if (note) createNextSteps(note.id, note.title || "My goal"); } : undefined}
                    onExpandTopicWithAI={(id) => { void topicExpansion.expand(id); }}
                    onCancelTopicExpansion={topicExpansion.cancel}
                    expandingTopicId={topicExpansion.pendingId}
                    topicExpansionProgress={topicExpansion.progress}
                    topicExpansionError={topicExpansion.error}
                    onDismissTopicExpansionError={topicExpansion.dismissError}
                    explorerContainer={graphExplorerContainer}
                    onOpenExplorer={() => { setMapSidebarSection("explore"); setLeftSidebarOpen(true); }}
                    onFocusCanvas={() => { if (isMobileViewport) setLeftSidebarOpen(false); }}
                    urlMapAIOptions={{ serviceId: state.defaultServiceId, modelId: state.defaultModelId, ai: activeConversation.ai }}
                    publicMapAccount={{ userId: user.id, canAsk: user.role === "admin" || user.billing.hasAccess || user.apiKeys.hasAny, isAdmin: user.role === "admin",
                      aiOptions: { serviceId: state.defaultServiceId, modelId: state.defaultModelId, ai: activeConversation.ai },
                      onBillingRefresh: () => { void onRefreshBilling(); }, onAuthExpired }}
                    onSavePublicTopic={handleSavePublicTopic}
                    onMakeRoomForExplore={showMapModal ? lowerSheetForExplore : undefined}
                    publicTopicRequest={publicTopicRequest}
                    topicRequest={mapTopicRequest}
                    notesRequest={mapNotesRequest}
                    onOpenSearch={() => handleOpenSearch()}
                    onAddTopicConnections={handleAddTopicConnections}
                    onSavePrivateAnswer={handleSavePrivateAnswer}
                    onKeepExplored={handleKeepExplored}
                    onCreateExploreDocument={handleCreateExploreDocument}
                    onOpenAskAI={(query) => { setSearchQuery(query); handleOpenSearch(); }}
                    onCreateMapNote={handleCreateMapNote}
                    onSetMapConnection={handleSetMapConnection}
                    onSetRelation={handleSetMapRelation}
                    paths={features.roadmaps ? mapPathActions : undefined}
                    phoneStepSlot={isMobileViewport && sheetEdge === "top" && sheetDocked ? sheetStepSlot : null}
                    pathRequest={pathRequest}
                    viewToggle={showMapModal && !isMobileViewport ? renderViewToggle() : undefined}
                    onRemoveMapNote={handleRemoveMapNote}
                    onUndoMapEdit={handleUndoMapEdit}
                    mapEditMessage={mapEditMessage}
                    onDismissMapEdit={() => { setMapEditMessage(""); mapUndoRef.current = null; }}
                    canUndoMapEdit={Boolean(mapUndoRef.current)}
                    key={`graph-${user.id}`}
                    workspaceKey={storageUserId}
                    threads={threadSummaries}
                    activeConversationId={activeConversation.id}
                    conversations={mapConversations}
                    focusRequest={graphFocusRequest}
                    spotlight={mapSpotlight}
                    onClearSpotlight={() => setMapSpotlight(null)}
                    onFocusRequestHandled={(requestId) => setGraphFocusRequest((current) => current?.requestId === requestId ? null : current)}
                    graphLayouts={state.graphLayouts}
                    groups={state.groups}
                    relatedItems={jev.related}
                    relatedStatus={jev.status}
                    jev={{ userId: user.id, enabled: jevEnabled, ready: vault.ready }}
                    onActivateConversation={handleSelectConversation}
                    onAssignGroup={handleAssignConversationGroup}
                    onCreateChildConversation={handleAddGraphChildChat}
                    onSelectBesideDocument={showMapModal ? (conversationId) => {
                      handleSelectConversation(conversationId, { nextViewMode: "chat" });
                      // Put away, a dot opens its document beside the map again.
                      if (shownSheet.mode === "map") handleExpandSheet();
                    } : undefined}
                    onOpenConversation={(conversationId) => {
                      handleSelectConversation(conversationId, {
                        nextViewMode: "chat",
                      });
                      // On a phone with the sheet pulled down to its peek, opening a note (a lesson in Learn) is to read it.
                      if (showMapModal) raisePeekedSheet();
                      // Closed with its ×, the document comes back beside the map when a note or roadmap step is opened.
                      if (showMapModal && shownSheet.mode === "map") handleExpandSheet();
                    }}
                    onZoomIntoConversation={(conversationId) => {
                      if (!showMapModal) setMapReturnId(conversationId);
                      handleSelectConversation(conversationId, { nextViewMode: "chat" });
                    }}
                    onToggleGroup={handleToggleConversationGroup}
                    onUpdateGraphNodeLayouts={handleUpdateGraphNodeLayouts}
                    dockControlsInHeader
                    renderDockedConversation={(mapId, source, dock) => {
                      // A step or stage kept in a roadmap's page reads as that page.
                      const conversationId = resolveMapTarget(mapId, state.conversations).id;
                      const conversation = state.conversations[conversationId];
  
                      return conversation
                        ? <>
                            <GraphSourceFocus
                              source={source}
                              getPanelElement={() => graphPanelRefs.current[conversationId] ?? null}
                            />
                            {renderDocumentWithMarginNotes(conversation, "graph", dock)}
                          </>
                        : null;
                    }}
                    renderExpandedConversation={(mapId) => {
                      const conversation = state.conversations[resolveMapTarget(mapId, state.conversations).id];
  
                      return conversation
                        ? renderDocumentWithMarginNotes(conversation, "graph")
                        : null;
                    }}
                  />
                  </MapShowDocumentContext.Provider>
                </Suspense>
              </WorkspaceView>
              <WorkspaceView mode="chat" active={!isTileView && !isGraphView}>
                <div className="chat-tree-workspace document-workspace" data-from-map={mapReturnId ? "true" : undefined}>
                  <header ref={workspaceHeaderRef} className={`document-workspace-header${headerOpen && !quietHeader ? " is-open" : ""}${quietHeader ? " is-quiet" : ""}${floatingHeader ? " is-floating" : ""}`}
                    aria-label="Document navigation" onKeyDown={(event) => {
                      if (event.key === "Escape" && isMobileViewport && mobileHeaderOpen) { event.stopPropagation(); setMobileHeaderOpen(false); }
                    }}>
                  <div className={`document-workspace-toolbar${activeSpace ? " is-in-space" : ""}`}
                    style={activeSpace ? { "--space-color": activeSpace.color } as CSSProperties : undefined}>
                    {(!leftSidebarOpen || isMobileViewport) && <button
                      aria-label={leftSidebarOpen ? "Close chat sidebar" : "Open chat sidebar"}
                      aria-pressed={leftSidebarOpen}
                      aria-keyshortcuts={SIDEBAR_ARIA_SHORTCUT}
                      title={`Toggle chat sidebar (${sidebarShortcutLabel()})`}
                      className="workspace-menu-button"
                      onClick={handleToggleLeftSidebar}
                      type="button"
                    ><SidebarPanelIcon /></button>}
                    {/* With the map open beside, its own bar holds these beside its sidebar button. */}
                    {!leftSidebarOpen && !isMobileViewport && shownSheet.mode === "page" ? renderViewToggle() : null}
                    {!leftSidebarOpen && !isMobileViewport && shownSheet.mode === "page" ? <button type="button" className="workspace-menu-button document-search-button" aria-keyshortcuts="Meta+K Control+K"
                      aria-label="Search or ask AI" title="Search your vault, or ask AI (⌘K / Ctrl+K)" onClick={() => handleOpenSearch()}>
                      <svg aria-hidden="true" className="workspace-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>
                    </button> : null}
                    {isMobileViewport ? <button type="button" className="document-header-title" aria-expanded={mobileHeaderOpen}
                      aria-controls="document-header-details" title={mobileHeaderOpen ? "Hide tabs and path" : "Show tabs, path and views"}
                      onClick={() => setMobileHeaderOpen((open) => !open)}>
                      <span className={`document-navigator-kind is-${getDocumentKind(headerConversation)}`} aria-hidden="true" />
                      <span className="document-header-title-stack">
                        {activeSpace ? <span className="document-header-space">
                          {activeSpace.name}{showSpaceStart ? "" : visitorRootIds.includes(activeRootId) ? " · visiting" : ""}
                        </span> : null}
                        <span className="document-header-title-label">{showSpaceStart ? "Choose documents" : headerConversation.title || "Untitled document"}</span>
                        {showSpaceStart ? null : <PageDots count={phonePage.count} index={phonePage.index} />}
                      </span>
                      <svg className="document-header-chevron" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
                    </button> : renderSessionTabs()}
                    <div className="document-workspace-actions">
                      {mapReturnId ? <button type="button" className="document-back-to-map" onClick={() => handleSetMainViewMode("graph")}
                        title="Back to the map (or pinch out)">
                        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5 7 10l5 5" /></svg>
                        Map
                      </button> : null}
                      {/* On computers each document's own header holds it. */}
                      {/* On computers the view toggle beside the sidebar's holds the map; a phone keeps its own button here. */}
                      {showSpaceStart || !isMobileViewport ? null : <DocumentMapButton open={shownSheet.mode !== "page"} onToggle={handleToggleDocumentMap} />}
                      {/* On a phone a page's Play and page controls sit in this row, beside its title. */}
                      {isMobileViewport && isPlayPage(headerConversation) ? <span className="html-page-header-slot" ref={setHtmlHeaderSlot} /> : null}
                      {/* With the map up the row keeps Map, Ask AI and ⋯: the mode button waits in ⋯ (View mode) until the page is back. */}
                      {isMobileViewport && !showSpaceStart && shownSheet.mode === "page" ? renderDocumentModeSwitch(headerConversation) : null}
                      {isMobileViewport && !showSpaceStart ? renderDocumentHeaderActions(headerConversation)
                        : isMobileViewport && maximizedDocument ? renderFullScreenButton() : null}
                      {/* Ask AI is in search (⌘K), with nothing typed or with a question, so it needs no button of its own. */}
                      {isMobileViewport ? renderDocumentMenu(headerConversation) : quietHeader ? null : <>
                        <button type="button" className="document-header-toggle" aria-expanded={desktopHeaderOpen}
                          aria-label={desktopHeaderOpen ? "Hide path and views" : "Show path and views"}
                          title={desktopHeaderOpen ? "Hide path and views" : "Show path and views"} onClick={toggleDesktopHeader}>
                          <svg className="document-header-chevron" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
                        </button>
                        {renderDocumentViewsMenu()}
                      </>}
                    </div>
                  </div>
                  {isMobileViewport ? (mobileHeaderOpen ? <div id="document-header-details" className="document-header-details">
                    {showSpaceStart ? null : <div className="document-header-details-title">
                      <strong>{headerConversation.title || "Untitled document"}</strong>
                      <button type="button" className="document-header-rename" aria-label={`Rename ${headerConversation.title || "Untitled document"}`} title="Rename document"
                        onClick={() => { setMobileHeaderOpen(false); setRenameDocumentId(headerConversation.id); }}><MenuIcon name="rename" size={18} /></button>
                    </div>}
                    {renderSpaceSwitcher(true)}
                    {activeSpace && visitorRootIds.includes(activeRootId) ? <button type="button" className="space-action"
                      onClick={() => handleKeepInSpace(activeRootId)}>Keep {activeRootConversation.title || "Untitled document"} in {activeSpace.name}</button> : null}
                    <div className="document-header-section-label">Open documents{renderDocumentViewsMenu()}</div>
                    {renderSessionTabs(true)}
                    <div className="document-header-section-label">Path</div>
                    {renderDocumentBreadcrumbs(true)}
                    {documentNeighbors ? <DocumentCompass neighbors={documentNeighbors} onOpen={handleOpenNeighbor} besidePath /> : null}
                  </div> : null) : desktopHeaderOpen && !showSpaceStart && !quietHeader ? renderDocumentBreadcrumbs() : null}
                  </header>
                  {isMobileViewport && mobileHeaderOpen ? <div className="document-header-backdrop" aria-hidden="true" onClick={() => setMobileHeaderOpen(false)} /> : null}
                  {newVault && ownDocumentCount === 0 && vault.ready && !inExtension && !showMapModal ? <StarterCards
                    onBringNotes={() => { setProfileSaveError(null); setProfileInitialTab("storage"); setProfileModalOpen(true); }}
                    onAddFiles={(files) => { void vault.uploadFiles(files); }}
                    onBringChats={() => setHistoryImportOpen(true)}
                    onNewDocument={() => handleCreateMainConversation()} /> : null}
                  <div className={`document-workspace-with-search${showMapModal ? ` is-sheet-${shownSheet.mode} is-sheet-edge-${sheetEdge}` : ""}${sheetDragging ? " is-sheet-dragging" : ""}`} ref={documentAreaRef}
                    style={sheetDocked ? (sheetEdge === "top" ? { paddingTop: shownSheet.size + 36 } : { paddingLeft: shownSheet.size })
                      : undefined}>
                  
                  {searchPanel ? <SearchResultsPanel initialQuery={searchPanel.query} initialScope={searchPanel.scope} provider={vaultSearchProvider}
                    currentConversationId={activeConversation.id} openingPath={vault.openingPath ?? null}
                    onOpenDocument={handleOpenVaultSearchDocument} onOpenPassage={handleOpenVaultSearchPassage}
                    onClose={() => setSearchPanel(null)} /> : null}
                  <DocumentWorkspaceLayout width={documentDock?.width ?? 0.4} position={documentDock?.position}
                    onWidthChange={(width) => setState((current) => ({ ...current, documentDock: { ...current.documentDock, tree: current.documentDock?.tree ?? null, width } }))}
                    dock={documentDock?.tree && visiblePinnedDocumentIds.length && !maximizedIsPinned ? <DocumentDock
                      tree={documentDock.tree} conversations={state.conversations} activeDocumentId={activeConversation.id}
                      visibleDocumentIds={visiblePinnedDocumentIds}
                      onMinimize={handleMinimizeDocument} onClose={handleCloseDocument}
                      onSelect={handleFocusVisibleDocument} onUnpin={handleToggleDocumentPin} onToggleScope={handleToggleDocumentPinScope}
                      dockPosition={documentDock.position}
                      onMoveDock={(position) => setState((current) => ({ ...current, documentDock: { ...current.documentDock, tree: current.documentDock?.tree ?? null, width: current.documentDock?.width ?? 0.4, position } }))}
                      onChange={(tree) => setState((current) => ({ ...current, documentDock: { ...current.documentDock, tree, width: current.documentDock?.width ?? 0.4 } }))}
                      renderDocument={renderDocumentWithMarginNotes}
                      renderDocumentMenu={renderDocumentMenu}
                      renderDocumentControls={renderDocumentControls}
                    /> : null}>
                  {showSpaceStart && activeSpace ? <SpaceStartPanel space={activeSpace} conversations={state.conversations}
                    onOpen={handleStartSpace} onNewDocument={() => { joinNextFocusRef.current = true; handleCreateMainConversation(); }} /> : null}
                  <div className={`conversation-canvas is-tree-browser is-document-workspace${isResizingChatPanel ? " is-resizing-panel" : ""}${scrollingDocuments.length === 1 ? " is-single-document" : ""}${boardScreen ? " is-board-screen" : ""}`}
                    aria-label="Documents side by side" ref={canvasRef} style={showSpaceStart ? { ...conversationCanvasStyle, display: "none" } : conversationCanvasStyle}>
                    {scrollingDocuments.map((conversation) => <Fragment key={conversation.id}>
                      {renderExpandedTreeConversation(conversation)}
                      {renderDocumentMarginNotes(conversation)}
                    </Fragment>)}
                    {maximizedDocument && maximizedIsPinned ? <>
                      {renderExpandedTreeConversation(maximizedDocument)}
                      {renderDocumentMarginNotes(maximizedDocument)}
                    </> : null}
                    {!scrollingDocuments.length ? <div className="document-workspace-empty">
                      <p>Open a document from the sidebar or add a side document here.</p>
                      <button type="button" onClick={() => handleAddSideChat(activeConversation.id)}>New side document</button>
                    </div> : null}
                  </div>
                  </DocumentWorkspaceLayout>
                  </div>
                </div>
              </WorkspaceView>
            </section>
            {!isTileView && !isGraphView ? (
              <BranchRail
                activeConversationId={activeConversation.id}
                conversations={state.conversations}
                onClose={handleCloseRail}
                onSelectConversation={(conversationId) => handleSelectConversation(conversationId, { preserveRail: !isMobileViewport })}
                open={state.railOpen}
                registerTabRef={(conversationId, element) => { tabRefs.current[conversationId] = element; }}
                rootId={activeRootConversation.id}
              />
            ) : null}
              </div>
            </div>
            {askDocked ? <ResizableSidebar side="right" className="ask-pane" label="Ask panel" storageKey="margin-chat-ask-width"
              defaultWidth={420} minWidth={320} maxWidth={900}
              collapsed={false} mobile={false} onResizingChange={setIsResizingSidebar}>
              <div ref={setAskPaneHost} className="ask-pane-host" />
            </ResizableSidebar> : null}

          {!isTileView && !isGraphView && !maximizedDocument && connections.length ? (
            <ConnectorOverlay
              connections={connections}
              occlusionRects={connectorOcclusionRects}
              onNavigate={handleNavigateDocumentConnector}
            />
          ) : null}

          {/* Read and Language are for reading: no + over the text there (the sidebar still has New document). */}
          {createSlot && mainViewMode === "chat" && !leftSidebarOpen && !(hasDocumentModes(headerConversation) && ["read", "language"].includes(documentModeFor(headerConversation))) ? <MobileCreateMenu slot={createSlot} prepare={prepareCreateMenu}
            onNewDocument={() => handleCreateMainConversation()} onNewBoard={features.boards ? () => handleCreateMainConversation("board") : undefined} onSideDocument={handleCreateMenuSideDocument} onMarginNote={handleCreateMenuNote}
            onUpload={handleCreateMenuUpload}
            onVoiceTyping={voiceTypingShown ? () => startVoiceTyping(panelRefs.current[activeConversation.id]?.querySelector<HTMLElement>(".document-body") ?? null) : undefined} /> : null}
          {!isTileView && caretMenu && !selectionDraft ? <CaretActions menu={caretMenu} mobile={mobileKeyboard.mobile} onClose={closeCaretMenu}
            onNote={() => handleCreateSelectionNote(caretMenu.paragraph)}
            onSideDocument={() => handleCreateSelectionSideDocument(caretMenu.paragraph)}
            onLink={() => {
              if (!caretMenu.paragraph) return;
              // Link reuses the selection toolbar's picker, on the whole paragraph.
              setSelectionDraft(caretMenu.paragraph); setSelectionIntent("link"); setSelectionLinkError(null);
              if (mobileKeyboard.mobile) setSelectionActionsExpanded(true);
            }}
            onFindRelated={() => handleFindRelatedToSelection(caretMenu.paragraph)} /> : null}
          {!isTileView && selectionDraft ? (
            mobileKeyboard.mobile && !selectionActionsExpanded ? <MobileSelectionActions
              rect={selectionDraft.rect} formRef={toolbarRef} quote={selectionDraft.quote}
              disabled={Boolean(pendingConversationIds[selectionDraft.conversationId])}
              onExplain={handleExplainFromMenu}
              explainInRow={Boolean(selectionDraft.code)}
              onRewrite={selectionIsDiagram || selectionDraft.code ? undefined : () => handleSelectionQuickAction(REWRITE_SELECTION_PROMPT)}
              onAsk={() => openMobileSelectionPrompt()}
              onQuestion={selectionDraft.sourceBlockId && !selectionIsDiagram && !selectionDraft.code ? handleQuestionSelection : undefined}
              onVisualize={selectionDraft.sourceBlockId && !selectionIsDiagram && !selectionDraft.code ? handleVisualizeSelection : undefined}
              onQuiz={selectionConversation && canMakeCards(selectionConversation) && !selectionIsDiagram ? () => handleMakeCardsFromSelection("quiz") : undefined}
              onSideDocument={() => handleCreateSelectionSideDocument()}
              onMarginNote={() => handleCreateSelectionNote()}
              onLink={() => { setSelectionLinkError(null); setSelectionIntent("link"); setSelectionActionsExpanded(true); }}
              onFindRelated={() => handleFindRelatedToSelection()}
              onHighlight={selectionDraft.sourceBlockId && !selectionIsDiagram && !selectionDraft.code ? handleToggleSelectionHighlight : undefined}
              highlighted={selectionHighlighted}
              marginNoteLabel={selectionDraft.sourceKind === "standalone-note" ? "Side note" : "Margin note"}
              onClose={() => { setSelectionDraft(null); window.getSelection()?.removeAllRanges(); }}
            /> : mobileKeyboard.mobile && selectionIntent === "branch" ? <MobileComposerViewport>
              <MobileAIComposer formRef={toolbarRef} testId="branch-composer" className="selection-mobile-composer"
                textareaId="branch-prompt" promptLabel="Branch prompt" quote={selectionIsDiagram ? undefined : selectionDraft.quote} contextLabel={selectionIsDiagram ? "Diagram" : undefined}
                placeholder={selectionIsDiagram ? DIAGRAM_PROMPT_PLACEHOLDER : undefined}
                prompt={selectionDraft.prompt}
                onPromptChange={typeSelectionPrompt}
                onSubmit={() => handleCreateBranch()}
                onClose={() => { setSelectionDraft(null); window.getSelection()?.removeAllRanges(); }}
                disabled={Boolean(pendingConversationIds[selectionDraft.conversationId])}
                initiallyOpenOptions={selectionOptionsInitiallyOpen}
                options={<>
                  {selectionConversation ? <button type="button" aria-label="Choose AI model and provider"
                    aria-haspopup="dialog" aria-expanded={selectionModelOpen} onClick={() => setSelectionModelOpen(true)}>
                    Model: {selectionConversation.serviceId === "backend-services" ? "Auto" : getBackendServiceModel(selectionConversation.serviceId, selectionConversation.modelId)?.label ?? selectionConversation.modelId} ⌄
                  </button> : null}
                  {selectionConversation && selectionDraft.sourceBlockId ? <AgentModeToggle controls={agentModeControls(selectionConversation)} disabled={Boolean(pendingConversationIds[selectionConversation.id])}/> : null}
                  {selectionDraft.sourceBlockId ? <div className="document-ai-options">
                    <div role="group" aria-label="Response destination">
                      <button type="button" aria-pressed={selectionResponseDestination === "inline"} onClick={() => setSelectionResponseDestination("inline")}>In this document</button>
                      <button type="button" aria-pressed={selectionResponseDestination === "side"} onClick={() => setSelectionResponseDestination("side")}>Side document ↗</button>
                    </div>
                    {selectionResponseDestination === "inline" ? <label><input type="checkbox" checked={selectionReplaceText} onChange={(event) => setSelectionReplaceText(event.target.checked)}/>{selectionIsDiagram ? "Change the diagram in place" : "Replace selection"}</label> : null}
                  </div> : null}
                  <button type="button" aria-label="Create a side document from this passage"
                    onClick={() => handleCreateSelectionSideDocument()}>Side document</button>
                  <button type="button" aria-label={selectionDraft.sourceKind === "standalone-note" ? "Create a side note" : "Add a margin note"}
                    onClick={() => handleCreateSelectionNote()}>{selectionDraft.sourceKind === "standalone-note" ? "Side note" : "Margin note"}</button>
                  <button type="button" aria-label="Link selected text to an existing document or block"
                    onClick={() => { setSelectionLinkError(null); setSelectionIntent("link"); }}>Link to existing</button>
                </>}
              />
            </MobileComposerViewport> :
            <SelectionComposerFrame mobile={mobileKeyboard.mobile}>
            <form
              className={`selection-tooltip${mobileKeyboard.mobile ? "" : " is-toolbar"}`}
              data-testid="branch-composer"
              onSubmit={(event) => {
                event.preventDefault();
                if (selectionIntent === "branch") handleCreateBranch();
              }}
              ref={toolbarRef}
              style={mobileKeyboard.mobile ? undefined : toolbarStyle}
            >
              {mobileKeyboard.mobile ? <div className="selection-tooltip-head">
                <p className="eyebrow">Link this passage</p>
                <button aria-label="Cancel link" className="selection-close" onClick={closeSelectionDraft} type="button">
                  <CloseIcon />
                </button>
              </div> : <>
              {selectionBlock && !selectionIsDiagram && !selectionDraft.code ? <SelectionFormatRow
                pressed={(format) => hasSelectionFormat(selectionBlock.content, selectionDraft.startOffset, selectionDraft.endOffset, format as SelectionFormat)}
                onFormat={(format) => handleFormatSelection(format as SelectionFormat)} /> : null}
              <SelectionToolbarRow
                // Note, Side doc, Link and Ask AI stay in view; everything else waits in ⋯ (thread "Simplify Margin Chat with opt-in features").
                actions={[
                  { icon: "note", label: "Note", ariaLabel: selectionDraft.sourceKind === "standalone-note" ? "Create a side note" : "Add a margin note", onSelect: () => handleCreateSelectionNote() },
                  // Margin note and side document side by side: a thought beside the passage, or a new page from it.
                  { icon: "side", label: "Side doc", ariaLabel: "Create a side document from this passage", onSelect: () => handleCreateSelectionSideDocument() },
                  { icon: "link", label: "Link", ariaLabel: "Link selected text to an existing document or block", pressed: selectionIntent === "link",
                    onSelect: () => { setSelectionLinkError(null); setSelectionIntent((intent) => intent === "link" ? "actions" : "link"); } },
                ]}
                more={[
                  ...(selectionDraft.sourceBlockId && !selectionIsDiagram && !selectionDraft.code ? [{ icon: "highlight" as const, label: selectionHighlighted ? "Remove highlight" : "Highlight",
                    onSelect: handleToggleSelectionHighlight }] : []),
                  { icon: "copy", label: "Copy", hint: "⌘C", onSelect: () => { void copySelection(selectionDraft.quote); } },
                  { icon: "find", label: "Find related", onSelect: () => handleFindRelatedToSelection() },
                  ...(selectionDraft.code ? [] : [{ icon: "explain" as const, label: "Explain", ai: true, disabled: selectionPending, onSelect: handleExplainFromMenu }]),
                  ...(selectionIsDiagram || selectionDraft.code ? [] : [{ icon: "rewrite" as const, label: "Rewrite", ai: true, disabled: selectionPending, onSelect: () => handleSelectionQuickAction(REWRITE_SELECTION_PROMPT) }]),
                ]}
                // Selected code: Explain stays in view, next to Ask AI.
                aiActions={selectionDraft.code ? [{ icon: "explain" as const, label: "Explain", ariaLabel: "Explain this code, using the code above it",
                  hint: "Explains the selected code in a note beside it, reading the code above it too", disabled: selectionPending, onSelect: handleExplainFromMenu }]
                  : selectionDraft.sourceBlockId && !selectionIsDiagram && selectionConversation && canMakeCards(selectionConversation)
                  ? [{ icon: "cards" as const, label: "Quiz", ariaLabel: "Quiz: the AI writes quiz questions about this passage for you to pick from",
                  hint: "Multiple-choice questions about this passage, for you to pick from", disabled: selectionPending, onSelect: () => handleMakeCardsFromSelection("quiz") }] : []}
                ask={{ icon: "ai", label: "Ask AI", ariaLabel: selectionIsDiagram ? "Ask AI to change this diagram" : "Ask AI about this passage", pressed: selectionIntent === "branch",
                  onSelect: () => setSelectionIntent((intent) => intent === "branch" ? "actions" : "branch") }}
              /></>}
              {selectionIntent === "branch" && !mobileKeyboard.mobile ? <div className="selection-toolbar-panel">
                <div className="selection-input-row">
                  <input
                    aria-label="Branch prompt"
                    autoFocus
                    id="branch-prompt"
                    inputMode="text"
                    // The prompt takes focus as Ask AI opens, so ⌘C with nothing selected in it still copies the passage.
                    onKeyDown={(event) => {
                      const input = event.currentTarget;
                      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "c" && input.selectionStart === input.selectionEnd) {
                        event.preventDefault(); void copySelection(selectionDraft.quote);
                      }
                    }}
                    onChange={(event) => typeSelectionPrompt(event.target.value)}
                    placeholder={selectionIsDiagram ? DIAGRAM_PROMPT_PLACEHOLDER : BRANCH_PROMPT_PLACEHOLDER}
                    type="text"
                    value={selectionDraft.prompt}
                  />
                  <button
                    aria-label="Create branch with prompt"
                    className="selection-send"
                    disabled={!selectionDraft.prompt.trim() || selectionPending}
                    type="submit"
                  >
                    <SendIcon />
                  </button>
                </div>
                <div aria-label="Quick asks" className="selection-quick-asks" role="group">
                  {selectionIsDiagram ? <>
                    <button type="button" disabled={selectionPending} onClick={() => handleCreateBranch(SIMPLIFY_DIAGRAM_PROMPT)}>Simplify</button>
                    <button type="button" disabled={selectionPending} onClick={() => handleCreateBranch(MATCH_DIAGRAM_PROMPT)}>Match the document</button>
                  </> : <>
                    <button type="button" disabled={selectionPending} onClick={handleExplainSelection}>Explain</button>
                    {selectionDraft.code ? null : <button type="button" disabled={selectionPending} onClick={() => handleCreateBranch(REWRITE_SELECTION_PROMPT)}>Rewrite</button>}
                    {selectionDraft.sourceBlockId && !selectionDraft.code ? <>
                      <button type="button" disabled={selectionPending} title="The AI asks you one question about this passage, in the margin" onClick={handleQuestionSelection}>Question me</button>
                      <button type="button" disabled={selectionPending} title="A diagram of this passage, in stages, under its paragraph" onClick={handleVisualizeSelection}>Visualize</button>
                    </> : null}
                    {selectionConversation && canMakeCards(selectionConversation) ? <>
                      <button type="button" disabled={selectionPending} onClick={() => handleMakeCardsFromSelection("cards")}>Flashcards</button>
                      <button type="button" disabled={selectionPending} onClick={() => handleMakeCardsFromSelection("quiz")}>Quiz questions</button>
                    </> : null}
                  </>}
                </div>
                {selectionDraft.sourceBlockId ? <div className="document-ai-options">
                  <div role="group" aria-label="Response destination"><button type="button" aria-pressed={selectionResponseDestination === "inline"} onClick={()=>setSelectionResponseDestination("inline")}>In this document</button><button type="button" aria-pressed={selectionResponseDestination === "side"} onClick={()=>setSelectionResponseDestination("side")}>Side document ↗</button></div>
                  {selectionResponseDestination === "inline" ? <label><input type="checkbox" checked={selectionReplaceText} onChange={(event)=>setSelectionReplaceText(event.target.checked)}/>{selectionIsDiagram ? "Change the diagram in place" : "Replace selection"}</label> : null}
                </div> : null}
                <div className="selection-actions">
                  {selectionConversation ? <button type="button" className="selection-explain" aria-label="Choose AI model and provider"
                    aria-haspopup="dialog" aria-expanded={selectionModelOpen} onClick={() => setSelectionModelOpen(true)}>
                    {selectionConversation.serviceId === "backend-services" ? "Auto" : getBackendServiceModel(selectionConversation.serviceId, selectionConversation.modelId)?.label ?? selectionConversation.modelId} ⌄
                  </button> : null}
                  {selectionConversation && selectionDraft.sourceBlockId ? <AgentModeToggle controls={agentModeControls(selectionConversation)} disabled={selectionPending}/> : null}
                </div>
              </div> : null}
              {selectionIntent === "link" ? <div className={mobileKeyboard.mobile ? undefined : "selection-toolbar-panel"}>
                <DocumentLinkPicker
                  conversations={state.conversations} sourceConversationId={selectionDraft.conversationId}
                  sourceBlockId={selectionDraft.sourceBlockId} onSelect={handleCreateDocumentLink}
                  onCancel={() => mobileKeyboard.mobile ? closeSelectionDraft() : setSelectionIntent("actions")} error={selectionLinkError ?? undefined}
                />
              </div> : null}
            </form>
            </SelectionComposerFrame>
          ) : null}

          {selectionConversation && selectionIntent === "branch" ? <ServicePickerModal
            isOpen={selectionModelOpen} onClose={() => setSelectionModelOpen(false)}
            currentServiceId={selectionConversation.serviceId} currentModelId={selectionConversation.modelId}
            recentSelections={recentModelSelections}
            onSelectModel={(serviceId, modelId) => handleModelChange(selectionConversation.id, serviceId, modelId)}
            contextControls={<AIControls conversation={selectionConversation} conversations={state.conversations}
              disabled={Boolean(pendingConversationIds[selectionConversation.id])}
              onChange={(settings) => handleAISettingsChange(selectionConversation.id, settings)}
              onApplyPreset={(preset) => handleApplyAIPreset(selectionConversation.id, preset)} usage={aiUsage} />}
          /> : null}

          {versionHistory && state.conversations[versionHistory.id] ? (() => {
            const { path, current, records } = vault.documentVersions(versionHistory.id);
            return <VersionHistoryPanel key={versionHistory.id} title={state.conversations[versionHistory.id].title} path={path} current={current}
              records={records} onLoad={() => vault.loadVersionHistory(versionHistory.id)} onClose={() => setVersionHistory(null)}
              onRestore={(version) => vault.restoreVersion(versionHistory.id, version.file)} />;
          })() : null}
          {noteChatFor && state.conversations[noteChatFor] ? (() => {
            const chat = findNoteChat(state.conversations, noteChatFor);
            if (askDocked && !askPaneHost) return null;
            return <NoteChatPanel key={noteChatFor} open container={askContainer} title={state.conversations[noteChatFor].title} messages={chat?.messages ?? []}
              draftKey={`${storageUserId}:ask-note:${noteChatFor}`}
              pending={Boolean(chat && (pendingConversationIds[chat.id] || chatExecutions.has(chat.id)))}
              onAsk={(question) => void handleAskAboutPage(noteChatFor, question)}
              play={isPlayPage(state.conversations[noteChatFor])}
              onSummarize={isPlayPage(state.conversations[noteChatFor]) || isHiddenFromAI(state.conversations[noteChatFor]) ? undefined
                : () => { handleSummarizeIntoSideDocument(noteChatFor); closeNoteChat(); }}
              onSaveAnswer={(question, answer, messageId) => handleSaveAnswerAsSideDocument(noteChatFor, question, answer, messageId)}
              savedFor={(messageId, question, answer) => savedAskAnswerFor(noteChatFor, messageId, question, answer)}
              onInsertAnswer={state.conversations[noteChatFor].vaultFile ? undefined : (answer, where) => handleInsertAskAnswer(noteChatFor, answer, where)}
              onUndoInsert={(blockId) => handleUndoAskInsert(noteChatFor, blockId)}
              onGraphAnswer={(messageId, question, answer) => handleGraphAskAnswer(noteChatFor, messageId, question, answer)}
              onOpenSaved={handleOpenAskSavedDocument}
              onStop={chat ? () => chatExecutions.abort([chat.id]) : undefined}
              settings={state.conversations[noteChatFor].vaultFile ? undefined : <>
                <AIInstructionLine value={state.conversations[noteChatFor].aiInstruction} inherited={inheritedAIInstruction(state.conversations[noteChatFor])}
                  onChange={(text) => handleSetAIInstruction(noteChatFor, text)} />
                {renderNotebookStanceButton()}
              </>}
              scopeSwitch={renderAskScopeSwitch("note")}
              onClose={closeNoteChat} />;
          })() : null}
          {vaultAnswer && !(noteChatFor && state.conversations[noteChatFor]) && !(askDocked && !askPaneHost) ? <VaultAnswerPanel answer={vaultAnswer} container={askContainer} onClose={closeVaultAnswer}
            onAsk={(question) => handleAnswerFromVault(question, { followUp: vaultAnswer.status !== "idle" })}
            scopeSwitch={renderAskScopeSwitch("vault")} draftKey={`${storageUserId}:ask-vault`}
            onOpenSource={handleOpenVaultAnswerSource} onSave={handleSaveVaultAnswer}
            onOpenSaved={(id) => handleSelectConversation(id, { nextViewMode: "chat" })}
            onStop={() => vaultAnswerAbortRef.current?.abort()} onRetry={() => handleAnswerFromVault(vaultAnswer.question, { followUp: true, retry: true })}
            onShowOnMap={(scores) => showOnMap(`Sources for “${vaultAnswer.question}”`, scores)} /> : null}
          <NotebookCustomise open={customiseOpen} prefs={notebookPrefs} theme={theme} quietPage={quietPage}
            onChange={saveNotebookPrefs} onThemeChange={(next) => onSetTheme(() => next)} onQuietPageChange={saveQuietPage}
            onClose={closeCustomise} />
          <VaultSearchPalette
            conversations={state.conversations}
            currentConversationId={activeConversation?.id}
            currentFamilyTitle={activeConversation ? state.conversations[getConversationRootId(state.conversations, activeConversation.id) ?? activeConversation.id]?.title : undefined}
            isOpen={searchModalOpen}
            variant={searchVariant}
            onCreateDocument={(title) => handleCreateMainConversation("document", title)}
            onClose={handleCloseSearch}
            onExplore={() => { setSearchModalOpen(false); setSearchExploreOpen(true); }}
            onKeepOpen={(query, scope) => { handleCloseSearch(); setMainViewMode("chat"); setSearchPanel({ query, scope }); }}
            onAnswer={vault.searchCloud ? handleAnswerFromVault : undefined}
            onShowOnMap={(query, scores) => showOnMap(`Found for “${query}”`, scores)}
            askTitle={askableConversation ? askableConversation.title || "Untitled document" : undefined}
            onAskAboutDocument={askableConversation ? (question) => {
              const id = askableConversation.id;
              handleCloseSearch();
              rememberAskScope("note");
              setNoteChatFor(id);
              if (question) void handleAskAboutPage(id, question);
            } : undefined}
            onExploreTopic={handleExploreTopic}
            canExploreWithAI={user.role === "admin" || user.billing.hasAccess || user.apiKeys.hasAny}
            related={askableConversation ? {
              conversation: askableConversation, state, relatedCloud: vault.relatedCloud,
              onOpen: (id, mode) => { handleCloseSearch(); if (mode === "beside") openSearchResultBeside(id); else handleSelectConversation(id, { nextViewMode: "chat" }); },
              onLink: (id) => linkRelatedDocument(askableConversation.id, id),
              onKeepArticle: (topic) => { handleCloseSearch(); handleKeepWikipediaArticle(askableConversation.id, topic); },
            } : undefined}
            onOpenDocument={handleOpenVaultSearchDocument}
            onOpenPassage={handleOpenVaultSearchPassage}
            onQueryChange={setSearchQuery}
            openingPath={vault.openingPath ?? null}
            provider={vaultSearchProvider}
            query={searchQuery}
          />
          <SearchModal
            conversations={state.conversations}
            currentConversation={activeConversation}
            groups={state.groups}
            categories={jev.categories}
            jev={{ userId: user.id, enabled: jevEnabled, ready: vault.ready, serviceStatus: jev.status }}
            onOpenSource={handleOpenSearchSource}
            isOpen={searchExploreOpen}
            onClose={handleCloseSearch}
            onQueryChange={setSearchQuery}
            onSelectResult={handleSelectSearchResult}
            query={searchQuery}
            results={searchResults}
          />
          <SearchSourceFocus
            request={searchSourceRequest}
            conversations={state.conversations}
            getPanelElement={(conversationId) => panelRefs.current[conversationId] ?? null}
          />

          {captureInboxOpen ? <CaptureInbox
            initialCaptureId={captureHandoff?.captureId}
            initialIntent={captureHandoff?.intent}
            onClose={closeCaptureInbox}
            onOpenNote={(capture) => {
              setSelectionDraft(null);
              setMainViewMode("chat");
              setState((current) => openCaptureAsNote(current, capture));
              closeCaptureInbox();
              if (isMobileViewport) setLeftSidebarOpen(false);
            }}
            onAskAI={(capture, prompt) => {
              setSelectionDraft(null);
              setMainViewMode("chat");
              setState((current) => {
                const next = openCaptureAsNote(current, capture);
                currentStateRef.current = next;
                return next;
              });
              setCaptureAIRequest({ conversationId: `web-capture-${capture.id}`, prompt });
              closeCaptureInbox();
              if (isMobileViewport) setLeftSidebarOpen(false);
            }}
          /> : null}

          {vault.ready && isMobileViewport && mainViewMode === "chat" ? <PhoneSwipeTips
            active={!showSpaceStart && scrollingDocuments.length > 0 && onboarding.tour !== "active" && onboarding.tour !== "paused" && !mobileHeaderOpen}
            hasSideDocs={phonePage.count > 1} /> : null}
          {vault.ready && onboarding.tour === "active" ? <GuidedTour steps={tourSteps} step={onboarding.step}
            onStep={(step) => updateOnboarding({ step })}
            onPause={() => updateOnboarding({ tour: "paused" })}
            onFinish={() => updateOnboarding({ tour: "done", step: 0 })} /> : null}
          {vault.ready && onboarding.tour === "paused" ? <TourPill step={onboarding.step} total={tourSteps.length}
            askToHide={starterTasksDone.size >= 3 && !onboarding.keepPill}
            onResume={() => { handleSetMainViewMode("chat"); updateOnboarding({ tour: "active" }); }}
            onHide={() => updateOnboarding({ tour: "done", step: 0 })}
            onKeep={() => updateOnboarding({ keepPill: true })} /> : null}
          {aiAccessOpen && <AIAccessDialog message={null} submitting={billingSubmitting} onClose={() => setAIAccessOpen(false)}
            onUseOwnKey={() => { setAIAccessOpen(false); openApiKeySettings(); }}
            onAddMoney={() => { setAIAccessOpen(false); void onAddMoney(500); }}
            onSubscribe={() => { setAIAccessOpen(false); void onStartSubscription("plus"); }} />}
          {lessonDialog ? (() => {
            const from = lessonDialog.fromId ? state.conversations[lessonDialog.fromId] : undefined;
            // A lesson is retold from a page of your own writing, not from another lesson or a document the AI may not read.
            const retell = from && !from.vaultFile && !from.languageLearning && !isHiddenFromAI(from) && getEditableDocumentText(from).trim().length > 40;
            return <LanguageLessonDialog pair={from?.languageLearning ?? defaultLanguagePair()} document={retell ? { title: from.title || "Untitled" } : null}
              onCreate={(request, options) => handleCreateLesson(lessonDialog.fromId, request, options)} onClose={() => setLessonDialog(null)} />;
          })() : null}
          {historyImportOpen && <ChatHistoryImport
            existingIds={Object.keys(state.conversations)} cloudSyncEnabled={cloudSyncEnabled}
            onImport={async (chats) => {
              const result = await vault.importChatHistory(chats);
              finishChatImportReminder(storageUserId);
              return result;
            }} onUndo={vault.undoChatHistory}
            onOpenChat={(id) => handleSelectConversation(id, { nextViewMode: "chat" })}
            onClose={() => setHistoryImportOpen(false)}
          />}
          {helpOpen ? <Suspense fallback={null}><HelpPanel
            onClose={() => setHelpOpen(false)}
            canRun={(action) => action.kind === "tour" ? !inExtension
              : action.kind === "settings" ? !(guest && (action.section === "billing" || action.section === "api-keys" || action.section === "agents"))
              : true}
            onAction={(action) => {
              // On a phone Help fills the screen, so it steps aside for what the button opens.
              if (isMobileViewport || action.kind === "tour") setHelpOpen(false);
              if (action.kind === "settings") { setProfileSaveError(null); setProfileInitialTab(action.section); setProfileModalOpen(true); }
              else if (action.kind === "tour") startTour();
              else if (action.kind === "search") handleOpenSearch();
              else setHistoryImportOpen(true);
            }} /></Suspense> : null}
          {agentInboxOpen ? <Suspense fallback={null}><AgentInbox items={agentInboxItems}
            onOpen={(id) => { setAgentInboxOpen(false); handleSelectConversation(id, { nextViewMode: "chat" }); }}
            onProposal={(item, action) => handleAgentProposal(item.conversationId, item.messageId, item.proposal.id, action)}
            held={{
              messages: heldMessages,
              titleOf: (id) => state.conversations[id]?.title || "Untitled",
              target: activeConversation.vaultFile || isHiddenFromAI(activeConversation) ? null : { id: activeConversation.id, title: activeConversation.title || "Untitled" },
              canWaitForSync: cloudSyncEnabled,
              onHold: (prompt, condition) => updateHeldMessages([...heldMessages, { id: createId("held"), conversationId: activeConversation.id, prompt, condition,
                createdAt: new Date().toISOString() }].slice(-MAX_HELD_MESSAGES)),
              onCancel: (id) => updateHeldMessages(heldMessages.filter((message) => message.id !== id)),
            }}
            onClear={(id) => setDismissedAgentItems((current) => { const next = new Set(current).add(id); saveDismissedAgentItems(next); return next; })}
            onClose={() => setAgentInboxOpen(false)} /></Suspense> : null}
          <SettingsPage
            initialTab={profileInitialTab}
            onOpenWebsiteSettings={onOpenWebsiteSettings}
            billingDashboard={billingDashboard}
            billingDashboardLoading={billingDashboardLoading}
            billingDashboardError={billingDashboardError}
            onRefreshBilling={onRefreshBilling}
            onAddMoney={onAddMoney}
            vault={vault}
            billingErrorMessage={billingErrorMessage}
            billingSubmitting={billingSubmitting}
            cloudBackupMatchesLocal={cloudBackupMatchesLocal}
            cloudBackupSizeBytes={cloudBackupSizeBytes}
            cloudSyncEnabled={cloudSyncEnabled}
            cloudSyncStatus={storageMode}
            errorMessage={profileSaveError}
            isOpen={profileModalOpen}
            isSaving={profileSaving}
            localDirectoryStatus={localDirectoryStatus}
            onBackupToCloud={handleManualCloudBackup}
            onChooseLocalDirectory={handleChooseLocalDirectory}
            onClearLocalDirectory={handleClearLocalDirectory}
            onClose={() => {
              if (profileSaving) {
                return;
              }

              setProfileSaveError(null);
              setProfileModalOpen(false);
            }}
            onManageBilling={onManageBilling}
            onLogout={handleWorkspaceLogout}
            onLogoutAnyway={handleWorkspaceLogoutAnyway}
            onCancelLogout={() => setLogoutProblem(null)}
            logoutProblem={logoutProblem}
            signingOut={signingOut}
            onSaveApiKeys={onUpdateApiKeys}
            onChangePassword={onChangePassword}
            onDeleteAccount={onDeleteAccount}
            onStartSubscription={onStartSubscription}
            onUpgradeToPlus={onUpgradeToPlus}
            onSave={handleSaveProfile}
            user={user}
            theme={theme}
            onSetTheme={onSetTheme}
            jevEnabled={jevEnabled}
            jevStatus={jev.status}
            onSetJevEnabled={setJevEnabled}
            vaultIndex={vault.storageMode === "server" ? vaultIndex : undefined}
            guest={guest}
            onOpenPublicTopic={handleOpenPublicTopic}
          />
          </main>
        </div>
      </div>
    </div>
    {claimsView && state.conversations[claimsView.id] ? <ClaimsPanel title={state.conversations[claimsView.id].title}
      state={ratchet.documents[claimsView.id]} focusClaimId={claimsView.focus}
      onCheck={() => { setHiddenClaims((current) => ({ ...current, [claimsView.id]: false })); void ratchet.check(claimsView.id); }}
      onStop={() => ratchet.stop(claimsView.id)}
      onOpenEvidence={(evidence) => { setClaimsView(null); handleNavigateDocumentConnector({ conversationId: evidence.documentId, blockId: evidence.blockId }); }}
      onShowClaim={(claim) => {
        const anchor = ratchet.documents[claim.documentId]?.anchors[claim.id];
        setClaimsView(null);
        handleNavigateDocumentConnector({ conversationId: claim.documentId, blockId: anchor?.state === "ok" ? anchor.blockId : claim.anchor.blockId });
      }}
      onClose={() => setClaimsView(null)}/> : null}
    {playSourcesFor && state.conversations[playSourcesFor] ? (() => {
      const page = state.conversations[playSourcesFor];
      const own = documentFamilyIds(page.id);
      return <PlaySourcesDialog title={page.title}
        decks={[...flashcardCountByDoc].filter(([id]) => !own.has(id) && state.conversations[id] && !state.conversations[id].vaultFile)
          .map(([id, count]) => ({ id, title: state.conversations[id].title, count })).sort((a, b) => a.title.localeCompare(b.title))}
        chosen={playSources[page.id] ?? []}
        ownCount={[...own].reduce((total, id) => total + (flashcardCountByDoc.get(id) ?? 0), 0)}
        onSave={(ids) => handleSetPlaySources(page.id, ids)}
        onMake={isHiddenFromAI(page) ? undefined : () => void handleMakePlayQuestions(page.id)}
        onClose={() => setPlaySourcesFor(null)}/>;
    })() : null}
    {makeCards && (!makeCards.docId || state.conversations[makeCards.docId]) ? <MakeCardsDialog
      title={makeCards.docId ? state.conversations[makeCards.docId].title : undefined}
      decks={makeCards.docId ? undefined : flashcardDecks}
      passage={makeCards.passage} initialStyle={makeCards.style} autoStart={makeCards.autoStart}
      onGenerate={(request, signal) => handleSuggestFlashcards(makeCards, request, signal)}
      onAdd={(drafts, request) => handleAddFlashcards(makeCards, drafts, request)}
      onClose={() => { setMakeCards(null); newDeckRef.current = null; }}/> : null}
    {languageLibraryOpen ? <LanguageLibrary userId={user.id} terms={languageTerms.terms} setTerm={languageTerms.setTerm} learningFor={lessonLearning}
      documents={Object.values(state.conversations).flatMap((item) => item.languageLearning && !item.vaultFile ? [{
        id: item.id, title: item.title || "Untitled", lang: item.languageLearning.target, words: (getEditableDocumentText(item).match(/\S+/gu) ?? []).length,
        text: () => getEditableDocument(item).blocks.map((block) => block.content),
      }] : [])}
      study={languageStudy} writeWithAI={handleWriteLesson}
      readPage={async (url, signal) => {
        const page = await requestLessonPage(url, { expectedUserId: user.id, signal });
        return { title: page.title, text: page.text.split("\n").filter((line) => !/^\s*!\[/u.test(line)).join("\n").replace(/^#\s+.*\n+/u, "").trim() };
      }}
      onOpenDocument={(id) => handleSelectConversation(id)} onClose={() => { setLanguageLibraryOpen(false); setLanguageStudy(null); }} /> : null}
    {renameDocumentId && state.conversations[renameDocumentId] ? <RenameDocumentDialog key={renameDocumentId} conversation={state.conversations[renameDocumentId]}
      onRename={(title) => handleRenameThread(renameDocumentId, title)} onClose={() => setRenameDocumentId(null)} /> : null}
    {readAloudId && state.conversations[readAloudId] ? <ReadAloudPlayer key={readAloudId} documentId={readAloudId}
      title={state.conversations[readAloudId].title} blocks={getEditableDocument(state.conversations[readAloudId]).blocks}
      language={state.conversations[readAloudId].languageLearning?.target} onClose={() => setReadAloudId(null)} /> : null}
    {flashcardReview ? <FlashcardReview flashcards={flashcards} title={flashcardReview.title} docIds={flashcardReview.docIds}
      onClose={() => setFlashcardReview(null)}
      onImportAnki={handleImportAnki}
      cardEditing={flashcardEditing}
      onMakeMore={(() => {
        // One document's review adds to that document; all cards lets the person pick a deck or a new topic.
        const doc = flashcardReview.docId ? state.conversations[flashcardReview.docId] : undefined;
        if (flashcardReview.docId && (!doc || doc.vaultFile || isHiddenFromAI(doc))) return undefined;
        return (onAdded: (cardIds: string[]) => void) => setMakeCards({ docId: flashcardReview.docId ?? null, onAdded });
      })()}
      onExportAnki={() => handleExportAnki(flashcardReview.docIds, flashcardReview.docIds ? flashcardReview.title : "Margin Chat cards")}
      onOpenDocument={(docId) => {
        if (!currentStateRef.current.conversations[docId]) return;
        setFlashcardReview(null);
        handleRevealConversation(docId);
      }}/> : null}
    </ConversationGroupPickerContext.Provider>
    </SpaceMenuContext.Provider>
    </DocumentTitleSuggestionContext.Provider>
    </VaultMediaContext.Provider>
  );
}

function SelectionComposerFrame({ mobile, children }: { mobile: boolean; children: React.ReactNode }) {
  return mobile ? <MobileComposerViewport>{children}</MobileComposerViewport> : <>{children}</>;
}
