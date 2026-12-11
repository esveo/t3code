import { describe, expect, it } from "vite-plus/test";

import { matchingBlocks, type ReplyBlock } from "./nextStepMatching";

// An eight-option reply and the steps Opus offered for it, from a real thread.
const list: ReplyBlock[] = [
  { text: "Hier sind acht Optionen, die wichtigste zuerst:", number: null },
  ...[
    "Gescheiterte Builds im Update-Menü zeigen",
    "Netzfehler einmal statt minütlich loggen",
    "fork-app.ps1 abgleichen: welche Fixes betreffen auch Windows",
    "Fertigen App-Build wiederverwenden",
  ].map((text, index) => ({ text, number: index + 1 })),
];
const step = (label: string, message: string) => ({ label, message });

describe("matchingBlocks", () => {
  it("follows the numbers a step names, ranges and lists included", () => {
    const steps = [
      step("Option 1 umsetzen", "Setz Option 1 um."),
      step("Optionen 1 und 2", "Setz Option 1 und 2 zusammen um."),
      step("Do 1–3 plus test", "Implement items 1-3."),
      step("Umsetzen: 1 und 2", "Implement improvements 1 and 2 in src/config.ts."),
      step("Nur 1", "Implement only improvement 1 in src/config.ts."),
    ];
    expect(matchingBlocks(list, steps, 0)).toEqual([1]);
    expect(matchingBlocks(list, steps, 1)).toEqual([1, 2]);
    expect(matchingBlocks(list, steps, 2)).toEqual([1, 2, 3]);
    expect(matchingBlocks(list, steps, 3)).toEqual([1, 2]);
    expect(matchingBlocks(list, steps, 4)).toEqual([1]);
    // A reply without that numbering matches nothing, so an earlier reply is searched next.
    expect(matchingBlocks([{ text: "I'd do 1 and 2 first.", number: null }], steps, 3)).toEqual([]);
  });

  it("matches by shared words when no number is named, and tints nothing on a weak match", () => {
    const steps = [
      step("Abgleich mit fork-app.ps1", "Gleich fork-app.ps1 mit den Fixes ab."),
      step("Kaffee kochen", "Koch bitte Kaffee."),
    ];
    expect(matchingBlocks(list, steps, 0)).toEqual([3]);
    expect(matchingBlocks(list, steps, 1)).toEqual([]);
  });

  it("gives a step that does everything the whole list, or else the others' passages", () => {
    const steps = [
      step("Builds im Menü zeigen", "Zeig gescheiterte Builds im Update-Menü."),
      step("ps1 abgleichen", "Gleich fork-app.ps1 mit den Fixes ab."),
      step("Alles umsetzen", "Mach alles davon."),
    ];
    expect(matchingBlocks(list, steps, 2)).toEqual([1, 2, 3, 4]);
    const unnumbered = list.map((block) => ({ ...block, number: null }));
    expect(matchingBlocks(unnumbered, steps, 2)).toEqual([1, 3]);
  });
});
