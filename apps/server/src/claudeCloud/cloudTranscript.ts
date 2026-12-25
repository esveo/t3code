/**
 * Fork: turns a cloud session's event log into the rows of its mirror thread.
 *
 * Which frames belong to the visible conversation follows RenanCode
 * (https://github.com/renanrmsantos14/RenanCode, 04b2be7), MIT License,
 * Copyright (c) 2026 T3 Tools Inc.
 */
import {
  CLAUDE_CLOUD_ID_PREFIX,
  MessageId,
  type NodeId,
  type OrchestrationV2ConversationMessage,
  type OrchestrationV2ExecutionNode,
  type OrchestrationV2TurnItem,
  ProviderDriverKind,
  type ThreadId,
  TurnItemId,
} from "@t3tools/contracts";
import { makeSubagentConversationArtifacts } from "@t3tools/provider-core/server/subagentProjection";
import {
  commandDescription,
  dynamicToolTitle,
  formatReadToolLabel,
  formatSearchToolLabel,
} from "@t3tools/shared/toolActivity";
import * as DateTime from "effect/DateTime";

import type { CloudEvent, CloudSession } from "./ClaudeCloudHttp.ts";

const DRIVER = ProviderDriverKind.make("claudeAgent");
const MAX_MESSAGE_CHARS = 60_000;
const MAX_TOOL_TEXT_CHARS = 8_000;
const MAX_TOOL_FIELD_CHARS = 2_000;
const MAX_TOOL_ENTRIES = 40;
/** The adapter's own prompt and result rows of a remote agent start at 100. */
const FIRST_ORDINAL = 1_000;
const BLOCKS_PER_EVENT = 20;
/** A worker that reports running but stayed silent this long has most likely died. */
const SILENT_RUNNING_MS = 6 * 60 * 60_000;

export type CloudSessionState = Extract<
  OrchestrationV2ExecutionNode["status"],
  "running" | "waiting" | "completed" | "failed" | "interrupted"
>;

