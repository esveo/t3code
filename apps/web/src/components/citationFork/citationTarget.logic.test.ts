import { describe, expect, it } from "vite-plus/test";

import {
  citationForkTitle,
  citationTargetKeys,
  NO_TARGET_KEYS,
  resolveCitationTarget,
} from "./citationTarget.logic";

describe("resolveCitationTarget", () => {
  const base = { picked: "here", keys: NO_TARGET_KEYS, canFork: true, canCompact: true } as const;

  it.each([
    ["picked target without keys", { picked: "thread" }, "thread"],
    ["held primary key over the picked one", { keys: { primary: true, shift: false } }, "thread"],
    ["primary and shift to compact", { keys: { primary: true, shift: true } }, "compact"],
    ["shift alone does nothing", { keys: { primary: false, shift: true } }, "here"],
    [
      "compact falls back to a plain fork",
      { keys: { primary: true, shift: true }, canCompact: false },
      "thread",
    ],
    ["a picked compact falls back too", { picked: "compact", canCompact: false }, "thread"],
    ["an unforkable reply stays here", { picked: "compact", canFork: false }, "here"],
    ["picked side chat", { picked: "sideChat", canSideChat: true }, "sideChat"],
    [
      "side chat needs no fork",
      { picked: "sideChat", canFork: false, canSideChat: true },
      "sideChat",
    ],
    [
      "held primary key over a picked side chat",
      { picked: "sideChat", canSideChat: true, keys: { primary: true, shift: false } },
      "thread",
    ],
    ["side chat without one stays here", { picked: "sideChat" }, "here"],
  ] as const)("%s", (_name, overrides, expected) => {
    expect(resolveCitationTarget({ ...base, ...overrides })).toBe(expected);
  });
});

describe("citationTargetKeys", () => {
  const event = { metaKey: false, ctrlKey: true, shiftKey: true };

  it("uses Cmd on a Mac, where Ctrl+click opens the context menu", () => {
    expect(citationTargetKeys(event, true)).toEqual({ primary: false, shift: true });
    expect(citationTargetKeys(event, false)).toEqual({ primary: true, shift: true });
  });

  it("ignores AltGr, which reports Ctrl and Alt on Windows while typing", () => {
    expect(citationTargetKeys({ ...event, altKey: true }, false).primary).toBe(false);
  });
});

describe("citationForkTitle", () => {
  it("puts the answer before the source thread", () => {
    expect(citationForkTitle({ answer: "Yes", sourceTitle: "Streamline cite fork" })).toBe(
      "Yes | Streamline cite fork",
    );
  });

  it("cuts a long answer and keeps the thread name whole", () => {
    const sourceTitle = "Streamline the citation fork";
    const title = citationForkTitle({ answer: `${"word ".repeat(30)}\nsecond line`, sourceTitle });
    expect(title?.endsWith(`… | ${sourceTitle}`)).toBe(true);
    expect(title!.length).toBeLessThanOrEqual(80);
  });

  it("leaves the title to the caller without an answer", () => {
    expect(citationForkTitle({ answer: "  ", sourceTitle: "Thread" })).toBeUndefined();
  });
});
