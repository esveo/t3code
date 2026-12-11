import * as Effect from "effect/Effect";

import * as McpToolAccess from "../../McpToolAccess.ts";
import { NextStepsToolkit } from "./tools.ts";

const handlers = {
  suggest_next_steps: McpToolAccess.actsAsCaller((input) =>
    Effect.succeed({
      nextSteps: input.steps,
      message: "Shown as buttons when your turn ends. Now write your reply.",
    }),
  ),
} satisfies McpToolAccess.Handlers<typeof NextStepsToolkit.tools>;

export const layer = McpToolAccess.toLayer(NextStepsToolkit, handlers);
