import { setUsagePaceWorkdays, usagePaceWorkdaysOf } from "@t3tools/shared/usagePaceWorkdays";

import { appAtomRegistry } from "../../state/registry.ts";
import { environmentServerConfigsAtom } from "../../state/threadList.ts";

/** Fork: keeps the shared pace math on the working days the connected servers set. */
export function installUsagePaceWorkdays(): () => void {
  return appAtomRegistry.subscribe(
    environmentServerConfigsAtom,
    (configs) => setUsagePaceWorkdays(usagePaceWorkdaysOf(configs.values())),
    { immediate: true },
  );
}
