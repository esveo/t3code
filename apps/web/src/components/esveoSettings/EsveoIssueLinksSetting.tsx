import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { SettingResetButton, SettingsRow } from "../settings/settingsLayout";
import { useScopedSettings, useUpdateScopedSettings } from "../settings/useScopedSettings";
import { Switch } from "../ui/switch";
import { esveoSearchableSetting } from "./EsveoSettingBadge";

/** Fork: whether issue links open in the Issues panel, beside upstream's pull request switch. */
export function EsveoIssueLinksOpenInAppSetting() {
  const gt = useGT();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      {...esveoSearchableSetting("esveo-issue-links-open-in-app")}
      description={gt`Clicking an issue or work item link opens it in the Issues panel. Turn off to open issue links like any other link, on GitHub, Azure DevOps, GitLab or Linear.`}
      resetAction={
        settings.esveoIssueLinksOpenInApp !== DEFAULT_UNIFIED_SETTINGS.esveoIssueLinksOpenInApp ? (
          <SettingResetButton
            ariaLabel={gt`Reset open issues in esveo code to default`}
            onClick={() =>
              updateSettings({
                esveoIssueLinksOpenInApp: DEFAULT_UNIFIED_SETTINGS.esveoIssueLinksOpenInApp,
              })
            }
          />
        ) : null
      }
      control={
        <Switch
          checked={settings.esveoIssueLinksOpenInApp}
          onCheckedChange={(checked) =>
            updateSettings({ esveoIssueLinksOpenInApp: Boolean(checked) })
          }
          aria-label={gt`Open issues in esveo code`}
        />
      }
    />
  );
}
