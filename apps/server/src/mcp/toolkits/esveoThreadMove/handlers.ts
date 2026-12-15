import {
  OrchestratorMcpFailure,
  type OrchestrationV2ThreadShell,
  type ProjectId,
  type ThreadId,
  type ThreadWorkspaceDestination,
} from "@t3tools/contracts";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Cause from "effect/Cause";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FiberMap from "effect/FiberMap";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ManagedProjectFolders from "../../../project/ManagedProjectFolders.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as ThreadWorkspaceService from "../../../project/ThreadWorkspaceService.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { assertFullAccess, loadCaller, readThread, unavailable } from "../../threadAccess.ts";
import { EsveoThreadMoveToolkit, ThreadMoveTool } from "./tools.ts";

type Input = typeof ThreadMoveTool.parametersSchema.Type;
type Move =
  | { readonly type: "workspace"; readonly destination: ThreadWorkspaceDestination }
  | { readonly type: "promote" };

const invalid = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });
const refused = (error: ThreadWorkspaceService.ThreadWorkspaceError) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message: error.reason });

// A deferred move waits this long for the calling turn, then for a checkpoint save after it.
const TURN_WAIT = Duration.hours(6);
const CHECKPOINT_POLLS = 60;

// macOS writes these into any folder a user opens; they are not the thread's work.
const IGNORED_FILES = new Set([".DS_Store"]);

/**
 * Also checks up front what ThreadWorkspaceService would refuse regardless of the turn,
 * so a deferred move does not promise what it cannot do.
 */
const plan = Effect.fn("mcp.esveoThreadMove.plan")(function* (
  input: Input,
  shell: OrchestrationV2ThreadShell,
) {
  const projects = yield* ProjectService.ProjectService;
  const folders = yield* ManagedProjectFolders.ManagedProjectFolders;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const project = (projectId: ProjectId) =>
    projects.getById(projectId).pipe(
      Effect.map(Option.getOrUndefined),
      Effect.mapError(() => unavailable()),
    );
  const fromScratch = yield* folders.isScratchProject(shell.projectId);
  const previousCwd =
    shell.worktreePath ?? (yield* project(shell.projectId))?.workspaceRoot ?? null;
  // Where the thread will work, as far as is known before the move; null when it makes a folder.
  const scratchCwd = fromScratch ? shell.worktreePath : null;
  const required = <A>(value: A | undefined, name: string) =>
    value === undefined
      ? Effect.fail(invalid(`to: "${input.to}" needs \`${name}\`.`))
      : Effect.succeed(value);
  const absolutePath = Effect.gen(function* () {
    const raw = yield* required(input.path, "path");
    const expanded = expandHomePath(raw, yield* HostProcess.HomeDirectory);
    return path.isAbsolute(expanded)
      ? expanded
      : yield* invalid("`path` must be absolute on the thread's machine.");
  });
  const assertMovable =
    shell.lineage.relationshipToParent === "subagent" ||
    shell.handoff?.state === "pending" ||
    shell.handoff?.state === "departing" ||
    shell.handoff?.state === "departed"
      ? Effect.fail(invalid("This thread cannot change workspace."))
      : Effect.void;

  let move: Move;
  let cwd: string | null;
  switch (input.to) {
    case "project": {
      yield* assertMovable;
      const projectId = yield* required(input.projectId, "projectId");
      const target = yield* project(projectId);
      if (target === undefined || target.archivedAt != null) {
        return yield* invalid("The destination project is unavailable.");
      }
      move = { type: "workspace", destination: { type: "project", projectId } };
      cwd = (yield* folders.isScratchProject(projectId)) ? scratchCwd : target.workspaceRoot;
      break;
    }
    case "no_project":
      yield* assertMovable;
      move = { type: "workspace", destination: { type: "scratch" } };
      cwd = scratchCwd;
      break;
    case "new_project":
      if (!fromScratch || shell.worktreePath === null) {
        return yield* invalid("Only a No project thread with its own folder can become a project.");
      }
      move = { type: "promote" };
      cwd = previousCwd;
      break;
    case "folder": {
      yield* assertMovable;
      const requested = yield* absolutePath;
      cwd = yield* fileSystem
        .realPath(requested)
        .pipe(Effect.mapError(() => invalid(`The folder is unavailable: ${requested}`)));
      move = { type: "workspace", destination: { type: "directory", path: cwd } };
      break;
    }
    case "project_folder": {
      yield* assertMovable;
      if (fromScratch || shell.worktreePath !== null) {
        return yield* invalid("This thread does not use the project folder.");
      }
      cwd = yield* absolutePath;
      move = { type: "workspace", destination: { type: "project-directory", path: cwd } };
      break;
    }
  }

  // A No project folder belongs to its thread; leaving it would strand the thread's files.
  if (
    fromScratch &&
    shell.worktreePath !== null &&
    cwd !== shell.worktreePath &&
    input.leaveFiles !== true
  ) {
    const entries = yield* fileSystem
      .readDirectory(shell.worktreePath)
      .pipe(
        Effect.catch((error) =>
          error.reason._tag === "NotFound"
            ? Effect.succeed<ReadonlyArray<string>>([])
            : Effect.fail(unavailable()),
        ),
      );
    if (entries.some((entry) => !IGNORED_FILES.has(entry))) {
      return yield* invalid(
        `The thread's No project folder ${shell.worktreePath} has files it would leave behind. Use to: "new_project" to make that folder a project. To use another project, copy the files there first, then pass leaveFiles: true.`,
      );
    }
  }
  return { move, previousCwd, cwd };
});

