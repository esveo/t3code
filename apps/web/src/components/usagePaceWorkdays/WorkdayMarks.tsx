import type { ServerProviderUsageWindow } from "@t3tools/contracts";
import { workdayMarks } from "@t3tools/shared/usagePaceWorkdays";

import { cn } from "~/lib/utils";

/**
 * Fork: hairline notches where each working day of the window ends, so the bar shows how far it
 * may drop by each evening. `className` sets the notches' vertical extent to match the bar.
 */
export function WorkdayMarks({
  window,
  className,
}: {
  readonly window: ServerProviderUsageWindow;
  readonly className?: string;
}) {
  return workdayMarks(window).map((left) => (
    <span
      key={left}
      aria-hidden
      className={cn("pointer-events-none absolute w-px -translate-x-1/2 bg-background", className)}
      style={{ left: `${left}%` }}
    />
  ));
}
