/** Fork: where a citation goes: this thread's composer, a new thread, or a new compacted thread. */
export type CitationTarget = "here" | "thread" | "compact";

export interface CitationTargetKeys {
  readonly primary: boolean;
  readonly shift: boolean;
}

export const NO_TARGET_KEYS: CitationTargetKeys = { primary: false, shift: false };

/** Cmd on a Mac, where Ctrl+click opens the context menu; Ctrl elsewhere. */
export function citationTargetKeys(
  event: { readonly metaKey: boolean; readonly ctrlKey: boolean; readonly shiftKey: boolean },
  isMac: boolean,
): CitationTargetKeys {
  return { primary: isMac ? event.metaKey : event.ctrlKey, shift: event.shiftKey };
}

/** Held keys win over the target picked in the menu; compacting falls back to a plain fork. */
export function resolveCitationTarget(input: {
  readonly picked: CitationTarget;
  readonly keys: CitationTargetKeys;
  readonly canFork: boolean;
  readonly canCompact: boolean;
}): CitationTarget {
  if (!input.canFork) return "here";
  const wanted = input.keys.primary ? (input.keys.shift ? "compact" : "thread") : input.picked;
  return wanted === "compact" && !input.canCompact ? "thread" : wanted;
}

const MAX_FORK_TITLE_LENGTH = 80;
const MIN_ANSWER_LENGTH = 12;

/** "Answer | Source thread"; a long answer is cut, the thread name stays whole. */
export function citationForkTitle(input: {
  readonly answer: string;
  readonly sourceTitle: string | undefined;
}): string | undefined {
  const answer = input.answer.trim().split("\n")[0]?.trim() ?? "";
  const source = input.sourceTitle?.trim() ?? "";
  if (answer === "") return undefined;
  if (source === "") return shorten(answer, MAX_FORK_TITLE_LENGTH);
  const room = Math.max(MIN_ANSWER_LENGTH, MAX_FORK_TITLE_LENGTH - source.length - 3);
  return `${shorten(answer, room)} | ${source}`;
}

function shorten(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}