const perform = Effect.fn("mcp.esveoThreadMove.perform")(function* (
  threadId: ThreadId,
  move: Move,
  previousCwd: string | null,
) {
  const workspace = yield* ThreadWorkspaceService.ThreadWorkspaceService;
  if (move.type === "promote") {
    const { projectId } = yield* workspace.promote({ threadId }).pipe(Effect.mapError(refused));
    const projects = yield* ProjectService.ProjectService;
    const project = yield* projects.getById(projectId).pipe(Effect.orElseSucceed(Option.none));
    const cwd = Option.getOrUndefined(project)?.workspaceRoot ?? previousCwd ?? "";
    return { projectId, previousCwd, cwd, cwdChanged: cwd !== previousCwd };
  }
  const moved = yield* workspace
    .moveWorkspace({ threadId, target: move.destination })
    .pipe(Effect.mapError(refused));
  return { ...moved, previousCwd, cwdChanged: moved.cwd !== previousCwd };
});

/**
 * The calling thread cannot move while its own turn runs. Its move waits for the turn,
 * then for a checkpoint save after it, and gives up when a new turn starts first.
 */
const moveAfterTurn = Effect.fn("mcp.esveoThreadMove.afterTurn")(function* (
  input: Input,
  shell: OrchestrationV2ThreadShell,
  runId: NonNullable<OrchestrationV2ThreadShell["activeRunId"]>,
) {
  const threads = yield* ThreadManagement.ThreadManagementService;
  const waited = yield* threads.waitForThread({
    projectId: shell.projectId,
    threadId: shell.id,
    runId,
    timeoutMs: Duration.toMillis(TURN_WAIT),
  });
  if (waited.timedOut) return yield* Effect.logWarning("esveo-thread-move.turn-wait-timed-out");
  for (let poll = 0; poll < CHECKPOINT_POLLS; poll++) {
    const records = yield* threads.getThreadRecords(shell.id, ["runs", "runtimeRequests"], {
      turnItemTypes: [],
    });
    const blocker = yield* threads.getWorkspaceMoveBlocker(records);
    if (blocker === "unfinished-work") {
      return yield* Effect.logWarning("esveo-thread-move.new-turn-started");
    }
    if (blocker === null) {
      // The turn has ended, so only the modes are rechecked, not a live run.
      const context = yield* loadCaller();
      yield* assertFullAccess(context, "Moving a thread needs full access.");
      const { move, previousCwd } = yield* plan(input, context.caller ?? shell);
      return yield* perform(shell.id, move, previousCwd);
    }
    yield* Effect.sleep(Duration.seconds(1));
  }
  return yield* Effect.logWarning("esveo-thread-move.checkpoint-wait-timed-out");
});

export const layer = McpToolAccess.toLayer(
  EsveoThreadMoveToolkit,
  Effect.gen(function* () {
    // One waiting move per thread: a newer request replaces the older one.
    const deferredMoves = yield* FiberMap.make<ThreadId>();
    return {
      t3_thread_move: McpToolAccess.writesEnvironment((input) =>
        Effect.gen(function* () {
          const { threads, projection, caller } = yield* readThread(input.threadId);
          const shell = yield* threads
            .getThreadShell(projection.thread.id)
            .pipe(Effect.mapError(() => unavailable()));
          if (shell === null || shell.deletedAt !== null) {
            return yield* new OrchestratorMcpFailure({
              code: "thread_not_found",
              message: "The thread was not found.",
            });
          }
          const { move, previousCwd, cwd } = yield* plan(input, shell);
          if (caller?.id === shell.id && shell.activeRunId !== null) {
            yield* FiberMap.run(
              deferredMoves,
              shell.id,
              moveAfterTurn(input, shell, shell.activeRunId).pipe(
                Effect.catchCause((cause) =>
                  Cause.hasInterruptsOnly(cause)
                    ? Effect.void
                    : Effect.logWarning("esveo-thread-move.deferred-move-failed", cause),
                ),
                Effect.annotateLogs({ threadId: shell.id }),
              ),
            );
            return { movesWhenTurnEnds: true as const, previousCwd, cwd };
          }
          return yield* perform(shell.id, move, previousCwd);
        }),
      ),
    };
  }),
);
