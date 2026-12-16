import { describe, expect, it } from "vite-plus/test";

import {
  getDesktopUpdateReleaseHistoryUrl,
  getDesktopUpdateReleaseUrl,
} from "./desktopUpdate.logic";

describe("fork: desktop update release links", () => {
  it.each(["", "owner/repo/extra", "owner#notes/repo"])(
    "point at esveo's releases unless a valid repository is configured: %s",
    (repository) => {
      expect(getDesktopUpdateReleaseHistoryUrl(repository)).toBe(
        "https://github.com/esveo/t3code/releases",
      );
      expect(getDesktopUpdateReleaseUrl("1.2.3", repository)).toBe(
        "https://github.com/esveo/t3code/releases/tag/v1.2.3",
      );
    },
  );
});
