/**
 * Fork: Claude Code cloud sessions (claude.ai/code) mirrored as read-only subthreads.
 */
import type { OrchestrationV2Subagent } from "./orchestrationV2.ts";

/** Ids of everything the mirror writes start with this, followed by the session's API id. */
export const CLAUDE_CLOUD_ID_PREFIX = "claude-cloud:";

const API_SESSION_ID = /^cse_[A-Za-z0-9]+$/;
const SESSION_URL = /https:\/\/claude\.ai\/code\/session_([A-Za-z0-9]+)/;

/** claude.ai addresses the API's `cse_…` session as `session_…`. */
export function claudeCloudSessionUrl(sessionId: string): string {
  return `https://claude.ai/code/${sessionId.replace(/^cse_/, "session_")}`;
}

function sessionIdOf(mirrorId: string | null | undefined): string | null {
  if (!mirrorId?.startsWith(CLAUDE_CLOUD_ID_PREFIX)) return null;
  const sessionId = mirrorId.slice(CLAUDE_CLOUD_ID_PREFIX.length).split(":")[0] ?? "";
  return API_SESSION_ID.test(sessionId) ? sessionId : null;
}

/** Whether the thread is the mirror's own, not one an adapter made for a remote Agent. */
export function isClaudeCloudThread(threadId: string): boolean {
  return sessionIdOf(threadId) !== null;
}

/**
 * The claude.ai page of the cloud session a thread mirrors, or null for any other thread. A
 * session a remote Agent or Workflow started writes into the thread its adapter made, which only
 * the mirrored items' ids tell apart.
 */
export function claudeCloudThreadUrl(
  threadId: string | null | undefined,
  itemIds: Iterable<string> = [],
): string | null {
  const own = sessionIdOf(threadId);
  if (own !== null) return claudeCloudSessionUrl(own);
  for (const itemId of itemIds) {
    const sessionId = sessionIdOf(itemId);
    if (sessionId !== null) return claudeCloudSessionUrl(sessionId);
  }
  return null;
}

/** The claude.ai page behind an agent row, or null when the agent runs on this machine. */
export function claudeCloudSubagentUrl(
  subagent: Pick<OrchestrationV2Subagent, "childThreadId" | "result"> | null,
  childThreadId: string | null = subagent?.childThreadId ?? null,
): string | null {
  const own = claudeCloudThreadUrl(childThreadId);
  if (own !== null) return own;
  const result = subagent?.result;
  if (!result?.includes("remote_launched")) return null;
  return SESSION_URL.exec(result)?.[0] ?? null;
}
