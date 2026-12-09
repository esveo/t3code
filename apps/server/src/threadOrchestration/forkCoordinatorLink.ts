/**
 * Fork: the coordinator link of one thread, read straight from
 * `fork_thread_coordinators` for upstream code that sits below the
 * ThreadCoordinators service (the orchestrator) or reads it optionally (the
 * thread tools). See ThreadCoordinators.ts for what a link means.
 */
import type { ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";

/**
 * The thread's link: a coordinator, null when it was released, undefined
 * without a link. Undefined too without a database (tests) or when the read
 * fails, so callers fall back to the lineage.
 */
export const readCoordinatorLink = (
  sql: SqlClient.SqlClient | null,
  threadId: ThreadId,
): Effect.Effect<ThreadId | null | undefined> =>
  sql === null
    ? Effect.succeed(undefined)
    : sql<{ readonly coordinator_thread_id: string | null }>`
        SELECT coordinator_thread_id FROM fork_thread_coordinators WHERE thread_id = ${threadId}
      `.pipe(
        Effect.map((rows) =>
          rows[0] === undefined ? undefined : (rows[0].coordinator_thread_id as ThreadId | null),
        ),
        Effect.catchCause((cause) =>
          Effect.logWarning("fork coordinator link read skipped", { threadId, cause }).pipe(
            Effect.as(undefined),
          ),
        ),
      );

/**
 * Whether a link moved the thread away from `parentThreadId`, the thread that
 * started it: it then reports to its coordinator (or to nobody), and the
 * starter is owed nothing more.
 */
export const reportsAwayFrom = (
  sql: SqlClient.SqlClient | null,
  threadId: ThreadId,
  parentThreadId: ThreadId,
): Effect.Effect<boolean> =>
  Effect.map(
    readCoordinatorLink(sql, threadId),
    (link) => link !== undefined && link !== parentThreadId,
  );

/**
 * `parentThreadId` as the thread tools report it: the coordinator a link put
 * the thread under (null once released), else the thread that started it.
 */
export const withCoordinatorAsParent = <T extends { readonly threadId: ThreadId }>(
  sql: SqlClient.SqlClient | null,
  thread: T & { readonly parentThreadId: ThreadId | null },
): Effect.Effect<T & { readonly parentThreadId: ThreadId | null }> =>
  Effect.map(readCoordinatorLink(sql, thread.threadId), (link) =>
    link === undefined ? thread : { ...thread, parentThreadId: link },
  );
