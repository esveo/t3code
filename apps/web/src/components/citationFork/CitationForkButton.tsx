import type { ThreadStructureVisibleTurnItem } from "@t3tools/client-runtime/state/models";
import type { AssistantCitation } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { GitForkIcon } from "lucide-react";

import { Button } from "../ui/button";
import { GroupSeparator } from "../ui/group";
import { findCitedReply, useCitationFork } from "./useCitationFork";

const forkIconClassName = (busy: boolean) =>
  busy ? "size-3.5 motion-safe:animate-pulse" : "size-3.5";

/** Fork: in the selection toolbar, next to Cite. The citation waits in the new thread's composer. */
export function CitationForkButton(props: {
  readonly citation: AssistantCitation;
  readonly onForked: () => void;
}) {
  const cited = findCitedReply(props.citation);
  return cited ? <ToolbarForkButton {...props} cited={cited} /> : null;
}

function ToolbarForkButton({
  citation,
  cited,
  onForked,
}: {
  readonly citation: AssistantCitation;
  readonly cited: ThreadStructureVisibleTurnItem;
  readonly onForked: () => void;
}) {
  const gt = useGT();
  const citationFork = useCitationFork(citation, cited);
  if (!citationFork) return null;
  const label = gt`Continue in a new thread: forks up to this reply and cites the selection there`;
  return (
    <>
      <GroupSeparator />
      <Button
        type="button"
        size="xs"
        variant="glass"
        disabled={citationFork.busy}
        aria-label={label}
        title={label}
        onClick={() => {
          // The selection toolbar closes first; the fork outlives it.
          onForked();
          void citationFork.fork();
        }}
      >
        <GitForkIcon aria-hidden="true" className={forkIconClassName(citationFork.busy)} />
      </Button>
    </>
  );
}

/**
 * Fork: in a citation's comment editor, beside Save. A written comment is sent in the new
 * thread straight away; `onForked` then takes the citation out of this composer.
 */
export function CitationCommentForkButton(props: {
  readonly citation: AssistantCitation;
  readonly readComment: (use: (comment: string) => void) => void;
  readonly onForked: () => void;
}) {
  const cited = findCitedReply(props.citation);
  return cited ? <CommentForkButton {...props} cited={cited} /> : null;
}

function CommentForkButton({
  citation,
  cited,
  readComment,
  onForked,
}: {
  readonly citation: AssistantCitation;
  readonly cited: ThreadStructureVisibleTurnItem;
  readonly readComment: (use: (comment: string) => void) => void;
  readonly onForked: () => void;
}) {
  const gt = useGT();
  const citationFork = useCitationFork(citation, cited);
  if (!citationFork) return null;
  return (
    <Button
      variant="outline"
      size="xs"
      disabled={citationFork.busy}
      title={gt`Forks the thread up to this reply and sends the citation with your comment there`}
      onPointerDown={(event) => event.preventDefault()}
      onClick={() =>
        readComment((comment) => {
          void citationFork.fork(comment, onForked);
        })
      }
    >
      <GitForkIcon aria-hidden="true" className={forkIconClassName(citationFork.busy)} />
      {gt`New thread`}
    </Button>
  );
}
