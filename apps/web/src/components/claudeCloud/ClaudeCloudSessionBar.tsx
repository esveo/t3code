/**
 * Fork: the composer of a Claude cloud session's subthread. Nothing on this machine reaches the
 * session, so the bar says it is read-only and leads to claude.ai, where the user can answer it.
 */
import { formatProviderSubagentStatus } from "@t3tools/client-runtime/state/thread-execution";
import { isOrchestrationV2WorkActive } from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { ArrowUpLeftIcon, CloudIcon, ExternalLinkIcon } from "lucide-react";
import type { ComponentProps } from "react";

import type { ProviderSubagentBar } from "~/components/chat/ProviderSubagentBar";
import {
  ReadOnlyComposerBar,
  ReadOnlyComposerLead,
  ReadOnlyComposerStatus,
} from "~/components/chat/ReadOnlyComposerBar";
import { Button } from "~/components/ui/button";
import { tickTextContent } from "~/lib/tickTextContent";

export function ClaudeCloudSessionBar(
  props: Pick<
    ComponentProps<typeof ProviderSubagentBar>,
    "modelLabel" | "status" | "onOpenParent"
  > & {
    readonly url: string;
  },
) {
  const gt = useGT();
  const messages = useMessages();
  const { status } = props;
  const waiting = status?.status === "waiting";
  const live = status !== null && isOrchestrationV2WorkActive(status.status);
  const announcement = waiting
    ? gt`Waiting for you on claude.ai`
    : formatProviderSubagentStatus(
        status === null ? null : { ...status, startedAt: null },
        0,
        messages,
      );
  return (
    <ReadOnlyComposerBar
      actions={
        <>
          <span role="status" className="sr-only">
            {gt`Claude cloud session: ${{ status: announcement }}`}
          </span>
          {props.onOpenParent ? (
            <Button size="sm" variant="ghost" onClick={props.onOpenParent}>
              <ArrowUpLeftIcon />
              <span className="@max-[520px]/composer-surface:sr-only">
                <T>Open parent</T>
              </span>
            </Button>
          ) : null}
          <Button
            size="sm"
            variant={waiting ? "default" : "outline"}
            render={<a href={props.url} target="_blank" rel="noreferrer" />}
          >
            <ExternalLinkIcon />
            <T>Open on claude.ai</T>
          </Button>
        </>
      }
    >
      <ReadOnlyComposerLead>
        <CloudIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate font-medium text-foreground">
          <T>Cloud session, read-only here</T>
        </span>
        <span className="min-w-0 truncate text-muted-foreground @max-[760px]/composer-surface:sr-only">
          {props.modelLabel}
        </span>
      </ReadOnlyComposerLead>
      {waiting ? (
        <ReadOnlyComposerStatus aria-hidden>{announcement}</ReadOnlyComposerStatus>
      ) : (
        <ReadOnlyComposerStatus
          ref={tickTextContent(
            (nowMs) => formatProviderSubagentStatus(status, nowMs, messages),
            live,
          )}
          aria-hidden
        />
      )}
    </ReadOnlyComposerBar>
  );
}
