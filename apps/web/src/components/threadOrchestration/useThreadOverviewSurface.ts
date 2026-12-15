import type { ScopedThreadRef } from "@t3tools/contracts";
import { useCallback } from "react";

import { useRightPanelStore } from "~/rightPanelStore";
import { useThreadShell } from "~/state/entities";
import { useThreadShells } from "~/state/esveoThreadShells";
import { useCoordinatorOf } from "./coordinatorLinks";
import { waitingThreadCount } from "./threadOverview.logic";
import { useThreadOverviewEntries } from "./useThreadOverviewEntries";

/**
 * Fork: whether the thread overview can open for this thread, how many of its
 * threads wait on the user, and the opener. Any thread that does not report
 * to a coordinator has it, empty until it has threads.
 */
export function useThreadOverviewSurface(threadRef: ScopedThreadRef | null) {
  const threads = useThreadShells();
  const thread = useThreadShell(threadRef);
  const coordinatorOf = useCoordinatorOf(threads);
  const children = useThreadOverviewEntries(threadRef);
  const available =
    threadRef !== null &&
    (children.length > 0 || (thread !== null && coordinatorOf(thread) === null));
  const open = useCallback(() => {
    if (!threadRef || !available) return;
    useRightPanelStore.getState().open(threadRef, "thread-overview");
  }, [available, threadRef]);
  return { available, waitingCount: waitingThreadCount(children), open };
}
