import { useGT } from "gt-react";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts";

import { esveoSearchableSetting } from "~/components/esveoSettings/EsveoSettingBadge";
import { ScopedSwitch } from "~/components/settings/ScopedSwitch";
import { SettingResetButton, SettingsRow } from "~/components/settings/settingsLayout";
import {
  useScopedSettings,
  useUpdateScopedSettings,
} from "~/components/settings/useScopedSettings";

/** Fork: the opt-in for mirroring the Claude Code cloud sessions threads start. */
export function ClaudeCloudSettingRow() {
  const gt = useGT();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      {...esveoSearchableSetting("claude-cloud-sessions")}
      serverScoped
      settingKeys={["claudeCloudSessionsEnabled"]}
      description={gt`Shows the cloud sessions (claude.ai/code) a Claude thread starts as read-only subthreads. This reads an undocumented Claude interface with your Claude login, so it can stop working at any time and carries a small risk for your account. Off sends nothing there. Not available on a Mac, where Claude keeps the login in the keychain.`}
      resetAction={
        settings.claudeCloudSessionsEnabled !==
        DEFAULT_UNIFIED_SETTINGS.claudeCloudSessionsEnabled ? (
          <SettingResetButton
            ariaLabel={gt`Reset show Claude cloud sessions to default`}
            onClick={() =>
              updateSettings({
                claudeCloudSessionsEnabled: DEFAULT_UNIFIED_SETTINGS.claudeCloudSessionsEnabled,
              })
            }
          />
        ) : null
      }
      control={
        <ScopedSwitch
          settingKeys={["claudeCloudSessionsEnabled"]}
          checked={settings.claudeCloudSessionsEnabled}
          onCheckedChange={(checked) =>
            updateSettings({ claudeCloudSessionsEnabled: Boolean(checked) })
          }
          aria-label={gt`Show Claude cloud sessions`}
        />
      }
    />
  );
}
