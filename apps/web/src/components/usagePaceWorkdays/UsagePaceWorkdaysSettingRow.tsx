import { useGT } from "gt-react";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts";

import { esveoSearchableSetting } from "~/components/esveoSettings/EsveoSettingBadge";
import { weekdayShortLabel } from "~/components/settings/scheduledTasksSettings.logic";
import { SettingResetButton, SettingsRow } from "~/components/settings/settingsLayout";
import {
  useScopedSettings,
  useUpdateScopedSettings,
} from "~/components/settings/useScopedSettings";
import { Toggle } from "~/components/ui/toggle";
import { ToggleGroup } from "~/components/ui/toggle-group";

const WEEK_FROM_MONDAY = [1, 2, 3, 4, 5, 6, 0];

/** Fork: the days the usage pace counts, in Settings → Threads → Usage limits. */
export function UsagePaceWorkdaysSettingRow() {
  const gt = useGT();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const days = settings.usagePaceWorkdays;
  const isDefault =
    days.length === DEFAULT_UNIFIED_SETTINGS.usagePaceWorkdays.length &&
    DEFAULT_UNIFIED_SETTINGS.usagePaceWorkdays.every((day) => days.includes(day));
  return (
    <SettingsRow
      {...esveoSearchableSetting("usage-pace-workdays")}
      serverScoped
      settingKeys={["usagePaceWorkdays"]}
      description={gt`The days you work. Pace marks for weekly and longer limits count only these days, so with Monday to Friday each working day is a fifth of the week and the weekend changes nothing.`}
      resetAction={
        isDefault ? null : (
          <SettingResetButton
            ariaLabel={gt`Reset working days to default`}
            onClick={() =>
              updateSettings({ usagePaceWorkdays: DEFAULT_UNIFIED_SETTINGS.usagePaceWorkdays })
            }
          />
        )
      }
      control={
        <ToggleGroup
          multiple
          variant="outline"
          size="sm"
          aria-label={gt`Working days`}
          value={days.map(String)}
          onValueChange={(values) => {
            if (values.length === 0) return;
            updateSettings({ usagePaceWorkdays: values.map(Number).toSorted() });
          }}
        >
          {WEEK_FROM_MONDAY.map((day) => (
            <Toggle key={day} value={String(day)}>
              {weekdayShortLabel(day)}
            </Toggle>
          ))}
        </ToggleGroup>
      }
    />
  );
}
