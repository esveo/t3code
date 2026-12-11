import type { NextStep } from "@t3tools/shared/esveoNextSteps";

import { matchingBlocks, type ReplyBlock } from "./nextStepMatching";
import "./nextSteps.css";

const HIGHLIGHT = "esveo-next-step";
const LEADING_NUMBER = /^\s*(\d+)[.)]\s/u;

/**
 * Paragraphs and list items of the rendered replies; a list item stands for the paragraphs in
 * it. Items of a numbered list carry their number, and so does a paragraph that starts with one.
 */
function replyBlocks(replyIds: ReadonlyArray<string>) {
  const elements = replyIds.flatMap((id) => {
    const row = document.querySelector(
      `[data-message-id="${CSS.escape(id)}"][data-message-role="assistant"]`,
    );
    if (!row) return [];
    return [...row.querySelectorAll<HTMLElement>("li, p")].filter(
      (element) => element.tagName === "LI" || element.closest("li") === null,
    );
  });
  const blocks = elements.map((element): ReplyBlock => {
    const text = element.textContent ?? "";
    const list = element.tagName === "LI" ? element.parentElement : null;
    if (list?.tagName === "OL") {
      const position = [...list.children].indexOf(element);
      return { text, number: (list as HTMLOListElement).start + position };
    }
    const leading = element.tagName === "P" ? LEADING_NUMBER.exec(text)?.[1] : undefined;
    return { text, number: leading === undefined ? null : Number(leading) };
  });
  return { elements, blocks };
}

const supported = () => typeof CSS !== "undefined" && "highlights" in CSS;

/** Fork: tints the passages of the reply a next step button stands for, while it is hovered. */
export function showNextStepPassage(
  replyGroups: ReadonlyArray<ReadonlyArray<string>>,
  steps: ReadonlyArray<NextStep>,
  stepIndex: number,
) {
  if (!supported()) return;
  for (const replyIds of replyGroups) {
    const { elements, blocks } = replyBlocks(replyIds);
    const matches = matchingBlocks(blocks, steps, stepIndex);
    if (matches.length === 0) continue;
    const ranges = matches.map((index) => {
      const range = document.createRange();
      range.selectNodeContents(elements[index]!);
      return range;
    });
    CSS.highlights.set(HIGHLIGHT, new Highlight(...ranges));
    return;
  }
  clearNextStepPassage();
}

export function clearNextStepPassage() {
  if (supported()) CSS.highlights.delete(HIGHLIGHT);
}
