import type { NextStep } from "@t3tools/shared/esveoNextSteps";

/** A paragraph or list item of the reply, with the number the reply gave it, if any. */
export interface ReplyBlock {
  readonly text: string;
  readonly number: number | null;
}

// Words too common to tie a step to a passage, in the languages agents reply in most here.
const STOP = new Set(
  (
    "the and for with that this then you your can will not are was use add make instead also " +
    "und die der das mit für ich wir sie ist ein eine einen dann auch noch nicht bitte erst"
  ).split(" "),
);
// "Punkt 1", "Option 2 und 3", "#4", "steps 1-3": a step that points into the reply's numbering.
const NUMBER_REFERENCE =
  /(?:punkt|option|schritt|vorschlag|idee|verbesserung|variante|nummer|point|step|item|improvement|choice|nr\.?|#)\p{L}*\s*(\d+(?:\s*(?:,|und|and|oder|or|&|\+|bis|to|-|–)\s*\d+)*)/giu;
// "1 und 2", "1-3", or a label that is only a number such as "Nur 1".
const BARE_NUMBERS =
  /\b(\d+(?:\s*(?:,|und|and|oder|or|&|\+|bis|to|-|–)\s*\d+)+)\b|^\s*(?:nur|only|just)?\s*(\d+)\s*$/giu;
const ALL_WORDS = /\b(?:alle|alles|beide|beides|sämtliche|komplett|all|both|everything)\b/iu;
const MAX_RANGE = 20;

// A shared five-letter start counts as the same word, so "configure" finds "configurable".
function stems(text: string): Set<string> {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  return new Set(words.filter((word) => !STOP.has(word)).map((word) => word.slice(0, 5)));
}

function numbersIn(label: string, message: string): Set<number> {
  const numbers = new Set<number>();
  const addRange = (from: number, to: number) => {
    if (to < from || to - from > MAX_RANGE) return;
    for (let n = from; n <= to; n += 1) numbers.add(n);
  };
  const lists = [
    ...[...`${label} ${message}`.matchAll(NUMBER_REFERENCE)].map((match) => match[1]!),
    ...[label, message].flatMap((text) =>
      [...text.matchAll(BARE_NUMBERS)].map((match) => (match[1] ?? match[2])!),
    ),
  ];
  for (const list of lists) {
    const parts = list.split(/\s*(bis|to|-|–)\s*/u);
    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index]!;
      if (/^(?:bis|to|-|–)$/u.test(part)) {
        const from = Number(parts[index - 1]!.match(/\d+$/u)?.[0]);
        const to = Number(parts[index + 1]!.match(/^\d+/u)?.[0]);
        addRange(from, to);
      } else for (const digits of part.match(/\d+/gu) ?? []) numbers.add(Number(digits));
    }
  }
  return numbers;
}

function byWords(blocks: ReadonlyArray<ReplyBlock>, step: NextStep): number[] {
  const wanted = stems(`${step.label} ${step.message}`);
  const scores = blocks.map(({ text }) => {
    const found = stems(text);
    let score = 0;
    for (const word of wanted) if (found.has(word)) score += 1;
    return score;
  });
  const best = Math.max(0, ...scores);
  // Two shared words, or the only word a one-word step has, is more than chance.
  if (best < Math.min(2, wanted.size)) return [];
  return [scores.indexOf(best)];
}

function byNumbers(blocks: ReadonlyArray<ReplyBlock>, step: NextStep): number[] | null {
  const numbers = numbersIn(step.label, step.message);
  if (numbers.size === 0) return null;
  return blocks.flatMap((block, index) =>
    block.number !== null && numbers.has(block.number) ? [index] : [],
  );
}

function ownBlocks(blocks: ReadonlyArray<ReplyBlock>, step: NextStep): number[] {
  return byNumbers(blocks, step) ?? byWords(blocks, step);
}

/**
 * The blocks of the reply a step stands for: the numbered items it names, else the block that
 * shares the most words with it. A step that does everything stands for the whole numbered
 * list, or without one for the passages of all the other steps.
 * Numbers this reply does not have match nothing, so the caller can look in an earlier reply.
 */
export function matchingBlocks(
  blocks: ReadonlyArray<ReplyBlock>,
  steps: ReadonlyArray<NextStep>,
  stepIndex: number,
): number[] {
  const step = steps[stepIndex];
  if (step === undefined) return [];
  const numbered = byNumbers(blocks, step);
  if (numbered !== null) return numbered;
  if (steps.length > 1 && ALL_WORDS.test(`${step.label} ${step.message}`)) {
    const listed = blocks.flatMap((block, index) => (block.number === null ? [] : [index]));
    if (listed.length > 0) return listed;
    const others = steps.flatMap((other, index) =>
      index === stepIndex ? [] : ownBlocks(blocks, other),
    );
    return [...new Set(others)].toSorted((left, right) => left - right);
  }
  return byWords(blocks, step);
}
