import type { ServerProviderUsageWindow } from "@t3tools/contracts";
import { workdayMarks } from "@t3tools/shared/usagePaceWorkdays";
import { View } from "nitro-ui-renderer";

import { useTheme } from "../../ui/theme.ts";

const FILL = { position: "absolute", top: 0, bottom: 0, left: 0, right: 0 } as const;

/**
 * Fork: card-colored hairlines where each working day of the window ends, so the bar shows how
 * far it may drop by each evening.
 */
export function WorkdayMarks(props: { readonly window: ServerProviderUsageWindow }) {
  const theme = useTheme();
  const marks = [...workdayMarks(props.window)].sort((a, b) => a - b);
  if (marks.length === 0) return null;
  return (
    <View layout={{ ...FILL, flexDirection: "row" }} isUserInteractionEnabled={false}>
      {marks.map((left, index) => (
        <View key={left} layout={{ flex: left - (marks[index - 1] ?? 0), flexDirection: "row" }}>
          <View layout={{ flex: 1 }} />
          <View layout={{ width: 1 }} style={{ background: theme.groupedCard }} />
        </View>
      ))}
      <View layout={{ flex: 100 - marks.at(-1)! }} />
    </View>
  );
}
