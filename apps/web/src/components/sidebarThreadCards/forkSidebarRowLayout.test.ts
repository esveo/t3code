import { sidebarRowLayoutProblem } from "@t3tools/shared/sidebarRowLayout";
import { describe, expect, it } from "vite-plus/test";

import { FORK_DEFAULT_STORED_SIDEBAR_ROW_LAYOUT } from "./forkSidebarRowLayout";

describe("fork sidebar row layout", () => {
  // Items missing from a default never show, so an item upstream adds must be placed here.
  it("places every item upstream knows", () => {
    expect(sidebarRowLayoutProblem(FORK_DEFAULT_STORED_SIDEBAR_ROW_LAYOUT)).toBeNull();
  });
});
