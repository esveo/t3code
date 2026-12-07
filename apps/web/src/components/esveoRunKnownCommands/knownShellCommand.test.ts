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
  it("chains a block made only of known commands", () => {
    expect(
      runnableCommandLines("text", "git push origin t3/x:fork\n\n  git branch -f fork t3/x  \n"),
    ).toEqual({ lines: ["git push origin t3/x:fork", "git branch -f fork t3/x"], chainable: true });
    expect(
      runnableCommandLines("bash", `cd ~/repo\ngit commit -m "it's done; ship (now)"\n`),
    ).toEqual({ lines: ["cd ~/repo", `git commit -m "it's done; ship (now)"`], chainable: true });
  });

  it("offers single lines only where && would not stop at a failure or repeat the same way", () => {
    for (const code of [
      "npm test | tail -20\ngit push\n",
      "git pull || true\ngit push\n",
      "cd apps/web\nnpx tsc --noEmit\n",
    ]) {
      expect(runnableCommandLines("text", code)?.chainable).toBe(false);
    }
  });

  it("rejects single lines, prose, open quotes and lines that continue elsewhere", () => {
    for (const code of [
      "git status\n",
      "git status\nThen push the branch.\n",
      'git commit -m "fix: thing\ngit status is now quiet"\n',
      "git commit -m `date\ngit log`\n",
      "git commit -m $(echo\ngit log)\n",
      "git commit -m x \\\n  --amend\n",
      "npm run dev &\ngit status\n",
      "git status # check first\ngit log\n",
      "git status\ngit\tlog\n",
      "for f in *; do\n  rm $f\ndone\n",
    ]) {
      expect(runnableCommandLines("text", code)).toBeNull();
    }
    expect(runnableCommandLines("typescript", "git status\ngit log\n")).toBeNull();
  });
});
