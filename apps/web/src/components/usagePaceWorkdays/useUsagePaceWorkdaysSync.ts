import { useAtomValue } from "@effect/atom-react";
import {
  scheduleFromKey,
  scheduleKey,
  setUsagePaceSchedule,
  usagePaceScheduleOf,
} from "@t3tools/shared/usagePaceWorkdays";

import { environmentPresentations } from "~/state/presentation";

/**
 * Fork: hands the connected servers' working time to the shared pace math. Reads every server's
 * config rather than the primary one: the desktop app on the background service has no primary.
 * Called from the root during render, so the usage views below it already read the new schedule;
 * a string selector keeps config pushes from re-rendering the root.
 */
export function useUsagePaceWorkdaysSync() {
  const key = useAtomValue(environmentPresentations.serverConfigsAtom, (configs) =>
    scheduleKey(usagePaceScheduleOf(configs.values())),
  );
  setUsagePaceSchedule(scheduleFromKey(key));
}
