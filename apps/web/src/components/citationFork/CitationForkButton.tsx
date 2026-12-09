import type { ThreadStructureVisibleTurnItem } from "@t3tools/client-runtime/state/models";
import type { AssistantCitation } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { GitForkIcon } from "lucide-react";

import { Button } from "../ui/button";
import { GroupSeparator } from "../ui/group";
import { findCitedReply, useCitationFork } from "./useCitationFork";

/**
 * Fork: the split-off right part of Save in a citation's comment editor. Forks the thread at the cited reply and,
 * with a comment, sends the citation there; the user stays in this thread, and `onForked` takes
 * the citation out of its composer.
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
  const label = gt`Save to a new thread: forks up to this reply and sends the citation there`;
  return (
    <>
      <GroupSeparator />
      <Button
        size="icon-xs"
        disabled={citationFork.busy}
        aria-label={label}
        title={label}
        onPointerDown={(event) => event.preventDefault()}
        onClick={() =>
          readComment((comment) => {
            void citationFork.fork(comment, onForked);
          })
        }
      >
        <GitForkIcon
          aria-hidden="true"
          className={citationFork.busy ? "size-3.5 motion-safe:animate-pulse" : "size-3.5"}
        />
      </Button>
    </>
  );
}
