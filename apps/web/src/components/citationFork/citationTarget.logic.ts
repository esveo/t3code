/**
 * Fork: where a citation goes: this thread's composer, a new thread, a new compacted thread, or
 * upstream's side chat.
 */
export type CitationTarget = "here" | "thread" | "compact" | "sideChat";

export interface CitationTargetKeys {
  readonly primary: boolean;
  readonly shift: boolean;
}

export const NO_TARGET_KEYS: CitationTargetKeys = { primary: false, shift: false };

export interface ClickKeys {
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey?: boolean;
}

/**
 * Cmd on a Mac, where Ctrl+click opens the context menu; Ctrl elsewhere, but not with Alt, since
 * AltGr on Windows reports both while typing characters such as @.
 */
export function citationTargetKeys(event: ClickKeys, isMac: boolean): CitationTargetKeys {
  const primary = isMac ? event.metaKey : event.ctrlKey && event.altKey !== true;
  return { primary, shift: event.shiftKey };
}

/**
 * Held keys win over the target picked in the menu; compacting falls back to a plain fork, and a
 * target that is not offered falls back to here.
 */
export function resolveCitationTarget(input: {
  readonly picked: CitationTarget;
  readonly keys: CitationTargetKeys;
  readonly canFork: boolean;
  readonly canCompact: boolean;
  readonly canSideChat?: boolean;
}): CitationTarget {
  const wanted =
    input.canFork && input.keys.primary ? (input.keys.shift ? "compact" : "thread") : input.picked;
  if (wanted === "sideChat") return input.canSideChat === true ? "sideChat" : "here";
  if (wanted === "here" || !input.canFork) return "here";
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
