import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThread } from "@t3tools/client-runtime/state/models";
import { claudeCloudThreadUrl, type ScopedThreadRef } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { useCallback } from "react";

import { environmentThreadDetails } from "../../state/threads";

const NO_THREAD_ATOM = Atom.make<EnvironmentThread | null>(null);

/** Fork: the claude.ai page of the cloud session a thread mirrors, or null for any other thread. */
export function useClaudeCloudThreadUrl(ref: ScopedThreadRef | null): string | null {
  return useAtomValue(
    ref === null ? NO_THREAD_ATOM : environmentThreadDetails.threadAtom(ref),
    useCallback(
      (thread: EnvironmentThread | null) =>
        claudeCloudThreadUrl(
          ref?.threadId,
          thread?.projection.turnItems.map((item) => item.id),
        ),
      [ref?.threadId],
    ),
  );
}
