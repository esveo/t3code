import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  RunId,
  type RuntimeMode,
  ThreadId,
  type ThreadWorkspaceDestination,
} from "@t3tools/contracts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as Path from "effect/Path";
import { McpSchema, McpServer } from "effect/ai";

import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ManagedProjectFolders from "../../../project/ManagedProjectFolders.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as ThreadWorkspaceService from "../../../project/ThreadWorkspaceService.ts";
import * as ProviderRegistry from "../../../provider/ProviderRegistry.ts";
import * as McpHttpServer from "../../McpHttpServer.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccessTestkit from "../../McpToolAccess.testkit.ts";
import * as Handlers from "./handlers.ts";
import { EsveoThreadMoveToolkit } from "./tools.ts";

const scratchProjectId = ProjectId.make("project:scratch");
const targetProjectId = ProjectId.make("project:target");
const caller = ThreadId.make("thread:caller");
const other = ThreadId.make("thread:other");
const folderOf = (threadId: ThreadId) => `/scratch/${threadId}`;

const client = McpSchema.McpServerClient.of({
  clientId: 1,
  protocolVersion: "2025-06-18",
  clientCapabilities: {},
  clientInfo: { name: "esveo-thread-move", version: "1" },
  initializePayload: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "esveo-thread-move", version: "1" },
  },
  getClient: Effect.die("unused"),
});

const setup = (options: {
  readonly callerMode?: RuntimeMode;
  readonly folderEntries?: ReadonlyArray<string>;
}) =>
  Effect.gen(function* () {
    const moves: Array<{ threadId: ThreadId; target: ThreadWorkspaceDestination }> = [];
    const moved = yield* Deferred.make<void>();
    const turnEnded = yield* Deferred.make<void>();
    const warned = yield* Deferred.make<void>();
    const folderEntries = [...(options.folderEntries ?? [])];
    let callerRunning = true;
    const shell = (id: ThreadId) => ({
      ...McpToolAccessTestkit.liveThreadShell(id, {
        runtimeMode: id === caller ? (options.callerMode ?? "full-access") : "full-access",
        activeRunId: id === caller && callerRunning ? RunId.make("run:caller") : null,
      }),
      projectId: scratchProjectId,
      worktreePath: folderOf(id),
    });
    const layer = McpHttpServer.toolkitRegistration(EsveoThreadMoveToolkit, Handlers.layer).pipe(
      Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
      Layer.provide(NodeCrypto.layer),
      Layer.provide(
        Layer.mock(ProviderRegistry.ProviderRegistry)({ getProviders: Effect.succeed([]) }),
      ),
      Layer.provide(
        Layer.mock(ThreadManagement.ThreadManagementService)({
          getThreadShell: (id) => Effect.succeed(shell(id)),
          getProjectThreadRecords: (input) =>
            Effect.succeed({
              thread: { id: input.threadId, projectId: scratchProjectId },
            } as never),
          waitForThread: (input) =>
            Deferred.await(turnEnded).pipe(
              Effect.andThen(Effect.sync(() => (callerRunning = false))),
              Effect.as({ threadId: input.threadId, run: null, timedOut: false }),
            ),
          getThreadRecords: () => Effect.succeed({} as never),
          getWorkspaceMoveBlocker: () => Effect.succeed(null),
        }),
      ),
      Layer.provide(
        Layer.mock(ProjectService.ProjectService)({
          getById: (projectId) =>
            Effect.succeedSome({
              id: projectId,
              workspaceRoot: projectId === targetProjectId ? "/projects/target" : "/scratch",
              archivedAt: null,
            } as never),
        }),
      ),
      Layer.provide(
        Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({
          namedProjectsRoot: "/projects",
          isScratchProject: (projectId) => Effect.succeed(projectId === scratchProjectId),
        }),
      ),
      Layer.provide(
        FileSystem.layerNoop({
          readDirectory: () => Effect.sync(() => [...folderEntries]),
        }),
      ),
      Layer.provide(Path.layer),
      Layer.provide(
        Layer.mock(ThreadWorkspaceService.ThreadWorkspaceService)({
          moveWorkspace: (input) =>
            Effect.sync(() => moves.push(input)).pipe(
              Effect.andThen(Deferred.succeed(moved, undefined)),
              Effect.as({ projectId: targetProjectId, cwd: "/projects/target" }),
            ),
        }),
      ),
    );
    const services = yield* Layer.build(layer);
    const call = (args: Record<string, unknown>) =>
      Effect.flatMap(McpServer.McpServer, (server) =>
        server.callTool({ name: "t3_thread_move", arguments: args }),
      ).pipe(
        Effect.provideService(McpInvocationContext.McpInvocationContext, {
          environmentId: EnvironmentId.make("esveo-thread-move-environment"),
          requestNamespace: "esveo-thread-move-session",
          thread: {
            threadId: caller,
            providerSessionId: "esveo-thread-move-session",
            providerInstanceId: ProviderInstanceId.make("codex"),
          },
          client: undefined,
          issuedAt: 0,
          capabilities: new Set(["orchestration"] as const),
        }),
        Effect.provideService(McpSchema.McpServerClient, client),
        Effect.provide(services),
        Effect.provide(
          Logger.layer([
            Logger.make(({ logLevel }) => {
              if (logLevel === "Warn") Deferred.doneUnsafe(warned, Effect.void);
            }),
          ]),
        ),
      );
    return { call, moves, moved, turnEnded, warned, folderEntries };
  });

