import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { act, render } from "../../../test/render";
import "../../index.css";
import ChatMarkdown from "../ChatMarkdown";
import { closeThreadFind, useThreadFindStore } from "../chat/threadFindStore";

const threadRef = scopeThreadRef(EnvironmentId.make("env-1"), ThreadId.make("thread-1"));

describe("message reference links", () => {
  it("opens thread find on the quoted words, from the top of the thread", async () => {
    using _find = { [Symbol.dispose]: closeThreadFind };
    await using screen = await render(
      <ChatMarkdown
        cwd="/tmp/project"
        threadRef={threadRef}
        text="Wie [oben besprochen](<t3-ref:Der Agent weiß **nichts** davon.>) fehlt der Prompt."
      />,
    );
    const chip = [...screen.container.querySelectorAll("button")].find(
      (button) => button.textContent === "oben besprochen",
    );
    expect(chip).toBeDefined();

    await act(async () => chip!.click());

    expect(useThreadFindStore.getState()).toMatchObject({
      threadKey: scopedThreadKey(threadRef),
      query: "Der Agent weiß nichts davon.",
      start: undefined,
      offset: 0,
    });
  });

  it("shows only the label where there is no thread to search", async () => {
    await using screen = await render(
      <ChatMarkdown cwd="/tmp/project" text="Siehe [weiter oben](<t3-ref:ein Zitat>)." />,
    );
    expect(screen.container.textContent).toBe("Siehe weiter oben.");
    expect(screen.container.querySelector("button, a")).toBeNull();
  });
});
