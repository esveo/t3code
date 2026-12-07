import { describe, expect, it } from "vite-plus/test";

import { formatMessageRefLink, parseMessageRefHref } from "./messageRefLink";

describe("parseMessageRefHref", () => {
  it("reads the quote as the markdown parser hands it over, percent-encoded", () => {
    expect(parseMessageRefHref("t3-ref:Der%20Agent%20wei%C3%9F%20nichts%20davon.")).toBe(
      "Der Agent weiß nichts davon.",
    );
  });

  it("ignores other links and empty quotes", () => {
    expect(parseMessageRefHref("t3-thread:abc")).toBeNull();
    expect(parseMessageRefHref("https://example.com/t3-ref:x")).toBeNull();
    expect(parseMessageRefHref("t3-ref:%20%20")).toBeNull();
  });

  it("drops what the rendered message does not contain", () => {
    expect(parseMessageRefHref("t3-ref:**Nur%20Agent-Antworten**%20sind%20%60Ziele%60")).toBe(
      "Nur Agent-Antworten sind Ziele",
    );
    expect(parseMessageRefHref("t3-ref:erste%20Zeile%0A%20%20zweite")).toBe("erste Zeile zweite");
  });

  it("keeps a quote with a stray percent sign", () => {
    expect(parseMessageRefHref("t3-ref:um 100% schneller")).toBe("um 100% schneller");
  });

  it("cuts a quote down to what thread find accepts", () => {
    const quote = parseMessageRefHref(`t3-ref:${"wort ".repeat(60)}`);
    expect(quote).toHaveLength(199);
    expect(quote?.endsWith("wort")).toBe(true);
  });
});

describe("formatMessageRefLink", () => {
  it("writes a link that parses back to the same quote", () => {
    const quote = "50% <mehr> Kontext [oben]";
    const link = formatMessageRefLink("siehe [oben]", quote);
    expect(link).toBe("[siehe  oben](<t3-ref:50%25 %3Cmehr%3E Kontext [oben]>)");
    const href = /\(<(.*)>\)$/.exec(link)?.[1] ?? "";
    expect(parseMessageRefHref(href)).toBe(quote);
  });
});
