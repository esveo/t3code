/**
 * Fork: thread orchestration. A coordinator thread starts child threads
 * (delegate_task children, or threads put under it) and follows them. The server's thread tools and the
 * client's overview both read a child's state from its shell through these
 * helpers, so the agent and the user see the same word for the same thread.
 */
/* oxlint-disable t3code/no-low-value-comments -- fork helpers document coordinator lineage semantics */
import {
  isClaudeCloudThread,
  isProviderNativeSubagentThread,
  type OrchestrationV2ThreadShell,
  type ThreadId,
} from "@t3tools/contracts";

export type ChildThreadState = "waiting" | "failed" | "working" | "review" | "stopped" | "done";

/** The V2 thread shell fields these helpers read. */
export type ChildThreadShell = Pick<
  OrchestrationV2ThreadShell,
  "status" | "activityRunStatus" | "pendingRuntimeRequest" | "lastError" | "pullRequests"
> &
  Partial<Pick<OrchestrationV2ThreadShell, "id" | "pendingBackgroundTasks" | "settledOverride">>;

/**
 * The coordinator a thread reports to. The user or a coordinator can put a
 * thread under another one, or release it (`overrides`, the server's
 * fork_thread_coordinators rows; null releases it). Without such a row, a
 * T3-owned delegated child (delegate_task) belongs to the thread
 * that started it; provider-native subagents never do: their provider owns them.
 */
export function coordinatorThreadIdOf(
  thread: Pick<OrchestrationV2ThreadShell, "id" | "lineage" | "creationSource">,
  overrides: ReadonlyMap<ThreadId, ThreadId | null>,
): ThreadId | null {
  const override = overrides.get(thread.id);
  if (override !== undefined) return override;
  if (thread.lineage.relationshipToParent !== "subagent") return null;
  if (isProviderNativeSubagentThread(thread)) return null;
  return thread.lineage.parentThreadId;
}

/**
 * The thread a client lists this one under: its coordinator, or for a Claude cloud session the
 * thread that started it. The server keeps to `coordinatorThreadIdOf`, so a cloud session never
 * reports to, or wakes, the agent of that thread.
 */
export function listedUnderThreadIdOf(
  thread: Pick<OrchestrationV2ThreadShell, "id" | "lineage" | "creationSource">,
  overrides: ReadonlyMap<ThreadId, ThreadId | null>,
): ThreadId | null {
  return isClaudeCloudThread(thread.id)
    ? thread.lineage.parentThreadId
    : coordinatorThreadIdOf(thread, overrides);
}

/** Whether the thread is a task `parentId` delegated itself, wherever it reports now. */
export function isDelegatedTaskOf(
  thread: Pick<OrchestrationV2ThreadShell, "lineage">,
  parentId: ThreadId,
): boolean {
  return (
    thread.lineage.relationshipToParent === "subagent" && thread.lineage.parentThreadId === parentId
  );
}

type WaitingShell = Pick<OrchestrationV2ThreadShell, "id" | "lineage" | "pendingRuntimeRequest">;

/**
 * For each thread, the threads below it whose own approval or question waits
 * on the user, oldest request first. "Below" follows the coordinator links
 * (delegated, adopted and coordinated threads) and, for provider-native
 * subagents, their parent, through every level.
 */
export function waitingDescendantsByThread<T extends WaitingShell>(
  threads: ReadonlyArray<T>,
  overrides: ReadonlyMap<ThreadId, ThreadId | null>,
): ReadonlyMap<ThreadId, ReadonlyArray<T>> {
  const byId = new Map(threads.map((thread) => [thread.id, thread]));
  // coordinatorThreadIdOf, except that a provider-native subagent counts under its parent too.
  const parentOf = (thread: T): ThreadId | null => {
    const override = overrides.get(thread.id);
    if (override !== undefined) return override;
    return thread.lineage.relationshipToParent === "subagent"
      ? thread.lineage.parentThreadId
      : null;
  };
  const waiting = threads
    .filter((thread) => thread.pendingRuntimeRequest !== null)
    .sort(
      (left, right) =>
        left.pendingRuntimeRequest!.createdAt.epochMilliseconds -
        right.pendingRuntimeRequest!.createdAt.epochMilliseconds,
    );
  const result = new Map<ThreadId, Array<T>>();
  for (const thread of waiting) {
    const seen = new Set<ThreadId>([thread.id]);
    let ancestorId = parentOf(thread);
    while (ancestorId !== null && !seen.has(ancestorId)) {
      seen.add(ancestorId);
      const list = result.get(ancestorId) ?? [];
      list.push(thread);
      result.set(ancestorId, list);
      const ancestor = byId.get(ancestorId);
      ancestorId = ancestor === undefined ? null : parentOf(ancestor);
    }
  }
  return result;
}

/** Open pull requests of the thread, newest link first. */
function openPullRequests(thread: ChildThreadShell) {
  const open = (thread.pullRequests ?? []).filter(
    (link) => link.snapshot === null || link.snapshot.state === "open",
  );
  return open.map((_, index) => open[open.length - 1 - index]!);
}

