import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { CITATION_REPLIES_MAX_CONTEXT_LENGTH, type ScopedThreadRef } from "@t3tools/contracts";
import { useGT, useLocale } from "gt-react";
import { CheckIcon, LightbulbIcon, XIcon } from "lucide-react";
import {
  Fragment,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";

import { useClientSettings } from "~/hooks/useSettings";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";
import { GroupSeparator } from "../ui/group";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import { suggestCitationReplies } from "./citationRepliesState";

/** Suggested replies widen the pill after it was placed; shift it back inside the window. */
function keepPillInWindow(button: HTMLButtonElement | null) {
  const pill = button?.parentElement;
  if (!pill) return;
  const rect = pill.getBoundingClientRect();
  if (rect.right > window.innerWidth - 8) {
    pill.style.left = `${Math.max(8, window.innerWidth - rect.width - 8)}px`;
  }
}

/** The reply's text around the selection, with its line breaks, as context for the model. */
function contextAround(source: HTMLElement, selection: string): string {
  const text = source.innerText;
  if (text.length <= CITATION_REPLIES_MAX_CONTEXT_LENGTH) return text;
  const at = Math.max(0, text.indexOf(selection.slice(0, 200)));
  // Most of the window before the selection: that is where the agent explains what it asks.
  const start = Math.max(
    0,
    Math.min(
      at - Math.floor(CITATION_REPLIES_MAX_CONTEXT_LENGTH * 0.75),
      text.length - CITATION_REPLIES_MAX_CONTEXT_LENGTH,
    ),
  );
  return text.slice(start, start + CITATION_REPLIES_MAX_CONTEXT_LENGTH);
}

type Suggestions =
  | { readonly key: string; readonly status: "loading" | "failed" }
  | { readonly key: string; readonly status: "ready"; readonly replies: ReadonlyArray<string> };

/** A quick reply: its comment on the citation and the label a forked thread's title starts with. */
export interface CitationQuickReply {
  readonly comment: string;
  readonly label: string;
}

/**
 * Fork: Yes, No, the user's own replies and suggested ones, joined to Cite in one pill. Each
 * cites the selection with its word as the comment; the click's keys pick where it goes.
 */
export function CitationQuickReplyButtons({
  onReply,
  threadRef,
  messageId,
  selection,
  source,
}: {
  onReply: (reply: CitationQuickReply, event: ReactMouseEvent) => void;
  threadRef: ScopedThreadRef;
  messageId: string;
  selection: string;
  source: HTMLElement;
}) {
  const gt = useGT();
  const locale = useLocale();
  const ownReplies = useClientSettings((settings) => settings.citationQuickReplies);
  const suggestAutomatically = useClientSettings(
    (settings) => settings.citationReplySuggestionsAuto,
  );
  const { environmentId } = threadRef;
  const canSuggest = useAtomValue(suggestCitationReplies.permissionAtom(environmentId));
  // Failures surface as a toast after a click; an automatic call stays quiet.
  const suggest = useAtomCommand(suggestCitationReplies, { reportFailure: false });
  const lightbulbRequest = useRef<{ key: string; controller: AbortController } | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestions | null>(null);
  const key = `${messageId}\n${selection}`;
  const current = suggestions?.key === key ? suggestions : null;

  const autoSuggesting = suggestAutomatically && canSuggest;
  // Automatic suggestions load from the moment the selection exists, so loading is derived.
  const loading = current?.status === "loading" || (autoSuggesting && current === null);

  const requestSuggestions = async (requestKey: string, manual: boolean, signal: AbortSignal) => {
    const result = await suggest(
      {
        environmentId,
        input: {
          threadId: threadRef.threadId,
          selection,
          message: contextAround(source, selection),
          locale,
        },
      },
      { signal },
    );
    // An aborted call belongs to a selection that is gone.
    if (isAtomCommandInterrupted(result)) return;
    if (manual && result._tag !== "Success") {
      const failure = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: gt`Replies could not be suggested`,
        description: failure instanceof Error ? failure.message : String(failure),
      });
    } else if (manual && result._tag === "Success" && result.value.replies.length === 0) {
      toastManager.add({ type: "info", title: gt`No replies to suggest for this passage` });
    }
    setSuggestions((latest) =>
      latest !== null && latest.key !== requestKey
        ? latest
        : result._tag === "Success"
          ? { key: requestKey, status: "ready", replies: result.value.replies }
          : { key: requestKey, status: "failed" },
    );
  };

  const requestFromLightbulb = () => {
    lightbulbRequest.current?.controller.abort();
    const controller = new AbortController();
    lightbulbRequest.current = { key, controller };
    setSuggestions({ key, status: "loading" });
    void requestSuggestions(key, true, controller.signal);
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a lightbulb call is cancelled when its selection goes away, so it stops costing a model call
  useEffect(() => {
    const requestKey = key;
    return () => {
      if (lightbulbRequest.current?.key === requestKey) lightbulbRequest.current.controller.abort();
    };
  }, [key]);

  const requestAutomatically = useEffectEvent((requestKey: string, signal: AbortSignal) => {
    // Suggestions already there (or on their way) for this selection are not asked again.
    if (suggestions?.key === requestKey && suggestions.status !== "failed") return;
    void requestSuggestions(requestKey, false, signal);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the environment's model when a selection opens the pill; a new selection aborts the old call
  useEffect(() => {
    if (!autoSuggesting) return;
    const controller = new AbortController();
    // oxlint-disable-next-line react/set-state-in-effect -- State changes only after the response arrives.
    requestAutomatically(key, controller.signal);
    return () => controller.abort();
  }, [autoSuggesting, key]);

  const replies = [
    {
      key: "yes",
      icon: CheckIcon,
      label: gt({ context: "button that cites the selected text with the comment yes" })`Yes`,
      ariaLabel: gt`Cite selection with the comment yes`,
      comment: gt({ context: "comment attached to a cited text, lowercase" })`yes`,
    },
    {
      key: "no",
      icon: XIcon,
      label: gt({ context: "button that cites the selected text with the comment no" })`No`,
      ariaLabel: gt`Cite selection with the comment no`,
      comment: gt({ context: "comment attached to a cited text, lowercase" })`no`,
    },
    ...ownReplies
      .map((reply) => reply.trim())
      .filter((reply) => reply.length > 0)
      .map((reply, index) => ({
        key: `own:${index}`,
        icon: null,
        label: reply,
        ariaLabel: gt`Cite selection with the comment ${reply}`,
        comment: reply,
      })),
    ...(current?.status === "ready" ? current.replies : []).map((reply, index) => ({
      key: `suggested:${index}`,
      icon: null,
      label: reply,
      ariaLabel: gt`Cite selection with the suggested comment ${reply}`,
      comment: reply,
    })),
  ];
  return (
    <>
      {replies.map(({ key: replyKey, icon: Icon, label, ariaLabel, comment }) => (
        <Fragment key={replyKey}>
          <GroupSeparator />
          <Button
            ref={keepPillInWindow}
            type="button"
            size="xs"
            variant="glass"
            aria-label={ariaLabel}
            onClick={(event) => onReply({ comment, label }, event)}
          >
            {Icon && <Icon aria-hidden="true" className="size-3.5" />}
            {label}
          </Button>
        </Fragment>
      ))}
      {canSuggest && !(current?.status === "ready" && current.replies.length > 0) && (
        <>
          <GroupSeparator />
          <Button
            type="button"
            size="xs"
            variant="glass"
            disabled={loading}
            aria-label={gt`Suggest replies to the selection`}
            title={gt`Suggest replies to the selection`}
            onClick={requestFromLightbulb}
          >
            {loading ? (
              <Spinner className="size-3.5" />
            ) : (
              <LightbulbIcon aria-hidden="true" className="size-3.5" />
            )}
          </Button>
        </>
      )}
    </>
  );
}
