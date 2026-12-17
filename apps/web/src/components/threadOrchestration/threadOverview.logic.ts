import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { msg } from "gt-react";

import type { CoordinatorOf } from "./childThreads.logic";
import {
  type ChildThreadGroup,
  type ChildThreadState,
  childThreadGroupOf,
  describeChildThread,
  resolveChildThreadState,
} from "@t3tools/shared/threadOrchestration";

export type ThreadOverviewGroupId = ChildThreadGroup;

/**
 * A thread under the coordinator: one it started or took over. Provider subagents list in
 * upstream's Subagents panel; one handed to a coordinator lists here as its thread.
 */
export interface ThreadOverviewEntry {
  readonly thread: EnvironmentThreadShell;
  readonly state: ChildThreadState;
  /** One line on what it is doing or needs, next to its state. */
  readonly detail: string;
  readonly updatedAt: string;
}

export interface ThreadOverviewGroup {
  readonly id: ThreadOverviewGroupId;
  readonly label: (typeof GROUPS)[number]["label"];
  readonly entries: ReadonlyArray<ThreadOverviewEntry>;
}

/** Finished threads split like the sidebar does: still active, or settled. */
function groupOf(entry: ThreadOverviewEntry): ThreadOverviewGroupId {
  return childThreadGroupOf(entry.state, entry.thread.settledOverride);
}

const GROUPS = [
  { id: "waiting", label: msg("Waiting on you") },
  { id: "review", label: msg("Ready for review") },
  { id: "working", label: msg("Working") },
  { id: "active", label: msg("Active") },
  { id: "settled", label: msg("Settled") },
] as const satisfies ReadonlyArray<{ readonly id: ThreadOverviewGroupId; readonly label: unknown }>;

/** The children of one coordinator. */
export function childThreadsOf(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  coordinator: Pick<EnvironmentThreadShell, "environmentId" | "id">,
  coordinatorOf: CoordinatorOf,
): ReadonlyArray<EnvironmentThreadShell> {
  return threads.filter(
    (thread) =>
      thread.environmentId === coordinator.environmentId &&
      thread.archivedAt === null &&
      coordinatorOf(thread) === coordinator.id,
  );
}

/** Every thread below the coordinator: its children, theirs, and so on. */
export function descendantThreadsOf(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  coordinator: Pick<EnvironmentThreadShell, "environmentId" | "id">,
  coordinatorOf: CoordinatorOf,
): ReadonlyArray<EnvironmentThreadShell> {
  const childrenOf = new Map<string, Array<EnvironmentThreadShell>>();
  for (const thread of threads) {
    if (thread.environmentId !== coordinator.environmentId || thread.archivedAt !== null) continue;
    const parentId = coordinatorOf(thread);
    if (parentId === null) continue;
    const siblings = childrenOf.get(parentId) ?? [];
    siblings.push(thread);
    childrenOf.set(parentId, siblings);
  }
  const found = new Map<string, EnvironmentThreadShell>();
  const queue: Array<string> = [coordinator.id];
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    for (const child of childrenOf.get(next) ?? []) {
      if (child.id === coordinator.id || found.has(child.id)) continue;
      found.set(child.id, child);
      queue.push(child.id);
    }
  }
  return [...found.values()];
}

export function threadOverviewEntries(
  children: ReadonlyArray<EnvironmentThreadShell>,
): ReadonlyArray<ThreadOverviewEntry> {
  return children.map((thread) => ({
    thread,
    state: resolveChildThreadState(thread.source),
    detail: describeChildThread(thread.source),
    updatedAt: thread.updatedAt,
  }));
}

/**
 * The overview's sections in the order the user acts on them: what blocks on
 * them first (a failure counts, it needs a decision), then running work, then
 * finished work waiting for review, then the rest: active before settled. Newest activity first
 * within a section; empty sections are left out.
 */
export function buildThreadOverview(
  entries: ReadonlyArray<ThreadOverviewEntry>,
): ReadonlyArray<ThreadOverviewGroup> {
  const byGroup = new Map<ThreadOverviewGroupId, ThreadOverviewEntry[]>();
  for (const entry of entries) {
    const group = groupOf(entry);
    const list = byGroup.get(group);
    if (list) list.push(entry);
    else byGroup.set(group, [entry]);
  }
  return GROUPS.flatMap((group) => {
    const list = byGroup.get(group.id);
    if (!list) return [];
    list.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    return [{ ...group, entries: list }];
  });
}

export function waitingEntries(
  entries: ReadonlyArray<ThreadOverviewEntry>,
): ReadonlyArray<ThreadOverviewEntry> {
  return entries.filter((entry) => groupOf(entry) === "waiting");
}

export function waitingThreadCount(entries: ReadonlyArray<ThreadOverviewEntry>): number {
  return waitingEntries(entries).length;
}
