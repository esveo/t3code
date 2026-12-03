/**
 * Fork: up to three short replies a model suggests for a passage the user selected in
 * an agent's reply, offered beside Cite, Yes and No.
 *
 * @module citationReplies
 */
import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";

import { EnvironmentAuthorizationError } from "./auth.ts";
import { ForwardCompatibleArray, ThreadId } from "./baseSchemas.ts";

export const CITATION_REPLIES_WS_METHODS = {
  suggest: "citationReplies.suggest",
} as const;

/** Longest message text sent along as context, a window around the selection. */
export const CITATION_REPLIES_MAX_CONTEXT_LENGTH = 8_000;
/** Longest selection the server passes to the model. */
export const CITATION_REPLIES_MAX_SELECTION_LENGTH = 2_000;

export const CitationRepliesSuggestInput = Schema.Struct({
  /** The thread the selection is in; its project decides which providers may answer. */
  threadId: ThreadId,
  selection: Schema.String,
  message: Schema.String,
  /** The UI language, used only when the agent's reply has no prose to follow. */
  locale: Schema.String,
});
export type CitationRepliesSuggestInput = typeof CitationRepliesSuggestInput.Type;

export const CitationRepliesSuggestion = Schema.Struct({
  replies: ForwardCompatibleArray(Schema.String),
});
export type CitationRepliesSuggestion = typeof CitationRepliesSuggestion.Type;

export class CitationRepliesError extends Schema.TaggedError<CitationRepliesError>()(
  "CitationRepliesError",
  { detail: Schema.String, cause: Schema.optional(Schema.Defect()) },
) {
  override get message(): string {
    return this.detail;
  }
}

export const WsCitationRepliesSuggestRpc = Rpc.make(CITATION_REPLIES_WS_METHODS.suggest, {
  payload: CitationRepliesSuggestInput,
  success: CitationRepliesSuggestion,
  error: Schema.Union([CitationRepliesError, EnvironmentAuthorizationError]),
});
