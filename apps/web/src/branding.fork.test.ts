import { describe, expect, it } from "vite-plus/test";

import { formatAppDisplayName } from "./branding.logic";

describe("fork: app display name", () => {
  it.each(["Beta", "Alpha", "Latest"])("leaves the %s stage out of the name", (stageLabel) => {
    expect(formatAppDisplayName({ baseName: "esveo code", stageLabel })).toBe("esveo code");
  });

  it("names other stages", () => {
    expect(formatAppDisplayName({ baseName: "esveo code", stageLabel: "Nightly" })).toBe(
      "esveo code (Nightly)",
    );
  });
});
