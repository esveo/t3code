import type { AssistantCitation } from "@t3tools/contracts";

import type { CitationTarget } from "./citationTarget.logic";

/**
 * Fork: Cite with a new-thread target opens the comment editor through the composer, which does
 * not carry the target; the editor picks it up here.
 */
const preselected = new Map<string, CitationTarget>();

export const citationTargetKey = (citation: AssistantCitation) =>
  JSON.stringify([
    citation.environmentId,
    citation.threadId,
    citation.messageId,
    citation.start,
    citation.end,
  ]);

export function preselectCitationTarget(citation: AssistantCitation, target: CitationTarget) {
  if (target === "here") preselected.delete(citationTargetKey(citation));
  else preselected.set(citationTargetKey(citation), target);
}

/** Used up when read, so an editor opened later for the same citation starts here. */
export function takePreselectedCitationTarget(citation: AssistantCitation): CitationTarget {
  const target = preselected.get(citationTargetKey(citation)) ?? "here";
  preselected.delete(citationTargetKey(citation));
  return target;
}
