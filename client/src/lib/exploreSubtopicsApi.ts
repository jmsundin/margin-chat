import { apiFetch } from "./apiTransport";
import { ApiError } from "./apiError";
import type { PublicMapAIOptions } from "./publicMapApi";
import type { SubtopicBranch } from "./topicExplorer";

/**
 * AI's outline of a topic for Explore (server/explore/subtopics.mjs): its branches and their
 * sub-branches, two levels deep. Only the topic, the path that led to it, the names already on that
 * branch and the person's optional focus are sent. Wikipedia is looked up afterwards, on the device.
 */

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown, maximum: number) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, maximum) : "";

/** Reads the answer, keeping only well-formed nodes. */
export function readSubtopicBranches(value: unknown): SubtopicBranch[] {
  if (!record(value) || !Array.isArray(value.branches)) return [];
  return value.branches.slice(0, 8).flatMap((branch) => {
    const label = record(branch) ? text(branch.label, 100) : "";
    if (!label || !record(branch)) return [];
    const children = (Array.isArray(branch.children) ? branch.children : []).slice(0, 5).flatMap((child) => {
      const name = record(child) ? text(child.label, 100) : "";
      return name && record(child) ? [{ label: name, description: text(child.description, 300) }] : [];
    });
    return [{ label, description: text(branch.description, 300), children }];
  });
}

export async function requestSubtopics({ userId, topic, path, already, focus = "", options, signal }: {
  userId: string; topic: { label: string; description: string }; path: string[]; already: string[]; focus?: string;
  options?: PublicMapAIOptions; signal?: AbortSignal;
}): Promise<SubtopicBranch[]> {
  const body = {
    topic: { label: topic.label.slice(0, 200), description: topic.description.slice(0, 2000) },
    path: path.slice(-6).map((title) => title.slice(0, 200)),
    already: already.slice(0, 40).map((title) => title.slice(0, 200)),
    ...(focus.trim() ? { focus: focus.replace(/\s+/g, " ").trim().slice(0, 200) } : {}),
    serviceId: options?.serviceId, modelId: options?.modelId,
    ai: options?.ai ? { ...options.ai, contextScope: "conversation", selectedConversationIds: [] } : undefined,
  };
  const response = await apiFetch("/api/explore/subtopics", {
    method: "POST", credentials: "same-origin", signal,
    headers: { "Content-Type": "application/json", Accept: "application/json", "X-Margin-Vault-User": userId },
    body: JSON.stringify(body),
  });
  const answer: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, record(answer) && typeof answer.error === "string" ? answer.error.slice(0, 500) : "AI could not lay out this topic. Try again.");
  const branches = readSubtopicBranches(answer);
  if (!branches.length) throw new Error("AI could not lay out this topic. Try again.");
  return branches;
}
