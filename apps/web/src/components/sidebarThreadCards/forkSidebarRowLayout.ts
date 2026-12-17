/**
 * Fork: the web sidebar's stock card is two lines, as a default of upstream's row layout, so a
 * layout arranged in Settings or set with `t3_theme_set` replaces it whole and hidden items list
 * under Hidden. `../sidebar/sidebarRowLayout` re-exports these over upstream's.
 */
import type { DefaultStoredSidebarRowLayout } from "@t3tools/shared/sidebarRowLayout";
import {
  isDefaultSidebarRowLayout as upstreamIsDefault,
  resolveSidebarRowLayout as upstreamResolve,
  type SidebarRowLayout,
  type StoredSidebarRowLayout,
  storedSidebarRowLayout as upstreamStored,
} from "@t3tools/client-runtime/thread-row-layout";

// The title line ends with what used to sit on the third line; the environment only shows when
// a thread runs elsewhere, so the compact icon costs nothing on a single machine.
export const FORK_DEFAULT_STORED_SIDEBAR_ROW_LAYOUT: DefaultStoredSidebarRowLayout = {
  top: ["projectIcon", "projectName", "spacer", "time"],
  middle: [
    "title",
    "spacer",
    "environment:compact",
    "terminals",
    "subagents",
    "pullRequest",
    "issues",
    "agents",
  ],
  bottom: [],
  hidden: ["branch:wide"],
};

export function resolveSidebarRowLayout(
  stored: StoredSidebarRowLayout,
  defaults: DefaultStoredSidebarRowLayout = FORK_DEFAULT_STORED_SIDEBAR_ROW_LAYOUT,
): SidebarRowLayout {
  return upstreamResolve(stored, defaults);
}

export const DEFAULT_SIDEBAR_ROW_LAYOUT = resolveSidebarRowLayout({});

export function isDefaultSidebarRowLayout(
  layout: SidebarRowLayout,
  defaults: DefaultStoredSidebarRowLayout = FORK_DEFAULT_STORED_SIDEBAR_ROW_LAYOUT,
): boolean {
  return upstreamIsDefault(layout, defaults);
}

export function storedSidebarRowLayout(
  layout: SidebarRowLayout,
  defaults: DefaultStoredSidebarRowLayout = FORK_DEFAULT_STORED_SIDEBAR_ROW_LAYOUT,
): StoredSidebarRowLayout {
  return upstreamStored(layout, defaults);
}
