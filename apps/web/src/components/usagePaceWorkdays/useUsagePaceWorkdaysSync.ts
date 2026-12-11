import { setUsagePaceWorkdays } from "@t3tools/shared/usagePaceWorkdays";

import { usePrimarySettings } from "~/hooks/useSettings";

/**
 * Fork: hands the primary server's working days to the shared pace math. Called from the root
 * during render, so the usage views below it already read the new days; a string selector keeps
 * settings pushes from re-rendering the root.
 */
export function useUsagePaceWorkdaysSync() {
  const days = usePrimarySettings((settings) => settings.usagePaceWorkdays.join(","));
  setUsagePaceWorkdays(days === "" ? null : days.split(",").map(Number));
}
