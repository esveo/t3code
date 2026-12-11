import type { NextStep } from "@t3tools/shared/esveoNextSteps";

import "./nextSteps.css";

const HIGHLIGHT = "esveo-next-step";
// Words too common to tie a step to a passage, in the languages agents reply in most here.
const STOP = new Set(
  (
    "the and for with that this then you your can will not are was use add make instead also " +
    "und die der das mit für ich wir sie ist ein eine einen dann auch noch nicht bitte erst"
  ).split(" "),
);
// A shared five-letter start counts as the same word, so "configure" finds "configurable".
const stem = (word: string) => word.slice(0, 5);

function stems(text: string): Set<string> {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  return new Set(words.filter((word) => !STOP.has(word)).map(stem));
}

/**
 * The block of the reply that shares the most words with the step, or null when none shares
 * enough to be more than chance: two words, or the only word a one-word step has.
 */
export function matchingBlock(blocks: ReadonlyArray<string>, step: NextStep): number | null {
  const wanted = stems(`${step.label} ${step.message}`);
  let bestIndex: number | null = null;
  let bestScore = 0;
  for (const [index, text] of blocks.entries()) {
    const found = stems(text);
    let score = 0;
    for (const word of wanted) if (found.has(word)) score += 1;
    if (score > bestScore) {
      bestIndex = index;
      bestScore = score;
    }
  }
  return bestScore >= Math.min(2, wanted.size) ? bestIndex : null;
}

/** Paragraphs and list items of a rendered reply; a list item stands for the paragraphs in it. */
function replyBlocks(messageId: string): HTMLElement[] {
  const row = document.querySelector(
    `[data-message-id="${CSS.escape(messageId)}"][data-message-role="assistant"]`,
  );
  if (!row) return [];
  return [...row.querySelectorAll<HTMLElement>("li, p")].filter(
    (element) => element.tagName === "LI" || element.closest("li") === null,
  );
}

const supported = () => typeof CSS !== "undefined" && "highlights" in CSS;

/** Fork: tints the passage of the reply a next step button stands for, while it is hovered. */
export function showNextStepPassage(messageId: string, step: NextStep) {
  if (!supported()) return;
  const blocks = replyBlocks(messageId);
  const index = matchingBlock(
    blocks.map((block) => block.textContent ?? ""),
    step,
  );
  if (index === null) return clearNextStepPassage();
  const range = document.createRange();
  range.selectNodeContents(blocks[index]!);
  CSS.highlights.set(HIGHLIGHT, new Highlight(range));
}

export function clearNextStepPassage() {
  if (supported()) CSS.highlights.delete(HIGHLIGHT);
}
