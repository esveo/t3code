import { mSource } from "gt-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { EnvironmentId, ThreadId, type ContextMenuItem } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { parentThreadCandidates, withThreadParentMenuItems } from "./threadParent.logic";

const ENV = EnvironmentId.make("env-1");
const thread = (
  id: string,
  overrides: Partial<EnvironmentThreadShell> & { parentThreadId?: ThreadId } = {},
): EnvironmentThreadShell =>
  ({
    id: ThreadId.make(id),
    environmentId: ENV,
    archivedAt: null,
    updatedAt: "2026-09-23T10:00:00.000Z",
    source: { lineage: { relationshipToParent: null }, creationSource: "web" },
    ...overrides,
  }) as EnvironmentThreadShell;
// The coordinator links, as the tests' `parentThreadId`.
const coordinatorOf = (shell: object) =>
  (shell as { parentThreadId?: ThreadId }).parentThreadId ?? null;

describe("parentThreadCandidates", () => {
  it("offers open top-level threads of the environment, coordinators first", () => {
    const analysis = thread("analysis");
    const coordinator = thread("coordinator", { updatedAt: "2026-09-23T08:00:00.000Z" });
    const recent = thread("recent", { updatedAt: "2026-09-23T12:00:00.000Z" });
    const child = thread("child", { parentThreadId: coordinator.id });
    const archived = thread("archived", { archivedAt: "2026-09-22T10:00:00.000Z" });
    const elsewhere = thread("elsewhere", { environmentId: EnvironmentId.make("env-2") });
    const candidates = parentThreadCandidates(
      [analysis, coordinator, recent, child, archived, elsewhere],
      analysis,
      coordinatorOf,
    );
    expect(candidates.map((candidate) => candidate.id)).toEqual(["coordinator", "recent"]);
    // A child can move, but not to the coordinator it already has.
    expect(
      parentThreadCandidates([analysis, coordinator, recent, child], child, coordinatorOf),
    ).toEqual([recent, analysis]);
  });

  it("offers nothing to a thread that coordinates threads of its own", () => {
    const coordinator = thread("coordinator");
    const child = thread("child", { parentThreadId: coordinator.id });
    expect(
      parentThreadCandidates([coordinator, child, thread("other")], coordinator, coordinatorOf),
    ).toEqual([]);
  });

  it("still offers coordinators to a thread whose only children are its own delegated tasks", () => {
    const worker = thread("worker");
    const task = thread("task", {
      parentThreadId: worker.id,
      source: {
        lineage: { relationshipToParent: "subagent", parentThreadId: worker.id },
        creationSource: "mcp",
      } as EnvironmentThreadShell["source"],
    });
    const other = thread("other");
    expect(parentThreadCandidates([worker, task, other], worker, coordinatorOf)).toEqual([other]);
  });
});

describe("withThreadParentMenuItems", () => {
  const items: ReadonlyArray<ContextMenuItem> = [
    { id: "rename", label: "Rename" },
    { id: "copy", label: "Copy" },
  ];
  const ids = (state: Parameters<typeof withThreadParentMenuItems>[1]) =>
    withThreadParentMenuItems(items, state, mSource).map((item) => item.id);

  it("adds assign before Copy, except for a coordinator", () => {
    expect(ids({ hasParent: false, hasChildren: false })).toEqual([
      "rename",
      "assign-parent",
      "copy",
    ]);
    expect(ids({ hasParent: false, hasChildren: true })).toEqual(["rename", "copy"]);
  });

  it("lets a child move or be detached", () => {
    expect(ids({ hasParent: true, hasChildren: false })).toEqual([
      "rename",
      "assign-parent",
      "detach-parent",
      "copy",
    ]);
  });
});