const failureOf = (result: McpSchema.CallToolResult) => {
  const text = result.content[0];
  return result.isError === true && text?.type === "text" ? JSON.parse(text.text) : undefined;
};

it.effect("needs a full-access caller, as creating a project does", () =>
  Effect.gen(function* () {
    const { call, moves } = yield* setup({ callerMode: "auto-accept-edits" });
    const result = yield* call({ threadId: other, to: "project", projectId: targetProjectId });
    expect(failureOf(result)).toMatchObject({ code: "capability_denied" });
    expect(moves).toEqual([]);
  }),
);

it.effect("refuses to leave a No project folder's files behind unless told to", () =>
  Effect.gen(function* () {
    const { call, moves } = yield* setup({ folderEntries: [".DS_Store", "notes.md"] });
    const args = { threadId: other, to: "project", projectId: targetProjectId };

    const refused = yield* call(args);
    expect(failureOf(refused)?.message).toContain('to: "new_project"');
    expect(moves).toEqual([]);

    const result = yield* call({ ...args, leaveFiles: true });
    expect(result.structuredContent).toEqual({
      projectId: targetProjectId,
      previousCwd: folderOf(other),
      cwd: "/projects/target",
      cwdChanged: true,
    });
    expect(moves).toEqual([
      { threadId: other, target: { type: "project", projectId: targetProjectId } },
    ]);
  }),
);

it.effect("moves the calling thread once its turn ends", () =>
  Effect.gen(function* () {
    const { call, moves, moved, turnEnded } = yield* setup({});
    const result = yield* call({ to: "project", projectId: targetProjectId });
    expect(result.structuredContent).toEqual({
      movesWhenTurnEnds: true,
      previousCwd: folderOf(caller),
      cwd: "/projects/target",
    });
    expect(moves).toEqual([]);

    yield* Deferred.succeed(turnEnded, undefined);
    yield* Deferred.await(moved);
    expect(moves).toEqual([
      { threadId: caller, target: { type: "project", projectId: targetProjectId } },
    ]);
  }),
);

it.effect("moves the calling thread where it was last asked to", () =>
  Effect.gen(function* () {
    const { call, moves, moved, turnEnded } = yield* setup({});
    yield* call({ to: "project", projectId: targetProjectId });
    yield* call({ to: "no_project" });
    yield* Deferred.succeed(turnEnded, undefined);
    yield* Deferred.await(moved);
    expect(moves).toEqual([{ threadId: caller, target: { type: "scratch" } }]);
  }),
);

it.effect("rechecks the No project folder when the turn ends", () =>
  Effect.gen(function* () {
    const { call, moves, turnEnded, warned, folderEntries } = yield* setup({});
    const result = yield* call({ to: "project", projectId: targetProjectId });
    expect(result.structuredContent).toMatchObject({ movesWhenTurnEnds: true });
    folderEntries.push("notes.md");
    yield* Deferred.succeed(turnEnded, undefined);
    yield* Deferred.await(warned);
    expect(moves).toEqual([]);
  }),
);

it.effect("refuses up front what the calling thread could not do after its turn", () =>
  Effect.gen(function* () {
    const { call } = yield* setup({});
    const result = yield* call({ to: "project_folder", path: "/projects/target" });
    expect(failureOf(result)).toMatchObject({ code: "invalid_request" });
  }),
);
