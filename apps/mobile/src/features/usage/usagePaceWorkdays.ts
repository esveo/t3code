import { setUsagePaceSchedule, usagePaceScheduleOf } from "@t3tools/shared/usagePaceWorkdays";

import { appAtomRegistry } from "../../state/atom-registry";
import { environmentServerConfigsAtom } from "../../state/server";

/** Fork: keeps the shared pace math on the working time the connected servers set. */
export function installUsagePaceWorkdays(): () => void {
  return appAtomRegistry.subscribe(
    environmentServerConfigsAtom,
    (configs) => setUsagePaceSchedule(usagePaceScheduleOf(configs.values())),
    { immediate: true },
  );
}
