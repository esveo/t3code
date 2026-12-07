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
      "```text\ngit status\nThen push.\n```",
    ]) {
      await rerender(message(text));
      expect(runButtons(container)).toHaveLength(0);
    }
  });

  it("runs a block of several commands all at once or one line at a time", async () => {
    const onRunShellCommand = vi.fn();
    await using screen = await render(
      <ChatMarkdown
        cwd="/tmp/project"
        text={"```\ngit push origin t3/x:fork\ngit branch -f fork t3/x\n```"}
        onRunShellCommand={onRunShellCommand}
      />,
    );
    const openMenu = async () => {
      const buttons = runButtons(screen.container);
      expect(buttons).toHaveLength(1);
      await act(async () => buttons[0]!.click());
    };
    const menuItem = async (text: string) => {
      await vi.waitFor(() => {
        const item = [...document.querySelectorAll<HTMLElement>('[data-slot="menu-item"]')].find(
          (element) => element.textContent === text,
        );
        expect(item).toBeDefined();
      });
      return [...document.querySelectorAll<HTMLElement>('[data-slot="menu-item"]')].find(
        (element) => element.textContent === text,
      )!;
    };

    await openMenu();
    const runAll = await menuItem("Run all, stop at the first error");
    await act(async () => runAll.click());
    expect(onRunShellCommand).toHaveBeenLastCalledWith(
      "git push origin t3/x:fork && git branch -f fork t3/x",
    );

    await openMenu();
    const secondLine = await menuItem("git branch -f fork t3/x");
    await act(async () => secondLine.click());
    expect(onRunShellCommand).toHaveBeenLastCalledWith("git branch -f fork t3/x");
    expect(onRunShellCommand).toHaveBeenCalledTimes(2);
  });
});
