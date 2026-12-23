/**
 * Fork: shows the Claude Code cloud sessions a thread started as read-only subthreads of it.
 *
 * Launches are found in the recorded tool calls of the threads, so sessions from before the setting
 * was on, or from before a restart, show too; the account's other sessions are never listed. A
 * mirror is a provider-native subagent thread: every client already nests it under its parent,
 * keeps it read-only and leaves it out of settling. Its parent's record of it never counts as
 * active work, so a cloud session neither holds the parent's run open nor wakes its agent; the
 * mirror's own root turn carries the live state.
 *
 * The mirroring approach is derived from RenanCode
 * (https://github.com/renanrmsantos14/RenanCode, 2d58271a6 and 04b2be7), MIT License,
 * Copyright (c) 2026 T3 Tools Inc.
 */
import {
  CLAUDE_CLOUD_ID_PREFIX,
  EventId,
  isOrchestrationV2WorkActive,
  isProviderNativeSubagentThread,
  NodeId,
  type OrchestrationV2AppThread,
  OrchestrationV2AppThreadJson,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2ExecutionNode,
  type OrchestrationV2Subagent,
  type OrchestrationV2TurnItem,
  OrchestrationV2TurnItemJson,
  ProviderDriverKind,
  RunId,
  type ServerSettings,
  ThreadId,
} from "@t3tools/contracts";
import {
  makeSubagentChildThread,
  subagentThreadTitle,
} from "@t3tools/provider-core/server/subagentProjection";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import { instanceHome } from "../forkInstructions/threadRoots.ts";
import { EventSinkV2 } from "../orchestration-v2/EventSink.ts";
import { claudeAccountConfigPath } from "../provider/claudeResetCredits.ts";
import { resolveClaudeHomePath } from "../provider/Drivers/ClaudeHome.ts";
import { forkParked } from "../serverActivation.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import {
  ClaudeCloudHttp,
  type ClaudeCloudHttpError,
  type ClaudeCloudLogin,
  type CloudSession,
} from "./ClaudeCloudHttp.ts";
import { cloudLaunchFromTurnItem, type CloudLaunch } from "./cloudLaunches.ts";
import {
  cloudSessionBegan,
  type CloudSessionState,
  cloudSessionState,
  cloudTranscriptUpdate,
  isMirroredCloudSession,
} from "./cloudTranscript.ts";

const DRIVER = ProviderDriverKind.make("claudeAgent");
const TICK = Duration.seconds(5);
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const RUNNING_POLL_MS = 5 * SECOND;
/** A busy worker without news, such as one in a long build, is asked less often. */
const QUIET_AFTER_MS = 10 * MINUTE;
const SLOW_POLL_MS = 60 * SECOND;
/** An idle session may go on by itself (a long background task, a follow-up) for this long. */
const FINISHED_AFTER_MS = 6 * 60 * MINUTE;
const IDLE_POLL_MS = 5 * MINUTE;
const RECURRING_POLL_MS = 10 * MINUTE;
const RUN_POLL_MS = 15 * SECOND;
/** claude.ai starts a run again every few minutes until a machine is free. */
const RETRIED_RUN_POLL_MS = MINUTE;
const LATE_RUN_POLL_MS = 5 * MINUTE;
const RUN_GIVE_UP_MS = 60 * MINUTE;
const MAX_BACKOFF_MS = 30 * MINUTE;
/** Newest runs of a recurring trigger that get a thread. */
const MAX_RUNS_PER_TRIGGER = 20;
// Reading launches shares the server's one database connection, so it goes in small steps.
const SCAN_ROWS = 500;
const SCAN_STEPS_PER_TICK = 40;

const decodeTurnItem = Schema.decodeUnknownOption(
  Schema.fromJsonString(OrchestrationV2TurnItemJson),
);
const decodeThread = Schema.decodeUnknownOption(
  Schema.fromJsonString(OrchestrationV2AppThreadJson),
);

interface PayloadRow {
  readonly payload_json: string;
}

interface TriggerRow {
  readonly launch_id: string;
  readonly trigger_id: string;
  readonly thread_id: string;
  readonly turn_item_id: string;
  readonly title: string | null;
  readonly recurring: number;
  readonly enabled: number;
  readonly due_at: number;
  readonly runs_from: number | null;
  readonly runs_until: number | null;
}

interface SessionRow {
  readonly session_id: string;
  readonly trigger_id: string | null;
  readonly thread_id: string;
  readonly turn_item_id: string;
  readonly child_thread_id: string;
  readonly root_node_id: string;
  readonly adopted: number;
  readonly title: string | null;
  readonly last_sequence: number;
  readonly last_event_at: string | null;
}

