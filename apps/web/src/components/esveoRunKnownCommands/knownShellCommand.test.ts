import { describe, expect, it } from "vite-plus/test";

import { isRunnableTextCommand, runnableCommandLines } from "./knownShellCommand";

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

describe("runnableCommandLines", () => {
  it("lists each command of a block made only of known commands", () => {
    expect(
      runnableCommandLines("text", "git push origin t3/x:fork\n\n  git branch -f fork t3/x  \n"),
    ).toEqual(["git push origin t3/x:fork", "git branch -f fork t3/x"]);
    expect(runnableCommandLines("bash", "cd apps/web\nnpx tsc --noEmit\n")).toEqual([
      "cd apps/web",
      "npx tsc --noEmit",
    ]);
  });

  it("rejects single lines, prose and lines that cannot be chained with &&", () => {
    for (const code of [
      "git status\n",
      "git status\nThen push the branch.\n",
      "git commit -m x \\\n  --amend\n",
      "npm run dev &\ngit status\n",
      "git status;\ngit log\n",
      "git status # check first\ngit log\n",
      "git status\ngit\tlog\n",
      "for f in *; do\n  rm $f\ndone\n",
    ]) {
      expect(runnableCommandLines("text", code)).toBeNull();
    }
    expect(runnableCommandLines("typescript", "git status\ngit log\n")).toBeNull();
  });
});
