import type { OrchestrationV2ProjectedTurnItem, RunId } from "@t3tools/contracts";
import type { NextStep } from "@t3tools/shared/esveoNextSteps";
import { nextStepsFromToolItem } from "@t3tools/shared/toolOutput";

/**
 * The next steps the run offered last, and where their passages may be, best first: the run's
 * replies after the call (or its reply before it, when the agent wrote that first), then the
 * agent's reply of the run before, which "do 1 and 2" may point back to. Read from the end of
 * the timeline, where the run's own items sit.
 */
export function offeredNextSteps(
  items: ReadonlyArray<OrchestrationV2ProjectedTurnItem>,
  runId: RunId,
): {
  readonly steps: ReadonlyArray<NextStep>;
  readonly replyGroups: ReadonlyArray<ReadonlyArray<string>>;
} | null {
  let seenRun = false;
  let steps: ReadonlyArray<NextStep> | undefined;
  const runReplies: string[] = [];
  let earlierReply: string | null = null;
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const { item } = items[index]!;
    if (item.runId !== runId) {
      if (!seenRun) continue;
      if (steps === undefined) break;
      if (item.type === "assistant_message") {
        earlierReply = item.messageId;
        break;
      }
      continue;
    }
    seenRun = true;
    if (item.type === "assistant_message") {
      // Before the call, only the reply right before it counts.
      if (steps === undefined || runReplies.length === 0) runReplies.push(item.messageId);
      continue;
    }
    if (steps === undefined && item.type === "dynamic_tool" && item.status === "completed") {
      steps = nextStepsFromToolItem(item);
    }
  }
  if (steps === undefined) return null;
  return { steps, replyGroups: [runReplies, ...(earlierReply === null ? [] : [[earlierReply]])] };
}