/** How long until a session is asked again, or null once it is done. */
function nextSessionPollMs(input: {
  readonly state: CloudSessionState;
  readonly sinceLastEventMs: number;
  /** Sessions running at once share the request budget. */
  readonly runningSessions: number;
}): number | null {
  if (input.state === "running" && input.sinceLastEventMs < QUIET_AFTER_MS) {
    return Math.max(RUNNING_POLL_MS, input.runningSessions * 1.5 * SECOND);
  }
  if (input.state === "running" || input.state === "waiting") return SLOW_POLL_MS;
  if (input.sinceLastEventMs < QUIET_AFTER_MS) return SLOW_POLL_MS;
  return input.sinceLastEventMs < FINISHED_AFTER_MS ? IDLE_POLL_MS : null;
}

class ClaudeCloudSessions extends Context.Service<
  ClaudeCloudSessions,
  {
    /** One round: find launches, then ask for what is due. Does no request while the setting is off. */
    readonly tick: Effect.Effect<void>;
  }
>()("t3/claudeCloud/ClaudeCloudSessions") {}

export const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const settingsService = yield* ServerSettingsService;
  const eventSink = yield* EventSinkV2;
  const http = yield* ClaudeCloudHttp;
  const random = yield* SecureRandom.SecureRandom;
  const path = yield* Path.Path;
  const environment = yield* HostProcess.Environment;
  const home = yield* HostProcess.HomeDirectory;

  /** Epoch milliseconds before which a trigger or session is not asked again. */
  const nextPollAt = new Map<string, number>();
  const runningSessions = new Set<string>();
  /** Logins whose requests fail wait longer each time; other logins go on. */
  const backoff = new Map<string, { readonly failures: number; readonly until: number }>();
  let mirrorsPaused = false;

  const quietly =
    (step: string) =>
    <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      effect.pipe(
        Effect.asVoid,
        Effect.catch((cause) =>
          Effect.logWarning("Claude cloud session mirror failed", { step, cause }),
        ),
      );

  const eventId = Effect.map(random.uuidV4(), (id) =>
    EventId.make(`${CLAUDE_CLOUD_ID_PREFIX}${id}`),
  );

  const readThread = Effect.fn("ClaudeCloudSessions.readThread")(function* (threadId: string) {
    const rows = yield* sql<PayloadRow>`
      SELECT payload_json FROM orchestration_v2_projection_threads WHERE thread_id = ${threadId}
    `;
    return Option.getOrNull(decodeThread(rows[0]?.payload_json));
  });

  const readTurnItem = Effect.fn("ClaudeCloudSessions.readTurnItem")(function* (itemId: string) {
    const rows = yield* sql<PayloadRow>`
      SELECT payload_json FROM orchestration_v2_projection_turn_items WHERE turn_item_id = ${itemId}
    `;
    return Option.getOrNull(decodeTurnItem(rows[0]?.payload_json));
  });

  const readRootStatus = Effect.fn("ClaudeCloudSessions.readRootStatus")(function* (
    nodeId: string,
  ) {
    const rows = yield* sql<{ readonly status: OrchestrationV2ExecutionNode["status"] }>`
      SELECT status FROM orchestration_v2_projection_nodes WHERE node_id = ${nodeId}
    `;
    return rows[0]?.status ?? null;
  });

  /** The login of the instance that runs the thread, or null when that is not Claude. */
  const loginOf = Effect.fn("ClaudeCloudSessions.loginOf")(function* (
    settings: ServerSettings,
    thread: OrchestrationV2AppThread,
  ) {
    const instance = instanceHome(settings.providerInstances, thread.providerInstanceId);
    if (instance.driver !== DRIVER) return null;
    const env = { ...environment, ...instance.environment };
    const configDir = yield* resolveClaudeHomePath({ homePath: instance.homePath }, env);
    const accountFile = yield* claudeAccountConfigPath(
      instance.homePath.trim() || env.CLAUDE_CONFIG_DIR?.trim() ? configDir : undefined,
    );
    return { configDir, accountFile } satisfies ClaudeCloudLogin;
  });

  /** Null when the login is waiting after a failure or this request failed. */
  const request = Effect.fn("ClaudeCloudSessions.request")(function* <A>(
    login: ClaudeCloudLogin,
    ask: Effect.Effect<A, ClaudeCloudHttpError>,
    onGone: Effect.Effect<void>,
  ) {
    const now = yield* Clock.currentTimeMillis;
    const waiting = backoff.get(login.configDir);
    if (waiting !== undefined && waiting.until > now) return null;
    return yield* ask.pipe(
      Effect.tap(() => Effect.sync(() => backoff.delete(login.configDir))),
      Effect.catch((error) => {
        if (error.status === 404) return onGone.pipe(Effect.as(null));
        const failures = (waiting?.failures ?? 0) + 1;
        backoff.set(login.configDir, {
          failures,
          until: now + Math.min(MAX_BACKOFF_MS, MINUTE * 2 ** Math.min(failures - 1, 5)),
        });
        // One line when a login starts failing; the retries stay quiet.
        return (
          failures === 1
            ? Effect.logWarning("Claude cloud sessions are not reachable, retrying later", {
                operation: error.operation,
                status: error.status,
              })
            : Effect.void
        ).pipe(Effect.as(null));
      }),
    );
  });

  const mirrorIds = (sessionId: string) => ({
    childThreadId: ThreadId.make(`${CLAUDE_CLOUD_ID_PREFIX}${sessionId}`),
    rootNodeId: NodeId.make(`${CLAUDE_CLOUD_ID_PREFIX}${sessionId}:root`),
    subagentNodeId: NodeId.make(`${CLAUDE_CLOUD_ID_PREFIX}${sessionId}:subagent`),
  });

  /** The thread the Claude adapter made for a remote Agent or Workflow, if it did. */
  const adapterThread = Effect.fn("ClaudeCloudSessions.adapterThread")(function* (
    item: OrchestrationV2TurnItem,
    taskId: string | null,
  ) {
    const own = item.type === "subagent" ? item.childThreadId : null;
    const rows =
      own !== null
        ? [{ child_thread_id: own }]
        : taskId === null
          ? []
          : yield* sql<{ readonly child_thread_id: string | null }>`
              SELECT child_thread_id FROM orchestration_v2_projection_subagents
              WHERE thread_id = ${item.threadId}
                AND json_extract(payload_json, '$.nativeTaskRef.nativeId') = ${taskId}
            `;
    const childThreadId = rows[0]?.child_thread_id;
    if (childThreadId == null) return null;
    const roots = yield* sql<{ readonly node_id: string }>`
      SELECT node_id FROM orchestration_v2_projection_nodes
      WHERE thread_id = ${childThreadId} AND run_id IS NULL AND kind = 'root_turn'
    `;
    return roots[0] === undefined ? null : { childThreadId, rootNodeId: roots[0].node_id };
  });

  const rememberSession = Effect.fn("ClaudeCloudSessions.rememberSession")(function* (session: {
    readonly sessionId: string;
    readonly triggerId: string | null;
    readonly threadId: string;
    readonly turnItemId: string;
    readonly title: string | null;
    readonly adopted: { readonly childThreadId: string; readonly rootNodeId: string } | null;
  }) {
    const ids = session.adopted ?? mirrorIds(session.sessionId);
    yield* sql`
      INSERT OR IGNORE INTO fork_claude_cloud_sessions
        (session_id, trigger_id, thread_id, turn_item_id, child_thread_id, root_node_id, adopted, title)
      VALUES (${session.sessionId}, ${session.triggerId}, ${session.threadId}, ${session.turnItemId},
        ${ids.childThreadId}, ${ids.rootNodeId}, ${session.adopted === null ? 0 : 1}, ${session.title})
    `;
  });

  /**
   * The thread a launch shows under: a native subagent that only starts sessions is gone from view
   * soon, so its launches count as those of the thread it works for.
   */
  const launchOwner = Effect.fn("ClaudeCloudSessions.launchOwner")(function* (
    item: OrchestrationV2TurnItem,
  ) {
    let owner: { readonly threadId: string; readonly turnItemId: string } = {
      threadId: item.threadId,
      turnItemId: item.id,
    };
    while (true) {
      const thread = yield* readThread(owner.threadId);
      const parentThreadId = thread?.lineage.parentThreadId;
      if (thread === null || parentThreadId == null || !isProviderNativeSubagentThread(thread)) {
        return owner;
      }
      const spawned = yield* sql<{ readonly turn_item_id: string }>`
        SELECT turn_item_id FROM orchestration_v2_projection_turn_items
        WHERE thread_id = ${parentThreadId} AND type = 'subagent'
          AND json_extract(payload_json, '$.childThreadId') = ${owner.threadId}
        LIMIT 1
      `;
      if (spawned[0] === undefined) return owner;
      owner = { threadId: parentThreadId, turnItemId: spawned[0].turn_item_id };
    }
  });

  const rememberLaunch = Effect.fn("ClaudeCloudSessions.rememberLaunch")(function* (
    item: OrchestrationV2TurnItem,
    launch: CloudLaunch,
  ) {
    const owner = yield* launchOwner(item);
    switch (launch.type) {
      case "session": {
        const adopted = yield* adapterThread(item, launch.taskId);
        return yield* rememberSession({
          sessionId: launch.sessionId,
          triggerId: null,
          ...(adopted === null ? owner : { threadId: item.threadId, turnItemId: item.id }),
          title: item.title,
          adopted,
        });
      }
      case "trigger-run":
        return yield* sql`
          INSERT OR IGNORE INTO fork_claude_cloud_triggers
            (launch_id, trigger_id, thread_id, turn_item_id, recurring, enabled, due_at, runs_from, runs_until)
          VALUES (${item.id}, ${launch.triggerId}, ${owner.threadId}, ${owner.turnItemId}, 0, 1,
            ${launch.runsFrom}, ${launch.runsFrom}, ${launch.runsUntil})
        `;
      case "trigger-created":
        // First come, first owned: a copied thread history does not take the trigger over.
        return yield* sql`
          INSERT OR IGNORE INTO fork_claude_cloud_triggers
            (launch_id, trigger_id, thread_id, turn_item_id, title, recurring, enabled, due_at)
          VALUES (${launch.triggerId}, ${launch.triggerId}, ${owner.threadId}, ${owner.turnItemId},
            ${launch.title}, ${launch.recurring ? 1 : 0}, ${launch.enabled ? 1 : 0}, ${launch.dueAt})
        `;
      case "trigger-updated":
        nextPollAt.delete(launch.triggerId);
        return yield* sql`
          UPDATE fork_claude_cloud_triggers
          SET title = COALESCE(${launch.title}, title), recurring = ${launch.recurring ? 1 : 0},
            enabled = ${launch.enabled ? 1 : 0}, due_at = ${launch.dueAt}, closed = 0
          WHERE launch_id = ${launch.triggerId}
        `;
    }
  });

  const readLaunch = Effect.fn("ClaudeCloudSessions.readLaunch")(function* (itemId: string) {
    const item = yield* readTurnItem(itemId);
    const launch = item === null ? null : cloudLaunchFromTurnItem(item);
    if (launch === "pending") {
      yield* sql`INSERT OR IGNORE INTO fork_claude_cloud_pending (turn_item_id) VALUES (${itemId})`;
      return;
    }
    if (item !== null && launch !== null) yield* rememberLaunch(item, launch);
    yield* sql`DELETE FROM fork_claude_cloud_pending WHERE turn_item_id = ${itemId}`;
  });

  const findLaunches = Effect.fn("ClaudeCloudSessions.findLaunches")(function* () {
    const pending = yield* sql<{ readonly turn_item_id: string }>`
      SELECT pending.turn_item_id FROM fork_claude_cloud_pending AS pending
      LEFT JOIN orchestration_v2_projection_turn_items AS item
        ON item.turn_item_id = pending.turn_item_id
      WHERE item.status IS NULL OR item.status NOT IN ('pending', 'running', 'waiting')
    `;
    yield* Effect.forEach(pending, (row) => readLaunch(row.turn_item_id), { discard: true });
    const newest =
      (yield* sql<{ readonly last: number | null }>`
        SELECT MAX(rowid) AS last FROM orchestration_v2_projection_turn_items
      `)[0]?.last ?? 0;
    const stored = (yield* sql<{ readonly last_rowid: number }>`
      SELECT last_rowid FROM fork_claude_cloud_scan WHERE id = 1
    `)[0]?.last_rowid;
    let last = Math.min(stored ?? 0, newest);
    for (let step = 0; step < SCAN_STEPS_PER_TICK && last < newest; step += 1) {
      const until = Math.min(last + SCAN_ROWS, newest);
      const found = yield* sql<{ readonly turn_item_id: string }>`
        SELECT turn_item_id FROM orchestration_v2_projection_turn_items
        WHERE rowid > ${last} AND rowid <= ${until}
          AND type IN ('dynamic_tool', 'subagent')
          AND (
            payload_json LIKE '%"RemoteTrigger"%'
            OR payload_json LIKE '%remote_launched%'
            OR status IN ('pending', 'running', 'waiting')
          )
        ORDER BY rowid
      `;
      yield* Effect.forEach(found, (row) => readLaunch(row.turn_item_id), { discard: true });
      last = until;
      yield* sql`
        INSERT INTO fork_claude_cloud_scan (id, last_rowid) VALUES (1, ${last})
        ON CONFLICT (id) DO UPDATE SET last_rowid = excluded.last_rowid
      `;
      if (last < newest) yield* Effect.sleep(Duration.millis(50));
    }
  });

  const closeTrigger = (launchId: string) =>
    sql`UPDATE fork_claude_cloud_triggers SET closed = 1 WHERE launch_id = ${launchId}`.pipe(
      Effect.ignore,
    );

  const pollTrigger = Effect.fn("ClaudeCloudSessions.pollTrigger")(function* (
    settings: ServerSettings,
    trigger: TriggerRow,
  ) {
    const now = yield* Clock.currentTimeMillis;
    if (trigger.due_at > now && trigger.recurring === 0) return;
    if ((nextPollAt.get(trigger.launch_id) ?? 0) > now) return;
    const thread = yield* readThread(trigger.thread_id);
    const login = thread === null ? null : yield* loginOf(settings, thread);
    if (thread === null || thread.deletedAt !== null || login === null) {
      return yield* closeTrigger(trigger.launch_id);
    }
    if (thread.archivedAt !== null) return;
    const runs = yield* request(
      login,
      http.listRuns(login, trigger.trigger_id),
      closeTrigger(trigger.launch_id),
    );
    if (runs === null) return;
    const own = runs.filter((run) => {
      const at = Date.parse(run.created_at);
      return (
        isMirroredCloudSession(run) &&
        (trigger.runs_from === null || at >= trigger.runs_from) &&
        (trigger.runs_until === null || at <= trigger.runs_until)
      );
    });
    const started = own
      .filter(cloudSessionBegan)
      .toSorted((left, right) => Date.parse(right.created_at) - Date.parse(left.created_at))
      .slice(0, MAX_RUNS_PER_TRIGGER);
    for (const run of started) {
      yield* rememberSession({
        sessionId: run.id,
        triggerId: trigger.trigger_id,
        threadId: trigger.thread_id,
        turnItemId: trigger.turn_item_id,
        title: trigger.title,
        adopted: null,
      });
    }
    if (trigger.recurring === 1) {
      if (trigger.enabled === 0) return yield* closeTrigger(trigger.launch_id);
      nextPollAt.set(trigger.launch_id, now + RECURRING_POLL_MS);
      return;
    }
    const lastTry = Math.max(trigger.due_at, ...own.map((run) => Date.parse(run.created_at)));
    const sinceLastTry = now - lastTry;
    if (started.some((run) => Date.parse(run.created_at) >= trigger.due_at - MINUTE)) {
      return yield* closeTrigger(trigger.launch_id);
    }
    if (sinceLastTry > RUN_GIVE_UP_MS) return yield* closeTrigger(trigger.launch_id);
    nextPollAt.set(
      trigger.launch_id,
      now +
        (sinceLastTry >= 10 * MINUTE
          ? LATE_RUN_POLL_MS
          : own.length > 1
            ? RETRIED_RUN_POLL_MS
            : RUN_POLL_MS),
    );
  });

  const closeSession = (sessionId: string) =>
    sql`UPDATE fork_claude_cloud_sessions SET closed = 1 WHERE session_id = ${sessionId}`.pipe(
      Effect.tap(() => Effect.sync(() => runningSessions.delete(sessionId))),
      Effect.ignore,
    );

  const rootEvent = (input: {
    readonly id: EventId;
    readonly row: SessionRow;
    readonly status: OrchestrationV2ExecutionNode["status"];
    readonly startedAt: DateTime.Utc;
    readonly at: DateTime.Utc;
  }): OrchestrationV2DomainEvent => ({
    id: input.id,
    type: "node.updated",
    threadId: ThreadId.make(input.row.child_thread_id),
    nodeId: NodeId.make(input.row.root_node_id),
    driver: DRIVER,
    occurredAt: input.at,
    payload: {
      id: NodeId.make(input.row.root_node_id),
      threadId: ThreadId.make(input.row.child_thread_id),
      runId: null,
      parentNodeId: null,
      rootNodeId: NodeId.make(input.row.root_node_id),
      kind: "root_turn",
      status: input.status,
      countsForRun: false,
      providerThreadId: null,
      providerTurnId: null,
      nativeItemRef: null,
      runtimeRequestId: null,
      checkpointScopeId: null,
      startedAt: input.startedAt,
      completedAt: isOrchestrationV2WorkActive(input.status) ? null : input.at,
    },
  });

  /** The mirror's events on its parent, dated so that they do not reorder or freshen the parent. */
  const parentEvents = Effect.fn("ClaudeCloudSessions.parentEvents")(function* (input: {
    readonly parent: OrchestrationV2AppThread;
    readonly row: SessionRow;
    readonly state: CloudSessionState;
    readonly title: string;
    readonly model: string;
    readonly startedAt: DateTime.Utc;
    readonly at: DateTime.Utc;
  }) {
    const { subagentNodeId } = mirrorIds(input.row.session_id);
    const status = isOrchestrationV2WorkActive(input.state) ? "idle" : input.state;
    const stored = yield* sql<{ readonly status: string }>`
      SELECT status FROM orchestration_v2_projection_subagents WHERE subagent_id = ${subagentNodeId}
    `;
    if (stored[0]?.status === status) return [];
    const launch = yield* sql<{
      readonly run_id: string | null;
      readonly node_id: string | null;
      readonly root_node_id: string | null;
    }>`
      SELECT item.run_id, item.node_id, node.root_node_id
      FROM orchestration_v2_projection_turn_items AS item
      LEFT JOIN orchestration_v2_projection_nodes AS node ON node.node_id = item.node_id
      WHERE item.turn_item_id = ${input.row.turn_item_id}
    `;
    const rootNodeId = launch[0]?.root_node_id;
    const parentNodeId =
      rootNodeId == null ? subagentNodeId : NodeId.make(launch[0]?.node_id ?? rootNodeId);
    const runId = launch[0]?.run_id == null ? null : RunId.make(launch[0].run_id);
    const completedAt = status === "idle" ? null : input.at;
    const scope = {
      threadId: input.parent.id,
      ...(runId === null ? {} : { runId }),
      nodeId: subagentNodeId,
      providerInstanceId: input.parent.providerInstanceId,
      driver: DRIVER,
      occurredAt: input.parent.updatedAt,
    };
    const subagent: OrchestrationV2Subagent = {
      id: subagentNodeId,
      threadId: input.parent.id,
      runId,
      parentNodeId,
      origin: "provider_native",
      createdBy: "agent",
      driver: DRIVER,
      providerInstanceId: input.parent.providerInstanceId,
      providerThreadId: null,
      childThreadId: ThreadId.make(input.row.child_thread_id),
      // No native task: the provider process on this machine can neither stop nor report it.
      nativeTaskRef: null,
      prompt: "",
      title: input.title,
      model: input.model,
      status,
      result: null,
      startedAt: input.startedAt,
      completedAt,
      updatedAt: input.at,
    };
    return [
      {
        ...scope,
        id: yield* eventId,
        type: "node.updated",
        payload: {
          id: subagentNodeId,
          threadId: input.parent.id,
          runId,
          parentNodeId: parentNodeId === subagentNodeId ? null : parentNodeId,
          rootNodeId: rootNodeId == null ? subagentNodeId : NodeId.make(rootNodeId),
          kind: "subagent",
          status,
          countsForRun: false,
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          runtimeRequestId: null,
          checkpointScopeId: null,
          startedAt: input.startedAt,
          completedAt,
        },
      },
      { ...scope, id: yield* eventId, type: "subagent.updated", payload: subagent },
    ] satisfies ReadonlyArray<OrchestrationV2DomainEvent>;
  });

  const readOpenTools = Effect.fn("ClaudeCloudSessions.readOpenTools")(function* (
    row: SessionRow,
    statuses: ReadonlyArray<string>,
  ) {
    const rows = yield* sql<PayloadRow>`
      SELECT payload_json FROM orchestration_v2_projection_turn_items
      WHERE thread_id = ${row.child_thread_id}
        AND substr(turn_item_id, 1, ${CLAUDE_CLOUD_ID_PREFIX.length}) = ${CLAUDE_CLOUD_ID_PREFIX}
        AND ${sql.in("status", statuses)}
    `;
    return rows.flatMap((item) => Option.toArray(decodeTurnItem(item.payload_json)));
  });

  const turnItemEvent = (item: OrchestrationV2TurnItem) =>
    Effect.map(eventId, (id): OrchestrationV2DomainEvent => ({
      id,
      type: "turn-item.updated",
      threadId: item.threadId,
      ...(item.nodeId === null ? {} : { nodeId: item.nodeId }),
      driver: DRIVER,
      occurredAt: item.updatedAt,
      payload: item,
    }));

  /** Nobody hears from the session any more, so its mirror stops claiming to run. */
  const idleMirror = Effect.fn("ClaudeCloudSessions.idleMirror")(function* (row: SessionRow) {
    const status = yield* readRootStatus(row.root_node_id);
    if (status === null || !isOrchestrationV2WorkActive(status)) return;
    const now = yield* DateTime.now;
    const tools = yield* readOpenTools(row, ["running"]);
    const events = yield* Effect.forEach(tools, (item) =>
      turnItemEvent({ ...item, status: "interrupted", completedAt: now, updatedAt: now }),
    );
    events.push(rootEvent({ id: yield* eventId, row, status: "idle", startedAt: now, at: now }));
    yield* eventSink.write({ events });
  });

  /** The session was deleted on claude.ai. */
  const sessionGone = (row: SessionRow) =>
    idleMirror(row).pipe(quietly("gone"), Effect.andThen(closeSession(row.session_id)));

  const mirrorSession = Effect.fn("ClaudeCloudSessions.mirrorSession")(function* (input: {
    readonly login: ClaudeCloudLogin;
    readonly parent: OrchestrationV2AppThread;
    readonly child: OrchestrationV2AppThread | null;
    readonly row: SessionRow;
    readonly session: CloudSession;
  }) {
    const { child, parent, row, session } = input;
    const now = yield* Clock.currentTimeMillis;
    const childThreadId = ThreadId.make(row.child_thread_id);
    const rootNodeId = NodeId.make(row.root_node_id);
    const rootStatus = yield* readRootStatus(row.root_node_id);
    // The session's own `last_event_at` stands still while it works, so only a stopped session
    // can be skipped by it.
    const reportedEventAt = session.last_event_at ?? session.created_at;
    const nothingNew =
      session.worker_status === "idle" &&
      row.last_event_at !== null &&
      Date.parse(reportedEventAt) <= Date.parse(row.last_event_at) &&
      rootStatus !== null &&
      !isOrchestrationV2WorkActive(rootStatus);
    const cloudEvents =
      child !== null && nothingNew
        ? []
        : yield* request(
            input.login,
            http.listEventsAfter(input.login, row.session_id, row.last_sequence),
            sessionGone(row),
          );
    if (cloudEvents === null) return null;
    const update = cloudTranscriptUpdate({
      sessionId: row.session_id,
      threadId: childThreadId,
      rootNodeId,
      events: cloudEvents,
      openTools:
        cloudEvents.length === 0
          ? []
          : yield* readOpenTools(row, ["running", "interrupted", "cancelled"]),
      skipFirstPrompt: row.adopted === 1 && row.last_sequence === 0,
    });
    const lastEventAt = [reportedEventAt, row.last_event_at, cloudEvents.at(-1)?.created_at]
      .filter((time) => time != null)
      .reduce((left, right) => (Date.parse(right) > Date.parse(left) ? right : left));
    const sinceLastEventMs = now - Date.parse(lastEventAt);
    const state = cloudSessionState(
      session,
      update.lastTurnFailed ?? rootStatus === "failed",
      sinceLastEventMs,
    );
    const running = isOrchestrationV2WorkActive(state);
    const startedAt = DateTime.makeUnsafe(session.created_at);
    const at = DateTime.makeUnsafe(lastEventAt);
    const title = subagentThreadTitle({
      parentTitle: parent.title,
      // claude.ai marks sessions a trigger started with a leading bolt.
      title: session.title?.replace(/^⚡/u, "").trim() || row.title,
      prompt: "",
      ordinal: 1,
    });
    const model = session.config?.model?.trim() || parent.modelSelection.model;
    const events: Array<OrchestrationV2DomainEvent> = [];
    if (child === null) {
      const thread: OrchestrationV2AppThread = {
        ...makeSubagentChildThread({
          parentThread: parent,
          childThreadId,
          parentNodeId: mirrorIds(row.session_id).subagentNodeId,
          activeProviderThreadId: null,
          providerInstanceId: parent.providerInstanceId,
          modelSelection: { instanceId: parent.providerInstanceId, model },
          title,
          now: startedAt,
          createdBy: "agent",
          creationSource: "provider",
        }),
        // It works in the cloud: sharing the parent's checkout would hold up its rollbacks.
        branch: null,
        worktreePath: null,
        updatedAt: at,
      };
      events.push({
        id: yield* eventId,
        type: "thread.created",
        threadId: childThreadId,
        providerInstanceId: parent.providerInstanceId,
        driver: DRIVER,
        occurredAt: at,
        payload: thread,
      });
    } else if (row.adopted === 0 && child.title !== title && child.titleRenamed !== true) {
      events.push({
        id: yield* eventId,
        type: "thread.metadata-updated",
        threadId: childThreadId,
        occurredAt: at,
        payload: { ...child, title, updatedAt: at },
      });
    }
    for (const message of update.messages) {
      events.push({
        id: yield* eventId,
        type: "message.updated",
        threadId: childThreadId,
        nodeId: rootNodeId,
        driver: DRIVER,
        occurredAt: message.updatedAt,
        payload: message,
      });
    }
    // A call without a result in a session that stopped will not get one.
    const ended = (item: OrchestrationV2TurnItem): OrchestrationV2TurnItem =>
      running || !isOrchestrationV2WorkActive(item.status)
        ? item
        : { ...item, status: "interrupted", completedAt: at, updatedAt: at };
    const written = new Set(update.turnItems.map((item) => item.id));
    const abandoned = running
      ? []
      : (yield* readOpenTools(row, ["running"])).filter((item) => !written.has(item.id));
    for (const item of [...update.turnItems, ...abandoned]) {
      events.push(yield* turnItemEvent(ended(item)));
    }
    // Compared with the stored row, so a restart that cancelled it is put right as well.
    if (rootStatus !== state) {
      events.push(rootEvent({ id: yield* eventId, row, status: state, startedAt, at }));
    }
    if (row.adopted === 0) {
      events.push(...(yield* parentEvents({ parent, row, state, title, model, startedAt, at })));
    }
    if (events.length > 0) yield* eventSink.write({ events });
    const lastSequence = Math.max(
      row.last_sequence,
      ...cloudEvents.map((event) => Number(event.sequence_num)),
    );
    // Written after the rows: a crash in between only rewrites the same rows.
    yield* sql`
      UPDATE fork_claude_cloud_sessions
      SET last_sequence = ${lastSequence}, last_event_at = ${lastEventAt}
      WHERE session_id = ${row.session_id}
    `;
    return { state, sinceLastEventMs };
  });

  const pollSession = Effect.fn("ClaudeCloudSessions.pollSession")(function* (
    settings: ServerSettings,
    row: SessionRow,
  ) {
    const now = yield* Clock.currentTimeMillis;
    if ((nextPollAt.get(row.session_id) ?? 0) > now) return;
    const parent = yield* readThread(row.thread_id);
    const login = parent === null ? null : yield* loginOf(settings, parent);
    if (parent === null || parent.deletedAt !== null || login === null) {
      return yield* closeSession(row.session_id);
    }
    const child = yield* readThread(row.child_thread_id);
    // The user removed the mirror, or the adapter's thread is gone: it does not come back.
    if (
      child === null ? row.last_event_at !== null || row.adopted === 1 : child.deletedAt !== null
    ) {
      return yield* closeSession(row.session_id);
    }
    if (parent.archivedAt !== null) return;
    const session = yield* request(
      login,
      http.readSession(login, row.session_id),
      sessionGone(row),
    );
    if (session === null) return;
    const mirrored = yield* mirrorSession({ login, parent, child, row, session });
    if (mirrored === null) return;
    if (mirrored.state === "running") runningSessions.add(row.session_id);
    else runningSessions.delete(row.session_id);
    const wait = nextSessionPollMs({ ...mirrored, runningSessions: runningSessions.size });
    if (wait === null) {
      nextPollAt.delete(row.session_id);
      return yield* closeSession(row.session_id);
    }
    nextPollAt.set(row.session_id, now + wait);
  });

  /** Without polling nobody knows what a session does, so its mirror stops claiming to run. */
  const pauseMirrors = Effect.fn("ClaudeCloudSessions.pauseMirrors")(function* () {
    const open = yield* sql<SessionRow>`SELECT * FROM fork_claude_cloud_sessions WHERE closed = 0`;
    yield* Effect.forEach(open, idleMirror, { discard: true });
    nextPollAt.clear();
    runningSessions.clear();
    backoff.clear();
  });

  const isEnabled = settingsService.getSettings.pipe(
    Effect.map((settings) => settings.claudeCloudSessionsEnabled),
  );

  const round = Effect.fn("ClaudeCloudSessions.round")(function* () {
    const settings = yield* settingsService.getSettings;
    if (!settings.claudeCloudSessionsEnabled) {
      if (!mirrorsPaused) yield* pauseMirrors();
      mirrorsPaused = true;
      return;
    }
    mirrorsPaused = false;
    yield* findLaunches().pipe(quietly("find-launches"));
    const triggers = yield* sql<TriggerRow>`
      SELECT * FROM fork_claude_cloud_triggers WHERE closed = 0
    `;
    // Asked before each request, so turning the setting off stops a long round as well.
    yield* Effect.forEach(
      triggers,
      (row) =>
        isEnabled.pipe(
          Effect.flatMap((on) => (on ? pollTrigger(settings, row) : Effect.void)),
          quietly("trigger"),
        ),
      { discard: true },
    );
    const sessions = yield* sql<SessionRow>`
      SELECT * FROM fork_claude_cloud_sessions WHERE closed = 0
    `;
    yield* Effect.forEach(
      sessions,
      (row) =>
        isEnabled.pipe(
          Effect.flatMap((on) => (on ? pollSession(settings, row) : Effect.void)),
          quietly("session"),
        ),
      { discard: true },
    );
  });

  return ClaudeCloudSessions.of({
    tick: round().pipe(
      Effect.provideService(Path.Path, path),
      Effect.provideService(HostProcess.HomeDirectory, home),
      quietly("round"),
    ),
  });
});

export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const sessions = yield* make;
    yield* forkParked(sessions.tick.pipe(Effect.andThen(Effect.sleep(TICK)), Effect.forever));
  }),
);
