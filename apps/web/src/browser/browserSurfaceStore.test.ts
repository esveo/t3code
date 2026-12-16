import { beforeEach, describe, expect, it } from "vite-plus/test";

import {
  acquireBrowserSurface,
  canReclaimBrowserSurface,
  useBrowserSurfaceStore,
} from "./browserSurfaceStore";

describe("browserSurfaceStore", () => {
  beforeEach(() => {
    useBrowserSurfaceStore.setState({ activityByTabId: {}, byTabId: {} });
  });

  it("lets a slot take its tab back only when no other slot is showing it", () => {
    const tabId = "contested-browser-surface";
    const rect = { x: 0, y: 0, width: 100, height: 100 };
    const byTabId = () => useBrowserSurfaceStore.getState().byTabId;
    expect(canReclaimBrowserSurface(byTabId(), tabId)).toBe(true);

    const first = acquireBrowserSurface(tabId);
    const second = acquireBrowserSurface(tabId);
    expect(first.present(rect, true)).toBe(false);
    expect(canReclaimBrowserSurface(byTabId(), tabId)).toBe(true);

    second.present(rect, true);
    expect(canReclaimBrowserSurface(byTabId(), tabId)).toBe(false);

    second.release();
    expect(canReclaimBrowserSurface(byTabId(), tabId)).toBe(true);
  });

  it("ignores updates and releases from a stale surface lease", () => {
    const tabId = "leased-browser-surface";
    const staleRect = { x: 0, y: 0, width: 500, height: 700 };
    const liveRect = { x: 10, y: 20, width: 900, height: 640 };
    const staleLease = acquireBrowserSurface(tabId);
    staleLease.present(staleRect, true);

    const liveLease = acquireBrowserSurface(tabId);
    liveLease.present(liveRect, true);
    expect(staleLease.present(staleRect, true)).toBe(false);
    staleLease.release();

    expect(useBrowserSurfaceStore.getState().byTabId[tabId]).toMatchObject({
      rect: liveRect,
      visible: true,
    });
  });
});
