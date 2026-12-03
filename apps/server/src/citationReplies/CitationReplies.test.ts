import { ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { buildCitationRepliesPrompt, parseCitationReplies } from "./CitationReplies.ts";

describe("parseCitationReplies", () => {
  it("keeps three replies and drops list marks, quotes and a trailing dot", () => {
    expect(parseCitationReplies('- "erst testen"\n2. lieber nicht.\n3) dritte\nvierte')).toEqual([
      "erst testen",
      "lieber nicht",
      "dritte",
    ]);
  });

  it("skips empty, duplicate and overlong lines", () => {
    expect(parseCitationReplies(`\nSpäter\nspäter\n${"x".repeat(41)}\nwarum?`)).toEqual([
      "Später",
      "warum?",
    ]);
  });

  it("skips the language line the model names first", () => {
    expect(parseCitationReplies("language: French\npourquoi ?\net le cache ?")).toEqual([
      "pourquoi ?",
      "et le cache ?",
    ]);
  });
});

describe("parseCitationReplies without yes and no", () => {
  it("keeps an option the passage offers even when it reads like yes or no", () => {
    expect(parseCitationReplies("gut\nschnell\nja", "Lieber schnell oder gut?")).toEqual([
      "gut",
      "schnell",
    ]);
    expect(parseCitationReplies("oui\nplus tard", "On le garde ?")).toEqual(["plus tard"]);
  });

  it("drops replies that only say yes or no, since the pill has those already", () => {
    expect(parseCitationReplies("Ja!\nok\nwarum komplett?\npasst\nerst testen")).toEqual([
      "warum komplett?",
      "erst testen",
    ]);
  });
});

describe("buildCitationRepliesPrompt", () => {
  it("carries the passage, the reply and the language", () => {
    const prompt = buildCitationRepliesPrompt({
      threadId: ThreadId.make("thread"),
      selection: "drop the cache",
      message: "We could drop the cache.",
      locale: "de",
    });
    expect(prompt).toContain("<selected_passage>\ndrop the cache\n</selected_passage>");
    expect(prompt).toContain("We could drop the cache.");
    expect(prompt).toContain('"de"');
  });
});
