/** Fork: the agent offers its proposed next steps as buttons above the user's composer. */
import { OrchestratorMcpFailure } from "@t3tools/contracts";
import {
  NEXT_STEP_LABEL_MAX_LENGTH,
  NEXT_STEP_MESSAGE_MAX_LENGTH,
  NEXT_STEPS_MAX,
  NEXT_STEPS_TOOL_NAME,
} from "@t3tools/shared/esveoNextSteps";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import { areNextStepToolsOn } from "../../McpOrchestrationTools.ts";

const NextStep = Schema.Struct({
  label: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(NEXT_STEP_LABEL_MAX_LENGTH),
  ).annotate({ description: "Button text, a few words in the user's language." }),
  message: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(NEXT_STEP_MESSAGE_MAX_LENGTH),
  ).annotate({
    description: "Sent as the user's next message on click, worded as the user would say it.",
  }),
});

// Delegated children have no one at a composer to click.
const whileOnForTopLevelThreads = McpInvocationContext.hiddenFromOutsideClientsWhen(
  () => areNextStepToolsOn() && McpInvocationContext.hiddenFromSubagents(),
);

const SuggestNextStepsTool = Tool.make(NEXT_STEPS_TOOL_NAME, {
  description:
    "Turns your proposed next steps into buttons above the user's input; a click sends that step's message as their reply. Whenever your final reply leaves the user a decision about how to go on (options to pick from, a recommendation to confirm, an offer to do more), call this first with those choices, then write the reply as usual without mentioning the buttons. With two or more steps, make the last one do all of them at once. Skip it only for open questions that need the user's own words.",
  parameters: Schema.Struct({
    steps: Schema.Array(NextStep).check(Schema.isMinLength(1), Schema.isMaxLength(NEXT_STEPS_MAX)),
  }),
  success: Schema.Struct({
    nextSteps: Schema.Array(NextStep),
    message: Schema.String,
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
  ],
})
  .annotate(Tool.Title, "Suggest next steps")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, whileOnForTopLevelThreads)
  // Claude Code defers MCP tools behind ToolSearch; the agent must see this one to think of it.
  .annotate(Tool.Meta, { "anthropic/alwaysLoad": true });

export const NextStepsToolkit = Toolkit.make(SuggestNextStepsTool);
