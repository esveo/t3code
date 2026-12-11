/**
 * Fork: next steps an agent offers with `suggest_next_steps`, which the composer shows as
 * buttons that send their message. The tool returns them, and clients read them from the
 * call's compacted output, so this reader bounds what the wire carries.
 */
export const NEXT_STEPS_TOOL_NAME = "suggest_next_steps";
export const NEXT_STEPS_MAX = 4;
export const NEXT_STEP_LABEL_MAX_LENGTH = 60;
export const NEXT_STEP_MESSAGE_MAX_LENGTH = 1_000;

export interface NextStep {
  readonly label: string;
  readonly message: string;
}

const readText = (value: unknown, maxLength: number): string | undefined => {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  return text.length > 0 && text.length <= maxLength ? text : undefined;
};

/** All or nothing, like the tool's own schema: a partial list would offer other choices. */
export function readNextSteps(value: unknown): NextStep[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > NEXT_STEPS_MAX) {
    return undefined;
  }
  const steps: NextStep[] = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null) return undefined;
    const { label, message } = entry as Record<string, unknown>;
    const readLabel = readText(label, NEXT_STEP_LABEL_MAX_LENGTH);
    const readMessage = readText(message, NEXT_STEP_MESSAGE_MAX_LENGTH);
    if (readLabel === undefined || readMessage === undefined) return undefined;
    steps.push({ label: readLabel, message: readMessage });
  }
  return steps;
}
