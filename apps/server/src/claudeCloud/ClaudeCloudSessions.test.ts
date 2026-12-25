import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import {
  isClaudeCloudThread,
  isProviderNativeSubagentThread,
  NodeId,
  type OrchestrationV2TurnItem,
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";

import {
  makeDynamicToolItem,
  makePersistenceLayers,
  makeThread,
  nodeUpdatedEvent,
  makeNode,
  threadCreatedEvent,
  turnItemUpdatedEvent,
} from "../../testkit/PersistenceFixtures.ts";
import { EventSinkV2 } from "../orchestration-v2/EventSink.ts";
import { ProjectionStoreV2 } from "../orchestration-v2/ProjectionStore.ts";
import * as ServerSettings from "../serverSettings.ts";
import { ClaudeCloudHttp, type CloudEvent, type CloudSession } from "./ClaudeCloudHttp.ts";
import * as ClaudeCloudSessions from "./ClaudeCloudSessions.ts";

const START = "2026-12-23T16:00:00.000Z";
const at = (seconds: number) =>
  DateTime.formatIso(DateTime.add(DateTime.makeUnsafe(START), { seconds }));
let eventCount = 0;
const nextEventId = () => `event:${++eventCount}`;
const PARENT = ThreadId.make("thread-parent");
const CLAUDE = ProviderInstanceId.make("claudeAgent");

function event(sequence: number, payload: unknown): CloudEvent {
  return { sequence_num: String(sequence), created_at: at(sequence), payload };
}
const user = (sequence: number, content: unknown, extra = {}) =>
  event(sequence, { type: "user", message: { content }, ...extra });
const assistant = (sequence: number, content: unknown, extra = {}) =>
  event(sequence, { type: "assistant", message: { content }, ...extra });

/** A cloud with sessions the test edits; `requests` records every call the mirror makes. */
function makeCloud() {
  const requests: Array<string> = [];
  const runs = new Map<string, Array<CloudSession>>();
  const events = new Map<string, Array<CloudEvent>>();
  const layer = Layer.succeed(
    ClaudeCloudHttp,
    ClaudeCloudHttp.of({
      listRuns: (_login, triggerId) =>
        Effect.sync(() => {
          requests.push(`runs:${triggerId}`);
          return runs.get(triggerId) ?? [];
        }),
      readSession: (_login, sessionId) =>
        Effect.sync(() => {
          requests.push(`session:${sessionId}`);
          return [...runs.values()].flat().find((session) => session.id === sessionId)!;
        }),
      listEventsAfter: (_login, sessionId, after) =>
        Effect.sync(() => {
          requests.push(`events:${sessionId}:${after}`);
          return (events.get(sessionId) ?? []).filter(
            (entry) => Number(entry.sequence_num) > after,
          );
        }),
    }),
  );
  return { requests, runs, events, layer };
}

const session = (id: string, overrides: Partial<CloudSession> = {}): CloudSession => ({
  id,
  title: "Cloud task",
  status: "active",
  worker_status: "running",
  created_at: at(0),
  last_event_at: at(1),
  config: { model: "claude-sonnet-5-6" },
  ...overrides,
});

function triggerCall(
  threadId: ThreadId,
  id: string,
  input: Record<string, unknown>,
  json: unknown,
  overrides: Record<string, unknown> = {},
): OrchestrationV2TurnItem {
  return {
    ...makeDynamicToolItem(threadId, TurnItemId.make(`item-${id}`), DateTime.makeUnsafe(START)),
    toolName: "RemoteTrigger",
    status: "completed",
    input,
    output: { status: 200, json: JSON.stringify(json) },
    ...overrides,
  } as unknown as OrchestrationV2TurnItem;
}

const createdTrigger = (id: string) => ({
  outcome: "CREATE_TRIGGER_OUTCOME_CREATED",
  trigger: { id, name: "Cloud task", run_once_at: at(0), enabled: true, cron_expression: "" },
});

const withMirror = <A, E, R>(
  cloud: ReturnType<typeof makeCloud>,
  body: (tools: {
    readonly tick: Effect.Effect<void>;
    readonly setEnabled: (on: boolean) => Effect.Effect<void>;
    readonly record: (item: OrchestrationV2TurnItem) => Effect.Effect<void>;
    readonly read: (threadId: string) => Effect.Effect<any>;
    /** Every mirrored session with the thread it shows under. */
    readonly mirrors: Effect.Effect<ReadonlyArray<ReadonlyArray<string | null>>>;
  }) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    yield* TestClock.setTime(DateTime.toEpochMillis(DateTime.makeUnsafe(at(30))));
    const sink = yield* EventSinkV2;
    const projections = yield* ProjectionStoreV2;
    const settings = yield* ServerSettings.ServerSettingsService;
    const mirror = yield* ClaudeCloudSessions.make;
    const now = DateTime.makeUnsafe(START);
    for (const threadId of [PARENT, ThreadId.make("thread-other")]) {
      yield* sink.write({
        events: [
          threadCreatedEvent(
            nextEventId(),
            makeThread(threadId, now, { providerInstanceId: CLAUDE }),
          ),
        ],
      });
    }
    return yield* body({
      tick: mirror.tick,
      setEnabled: (on) =>
        settings
          .updateSettings({ claudeCloudSessionsEnabled: on })
          .pipe(Effect.asVoid, Effect.orDie),
      record: (item) =>
        sink
          .write({ events: [turnItemUpdatedEvent(nextEventId(), item)] })
          .pipe(Effect.asVoid, Effect.orDie),
      read: (threadId) =>
        projections.getThreadProjection(ThreadId.make(threadId)).pipe(Effect.orDie),
      mirrors: projections.getShellSnapshot().pipe(
        Effect.map((shell) =>
          shell.threads
            .filter((thread) => isClaudeCloudThread(thread.id))
            .map((thread) => [thread.id, thread.lineage.parentThreadId]),
        ),
        Effect.orDie,
      ),
    });
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        makePersistenceLayers().layerAll,
        makePersistenceLayers().layerDatabase,
        cloud.layer,
        ServerSettings.layerTest({}),
        NodeCrypto.layerSecureRandom,
        NodeServices.layer,
      ),
    ),
  );