function isRunning(thread: ChildThreadShell): boolean {
  const status = thread.activityRunStatus ?? thread.status;
  return (
    status === "preparing" ||
    status === "queued" ||
    status === "starting" ||
    status === "running" ||
    status === "waiting"
  );
}

/** A cloud session's question has no request here: the user answers it on claude.ai. */
function waitsOnClaudeAi(thread: ChildThreadShell): boolean {
  return (
    thread.id !== undefined &&
    isClaudeCloudThread(thread.id) &&
    thread.activityRunStatus === "waiting"
  );
}

/**
 * Waiting beats everything: a question or approval blocks the thread. A thread
 * whose turn ended while its subagents, background commands or monitors still
 * run is working: the provider wakes the agent when they report back. A thread
 * with an open pull request and nothing running is ready for review. A cloud
 * session whose report ends in a question keeps waiting on claude.ai for good,
 * so settling it is what ends the wait here.
 */
export function resolveChildThreadState(thread: ChildThreadShell): ChildThreadState {
  if (thread.pendingRuntimeRequest !== null) return "waiting";
  if (waitsOnClaudeAi(thread)) return thread.settledOverride === "settled" ? "done" : "waiting";
  if (thread.status === "failed") return "failed";
  if (isRunning(thread) || (thread.pendingBackgroundTasks?.length ?? 0) > 0) return "working";
  if (openPullRequests(thread).length > 0) return "review";
  if (thread.status === "interrupted" || thread.status === "cancelled") return "stopped";
  return "done";
}

/** The overview section a child thread lists in. */
export type ChildThreadGroup = "waiting" | "working" | "review" | "active" | "settled";

/**
 * A question or approval and running work show whatever the thread's settled
 * state. A failure waits on the user until they settle it. Finished work, a
 * pull request ready for review included, lists as settled once the thread is
 * settled, and as active otherwise.
 */
export function childThreadGroupOf(
  state: ChildThreadState,
  settledOverride: OrchestrationV2ThreadShell["settledOverride"],
): ChildThreadGroup {
  switch (state) {
    case "waiting":
      return "waiting";
    case "failed":
      return settledOverride === "settled" ? "settled" : "waiting";
    case "working":
      return "working";
    case "review":
    case "stopped":
    case "done":
      if (settledOverride === "settled") return "settled";
      return state === "review" ? "review" : "active";
  }
}

export const CHILD_THREAD_STATE_LABELS: Record<ChildThreadState, string> = {
  waiting: "Waiting on you",
  failed: "Failed",
  working: "Working",
  review: "Ready for review",
  stopped: "Stopped",
  done: "Done",
};

/** One line on what the thread is doing or what it needs, next to its state. */
export function describeChildThread(thread: ChildThreadShell): string {
  const state = resolveChildThreadState(thread);
  switch (state) {
    case "waiting":
      if (waitsOnClaudeAi(thread)) return "Waiting for you on claude.ai";
      return thread.pendingRuntimeRequest?.kind === "user_input"
        ? "Has a question for you"
        : "Needs your approval";
    case "failed":
      return thread.lastError?.split("\n")[0]?.slice(0, 160) ?? "The last turn failed";
    case "working": {
      if (thread.status === "preparing") return "Setting up";
      if (!isRunning(thread)) {
        const kinds = new Set((thread.pendingBackgroundTasks ?? []).map((task) => task.kind));
        if (kinds.has("subagent")) return "Waiting on its subagents";
        if (kinds.size > 0) return "Waiting on background commands";
      }
      return "Working";
    }
    case "review": {
      const pullRequest = openPullRequests(thread)[0]!;
      return pullRequest.snapshot?.isDraft
        ? `Draft PR #${pullRequest.number}`
        : `PR #${pullRequest.number} open`;
    }
    case "stopped":
      return "Stopped before it finished";
    case "done":
      return "Finished";
  }
}

/**
 * Markdown link a coordinator writes to mention a child thread. The client
 * renders it as a chip with the thread's live state.
 */
export const THREAD_LINK_SCHEME = "t3-thread:";

export function threadLinkHref(threadId: string): string {
  return `${THREAD_LINK_SCHEME}${threadId}`;
}

export function parseThreadLinkHref(href: string): string | null {
  if (!href.startsWith(THREAD_LINK_SCHEME)) return null;
  const threadId = href.slice(THREAD_LINK_SCHEME.length).replace(/^\/+/, "").trim();
  return threadId.length > 0 ? threadId : null;
}

/**
 * Tags that mark messages between a coordinator and its children. The agents
 * read them as provenance; the client renders them as labels instead of text.
 */
export const FROM_COORDINATOR_TAG = "t3_from_coordinator";
export const THREAD_UPDATE_TAG = "t3_thread_update";

