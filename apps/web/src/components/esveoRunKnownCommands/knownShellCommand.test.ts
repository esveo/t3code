import { describe, expect, it } from "vite-plus/test";

import { isRunnableTextCommand } from "./knownShellCommand";

describe("isRunnableTextCommand", () => {
  it("accepts text blocks that start with a known command or a script", () => {
    for (const command of [
      "git -C /Users/me/repo push origin --delete t3/feature",
      "gh issue list -R esveo/t3code",
      "vp test run src/a.test.ts",
      "cd apps/web && npx tsc --noEmit",
      "scripts/fork-app.sh prepare",
      "./setup.sh",
    ]) {
      expect(isRunnableTextCommand("text", command)).toBe(true);
    }
    expect(isRunnableTextCommand("plaintext", "npm install")).toBe(true);
  });

  it("rejects prose, output and paths in text blocks", () => {
    for (const command of [
      "fix(web): new threads no longer spike CPU",
      "Error: Cannot find module 'effect'",
      "/Users/me/repo/src/index.ts",
      "$ git status",
      "github is down",
    ]) {
      expect(isRunnableTextCommand("text", command)).toBe(false);
    }
  });

  it("leaves other languages alone", () => {
    expect(isRunnableTextCommand("typescript", "git status")).toBe(false);
    expect(isRunnableTextCommand("json", "git status")).toBe(false);
  });
});
