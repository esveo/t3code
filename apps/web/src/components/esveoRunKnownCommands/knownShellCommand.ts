// esveo fork: agents often fence a command as `text` or without a language, which
// hides upstream's "Run in terminal" button. Such a block still gets the button
// when it starts with a well-known command; prose in a text block does not.
const PLAIN_TEXT_LANGUAGES = new Set(["text", "txt", "plaintext", "plain"]);

const KNOWN_COMMANDS = new Set([
  "git",
  "gh",
  "glab",
  "npm",
  "npx",
  "pnpm",
  "pnpx",
  "yarn",
  "bun",
  "bunx",
  "vp",
  "vpr",
  "node",
  "nvm",
  "corepack",
  "deno",
  "tsc",
  "cd",
  "ls",
  "cat",
  "mkdir",
  "rm",
  "mv",
  "cp",
  "touch",
  "chmod",
  "ln",
  "open",
  "code",
  "brew",
  "docker",
  "kubectl",
  "make",
  "cargo",
  "go",
  "python",
  "python3",
  "pip",
  "pip3",
  "uv",
  "curl",
  "wget",
  "ssh",
  "scp",
  "rsync",
  "tar",
  "unzip",
  "grep",
  "rg",
  "find",
  "sudo",
  "t3",
  "claude",
  "codex",
]);

function isPlainTextLanguage(language: string): boolean {
  return PLAIN_TEXT_LANGUAGES.has(language);
}

function startsWithKnownCommand(command: string): boolean {
  const first = command.split(/\s/, 1)[0] ?? "";
  if (KNOWN_COMMANDS.has(first)) return true;
  // A repo script such as `scripts/fork-app.sh prepare` or `./run.sh`.
  return /^(?:\.{0,2}\/)?[\w.-]+(?:\/[\w.-]+)*\.(?:sh|ps1)$/.test(first);
}

export function isRunnableTextCommand(language: string, command: string): boolean {
  return isPlainTextLanguage(language) && startsWithKnownCommand(command);
}

const SHELL_LANGUAGES = new Set(["sh", "bash", "zsh", "fish", "shell", "powershell", "pwsh"]);

/**
 * The lines of a multi-line block in which every line is one known command, or null.
 * Each line must also be safe to chain with `&&`: no trailing `\`, `&`, `;` or `|`,
 * no comment that would swallow the rest, and no control or invisible characters.
 */
export function runnableCommandLines(language: string, code: string): string[] | null {
  if (!SHELL_LANGUAGES.has(language) && !isPlainTextLanguage(language)) return null;
  const lines = code
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length < 2) return null;
  const runnable = lines.every(
    (line) =>
      startsWithKnownCommand(line) &&
      !/[\\&;|]$/.test(line) &&
      !/(?:^|\s)#/.test(line) &&
      !/[\p{Cc}\p{Cf}]/u.test(line),
  );
  return runnable ? lines : null;
}
