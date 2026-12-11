import type { EnvironmentId, OrchestrationV2Run, ScopedThreadRef } from "@t3tools/contracts";
import { announcedRun } from "@t3tools/client-runtime/state/thread-activity-announcement";
import { useGT } from "gt-react";
import { CornerDownLeftIcon } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";

import type { Thread } from "../../types";
import { useServerConfigs, useThreadVisibleTurnItems } from "../../state/entities";
import { ComposerBanner } from "../chat/ComposerBanner";
import { Button } from "../ui/button";
import { offeredNextSteps } from "./nextSteps.logic";
import { clearNextStepPassage, showNextStepPassage } from "./nextStepHighlight";

// Dismissed runs, shared by every mounted composer and kept across remounts. Run ids derive from
// thread ids, which can repeat across environments.
let dismissedKeys: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
const subscribeDismissed = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const readDismissed = () => dismissedKeys;

/**
 * Fork: the next steps the agent offered at the end of the thread's latest completed run, as
 * buttons above the composer. A click sends the step's message; the X hides them for that run.
 */
export function NextStepButtons(props: {
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef | null;
  readonly latestRun: Thread["latestRun"] | undefined;
  readonly runs: ReadonlyArray<OrchestrationV2Run>;
  /** False while the composer holds a draft or cannot send right now. */
  readonly available: boolean;
  readonly onSend: (message: string) => void;
}) {
  const gt = useGT();
  const enabled =
    useServerConfigs().get(props.environmentId)?.settings.nextStepButtonsEnabled === true;
  const run = announcedRun(props.latestRun ?? null, props.runs);
  const offered = enabled && props.available && run?.status === "completed";
  // Subscribed only once the run is over, so streaming never re-renders this.
  const items = useThreadVisibleTurnItems(offered ? props.threadRef : null);
  const dismissed = useSyncExternalStore(subscribeDismissed, readDismissed);
  const key = run === null ? null : `${props.environmentId}\u0000${run.runId}`;
  const shown =
    offered && run !== null && key !== null && !dismissed.has(key)
      ? offeredNextSteps(items, run.runId)
      : null;
  const visible = shown !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drops the CSS highlight a hovered button set on the reply when the buttons go away mid-hover
  useEffect(() => (visible ? clearNextStepPassage : undefined), [visible]);
  if (shown === null || key === null) return null;
  const { steps, replyId } = shown;
  const showPassage = (step: (typeof steps)[number]) => {
    if (replyId !== null) showNextStepPassage(replyId, step);
  };

  const dismiss = () => {
    dismissedKeys = new Set(dismissedKeys).add(key);
    for (const listener of listeners) listener();
  };

  return (
    <ComposerBanner.Attachment className="transition-opacity duration-150 ease-out starting:opacity-0 motion-reduce:transition-none">
      <ComposerBanner.Root role="toolbar" aria-label={gt`Suggested next steps`}>
        <ComposerBanner.Row>
          <ComposerBanner.Icon>
            <CornerDownLeftIcon />
          </ComposerBanner.Icon>
          <ComposerBanner.Content className="flex-wrap gap-1 py-0.5">
            {steps.map((step) => (
              <Button
                key={`${step.label}\u0000${step.message}`}
                type="button"
                size="xs"
                variant="outline"
                className="max-w-full"
                title={step.message}
                onPointerEnter={() => showPassage(step)}
                onPointerLeave={clearNextStepPassage}
                onFocus={() => showPassage(step)}
                onBlur={clearNextStepPassage}
                onClick={() => {
                  clearNextStepPassage();
                  props.onSend(step.message);
                }}
              >
                <span className="truncate">{step.label}</span>
              </Button>
            ))}
          </ComposerBanner.Content>
          <ComposerBanner.Actions>
            <ComposerBanner.Dismiss aria-label={gt`Hide suggested next steps`} onClick={dismiss} />
          </ComposerBanner.Actions>
        </ComposerBanner.Row>
      </ComposerBanner.Root>
    </ComposerBanner.Attachment>
  );
}
