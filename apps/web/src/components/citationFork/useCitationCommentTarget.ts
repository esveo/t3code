import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { AssistantCitation } from "@t3tools/contracts";

import type { ClickKeys } from "./citationTarget.logic";
import { takePreselectedCitationTarget } from "./citationTargetHandoff";
import { useCitationForkTarget } from "./useCitationFork";

/**
 * Fork: the comment editor's Save goes to the picked target, starting with the one Cite was
 * clicked with. Without `onForked` the editor offers no fork and Save stays here.
 */
export function useCitationCommentTarget(citation: AssistantCitation, onForked?: () => void) {
  const forkTarget = useCitationForkTarget({
    threadRef: scopeThreadRef(citation.environmentId, citation.threadId),
    citation: onForked ? citation : null,
    initial: () => takePreselectedCitationTarget(citation),
  });
  const save = (
    event: ClickKeys | undefined,
    readComment: (use: (comment: string) => void) => void,
    saveHere: (comment: string) => unknown,
  ) => {
    const target = forkTarget.take(event);
    readComment((comment) => {
      if (target === "here") {
        saveHere(comment);
        return;
      }
      void forkTarget.fork({
        comment,
        answer: comment,
        compact: target === "compact",
        ...(onForked ? { onCreated: onForked } : {}),
      });
    });
  };
  return { forkTarget, save };
}
