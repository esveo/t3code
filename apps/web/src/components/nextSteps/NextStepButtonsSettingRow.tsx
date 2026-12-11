import { useGT } from "gt-react";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts";

import { ScopedSwitch } from "~/components/settings/ScopedSwitch";
import { SettingResetButton, SettingsRow } from "~/components/settings/settingsLayout";
import { esveoSearchableSetting } from "~/components/esveoSettings/EsveoSettingBadge";
import {
  useScopedSettings,
  useUpdateScopedSettings,
} from "~/components/settings/useScopedSettings";

/** Fork: the opt-in for the agent's next steps as buttons above the composer. */
export function NextStepButtonsSettingRow() {
  const gt = useGT();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      {...esveoSearchableSetting("next-step-buttons")}
      serverScoped
      settingKeys={["nextStepButtonsEnabled"]}
      description={gt`When an agent proposes how to go on, its proposals appear as buttons above the composer. A click sends one as your reply. Running sessions pick up a change.`}
      resetAction={
        settings.nextStepButtonsEnabled !== DEFAULT_UNIFIED_SETTINGS.nextStepButtonsEnabled ? (
          <SettingResetButton
            ariaLabel={gt`Reset next step buttons to default`}
            onClick={() =>
              updateSettings({
                nextStepButtonsEnabled: DEFAULT_UNIFIED_SETTINGS.nextStepButtonsEnabled,
              })
            }
          />
        ) : null
      }
      control={
        <ScopedSwitch
          settingKeys={["nextStepButtonsEnabled"]}
          checked={settings.nextStepButtonsEnabled}
          onCheckedChange={(checked) =>
            updateSettings({ nextStepButtonsEnabled: Boolean(checked) })
          }
          aria-label={gt`Next step buttons`}
        />
      }
    />
  );
}
