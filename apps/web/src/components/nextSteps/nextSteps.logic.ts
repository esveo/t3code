import type { OrchestrationV2ProjectedTurnItem, RunId } from "@t3tools/contracts";
import type { NextStep } from "@t3tools/shared/esveoNextSteps";
import { nextStepsFromToolItem } from "@t3tools/shared/toolOutput";

/**
 * The next steps the run offered last, and the run's final reply they refer to, read from the
 * end of the timeline. Its own items sit at the end, so the scan stops at an earlier run's item.
 */
export function offeredNextSteps(
  items: ReadonlyArray<OrchestrationV2ProjectedTurnItem>,
  runId: RunId,
): { readonly steps: ReadonlyArray<NextStep>; readonly replyId: string | null } | null {
  let seenRun = false;
  let replyId: string | null = null;
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const { item } = items[index]!;
    if (item.runId !== runId) {
      if (seenRun) break;
      continue;
    }
    seenRun = true;
    if (item.type === "assistant_message") {
      replyId ??= item.messageId;
      continue;
    }
    if (item.type !== "dynamic_tool" || item.status !== "completed") continue;
    const steps = nextStepsFromToolItem(item);
    if (steps !== undefined) return { steps, replyId };
  }
  return null;
}
