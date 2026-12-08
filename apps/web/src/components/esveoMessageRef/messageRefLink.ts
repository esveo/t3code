/**
 * Fork: a link an agent writes to point at an earlier message of the same
 * thread, `[label](<t3-ref:words quoted from that message>)`. It carries the
 * quoted words instead of a message id, because agents never see message ids
 * and the server's thread find locates the words in the whole history.
 */
const MESSAGE_REF_SCHEME = "t3-ref:";

/** The longest query thread find accepts; a longer quote still matches by its start. */
const MAX_QUOTE_LENGTH = 200;

export function parseMessageRefHref(href: string): string | null {
  if (!href.startsWith(MESSAGE_REF_SCHEME)) return null;
  const written = href.slice(MESSAGE_REF_SCHEME.length);
  let decoded = written;
  try {
    decoded = decodeURIComponent(written);
  } catch {
    // A stray "%" is part of the quote, not an escape.
  }
  // Find matches rendered text, which holds neither emphasis marks nor backticks.
  const quote = decoded
    .replace(/\*\*|`/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_QUOTE_LENGTH)
    .trim();
  return quote.length > 0 ? quote : null;
}

export function formatMessageRefLink(label: string, quote: string): string {
  const text = label.replace(/[[\]\\\r\n]/g, " ").trim() || quote;
  const destination = quote.replace(/[%<>\\]/g, (character) => encodeURIComponent(character));
  return `[${text}](<${MESSAGE_REF_SCHEME}${destination}>)`;
}
