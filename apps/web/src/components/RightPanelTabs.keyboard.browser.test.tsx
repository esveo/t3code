import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import {
  compileResolvedKeybindingsConfig,
  DEFAULT_RESOLVED_KEYBINDINGS,
} from "@t3tools/shared/keybindings";

import { act, fakeTimers, render, stubGlobal } from "../../test/render";
import { RightPanelTabs } from "./RightPanelTabs";

vi.mock("~/hooks/useTheme", () => ({ useTheme: () => ({ resolvedTheme: "light" }) }));
vi.mock("~/browser/browserDefaults", () => ({ useBrowserDefaults: () => ({ profiles: [] }) }));

const addFiles = vi.fn();
const noop = () => undefined;

function setup() {
  const stack = new DisposableStack();
  stack.use(fakeTimers());
  stack.use(
    stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      },
    ),
  );
  const getAnimations = Object.getOwnPropertyDescriptor(Element.prototype, "getAnimations");
  Object.defineProperty(Element.prototype, "getAnimations", {
    configurable: true,
    value: () => [],
  });
  stack.defer(() => {
    if (getAnimations) Object.defineProperty(Element.prototype, "getAnimations", getAnimations);
    else Reflect.deleteProperty(Element.prototype, "getAnimations");
    vi.restoreAllMocks();
  });
  addFiles.mockClear();
  vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  return stack;
}

function panel(overrides: Partial<ComponentProps<typeof RightPanelTabs>> = {}) {
  return (
    <RightPanelTabs
      mode="inline"
      open
      keybindings={DEFAULT_RESOLVED_KEYBINDINGS}
      getShortcutContext={() => ({
        terminalFocus: false,
        terminalOpen: false,
        previewFocus: false,
        previewOpen: false,
        isWeb: true,
        isDesktop: false,
      })}
      surfaces={[]}
      environmentId={null}
      activeSurfaceId={null}
      pendingSurfaceIds={new Set()}
      previewSessions={{}}
      desktopByTabId={{}}
      terminalLabelsById={new Map()}
      onActivate={noop}
      onCloseSurface={noop}
      onCloseOtherSurfaces={noop}
      onCloseSurfacesToRight={noop}
      onCloseAllSurfaces={noop}
      onCopyFilePath={noop}
      onAddBrowser={noop}
      onAddBrowserInProfile={noop}
      onAddTerminal={noop}
      onAddDiff={noop}
      onAddFiles={addFiles}
      onAddPullRequest={noop}
      onAddPullRequests={noop}
      onAddDevice={noop}
      browserAvailable={false}
      terminalAvailable={false}
      diffAvailable={false}
      filesAvailable
      pullRequestAvailable={false}
      pullRequestsAvailable={false}
      deviceAvailable={false}
      // Fork: the Git graph and agent stage tabs.
      onAddGitGraph={noop}
      onAddAgentStage={noop}
      gitGraphAvailable={false}
      agentStageAvailable={false}
      {...overrides}
    >
      content
    </RightPanelTabs>
  );
}

async function press(key: string, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options });
  await act(() => (document.activeElement ?? document.body).dispatchEvent(event));
  await act(() => vi.advanceTimersByTimeAsync(0));
  return event;
}

describe("right panel new-tab shortcut", () => {
  it.each(["MacIntel", "Win32", "Linux x86_64"])(
    "opens the menu on %s and chooses a tab",
    async (platform) => {
      using _setup = setup();
      vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
      await using _screen = await render(panel());
      const event = await press(
        "t",
        platform === "MacIntel" ? { metaKey: true } : { ctrlKey: true },
      );
      expect(event.defaultPrevented).toBe(true);
      expect(document.querySelector('[role="menu"]')?.textContent).toContain("Linked items");
      await vi.waitFor(() =>
        expect(document.activeElement?.closest('[role="menu"]')).not.toBeNull(),
      );
      expect(
        (
          await press("t", {
            metaKey: platform === "MacIntel",
            ctrlKey: platform !== "MacIntel",
            repeat: true,
          })
        ).defaultPrevented,
      ).toBe(true);
      await press("f");
      expect(addFiles).toHaveBeenCalledOnce();
      expect(document.querySelector('[role="menu"]:not([data-closed])')).toBeNull();
    },
  );

  it("leaves the shortcut alone while the mounted panel is closed", async () => {
    using _setup = setup();
    await using _screen = await render(panel({ open: false }));
    expect((await press("t", { metaKey: true })).defaultPrevented).toBe(false);
    expect(document.querySelector('[role="menu"]:not([data-closed])')).toBeNull();
  });

  it.each(["Win32", "Linux x86_64"])(
    "leaves Ctrl+T for the focused terminal on %s",
    async (platform) => {
      using _setup = setup();
      vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
      await using screen = await render(
        panel({
          getShortcutContext: () => ({
            terminalFocus: true,
            terminalOpen: true,
            previewFocus: false,
            previewOpen: false,
            isWeb: true,
            isDesktop: false,
          }),
        }),
      );
      const terminal = document.createElement("textarea");
      const onKeyDown = vi.fn();
      terminal.addEventListener("keydown", onKeyDown);
      screen.container.append(terminal);
      await act(() => terminal.focus());
      const event = await press("t", { ctrlKey: true });
      expect(event.defaultPrevented).toBe(false);
      expect(onKeyDown).toHaveBeenCalledWith(event);
      expect(document.querySelector('[role="menu"]:not([data-closed])')).toBeNull();
    },
  );

  it("uses a custom binding from a text field and closes on Escape", async () => {
    using _setup = setup();
    await using screen = await render(
      panel({
        keybindings: compileResolvedKeybindingsConfig([
          { key: "mod+y", command: "rightPanel.new" },
        ]),
      }),
    );
    const input = screen.container.appendChild(document.createElement("input"));
    input.focus();
    expect((await press("t", { metaKey: true })).defaultPrevented).toBe(false);
    await press("y", { metaKey: true });
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    await press("Escape");
    expect(document.querySelector('[role="menu"]:not([data-closed])')).toBeNull();
    const trigger = screen.container.querySelector('[aria-label="Add panel surface"]');
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(document.activeElement).toBe(trigger);
  });

  it("does not open over another popup or during text composition", async () => {
    using _setup = setup();
    await using screen = await render(panel());
    expect((await press("t", { metaKey: true, isComposing: true })).defaultPrevented).toBe(false);
    const dialog = screen.container.appendChild(document.createElement("div"));
    dialog.dataset.slot = "dialog-popup";
    dialog.dataset.open = "";
    expect((await press("t", { metaKey: true })).defaultPrevented).toBe(false);
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it("supports arrow keys with an existing tab in sheet mode and clears the menu on close", async () => {
    using _setup = setup();
    const props = {
      mode: "sheet" as const,
      surfaces: [{ id: "files" as const, kind: "files" as const }],
    };
    await using screen = await render(panel(props));
    await press("t", { metaKey: true });
    await press("ArrowDown");
    await press("ArrowDown");
    await press("ArrowDown");
    expect(document.activeElement?.textContent).toContain("Files");
    await press("Enter");
    expect(addFiles).toHaveBeenCalledOnce();
    await press("t", { metaKey: true });
    await screen.rerender(panel({ ...props, open: false }));
    expect(document.querySelector('[role="menu"]:not([data-closed])')).toBeNull();
    await screen.rerender(panel(props));
    expect(document.querySelector('[role="menu"]:not([data-closed])')).toBeNull();
  });
});
