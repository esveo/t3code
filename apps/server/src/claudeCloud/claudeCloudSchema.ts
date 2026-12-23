/** Fork: what the Claude cloud session mirror remembers (ClaudeCloudSessions.ts). */
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export const ensureClaudeCloudSchema = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // How far the recorded turn items were searched for launches, as their rowid.
  yield* sql`
    CREATE TABLE IF NOT EXISTS fork_claude_cloud_scan (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      last_rowid INTEGER NOT NULL
    )
  `;
  // Items the search passed while they still ran, so their result is read once it is there.
  yield* sql`
    CREATE TABLE IF NOT EXISTS fork_claude_cloud_pending (turn_item_id TEXT PRIMARY KEY)
  `;
  // Triggers a thread created, and single runs it started of a trigger that is not its own.
  yield* sql`
    CREATE TABLE IF NOT EXISTS fork_claude_cloud_triggers (
      launch_id TEXT PRIMARY KEY,
      trigger_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      turn_item_id TEXT NOT NULL,
      title TEXT,
      recurring INTEGER NOT NULL,
      enabled INTEGER NOT NULL,
      due_at INTEGER NOT NULL,
      runs_from INTEGER,
      runs_until INTEGER,
      closed INTEGER NOT NULL DEFAULT 0
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS fork_claude_cloud_sessions (
      session_id TEXT PRIMARY KEY,
      trigger_id TEXT,
      thread_id TEXT NOT NULL,
      turn_item_id TEXT NOT NULL,
      child_thread_id TEXT NOT NULL,
      root_node_id TEXT NOT NULL,
      adopted INTEGER NOT NULL,
      title TEXT,
      last_sequence INTEGER NOT NULL DEFAULT 0,
      last_event_at TEXT,
      closed INTEGER NOT NULL DEFAULT 0
    )
  `;
});
