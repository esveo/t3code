import type { Editor } from "@tiptap/react";

/**
 * Fork: takes a citation chip out of the composer once its citation moved to a new thread, also
 * when it was inserted earlier (after a reload Cite's spaces are unknown). Without known spaces
 * it takes one of two spaces around the chip, so "a <chip> b" becomes "a b".
 */
export function removeForkedCitation(
  editor: Editor,
  pos: number | null,
  insertedSpaces: { readonly before: boolean; readonly after: boolean } | undefined,
) {
  if (pos === null) return;
  const { doc } = editor.state;
  const current = doc.nodeAt(pos);
  if (!current) return;
  const end = pos + current.nodeSize;
  const spaceBefore = doc.textBetween(Math.max(0, pos - 1), pos) === " ";
  const spaceAfter = doc.textBetween(end, Math.min(doc.content.size, end + 1)) === " ";
  const trimAfter = insertedSpaces ? insertedSpaces.after && spaceAfter : spaceAfter;
  const trimBefore = insertedSpaces
    ? insertedSpaces.before && spaceBefore
    : spaceBefore && !spaceAfter;
  const chain = editor.chain();
  (editor.isEditable ? chain.focus() : chain)
    .deleteRange({ from: trimBefore ? pos - 1 : pos, to: trimAfter ? end + 1 : end })
    .run();
}
