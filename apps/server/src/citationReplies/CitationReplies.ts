import {
  CITATION_REPLIES_MAX_CONTEXT_LENGTH,
  CITATION_REPLIES_MAX_SELECTION_LENGTH,
  CitationRepliesError,
  type CitationRepliesSuggestInput,
  type ProjectId,
  TextGenerationError,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as ServerSettings from "../serverSettings.ts";
import * as TextGeneration from "../textGeneration/TextGeneration.ts";

const MAX_REPLY_LENGTH = 40;
// The pill already has Yes and No; a model that answers with one of them anyway is dropped.
const YES_OR_NO = new Set([
  // English, German, French and Spanish.
  "yes",
  "no",
  "ok",
  "okay",
  "sure",
  "yep",
  "nope",
  "agreed",
  "ja",
  "nein",
  "passt",
  "nö",
  "jep",
  "oui",
  "non",
  "d'accord",
  "sí",
  "si",
  "vale",
]);
const isCitationRepliesError = Schema.is(CitationRepliesError);
const isTextGenerationError = Schema.is(TextGenerationError);

/** Fork: asks for three short answers to a passage of an agent's reply, its options when it offers a choice. */
export function buildCitationRepliesPrompt(input: CitationRepliesSuggestInput): string {
  const message = input.message.slice(0, CITATION_REPLIES_MAX_CONTEXT_LENGTH);
  return [
    "A user reads a reply from an AI coding agent and selected a passage of it.",
    "They will quote the passage back to the agent with a very short comment as their answer to it.",
    "Suggest three different comments the user would plausibly answer, each one to three words (never more) and specific to the passage.",
    'First decide: does the passage ask the user to choose between options ("A or B?", "A, B or C?")? Then each comment is exactly one option in the words of the passage and nothing else (for "start collapsed or open?": "collapsed" and "open"), and with two options the third comment is a short middle way or "depends on X".',
    "Otherwise each comment adds a condition, a correction or an alternative the user might want. Ask a question back only when the passage leaves something important unclear.",
    "The user already has Yes and No buttons, so no comment may be plain agreement or refusal in any wording (such as ok, sure, do it, go ahead, agreed, not now, skip).",
    // The Claude CLI also loads the user's own instructions, which may name a reply language.
    "Language: the comments are quoted back into the conversation, so they must be in the language of the prose of the agent reply, whatever language you would otherwise answer in.",
    `If the reply has no prose, use the language with the BCP 47 tag "${input.locale}". Lowercase unless a word must be capitalized.`,
    // Naming the language first keeps the model from drifting to the instruction language.
    "In the `transcription` field, write first a line `language: <name of that language in English>`, then the three comments, one per line, with no numbering, quotes or other text.",
    "",
    "<agent_reply>",
    message,
    "</agent_reply>",
    "",
    "<selected_passage>",
    input.selection.slice(0, CITATION_REPLIES_MAX_SELECTION_LENGTH),
    "</selected_passage>",
  ].join("\n");
}

/** Fork: the model's lines as at most three clean replies, without plain yes or no. */
export function parseCitationReplies(output: string, selection = ""): ReadonlyArray<string> {
  const passage = selection.toLowerCase();
  const replies: string[] = [];
  for (const line of output.split("\n")) {
    if (/^\s*(?:language|sprache|langue|idioma|lingua|språk)\s*:/iu.test(line)) continue;
    const reply = line
      .replace(/^\s*(?:[-*•]|\d+[.)])\s*/u, "")
      .replace(/^["'„“”‚‘’«»]+|["'„“”‚‘’«».]+$/gu, "")
      .trim();
    if (reply.length === 0 || reply.length > MAX_REPLY_LENGTH) continue;
    const word = reply.toLowerCase().replace(/[!?.]+$/u, "");
    // An option the passage itself offers stays, even when it reads like yes or no.
    if (YES_OR_NO.has(word) && !passage.includes(word)) continue;
    if (replies.some((known) => known.toLowerCase() === reply.toLowerCase())) continue;
    replies.push(reply);
    if (replies.length === 3) break;
  }
  return replies;
}

/** Fork: suggested quick replies, on the text generation model from settings. */
export const suggestRpc = Effect.fn("CitationReplies.suggest")(
  function* (input: CitationRepliesSuggestInput, projectId: ProjectId | null, cacheDir: string) {
    // Optional, so the requirement does not join every server test that builds the RPC layer.
    const textGeneration = yield* Effect.serviceOption(TextGeneration.TextGeneration);
    if (Option.isNone(textGeneration)) {
      return yield* new CitationRepliesError({ detail: "Text generation is unavailable." });
    }
    const settings = yield* (yield* ServerSettings.ServerSettingsService).getSettings;
    const fileSystem = yield* FileSystem.FileSystem;
    // One fixed empty folder: suggesting must not read a checkout, and Claude Code keeps a
    // ~/.claude/projects entry for every folder it runs in.
    const cwd = `${cacheDir}/citation-replies`;
    yield* fileSystem.makeDirectory(cwd, { recursive: true });
    // Transcript cleanup takes a free-form prompt; providers without it (fx, kiro) fail here.
    const generated = yield* textGeneration.value.generateTranscriptionPostProcessing({
      cwd,
      prompt: buildCitationRepliesPrompt(input),
      modelSelection: settings.textGenerationModelSelection,
      projectId,
    });
    return { replies: parseCitationReplies(generated.transcription, input.selection) };
  },
  Effect.mapError((cause) =>
    isCitationRepliesError(cause)
      ? cause
      : new CitationRepliesError({
          detail: isTextGenerationError(cause) ? cause.detail : "Replies could not be suggested.",
          cause,
        }),
  ),
);
