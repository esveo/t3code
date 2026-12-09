import { ThreadId } from "@t3tools/contracts";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import { layerMemory as SqlitePersistenceMemory } from "../persistence/Sqlite.ts";
import { reportsAwayFrom, withCoordinatorAsParent } from "./forkCoordinatorLink.ts";

const id = ThreadId.make;

it.effect("a coordinator link replaces the thread that started a child", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`INSERT INTO fork_thread_coordinators (thread_id, coordinator_thread_id, updated_at)
      VALUES ('moved', 'adopter', '2026-12-09T00:00:00Z'),
             ('back', 'starter', '2026-12-09T00:00:00Z'),
             ('released', NULL, '2026-12-09T00:00:00Z')`;
    const parentOf = (threadId: string) =>
      withCoordinatorAsParent(sql, { threadId: id(threadId), parentThreadId: id("starter") }).pipe(
        Effect.map((thread) => thread.parentThreadId),
      );

    assert.strictEqual(yield* parentOf("moved"), "adopter");
    assert.strictEqual(yield* parentOf("released"), null);
    assert.strictEqual(yield* parentOf("unlinked"), "starter");

    const away = (threadId: string) => reportsAwayFrom(sql, id(threadId), id("starter"));
    assert.isTrue(yield* away("moved"));
    assert.isTrue(yield* away("released"));
    // Linked to its starter again, or never linked: the starter still hears about it.
    assert.isFalse(yield* away("back"));
    assert.isFalse(yield* away("unlinked"));
    assert.isFalse(yield* reportsAwayFrom(null, id("moved"), id("starter")));
  }).pipe(Effect.provide(SqlitePersistenceMemory)),
);
