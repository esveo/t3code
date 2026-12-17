import type { ScopedThreadRef } from "@t3tools/contracts";

import { useThreadShells } from "~/state/esveoThreadShells";
import { useCoordinatorOf } from "./coordinatorLinks";
import {
  childThreadsOf,
  type ThreadOverviewEntry,
  threadOverviewEntries,
} from "./threadOverview.logic";

/** Fork: what the threads panel lists for a thread: the threads it coordinates. */
export function useThreadOverviewEntries(
  threadRef: ScopedThreadRef | null,
): ReadonlyArray<ThreadOverviewEntry> {
  const threads = useThreadShells();
  const coordinatorOf = useCoordinatorOf(threads);
  if (!threadRef) return [];
  const parent = { environmentId: threadRef.environmentId, id: threadRef.threadId };
  return threadOverviewEntries(childThreadsOf(threads, parent, coordinatorOf));
}
