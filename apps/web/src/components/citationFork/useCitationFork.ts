import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { ThreadStructureVisibleTurnItem } from "@t3tools/client-runtime/state/models";
import type { AssistantCitation, OrchestrationV2ProviderCapabilities } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useState } from "react";

import { formatAssistantCitationForComposer } from "~/composer-logic";
import { useComposerDraftStore } from "~/composerDraftStore";
import { m } from "~/i18n/messages";
import { newMessageId, newThreadId } from "~/lib/utils";
import { readThreadShell, readThreadTurnItems, waitForThreadShell } from "~/state/entities";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { useV2ItemSupport } from "~/state/v2ItemSupport";
import { buildThreadRouteParams } from "~/threadRoutes";
import { toastManager } from "../ui/toast";

const MAX_FORK_TITLE_LENGTH = 80;

/** The turn item of the cited reply, found in the thread the citation was taken from. */
export function findCitedReply(citation: AssistantCitation) {
  return readThreadTurnItems(scopeThreadRef(citation.environmentId, citation.threadId)).find(
    ({ item }) => item.type === "assistant_message" && item.messageId === citation.messageId,
  );
}

/** Mirrors `canForkProjectedAssistantItem`, which wants the streamed text this item leaves out. */
function canForkCitedReply(
  cited: ThreadStructureVisibleTurnItem,
  capabilities: OrchestrationV2ProviderCapabilities | undefined,
) {
  const { item } = cited;
  if (item.type !== "assistant_message" || item.runId === null || item.status !== "completed") {
    return false;
  }
  if (capabilities === undefined) return true;
  const canForkNatively =
    capabilities.threads.canForkThread &&
    capabilities.threads.canForkFromTurn &&
    capabilities.identity.nativeThreadIds === "strong";
  return canForkNatively || capabilities.context.supportsFullThreadHandoff;
}

/**
 * Fork: continues a citation in a new thread forked at the cited reply, so the side topic keeps
 * everything up to that point. Null when that reply cannot be forked.
 */
export function useCitationFork(
  citation: AssistantCitation,
  cited: ThreadStructureVisibleTurnItem,
) {
  const gt = useGT();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const { environmentId } = citation;
  const support = useV2ItemSupport({
    environmentId,
    sourceThreadId: cited.sourceThreadId,
    sourceItemId: cited.sourceItemId,
  });
  const forkFromRun = useAtomCommand(threadEnvironment.forkFromRun, { reportFailure: false });
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const runId = cited.item.runId;
  if (runId === null || !canForkCitedReply(cited, support.providerSession?.capabilities)) {
    return null;
  }

  const fail = (description: string) =>
    toastManager.add({ type: "error", title: gt`Could not continue in a new thread`, description });

  /**
   * With a comment the citation is sent right away, since the comment says what to do with it;
   * without one it waits in the new thread's composer. The user stays here, so one reply can
   * start several forks; a toast links to each.
   */
  const fork = async (comment = "", onCreated?: () => void): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      const sourceTitle = readThreadShell(
        scopeThreadRef(environmentId, citation.threadId),
      )?.title.trim();
      // Several forks of one thread tell apart by what each was asked.
      const title =
        comment.trim().split("\n")[0]?.slice(0, MAX_FORK_TITLE_LENGTH) ||
        (sourceTitle ? gt`${sourceTitle} fork` : undefined);
      const targetRef = scopeThreadRef(environmentId, newThreadId());
      const forked = await forkFromRun({
        environmentId,
        input: {
          sourceThreadId: cited.sourceThreadId,
          targetThreadId: targetRef.threadId,
          runId,
          ...(title ? { title } : {}),
        },
      });
      if (forked._tag === "Failure") {
        if (!isAtomCommandInterrupted(forked)) {
          fail(thrownErrorMessage(squashAtomCommandFailure(forked), m) ?? gt`The fork failed.`);
        }
        return;
      }
      if (!(await waitForThreadShell(targetRef))) {
        fail(
          gt`The fork was created but has not reached this window yet. Open it from the sidebar.`,
        );
        return;
      }
      // The citation keeps naming the source thread, so its chip leads back to where it came from.
      const text = formatAssistantCitationForComposer(citation, comment.trim());
      const target = readThreadShell(targetRef);
      const sent =
        comment.trim() !== "" &&
        target !== null &&
        (
          await startTurn({
            environmentId,
            input: {
              threadId: targetRef.threadId,
              message: {
                messageId: newMessageId(),
                role: "user",
                text: text.trim(),
                attachments: [],
              },
              runtimeMode: target.runtimeMode,
              interactionMode: "default",
              createdAt: new Date().toISOString(),
              resendUntilAnswered: true,
            },
          })
        )._tag === "Success";
      // An unsent citation, or one whose send failed, waits in the new thread's composer.
      if (!sent) useComposerDraftStore.getState().setPrompt(targetRef, text);
      onCreated?.();
      const toastId = toastManager.add({
        type: "success",
        title: sent ? gt`Started in a new thread` : gt`Citation waits in a new thread`,
        ...(title ? { description: title } : {}),
        actionProps: {
          children: gt`Open`,
          onClick: () => {
            toastManager.close(toastId);
            void navigate({
              to: "/$environmentId/$threadId",
              params: buildThreadRouteParams(targetRef),
            });
          },
        },
      });
    } finally {
      setBusy(false);
    }
  };

  return { busy, fork };
}
