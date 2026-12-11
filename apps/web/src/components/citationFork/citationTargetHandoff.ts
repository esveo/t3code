import type { AssistantCitation } from "@t3tools/contracts";

import type { CitationTarget } from "./citationTarget.logic";

/**
 * Fork: Cite with a new-thread target opens the comment editor through the composer, which does
 * not carry the target; the editor picks it up here.
 */
const preselected = new Map<string, CitationTarget>();

const keyOf = (citation: AssistantCitation) =>
  JSON.stringify([
    citation.environmentId,
    citation.threadId,
    citation.messageId,
    citation.start,
    citation.end,
  ]);

export function preselectCitationTarget(citation: AssistantCitation, target: CitationTarget) {
  if (target === "here") preselected.delete(keyOf(citation));
  else preselected.set(keyOf(citation), target);
}

export function preselectedCitationTarget(citation: AssistantCitation): CitationTarget {
  return preselected.get(keyOf(citation)) ?? "here";
}

export function clearPreselectedCitationTarget(citation: AssistantCitation) {
  preselected.delete(keyOf(citation));
}
