import type { ServerProviderUsageWindow } from "@t3tools/contracts";
import { workdayMarks } from "@t3tools/shared/usagePaceWorkdays";
import { View } from "react-native";

/**
 * Fork: hairline notches where each working day of the window ends, so the bar shows how far it
 * may drop by each evening. `className` sets the notches' vertical extent to match the bar.
 */
export function WorkdayMarks(props: {
  readonly window: ServerProviderUsageWindow;
  readonly className: string;
}) {
  return workdayMarks(props.window).map((left) => (
    <View
      key={left}
      pointerEvents="none"
      className={`absolute w-px bg-grouped-card ${props.className}`}
      style={{ left: `${left}%` }}
    />
  ));
}
