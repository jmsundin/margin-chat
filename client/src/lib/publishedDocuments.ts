import type { PublishedBlock } from "@margin-chat/workspace-contracts/publishedDocument";
import { apiFetch } from "./apiTransport";

/** Whether a document has a public link anyone can read and edit, and what it is. */
export interface PublishState { available: boolean; published: boolean; url?: string }

/** A published page as a visitor with its link gets it. */
export interface PublishedPage { title: string; revision: string; blocks: PublishedBlock[] }
export interface PublishedSave { revision: string; blocks: PublishedBlock[]; merged: boolean }

async function answer<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null) as { error?: string } | null;
  if (!response.ok) throw Object.assign(new Error(body?.error || "Margin Chat couldn't be reached. Try again."), { status: response.status });
  return body as T;
}

export async function readPublishState(documentId: string): Promise<PublishState> {
  return answer(await apiFetch(`/api/publish?id=${encodeURIComponent(documentId)}`, { credentials: "same-origin", cache: "no-store" }));
}

export async function setPublished(documentId: string, published: boolean): Promise<PublishState> {
  return answer(await apiFetch("/api/publish", {
    method: published ? "POST" : "DELETE", credentials: "same-origin", cache: "no-store",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: documentId }),
  }));
}

/** `/p/<token>`: the link's secret part, or null on any other page. */
export function publishedTokenFromPath(pathname: string): string | null {
  return /^\/p\/([A-Za-z0-9_-]{22,64})\/?$/u.exec(pathname)?.[1] ?? null;
}

export async function readPublishedPage(token: string, signal?: AbortSignal): Promise<PublishedPage> {
  return answer(await fetch(`/api/published/${token}`, { cache: "no-store", credentials: "omit", signal }));
}

export async function savePublishedPage(token: string, baseRevision: string, blocks: PublishedBlock[]): Promise<PublishedSave> {
  return answer(await fetch(`/api/published/${token}`, {
    method: "PUT", cache: "no-store", credentials: "omit",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ baseRevision, blocks }),
  }));
}