export interface CloudTranscriptUpdate {
  readonly messages: ReadonlyArray<OrchestrationV2ConversationMessage>;
  readonly turnItems: ReadonlyArray<OrchestrationV2TurnItem>;
  /** Whether the newest finished turn failed, or null when no turn finished in these events. */
  readonly lastTurnFailed: boolean | null;
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function capped(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const end = /[\uD800-\uDBFF]/.test(text.charAt(limit - 1)) ? limit - 1 : limit;
  return `${text.slice(0, end)}\n… (shortened, the full text is on claude.ai)`;
}

function cappedValue(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return capped(value, MAX_TOOL_FIELD_CHARS);
  if (typeof value !== "object" || value === null) return value;
  if (depth >= 4) return "…";
  if (Array.isArray(value)) {
    return value.slice(0, MAX_TOOL_ENTRIES).map((entry) => cappedValue(entry, depth + 1));
  }
  return Object.fromEntries(
    Object.entries(value)
      .slice(0, MAX_TOOL_ENTRIES)
      .map(([key, entry]) => [key, cappedValue(entry, depth + 1)]),
  );
}

function blocksOf(content: unknown): ReadonlyArray<Record<string, unknown>> {
  if (typeof content === "string") return [{ type: "text", text: content }];
  if (!Array.isArray(content)) return [];
  return content.map(recordOf).filter((block) => block !== undefined);
}

function textOf(content: unknown): string {
  return blocksOf(content)
    .flatMap((block) =>
      block.type === "text" && typeof block.text === "string"
        ? [block.text.trim()]
        : block.type === "image"
          ? ["[image]"]
          : [],
    )
    .filter((text) => text.length > 0)
    .join("\n");
}

/** Harness notes, subagent frames and task notifications are no part of the conversation. */
function isConversationFrame(payload: Record<string, unknown>): boolean {
  return (
    (payload.type === "user" || payload.type === "assistant") &&
    payload.isMeta !== true &&
    payload.isSynthetic !== true &&
    payload.isSidechain !== true &&
    payload.parent_tool_use_id == null
  );
}

type ToolItemBase = Omit<
  Extract<OrchestrationV2TurnItem, { type: "dynamic_tool" }>,
  "type" | "title" | "toolName" | "input" | "output"
>;

function toolItem(
  base: ToolItemBase,
  toolName: string,
  rawInput: unknown,
): OrchestrationV2TurnItem {
  const input = recordOf(rawInput) ?? {};
  const field = (...keys: ReadonlyArray<string>) =>
    keys
      .map((key) => input[key])
      .find((value): value is string => typeof value === "string" && value.trim().length > 0);
  const path = field("file_path", "notebook_path", "path")?.trim();
  switch (toolName) {
    case "Bash":
    case "PowerShell":
      return {
        ...base,
        title: null,
        type: "command_execution",
        input: capped(field("command") ?? toolName, MAX_TOOL_TEXT_CHARS),
        ...commandDescription(input),
      };
    case "Edit":
    case "MultiEdit":
    case "Write":
    case "NotebookEdit": {
      const oldStr = field("old_string");
      const newStr = field("new_string", "content", "new_source");
      return {
        ...base,
        title: null,
        type: "file_change",
        fileName: path ?? "file",
        ...(oldStr === undefined ? {} : { oldStr: capped(oldStr, MAX_TOOL_TEXT_CHARS) }),
        ...(newStr === undefined ? {} : { newStr: capped(newStr, MAX_TOOL_TEXT_CHARS) }),
      };
    }
    case "WebSearch":
    case "WebFetch": {
      const pattern = field("query", "url");
      return {
        ...base,
        title: null,
        type: "web_search",
        ...(pattern === undefined ? {} : { patterns: [pattern] }),
      };
    }
    default: {
      const title =
        toolName === "Read" && path !== undefined
          ? formatReadToolLabel(path)
          : toolName === "Grep" || toolName === "Glob"
            ? formatSearchToolLabel(input)
            : toolName === "Agent" || toolName === "Task"
              ? `Agent: ${field("description", "subagent_type") ?? "subagent"}`
              : dynamicToolTitle(toolName, input);
      return {
        ...base,
        title: title ?? null,
        type: "dynamic_tool",
        toolName,
        input: cappedValue(input),
      };
    }
  }
}

function withResult(
  item: OrchestrationV2TurnItem,
  output: string,
  failed: boolean,
  at: DateTime.Utc,
): OrchestrationV2TurnItem {
  const ended = {
    status: failed ? ("failed" as const) : ("completed" as const),
    completedAt: at,
    updatedAt: at,
  };
  const text = capped(output, MAX_TOOL_TEXT_CHARS);
  if (item.type === "command_execution" || item.type === "dynamic_tool") {
    return { ...item, ...ended, ...(text.length === 0 ? {} : { output: text }) };
  }
  if (item.type === "web_search" && text.length > 0) {
    return { ...item, ...ended, results: [{ snippet: capped(output, MAX_TOOL_FIELD_CHARS) }] };
  }
  return { ...item, ...ended } as OrchestrationV2TurnItem;
}

/**
 * The rows `events` add or change. Ids come from the event, so a repeated read rewrites the same
 * rows instead of adding new ones. `openTools` are the stored tool rows without a result.
 */
export function cloudTranscriptUpdate(input: {
  readonly sessionId: string;
  readonly threadId: ThreadId;
  readonly rootNodeId: NodeId;
  readonly events: ReadonlyArray<CloudEvent>;
  readonly openTools: ReadonlyArray<OrchestrationV2TurnItem>;
  /** Set when the thread already shows the launch's prompt. */
  readonly skipFirstPrompt?: boolean;
}): CloudTranscriptUpdate {
  const { rootNodeId, sessionId, threadId } = input;
  const messages: Array<OrchestrationV2ConversationMessage> = [];
  const items = new Map<string, OrchestrationV2TurnItem>();
  const tools = new Map(
    input.openTools.flatMap((item) => {
      const toolUseId = item.nativeItemRef?.nativeId;
      return toolUseId == null ? [] : [[toolUseId, item] as const];
    }),
  );
  let lastTurnFailed: boolean | null = null;
  let skipPrompt = input.skipFirstPrompt === true;
  for (const event of input.events) {
    const payload = recordOf(event.payload);
    if (payload === undefined) continue;
    if (payload.type === "result") {
      lastTurnFailed =
        payload.is_error === true ||
        (typeof payload.subtype === "string" && payload.subtype !== "success");
      continue;
    }
    if (!isConversationFrame(payload)) continue;
    const at = DateTime.makeUnsafe(event.created_at);
    const key = `${CLAUDE_CLOUD_ID_PREFIX}${sessionId}:${event.sequence_num}`;
    const ordinal = FIRST_ORDINAL + Number(event.sequence_num) * BLOCKS_PER_EVENT;
    const content = recordOf(payload.message)?.content;
    const text = textOf(content);
    if (text.length > 0 && !text.startsWith("<task-notification>")) {
      if (payload.type === "user" && skipPrompt) {
        skipPrompt = false;
      } else {
        const artifacts = makeSubagentConversationArtifacts({
          messageId: MessageId.make(`${key}:message`),
          turnItemId: TurnItemId.make(`${key}:item`),
          threadId,
          rootNodeId,
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          role: payload.type === "user" ? "user" : "assistant",
          text: capped(text, MAX_MESSAGE_CHARS),
          ordinal,
          now: at,
        });
        messages.push(artifacts.message);
        items.set(artifacts.turnItem.id, artifacts.turnItem);
      }
    }
    for (const [index, block] of blocksOf(content).entries()) {
      if (block.type === "tool_use" && typeof block.id === "string") {
        const toolName = typeof block.name === "string" ? block.name.trim() : "";
        const item = toolItem(
          {
            id: TurnItemId.make(`${key}:tool:${index}`),
            threadId,
            runId: null,
            nodeId: rootNodeId,
            providerThreadId: null,
            providerTurnId: null,
            nativeItemRef: { driver: DRIVER, nativeId: block.id, strength: "strong" },
            parentItemId: null,
            ordinal: ordinal + Math.min(index + 1, BLOCKS_PER_EVENT - 1),
            status: "running",
            startedAt: at,
            completedAt: null,
            updatedAt: at,
          },
          toolName.length === 0 ? "Tool" : toolName,
          block.input,
        );
        tools.set(block.id, item);
        items.set(item.id, item);
      } else if (block.type === "tool_result" && typeof block.tool_use_id === "string") {
        const item = tools.get(block.tool_use_id);
        if (item === undefined) continue;
        const done = withResult(item, textOf(block.content), block.is_error === true, at);
        tools.set(block.tool_use_id, done);
        items.set(done.id, done);
      }
    }
  }
  return { messages, turnItems: [...items.values()], lastTurnFailed };
}

/** What the session is doing. `nowMs` tells a silent worker from a busy one. */
export function cloudSessionState(
  session: CloudSession,
  lastTurnFailed: boolean,
  sinceLastEventMs: number,
): CloudSessionState {
  const worker = session.worker_status?.toLowerCase() ?? "";
  const bucket = session.status_bucket?.toLowerCase() ?? "";
  if (/fail|error/.test(session.status?.toLowerCase() ?? "") || /fail|error/.test(bucket)) {
    return "failed";
  }
  if (session.status !== "archived") {
    if (
      worker === "requires_action" ||
      (session.requires_action_details_list?.length ?? 0) > 0 ||
      /requires_action|needs_input|blocked/.test(bucket)
    ) {
      return "waiting";
    }
    // A session reports an unspecified worker until its machine is up.
    if (worker !== "idle") {
      return sinceLastEventMs > SILENT_RUNNING_MS ? "interrupted" : "running";
    }
  }
  return lastTurnFailed ? "failed" : "completed";
}

/**
 * Whether a machine ever took the session. When none is free, claude.ai archives the empty session
 * and tries again with a new one; nothing but its creation ever happens in the empty one.
 */
export const cloudSessionBegan = (session: CloudSession) =>
  !/^$|unspecified/i.test(session.worker_status ?? "") ||
  Date.parse(session.last_event_at ?? session.created_at) - Date.parse(session.created_at) > 1_000;

/** "bridge" sessions are Remote Control views of a local session, which the app shows already. */
export const isMirroredCloudSession = (session: CloudSession) =>
  session.environment_kind !== "bridge";
