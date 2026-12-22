export type CaptureKind = "selection" | "article" | "bookmark";
export interface CaptureInput {
  schemaVersion: 1;
  clientCaptureId: string;
  kind: CaptureKind;
  title: string;
  sourceUrl: string;
  content: string;
  comment: string;
  capturedAt: string;
}
export interface Capture extends CaptureInput {
  id: string;
  createdAt: string;
}
export interface CaptureSummary extends Omit<Capture, "content" | "comment"> {
  excerpt: string;
}
export interface CapturePage {
  captures: CaptureSummary[];
  nextCursor: string | null;
}
export interface CaptureReceipt {
  capture: { id: string; createdAt: string };
}
export interface CaptureDetail {
  capture: Capture;
}
export interface CaptureConnection {
  userId?: string;
  displayName: string;
  expiresAt: string;
}
export interface ExtensionSession {
  token: string;
  user: { id: string; displayName: string; email: string };
  expiresAt: string;
}
export interface WorkspaceExtensionSession extends ExtensionSession {
  scope: "workspace";
}
export interface CaptureTokenSummary {
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
}
export const CAPTURE_API_PATH: "/api/v1/captures";
export const CONNECTION_API_PATH: "/api/v1/capture-connection";
export const EXTENSION_SESSION_API_PATH: "/api/v1/extension-session";
export const EXTENSION_WORKSPACE_SESSION_API_PATH: "/api/v1/extension-workspace-session";
export const CAPTURE_LIMITS: Readonly<{
  title: number;
  url: number;
  content: number;
  comment: number;
}>;
export const CAPTURE_KINDS: readonly CaptureKind[];
export function normalizeCapture(input: unknown): CaptureInput;
export function parseCaptureReceipt(input: unknown): CaptureReceipt;
export function parseExtensionSession(input: unknown): ExtensionSession;
export function parseWorkspaceExtensionSession(input: unknown): WorkspaceExtensionSession;
export function parseCaptureConnection(input: unknown): CaptureConnection;
export function parseCapture(input: unknown): Capture;
export function parseCaptureDetail(input: unknown): CaptureDetail;
export function parseCapturePage(input: unknown): CapturePage;
export function normalizeServerUrl(value: string): string;
export function escapeMarkdown(value: string): string;
export function captureToMarkdown(capture: CaptureInput): string;

export declare const SAVED_TABS_API_PATH: "/api/v1/saved-tabs";
export declare const SAVED_TABS_TITLE: "Saved tabs";
export declare const SAVED_TABS_ID_PREFIX: "saved-tabs-";
export declare const SAVED_TABS_LIMITS: Readonly<{ tabs: number; heading: number; group: number }>;
export interface SavedTab {
  url: string;
  title: string;
  /** The tab group it was in, if any. */
  group?: string;
  /** The day it was last looked at, YYYY-MM-DD in the person's own time zone. */
  lastOpened?: string;
}
export interface SavedTabsInput {
  schemaVersion: 1;
  heading: string;
  onlyNew: boolean;
  tabs: SavedTab[];
}
export interface SavedTabEntry {
  url: string;
  title: string;
  done: boolean;
  lastOpened?: string;
}
export interface SavedTabsReceipt { ok: true; documentId: string; added: number; alreadySaved: number }
export declare function savedTabUrl(value: unknown): string | null;
export declare function savedTabKey(href: string): string;
export declare function normalizeSavedTabs(input: unknown): SavedTabsInput;
export declare function savedTabLine(tab: SavedTab): string;
export declare function savedTabsSection(input: Pick<SavedTabsInput, "heading" | "tabs">): string;
export declare function parseSavedTabs(markdown: string): SavedTabEntry[];
export declare function tickSavedTab(markdown: string, url: string): string;
export declare function parseSavedTabsReceipt(input: unknown): SavedTabsReceipt;
