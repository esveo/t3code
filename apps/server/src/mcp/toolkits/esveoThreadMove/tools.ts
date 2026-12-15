/** Fork: lets agents move a thread between projects and folders, as the thread menu does. */
import {
  OrchestratorMcpEnvironmentTarget,
  OrchestratorMcpFailure,
  ProjectId,
  ThreadId,
  TrimmedNonEmptyString,
} from "@t3tools/contracts";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/ai";

import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ManagedProjectFolders from "../../../project/ManagedProjectFolders.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as ThreadWorkspaceService from "../../../project/ThreadWorkspaceService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

export const ThreadMoveTool = Tool.make("t3_thread_move", {
  description:
    "Move a thread. Omit `threadId` for this thread. project: into `projectId`. no_project: into No project. new_project: a No project thread's own folder becomes a project, files stay. folder: work in `path`. project_folder: point its project at `path` when the project folder is missing. Refused while the thread works; this thread moves when the turn ends. Refused if its No project folder has files it would leave, unless `leaveFiles`.",
  parameters: Schema.Struct({
    environmentId: OrchestratorMcpEnvironmentTarget,
    threadId: Schema.optional(ThreadId),
    to: Schema.Literals(["project", "no_project", "new_project", "folder", "project_folder"]),
    projectId: Schema.optional(ProjectId),
    path: Schema.optional(TrimmedNonEmptyString),
    leaveFiles: Schema.optional(Schema.Boolean),
  }),
  success: Schema.Union([
    Schema.Struct({
      projectId: ProjectId,
      previousCwd: Schema.NullOr(Schema.String),
      cwd: Schema.String,
      cwdChanged: Schema.Boolean,
    }),
    Schema.Struct({
      movesWhenTurnEnds: Schema.Literal(true),
      previousCwd: Schema.NullOr(Schema.String),
      // Null when the move creates the folder.
      cwd: Schema.NullOr(Schema.String),
    }),
  ]),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ThreadWorkspaceService.ThreadWorkspaceService,
    ProjectService.ProjectService,
    ManagedProjectFolders.ManagedProjectFolders,
    FileSystem.FileSystem,
    Path.Path,
    SecureRandom.SecureRandom,
  ],
})
  .annotate(Tool.Title, "Move a thread")
  .annotate(Tool.Destructive, true)
  .annotate(Tool.Idempotent, false);

export const EsveoThreadMoveToolkit = Toolkit.make(ThreadMoveTool);