export function wrapThreadUpdate(input: {
  readonly threadId: string;
  readonly title: string;
  readonly state: ChildThreadState;
  readonly detail: string;
  /** The child's message the text summarizes, so a client can show all of it. */
  readonly answerId?: string | null;
  readonly text: string;
}): string {
  const answer = input.answerId ? ` answer_id="${escapeAttribute(input.answerId)}"` : "";
  return [
    `<${THREAD_UPDATE_TAG} thread_id="${input.threadId}" title="${escapeAttribute(input.title)}" state="${input.state}" detail="${escapeAttribute(input.detail)}"${answer}>`,
    input.text.trim(),
    `</${THREAD_UPDATE_TAG}>`,
  ].join("\n");
}

export interface TaggedThreadMessage {
  readonly tag: typeof FROM_COORDINATOR_TAG | typeof THREAD_UPDATE_TAG;
  readonly threadId: string;
  readonly title: string;
  readonly state: ChildThreadState | null;
  readonly detail: string | null;
  readonly answerId: string | null;
  readonly body: string;
}

const TAGGED_MESSAGE_PATTERN = new RegExp(
  `^<(${FROM_COORDINATOR_TAG}|${THREAD_UPDATE_TAG})((?:\\s+[a-z_]+="[^"]*")*)>\\n?([\\s\\S]*?)\\n?</\\1>\\s*$`,
);
const ATTRIBUTE_PATTERN = /([a-z_]+)="([^"]*)"/g;
const CHILD_THREAD_STATES = new Set<string>(Object.keys(CHILD_THREAD_STATE_LABELS));

export function parseTaggedThreadMessage(text: string): TaggedThreadMessage | null {
  const match = TAGGED_MESSAGE_PATTERN.exec(text.trim());
  // Several update blocks in one message are a bundle: parseThreadUpdates.
  if (!match || match[3]!.includes(`</${match[1]}>`)) return null;
  const attributes = new Map<string, string>();
  for (const [, name, value] of match[2]!.matchAll(ATTRIBUTE_PATTERN)) {
    attributes.set(name!, unescapeAttribute(value!));
  }
  const threadId = attributes.get("thread_id");
  if (!threadId) return null;
  const state = attributes.get("state") ?? null;
  return {
    tag: match[1] as TaggedThreadMessage["tag"],
    threadId,
    title: attributes.get("title") ?? "",
    state: state !== null && CHILD_THREAD_STATES.has(state) ? (state as ChildThreadState) : null,
    detail: attributes.get("detail") ?? null,
    answerId: attributes.get("answer_id") ?? null,
    body: match[3] ?? "",
  };
}

const THREAD_UPDATE_BLOCK_PATTERN = new RegExp(
  `<${THREAD_UPDATE_TAG}(?:\\s+[a-z_]+="[^"]*")*>[\\s\\S]*?</${THREAD_UPDATE_TAG}>`,
  "g",
);

/**
 * The child updates of a coordinator message: one, or several that arrived
 * together as one turn. Null for any other message.
 */
export function parseThreadUpdates(text: string): ReadonlyArray<TaggedThreadMessage> | null {
  const blocks = text.match(THREAD_UPDATE_BLOCK_PATTERN);
  if (!blocks || text.replace(THREAD_UPDATE_BLOCK_PATTERN, "").trim() !== "") return null;
  const updates = blocks.map(parseTaggedThreadMessage);
  return updates.every((update) => update !== null) ? updates : null;
}

function escapeAttribute(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("\n", " ");
}

function unescapeAttribute(value: string): string {
  return value.replaceAll("&quot;", '"').replaceAll("&amp;", "&");
}

/** A tagged message as one line of plain text, for previews that cannot render the card. */
export function plainTextOfThreadMessage(text: string): string {
  const tagged = parseTaggedThreadMessage(text);
  if (!tagged) {
    const updates = parseThreadUpdates(text);
    return updates ? updates.map((update) => plainTextOfUpdate(update)).join("; ") : text;
  }
  if (tagged.tag === FROM_COORDINATOR_TAG) return tagged.body;
  return plainTextOfUpdate(tagged);
}

function plainTextOfUpdate(tagged: TaggedThreadMessage): string {
  const state = tagged.state ? CHILD_THREAD_STATE_LABELS[tagged.state] : null;
  return [tagged.title, state, tagged.detail].filter(Boolean).join(" · ");
}

/**
 * A tagged message as Markdown for clients without the dedicated rendering:
 * who sent it or which thread it reports on, then its text.
 */
export function readableThreadMessage(text: string): string {
  const tagged = parseTaggedThreadMessage(text);
  if (tagged?.tag === FROM_COORDINATOR_TAG) {
    return tagged.title ? `_From ${tagged.title}_\n\n${tagged.body}` : tagged.body;
  }
  const updates = tagged ? [tagged] : parseThreadUpdates(text);
  if (!updates) return text;
  return updates.map((update) => `**${plainTextOfUpdate(update)}**\n\n${update.body}`).join("\n\n");
}
