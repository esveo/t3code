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
 * Reads a line the way a POSIX shell would: whether every quote, backtick and `$(` closes
 * on the same line, and whether a `|` or `;` stands outside quotes.
 */
function scanLine(line: string): { closed: boolean; hasOperator: boolean } {
  const open: string[] = [];
  let hasOperator = false;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    const top = open.at(-1);
    if (top === "'") {
      if (char === "'") open.pop();
      continue;
    }
    if (char === "\\") {
      index++;
      continue;
    }
    if (char === "$" && line[index + 1] === "(") {
      open.push("(");
      index++;
      continue;
    }
    if (top === '"') {
      if (char === '"') open.pop();
      else if (char === "`") open.push("`");
      continue;
    }
    if (char === "`" && top === "`") open.pop();
    else if (char === "'" || char === '"' || char === "`") open.push(char);
    else if (char === "(" && top === "(") open.push("(");
    else if (char === ")" && top === "(") open.pop();
    else if ((char === "|" || char === ";") && top === undefined) hasOperator = true;
  }
  return { closed: open.length === 0, hasOperator };
}

/** A relative `cd` lands somewhere else when the reused terminal already moved. */
function isRelativeCd(line: string): boolean {
  const [command, target = ""] = line.split(/\s+/);
  return command === "cd" && !/^['"]?[/~]/.test(target);
}

/**
 * A multi-line block in which every line is one known command, or null. Lines that leave
 * a quote open, end in a continuation, or hold a comment or invisible characters reject the
 * whole block. `chainable` says whether `&&` keeps its promise to stop at the first failure
 * and to run the same way twice: not with a pipe or `;`, nor with a relative `cd`.
 */
export function runnableCommandLines(
  language: string,
  code: string,
): { lines: string[]; chainable: boolean } | null {
  if (!SHELL_LANGUAGES.has(language) && !isPlainTextLanguage(language)) return null;
  const lines = code
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length < 2) return null;
  let chainable = true;
  for (const line of lines) {
    const scan = scanLine(line);
    if (
      !startsWithKnownCommand(line) ||
      !scan.closed ||
      /[\\&;|]$/.test(line) ||
      /(?:^|\s)#/.test(line) ||
      /[\p{Cc}\p{Cf}]/u.test(line)
    ) {
      return null;
    }
    if (scan.hasOperator || isRelativeCd(line)) chainable = false;
  }
  return { lines, chainable };
}
