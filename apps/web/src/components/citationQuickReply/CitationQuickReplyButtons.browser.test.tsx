import {
  type AssistantCitation,
  DEFAULT_CLIENT_SETTINGS,
  EnvironmentId,
  ThreadId,
} from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { Atom } from "effect/reactivity";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { AssistantSelectionToolbar } from "../chat/AssistantSelectionToolbar";

const suggest = vi.hoisted(() => vi.fn());
vi.mock("./citationRepliesState", () => ({
  suggestCitationReplies: { permissionAtom: () => Atom.make(true) },
}));
vi.mock("~/state/use-atom-command", () => ({ useAtomCommand: () => suggest }));

function withOwnReplies(citationQuickReplies: string[], citationReplySuggestionsAuto = false) {
  suggest.mockReset();
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    citationQuickReplies,
    citationReplySuggestionsAuto,
  });
  return { [Symbol.dispose]: () => __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS) };
}

const threadRef = {
  environmentId: EnvironmentId.make("environment"),
  threadId: ThreadId.make("thread"),
};

function mount(onCite: Parameters<typeof AssistantSelectionToolbar>[0]["onCite"]) {
  function Timeline() {
    const [viewport, setViewport] = useState<HTMLElement | null>(null);
    return (
      <div ref={setViewport} style={{ height: 200, overflow: "auto" }}>
        <p data-assistant-citation-source="answer">Shall we ship this today</p>
        <AssistantSelectionToolbar
          viewport={viewport}
          threadRef={threadRef}
          isWorking={false}
          {...(onCite ? { onCite } : {})}
        />
      </div>
    );
  }
  return render(<Timeline />);
}

describe("citation quick replies", () => {
  it.each([
    ["Cite selection with the comment yes", "yes"],
    ["Cite selection with the comment no", "no"],
  ])("%s cites the selection with that comment", async (label, comment) => {
    const onCite = vi.fn((_citation: AssistantCitation) => true);
    await using screen = await mount(onCite);
    await userEvent.tripleClick(screen.getByText("Shall we ship this today"));
    await page.getByRole("button", { name: label }).click();

    expect(onCite).toHaveBeenCalledOnce();
    expect(onCite.mock.lastCall?.[0]).toMatchObject({
      messageId: "answer",
      text: "Shall we ship this today",
      comment,
    });
    expect(window.getSelection()?.isCollapsed).toBe(true);
  });

  it("leaves a plain Cite without a comment, so the comment editor still opens", async () => {
    const onCite = vi.fn((_citation: AssistantCitation) => true);
    await using screen = await mount(onCite);
    await userEvent.tripleClick(screen.getByText("Shall we ship this today"));
    await page.getByRole("button", { name: "Cite selection in composer" }).click();

    expect(onCite.mock.lastCall?.[0]).not.toHaveProperty("comment");
  });

  it("keeps Tab reaching the actions, starting with Cite", async () => {
    await using screen = await mount(() => true);
    await userEvent.tripleClick(screen.getByText("Shall we ship this today"));
    await expect
      .element(page.getByRole("button", { name: "Cite selection in composer" }))
      .toBeVisible();
    await userEvent.keyboard("{Tab}");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Cite selection in composer");
    await userEvent.keyboard("{Tab}");
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Cite selection with the comment yes",
    );
  });

  it("offers the user's own replies from settings", async () => {
    using _settings = withOwnReplies(["later"]);
    const onCite = vi.fn((_citation: AssistantCitation) => true);
    await using screen = await mount(onCite);
    await userEvent.tripleClick(screen.getByText("Shall we ship this today"));
    await page.getByRole("button", { name: "Cite selection with the comment later" }).click();

    expect(onCite.mock.lastCall?.[0]).toMatchObject({ comment: "later" });
  });

  it("asks for suggestions on the lightbulb and cites with the one picked", async () => {
    using _settings = withOwnReplies([]);
    suggest.mockResolvedValue({ _tag: "Success", value: { replies: ["test first", "why"] } });
    const onCite = vi.fn((_citation: AssistantCitation) => true);
    await using screen = await mount(onCite);
    await userEvent.tripleClick(screen.getByText("Shall we ship this today"));
    await page.getByRole("button", { name: "Suggest replies to the selection" }).click();

    expect(suggest).toHaveBeenCalledOnce();
    expect(suggest.mock.lastCall?.[0]).toMatchObject({
      environmentId: "environment",
      input: {
        threadId: "thread",
        selection: "Shall we ship this today",
        message: "Shall we ship this today",
      },
    });
    await page
      .getByRole("button", { name: "Cite selection with the suggested comment why" })
      .click();
    expect(onCite.mock.lastCall?.[0]).toMatchObject({ comment: "why" });
  });

  it("suggests replies without a click when the setting asks for it", async () => {
    using _settings = withOwnReplies([], true);
    suggest.mockResolvedValue({ _tag: "Success", value: { replies: ["why"] } });
    const onCite = vi.fn((_citation: AssistantCitation) => true);
    await using screen = await mount(onCite);
    await userEvent.tripleClick(screen.getByText("Shall we ship this today"));

    await page
      .getByRole("button", { name: "Cite selection with the suggested comment why" })
      .click();
    expect(suggest).toHaveBeenCalledOnce();
    expect(suggest.mock.lastCall?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(onCite.mock.lastCall?.[0]).toMatchObject({ comment: "why" });
  });

  it("offers the lightbulb again when an automatic suggestion fails", async () => {
    using _settings = withOwnReplies([], true);
    suggest.mockResolvedValue({ _tag: "Failure", cause: Cause.fail(new Error("no provider")) });
    await using screen = await mount(() => true);
    await userEvent.tripleClick(screen.getByText("Shall we ship this today"));

    await expect
      .element(page.getByRole("button", { name: "Suggest replies to the selection" }))
      .toBeEnabled();
  });
});
