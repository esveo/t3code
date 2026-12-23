/**
 * Fork: which cloud sessions a thread started, read from its recorded tool calls. Reading, listing
 * or changing a trigger never makes it the thread's own; only creating it does, and running a
 * foreign one makes that single run its own.
 */
import type { OrchestrationV2TurnItem } from "@t3tools/contracts";
import { isOrchestrationV2WorkActive } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

const SESSION_ID = /\b(?:cse|session)_([A-Za-z0-9]{8,})\b/;
const REMOTE_TOOLS = new Set(["Agent", "Task", "Workflow"]);
/** A run starts within moments of its request; the margins cover clock drift and a slow start. */
const RUN_WINDOW = { beforeMs: 60_000, afterMs: 10 * 60_000 };

interface CloudTrigger {
  readonly triggerId: string;
  readonly title: string | null;
  readonly recurring: boolean;
  readonly enabled: boolean;
  /** When its first or next run is due, in epoch milliseconds. */
  readonly dueAt: number;
}

export type CloudLaunch =
  | ({ readonly type: "trigger-created" } & CloudTrigger)
  | ({ readonly type: "trigger-updated" } & CloudTrigger)
  | {
      readonly type: "trigger-run";
      readonly triggerId: string;
      readonly runsFrom: number;
      readonly runsUntil: number;
    }
  /** `taskId` names the adapter's own subagent for a remote Agent or Workflow. */
  | { readonly type: "session"; readonly sessionId: string; readonly taskId: string | null };

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function parsedRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "string") return recordOf(value);
  try {
    return recordOf(JSON.parse(value));
  } catch {
    return undefined;
  }
}

const textOf = (value: unknown) =>
  typeof value === "string" && value.trim().length > 0 ? value.trim() : null;

const millisOf = (value: unknown) => {
  const millis = typeof value === "string" ? Date.parse(value) : Number.NaN;
  return Number.isFinite(millis) ? millis : null;
};

/** The API's id of a session named in either of its two forms. */
function cloudSessionIdFrom(value: unknown): string | null {
  const suffix = typeof value === "string" ? SESSION_ID.exec(value)?.[1] : undefined;
  return suffix === undefined ? null : `cse_${suffix}`;
}

function remoteLaunch(output: unknown): CloudLaunch | null {
  const result = parsedRecord(output);
  if (result?.status !== "remote_launched") return null;
  const sessionId = cloudSessionIdFrom(result.sessionUrl);
  return sessionId === null ? null : { type: "session", sessionId, taskId: textOf(result.taskId) };
}

/**
 * A thread's own call is recorded with its fields, a native subagent's as the text its agent saw:
 * `HTTP 200`, the JSON on one line, then notes.
 */
function triggerOutput(output: unknown): Record<string, unknown> | undefined {
  const text = typeof output === "string" ? /^HTTP (\d+)\r?\n(.*)/.exec(output) : null;
  return text === null ? parsedRecord(output) : { status: Number(text[1]), json: text[2] };
}

function triggerLaunch(
  item: Extract<OrchestrationV2TurnItem, { type: "dynamic_tool" }>,
): CloudLaunch | null {
  const input = recordOf(item.input);
  const output = triggerOutput(item.output);
  const response = parsedRecord(output?.json);
  const action = input?.action;
  const startedAt = DateTime.toEpochMillis(item.startedAt ?? item.updatedAt);
  if (typeof output?.status === "number" && output.status >= 400) return null;
  if (action === "run") {
    const sessionId = cloudSessionIdFrom(typeof output?.json === "string" ? output.json : null);
    if (sessionId !== null) return { type: "session", sessionId, taskId: null };
    const triggerId = textOf(input?.trigger_id);
    return triggerId === null
      ? null
      : {
          type: "trigger-run",
          triggerId,
          runsFrom: startedAt - RUN_WINDOW.beforeMs,
          runsUntil: startedAt + RUN_WINDOW.afterMs,
        };
  }
  if (action !== "create" && action !== "update") return null;
  const trigger = recordOf(response?.trigger);
  const triggerId = textOf(trigger?.id);
  if (trigger === undefined || triggerId === null) return null;
  return {
    type: action === "create" ? "trigger-created" : "trigger-updated",
    triggerId,
    title: textOf(trigger.name),
    recurring: textOf(trigger.cron_expression) !== null && textOf(trigger.run_once_at) === null,
    enabled: trigger.enabled !== false,
    dueAt: millisOf(trigger.run_once_at) ?? millisOf(trigger.next_run_at) ?? startedAt,
  };
}

/** The launch a recorded item stands for, `pending` while its result is still to come. */
export function cloudLaunchFromTurnItem(
  item: OrchestrationV2TurnItem,
): CloudLaunch | "pending" | null {
  const running = isOrchestrationV2WorkActive(item.status);
  if (item.type === "subagent") {
    return item.origin !== "provider_native"
      ? null
      : (remoteLaunch(item.result) ?? (running ? "pending" : null));
  }
  if (item.type !== "dynamic_tool" || item.toolName === null) return null;
  const isTrigger = item.toolName === "RemoteTrigger";
  if (!isTrigger && !REMOTE_TOOLS.has(item.toolName)) return null;
  if (running) return "pending";
  if (item.status !== "completed") return null;
  return isTrigger ? triggerLaunch(item) : remoteLaunch(item.output);
}
