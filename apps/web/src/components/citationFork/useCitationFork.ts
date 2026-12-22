import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  isAtomCommandOutcomeUnknown,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { ThreadStructureVisibleTurnItem } from "@t3tools/client-runtime/state/models";
import {
  type AssistantCitation,
  type EnvironmentId,
  type OrchestrationV2ProviderCapabilities,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { useEffect, useState } from "react";

import { formatAssistantCitationForComposer } from "~/composer-logic";
import { useComposerDraftStore } from "~/composerDraftStore";
import { isMacPlatform, newMessageId, newThreadId } from "~/lib/utils";
import { readThreadShell, readThreadTurnItems, waitForThreadShell } from "~/state/entities";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readEnvironmentProviders } from "~/state/environments";
import { environmentThreadDetails, threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { buildThreadRouteParams } from "~/threadRoutes";
import { toastManager } from "../ui/toast";
import {
  citationForkTitle,
  citationTargetKeys,
  NO_TARGET_KEYS,
  resolveCitationTarget,
  type CitationTarget,
  type CitationTargetKeys,
  type ClickKeys,
} from "./citationTarget.logic";
import { citationTargetKey, preselectCitationTarget } from "./citationTargetHandoff";

/** The turn item of the cited reply, found in the thread the citation was taken from. */
export function findCitedReply(citation: AssistantCitation) {
  return readThreadTurnItems(scopeThreadRef(citation.environmentId, citation.threadId)).find(
    ({ item }) => item.type === "assistant_message" && item.messageId === citation.messageId,
  );
}

function canForkNatively(capabilities: OrchestrationV2ProviderCapabilities) {
  return (
    capabilities.threads.canForkThread &&
    capabilities.threads.canForkFromTurn &&
    capabilities.identity.nativeThreadIds === "strong"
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
  return canForkNatively(capabilities) || capabilities.context.supportsFullThreadHandoff;
}

/** The cited reply's run and provider thread, from the quiet thread its item came from. */
function readCitedReplySupport(
  environmentId: EnvironmentId,
  cited: ThreadStructureVisibleTurnItem,
) {
  const projection = appAtomRegistry.get(
    environmentThreadDetails.quietThreadAtom(scopeThreadRef(environmentId, cited.sourceThreadId)),
  )?.projection;
  if (!projection) return null;
  const { item } = cited;
  const run = projection.runs.find((candidate) => candidate.id === item.runId) ?? null;
  const providerThread =
    item.providerThreadId == null
      ? null
      : (projection.providerThreads.find((candidate) => candidate.id === item.providerThreadId) ??
        null);
  const providerSession =
    providerThread?.providerSessionId == null
      ? null
      : (projection.providerSessions.find(
          (candidate) => candidate.id === providerThread.providerSessionId,
        ) ?? null);
  return { run, providerThread, providerSession };
}

export interface CitationForkRequest {
  readonly comment: string;
  /** What the new thread's title starts with: the reply's button label or the comment. */
  readonly answer: string;
  readonly compact: boolean;
  readonly onCreated?: () => void;
}

export type CitationForkTarget = ReturnType<typeof useCitationForkTarget>;

/**
 * Fork: where a citation goes, picked in a menu or by holding Cmd/Ctrl (Shift to compact), and
 * the fork that continues it in a new thread at the cited reply. A target is used once.
 */
export function useCitationForkTarget(input: {
  readonly threadRef: ScopedThreadRef;
  readonly citation: AssistantCitation | null;
  /** Read once on mount, so a preselected target is used by one editor only. */
  readonly initial?: () => CitationTarget;
  /** Upstream's side chat, offered as a target where the thread can start one. */
  readonly sideChat?: ((citation: AssistantCitation) => boolean) | undefined;
}) {
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const [running, setRunning] = useState(0);
  const citation = input.citation;
  const citationKey = citation ? citationTargetKey(citation) : null;
  // The pick belongs to its selection; another selection starts here again.
  const [pickedFor, setPickedFor] = useState(() => ({
    key: citationKey,
    target: input.initial?.() ?? ("here" as CitationTarget),
  }));
  const picked = pickedFor.key === citationKey ? pickedFor.target : "here";
  const setPicked = (target: CitationTarget) => setPickedFor({ key: citationKey, target });
  const [keys, setKeys] = useState<CitationTargetKeys>(NO_TARGET_KEYS);
  const { environmentId } = input.threadRef;
  const cited = citation ? findCitedReply(citation) : undefined;
  // Read when the selection renders instead of subscribed, so an idle toolbar costs nothing.
  const support = cited ? readCitedReplySupport(environmentId, cited) : null;
  const providers = readEnvironmentProviders(environmentId);
  const forkFromRun = useAtomCommand(threadEnvironment.forkFromRun, { reportFailure: false });
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const confirmTurn = useAtomCommand(threadEnvironment.confirmSideChatTurn, {
    reportFailure: false,
  });

  const capabilities = support?.providerSession?.capabilities;
  const runId = cited?.item.runId ?? null;
  const canFork =
    citation !== null &&
    cited !== undefined &&
    runId !== null &&
    canForkCitedReply(cited, capabilities);
  // The server decides on the fork's first turn; a strong native thread is what it forks from.
  const forksNatively =
    capabilities !== undefined &&
    canForkNatively(capabilities) &&
    support?.providerThread?.nativeThreadRef?.strength === "strong";
  const providerCompacts =
    providers
      ?.find((provider) => provider.instanceId === support?.run?.providerInstanceId)
      ?.slashCommands.some((command) => command.name === "compact") ?? false;
  const compactUnavailableReason = !providerCompacts
    ? gt`This provider cannot compact a conversation.`
    : !forksNatively
      ? gt`This reply forks as a summary, so there is nothing to compact.`
      : null;
  const canCompact = compactUnavailableReason === null;
  const sideChat = input.sideChat;
  const canSideChat = citation !== null && sideChat !== undefined;
  const isMac = isMacPlatform(navigator.platform);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follows held modifier keys on the window while a citation can fork, so the target icon switches live
  useEffect(() => {
    if (!canFork) return;
    const follow = (event: ClickKeys) => {
      const next = citationTargetKeys(event, isMac);
      setKeys((held) => (held.primary === next.primary && held.shift === next.shift ? held : next));
    };
    const release = () => setKeys(NO_TARGET_KEYS);
    // Capture: the comment editor stops its key events from bubbling.
    window.addEventListener("keydown", follow, true);
    window.addEventListener("keyup", follow, true);
    // Keys held since before the selection show up with the next pointer move.
    window.addEventListener("pointermove", follow, true);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", follow, true);
      window.removeEventListener("keyup", follow, true);
      window.removeEventListener("pointermove", follow, true);
      window.removeEventListener("blur", release);
      release();
    };
  }, [canFork, isMac]);

  const target = resolveCitationTarget({ picked, keys, canFork, canCompact, canSideChat });

  /** The target for this action, read from the click's keys when there is one; resets to here. */
  const take = (event?: ClickKeys): CitationTarget => {
    const used = resolveCitationTarget({
      picked,
      keys: event ? citationTargetKeys(event, isMac) : keys,
      canFork,
      canCompact,
      canSideChat,
    });
    setPicked("here");
    return used;
  };

  const fail = (description: string) =>
    toastManager.add({ type: "error", title: gt`Could not continue in a new thread`, description });

  /**
   * With a comment the citation is sent right away, since the comment says what to do with it;
   * without one it waits in the new thread's composer. The user stays here, so one reply can
   * start several forks; a toast links to each.
   */
  const fork = async (request: CitationForkRequest): Promise<void> => {
    if (!canFork || citation === null || cited === undefined || runId === null) return;
    setRunning((count) => count + 1);
    const createFork = async () => {
      const comment = request.comment.trim();
      const compact = request.compact && canCompact;
      const sourceTitle = readThreadShell(
        scopeThreadRef(environmentId, citation.threadId),
      )?.title.trim();
      const title =
        citationForkTitle({ answer: request.answer, sourceTitle }) ??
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
          fail(
            thrownErrorMessage(squashAtomCommandFailure(forked), messages) ?? gt`The fork failed.`,
          );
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
      const text = formatAssistantCitationForComposer(citation, comment);
      const target = readThreadShell(targetRef);
      const send = async (messageText: string, queue: boolean) => {
        if (target === null) return false;
        const messageId = newMessageId();
        const turn = await startTurn({
          environmentId,
          input: {
            threadId: targetRef.threadId,
            message: { messageId, role: "user", text: messageText, attachments: [] },
            runtimeMode: target.runtimeMode,
            interactionMode: "default",
            createdAt: new Date().toISOString(),
            ...(queue ? { dispatchMode: "queue" as const } : {}),
          },
        });
        if (turn._tag === "Success") return true;
        if (!isAtomCommandOutcomeUnknown(turn)) return false;
        // The reply was lost: a citation that did land must not come back as a draft.
        const landed = await confirmTurn({
          environmentId,
          input: { threadId: targetRef.threadId, messageId },
        });
        return landed._tag === "Success" && landed.value;
      };
      const compacting = compact && (await send("/compact", false));
      if (compact && !compacting) fail(gt`The new thread could not be compacted.`);
      // The citation queues behind /compact, since steering into a compaction is rejected.
      const sent = comment !== "" && (await send(text.trim(), compacting));
      // An unsent citation, or one whose send failed, waits in the new thread's composer.
      if (!sent) useComposerDraftStore.getState().setPrompt(targetRef, text);
      request.onCreated?.();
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
    };
    await createFork().finally(() => setRunning((count) => count - 1));
  };

  /**
   * Cite opens the comment editor, which picks this click's target up; the side chat opens its
   * own composer instead, so the caller sends the citation there. Returns the target used.
   */
  const preselect = (event: ClickKeys): CitationTarget => {
    if (citation === null) return "here";
    const used = take(event);
    if (used !== "sideChat") preselectCitationTarget(citation, used);
    return used;
  };

  /** A quick reply forks and sends right away, unless it goes here. True when it forked. */
  const reply = (
    quickReply: { readonly comment: string; readonly label: string },
    event: ClickKeys,
    here: (comment: string) => unknown,
  ): boolean => {
    const used = take(event);
    if (used === "here" || citation === null) {
      here(quickReply.comment);
      return false;
    }
    if (used === "sideChat") {
      return sideChat?.({ ...citation, comment: quickReply.comment }) === true;
    }
    void fork({
      comment: quickReply.comment,
      answer: quickReply.label,
      compact: used === "compact",
    });
    return true;
  };

  return {
    busy: running > 0,
    canFork,
    canCompact,
    canSideChat,
    compactUnavailableReason,
    isMac,
    target,
    picked,
    pick: setPicked,
    take,
    fork,
    preselect,
    reply,
  };
}
