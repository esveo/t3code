import { ServerSettings, globalIdleCompaction } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import { carryOverForkIdleAutoCompact } from "./forkIdleAutoCompactCarryOver.ts";

const decodeSettings = Schema.decodeUnknownSync(ServerSettings);
const modeOf = (file: Record<string, unknown>) =>
  globalIdleCompaction(decodeSettings(carryOverForkIdleAutoCompact(file)));

describe("carryOverForkIdleAutoCompact", () => {
  it("moves the fork's switch to upstream's mode and drops the old key", () => {
    expect(modeOf({ enableIdleAutoCompact: true })).toBe("beforeCacheExpires");
    expect(modeOf({ enableIdleAutoCompact: true, idleCompaction: "onReturn" })).toBe(
      "beforeCacheExpires",
    );
    expect(carryOverForkIdleAutoCompact({ enableIdleAutoCompact: true })).not.toHaveProperty(
      "enableIdleAutoCompact",
    );
  });

  it("keeps another upstream mode and leaves a switched-off fork setting alone", () => {
    expect(modeOf({ enableIdleAutoCompact: true, idleCompaction: "off" })).toBe("off");
    expect(modeOf({ enableIdleAutoCompact: false })).toBe("onReturn");
  });
});
