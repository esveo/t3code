import { describe, expect, it, vi } from "vite-plus/test";

import { act, render } from "../../../test/render";
import "../../index.css";
import ChatMarkdown from "../ChatMarkdown";

function runButtons(container: HTMLElement) {
  return [...container.querySelectorAll<HTMLButtonElement>("button")].filter(
    (button) => button.getAttribute("aria-label") === "Run in terminal",
  );
}

describe("Run in terminal on text blocks", () => {
  it("offers a known command fenced as text or without a language", async () => {
    const onRunShellCommand = vi.fn();
    const message = (text: string) => (
      <ChatMarkdown cwd="/tmp/project" text={text} onRunShellCommand={onRunShellCommand} />
    );
    await using screen = await render(message("```text\ngit push origin --delete t3/x\n```"));
    const { container, rerender } = screen;
    await act(async () => runButtons(container)[0]!.click());
    expect(onRunShellCommand).toHaveBeenCalledExactlyOnceWith("git push origin --delete t3/x");

    await rerender(message("```\nvp test run a.test.ts\n```"));
    expect(runButtons(container)).toHaveLength(1);

    for (const text of [
      "```text\nfix(web): threads no longer spike CPU\n```",
      "```text\ngit status\ngit log\n```",
    ]) {
      await rerender(message(text));
      expect(runButtons(container)).toHaveLength(0);
    }
  });
});
