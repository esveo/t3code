import { CITATION_REPLIES_WS_METHODS } from "@t3tools/contracts";
import { createEnvironmentRpcCommand } from "@t3tools/client-runtime/state/runtime";

import { connectionAtomRuntime } from "~/connection/runtime";

/** Fork: the environment's server asks its text generation model for replies to a passage. */
export const suggestCitationReplies = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:citation-replies:suggest",
  tag: CITATION_REPLIES_WS_METHODS.suggest,
});
