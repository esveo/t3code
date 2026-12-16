import { useGT } from "gt-react";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts";

import { ScopedSwitch } from "~/components/settings/ScopedSwitch";
import { SettingResetButton, SettingsRow } from "~/components/settings/settingsLayout";
import { esveoSearchableSetting } from "~/components/esveoSettings/EsveoSettingBadge";
import {
  useScopedSettings,
  useUpdateScopedSettings,
} from "~/components/settings/useScopedSettings";

/** Fork: the opt-in for the agents' terminal reading tools. */
export function TerminalToolsSettingRow() {
  const gt = useGT();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      {...esveoSearchableSetting("terminal-tools")}
      serverScoped
      settingKeys={["terminalToolsEnabled"]}
      description={gt`Lets agents list a thread's terminals and read their recent output, such as a dev server's log. Off saves every thread the tokens these tools cost. Running sessions pick up a change.`}
      resetAction={
        settings.terminalToolsEnabled !== DEFAULT_UNIFIED_SETTINGS.terminalToolsEnabled ? (
          <SettingResetButton
            ariaLabel={gt`Reset agents read terminals to default`}
            onClick={() =>
              updateSettings({
                terminalToolsEnabled: DEFAULT_UNIFIED_SETTINGS.terminalToolsEnabled,
              })
            }
          />
        ) : null
      }
      control={
        <ScopedSwitch
          settingKeys={["terminalToolsEnabled"]}
          checked={settings.terminalToolsEnabled}
          onCheckedChange={(checked) => updateSettings({ terminalToolsEnabled: Boolean(checked) })}
          aria-label={gt`Agents read terminals`}
        />
      }
    />
  );
}