describe("ClaudeCloudSessions", () => {
  it.effect(
    "asks nothing while the setting is off, and mirrors earlier launches once it is on",
    () => {
      const cloud = makeCloud();
      cloud.runs.set("trig_mine", [session("cse_aaaaaaaa1")]);
      cloud.events.set("cse_aaaaaaaa1", [
        user(1, "Do it"),
        assistant(2, [{ type: "tool_use", id: "tool-1", name: "Bash", input: { command: "ls" } }]),
        assistant(3, [{ type: "text", text: "inner" }], { parent_tool_use_id: "agent-1" }),
        user(4, "hint", { isMeta: true }),
      ]);
      return withMirror(cloud, ({ tick, setEnabled, record, read }) =>
        Effect.gen(function* () {
          yield* record(
            triggerCall(PARENT, "create", { action: "create" }, createdTrigger("trig_mine")),
          );
          yield* tick;
          assert.deepEqual(cloud.requests, []);

          yield* setEnabled(true);
          yield* tick;
          const child = yield* read("claude-cloud:cse_aaaaaaaa1");
          assert.isTrue(isProviderNativeSubagentThread(child.thread));
          assert.equal(child.thread.lineage.parentThreadId, PARENT);
          assert.isNull(child.thread.worktreePath);
          assert.deepEqual(
            child.messages.map((message: any) => [message.role, message.text]),
            [["user", "Do it"]],
          );
          assert.deepEqual(
            child.nodes.map((node: any) => [node.kind, node.runId, node.status]),
            [["root_turn", null, "running"]],
          );
          assert.isNull(child.thread.settledOverride);
          // Clients list it by its lineage; the parent holds no work or subagent for it.
          const parent = yield* read(PARENT);
          assert.lengthOf(parent.subagents, 0);
          assert.equal(DateTime.formatIso(parent.thread.updatedAt), START);

          // The API leaves the session's `last_event_at` as it is while the session works.
          cloud.events
            .get("cse_aaaaaaaa1")!
            .push(user(5, [{ type: "tool_result", tool_use_id: "tool-1", content: "file.txt" }]));
          yield* TestClock.adjust(Duration.seconds(10));
          yield* tick;
          assert.equal((yield* read("claude-cloud:cse_aaaaaaaa1")).turnItems[1].output, "file.txt");

          // The next poll brings only what is new, onto the same rows.
          cloud.events
            .get("cse_aaaaaaaa1")!
            .push(
              assistant(6, [{ type: "text", text: "Done" }]),
              event(7, { type: "result", subtype: "success", is_error: false }),
            );
          cloud.runs.set("trig_mine", [
            session("cse_aaaaaaaa1", { worker_status: "idle", last_event_at: at(7) }),
          ]);
          yield* TestClock.adjust(Duration.seconds(10));
          yield* tick;
          const after = yield* read("claude-cloud:cse_aaaaaaaa1");
          assert.deepEqual(
            after.turnItems.map((item: any) => [item.type, item.status, item.output ?? item.text]),
            [
              ["user_message", "completed", "Do it"],
              ["command_execution", "completed", "file.txt"],
              ["assistant_message", "completed", "Done"],
            ],
          );
          assert.equal(after.nodes[0].status, "completed");
          assert.equal(after.thread.settledOverride, "settled");
          assert.include(cloud.requests, "events:cse_aaaaaaaa1:5");

          // A long background task ends and the session goes on by itself.
          yield* TestClock.adjust(Duration.minutes(20));
          cloud.events
            .get("cse_aaaaaaaa1")!
            .push(assistant(8, [{ type: "text", text: "Rendered" }]));
          cloud.runs.set("trig_mine", [session("cse_aaaaaaaa1", { last_event_at: at(8) })]);
          yield* tick;
          const resumed = yield* read("claude-cloud:cse_aaaaaaaa1");
          assert.equal(resumed.nodes[0].status, "running");
          assert.isNull(resumed.thread.settledOverride);
          assert.equal(resumed.turnItems.at(-1).text, "Rendered");

          // Quiet for hours: done, no more requests.
          cloud.runs.set("trig_mine", [
            session("cse_aaaaaaaa1", { worker_status: "idle", last_event_at: at(8) }),
          ]);
          yield* TestClock.adjust(Duration.hours(7));
          yield* tick;
          const asked = cloud.requests.length;
          yield* TestClock.adjust(Duration.hours(1));
          yield* tick;
          assert.equal(cloud.requests.length, asked);
        }),
      );
    },
  );

  it.effect("mirrors only what the thread started itself", () => {
    const cloud = makeCloud();
    cloud.runs.set("trig_foreign", [
      session("cse_old000001", { created_at: "2026-12-20T00:00:00.000Z" }),
      session("cse_ran000001", { created_at: at(5) }),
    ]);
    return withMirror(cloud, ({ tick, setEnabled, record, mirrors }) =>
      Effect.gen(function* () {
        const other = ThreadId.make("thread-other");
        for (const action of ["list", "get", "list_runs", "get_run_log", "update"]) {
          yield* record(
            triggerCall(
              other,
              action,
              { action, trigger_id: "trig_foreign" },
              createdTrigger("trig_foreign"),
            ),
          );
        }
        yield* setEnabled(true);
        yield* tick;
        assert.deepEqual(cloud.requests, []);

        // Read while its result is still to come, then again when it is there.
        const run = { action: "run", trigger_id: "trig_foreign" };
        yield* record(
          triggerCall(PARENT, "run", run, {}, { status: "running", output: undefined }),
        );
        yield* tick;
        assert.deepEqual(cloud.requests, []);
        yield* record(triggerCall(PARENT, "run", run, {}));
        yield* tick;
        assert.deepEqual(yield* mirrors, [["claude-cloud:cse_ran000001", PARENT]]);
      }),
    );
  });

  it.effect(
    "waits for the run that gets a machine, and shows a helper's launch under its parent",
    () => {
      const cloud = makeCloud();
      const empty = (id: string, seconds: number) =>
        session(id, {
          status: "archived",
          worker_status: "WORKER_STATUS_UNSPECIFIED",
          created_at: at(seconds),
          last_event_at: at(seconds),
        });
      cloud.runs.set("trig_mine", [empty("cse_empty00001", 5)]);
      return withMirror(cloud, ({ tick, setEnabled, record, mirrors }) =>
        Effect.gen(function* () {
          const sink = yield* EventSinkV2;
          const helper = ThreadId.make("thread-helper");
          yield* sink.write({
            events: [
              threadCreatedEvent(
                nextEventId(),
                makeThread(helper, DateTime.makeUnsafe(START), {
                  providerInstanceId: CLAUDE,
                  creationSource: "provider",
                  lineage: {
                    parentThreadId: PARENT,
                    relationshipToParent: "subagent",
                    rootThreadId: PARENT,
                  },
                }),
              ),
            ],
          });
          yield* record({
            ...triggerCall(PARENT, "helper", {}, {}),
            type: "subagent",
            subagentId: NodeId.make("subagent-helper"),
            origin: "provider_native",
            driver: ProviderDriverKind.make("claudeAgent"),
            providerInstanceId: CLAUDE,
            childThreadId: helper,
            prompt: "Start it",
            result: "Started",
          } as unknown as OrchestrationV2TurnItem);
          yield* record(
            triggerCall(helper, "create", { action: "create" }, null, {
              output: `HTTP 200\n${JSON.stringify(createdTrigger("trig_mine"))}\n\nRuns once.`,
            }),
          );
          yield* setEnabled(true);
          yield* tick;
          assert.deepEqual(yield* mirrors, []);

          // Past the give-up time of the first try, but not of the last one.
          yield* TestClock.adjust(Duration.minutes(40));
          cloud.runs.set("trig_mine", [empty("cse_empty00002", 2400), empty("cse_empty00001", 5)]);
          yield* tick;
          yield* TestClock.adjust(Duration.minutes(40));
          cloud.runs.set("trig_mine", [
            session("cse_began00001", { created_at: at(4800), last_event_at: at(4809) }),
            empty("cse_empty00002", 2400),
            empty("cse_empty00001", 5),
          ]);
          yield* tick;
          assert.deepEqual(yield* mirrors, [["claude-cloud:cse_began00001", PARENT]]);
        }),
      );
    },
  );

  it.effect("stops asking and claiming to run when the setting is turned off", () => {
    const cloud = makeCloud();
    cloud.runs.set("trig_mine", [session("cse_aaaaaaaa1", { worker_status: "requires_action" })]);
    cloud.events.set("cse_aaaaaaaa1", [
      assistant(2, [{ type: "tool_use", id: "tool-1", name: "Bash", input: { command: "ls" } }]),
    ]);
    return withMirror(cloud, ({ tick, setEnabled, record, read }) =>
      Effect.gen(function* () {
        yield* record(
          triggerCall(PARENT, "create", { action: "create" }, createdTrigger("trig_mine")),
        );
        yield* setEnabled(true);
        yield* tick;
        assert.equal((yield* read("claude-cloud:cse_aaaaaaaa1")).nodes[0].status, "waiting");
        yield* setEnabled(false);
        const asked = cloud.requests.length;
        yield* TestClock.adjust(Duration.minutes(5));
        yield* tick;
        assert.equal(cloud.requests.length, asked);
        const paused = yield* read("claude-cloud:cse_aaaaaaaa1");
        assert.equal(paused.nodes[0].status, "idle");
        assert.equal(paused.turnItems[0].status, "interrupted");
        yield* setEnabled(true);
        yield* tick;
        assert.equal((yield* read("claude-cloud:cse_aaaaaaaa1")).nodes[0].status, "waiting");
      }),
    );
  });

  it.effect("writes a remote agent's session into the thread its adapter made", () => {
    const cloud = makeCloud();
    cloud.runs.set("", [session("cse_remote0001")]);
    cloud.events.set("cse_remote0001", [
      user(1, "Prompt"),
      assistant(2, [{ type: "text", text: "Working" }]),
    ]);
    return withMirror(cloud, ({ tick, setEnabled, record, read }) =>
      Effect.gen(function* () {
        const sink = yield* EventSinkV2;
        const child = ThreadId.make("thread-adapter-child");
        const root = NodeId.make("node-adapter-root");
        const now = DateTime.makeUnsafe(START);
        yield* sink.write({
          events: [
            threadCreatedEvent(
              nextEventId(),
              makeThread(child, now, { providerInstanceId: CLAUDE }),
            ),
            nodeUpdatedEvent(
              nextEventId(),
              makeNode(child, null as never, now, {
                id: root,
                runId: null,
                rootNodeId: root,
                kind: "root_turn",
                status: "completed",
              } as never),
            ),
          ],
        });
        yield* record({
          ...triggerCall(PARENT, "agent", {}, {}),
          type: "subagent",
          subagentId: NodeId.make("subagent-1"),
          origin: "provider_native",
          driver: ProviderDriverKind.make("claudeAgent"),
          providerInstanceId: CLAUDE,
          childThreadId: child,
          prompt: "Prompt",
          result: JSON.stringify({
            status: "remote_launched",
            taskId: "task-1",
            sessionUrl: "https://claude.ai/code/session_remote0001",
          }),
        } as unknown as OrchestrationV2TurnItem);
        yield* setEnabled(true);
        yield* tick;
        const adopted = yield* read(child);
        assert.deepEqual(
          adopted.messages.map((message: any) => message.text),
          ["Working"],
        );
        assert.equal(adopted.nodes[0].status, "running");
        assert.lengthOf((yield* read(PARENT)).subagents, 0);
      }),
    );
  });
});
