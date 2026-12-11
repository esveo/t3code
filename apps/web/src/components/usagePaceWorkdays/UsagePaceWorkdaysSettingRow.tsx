import { useGT } from "gt-react";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts";

import { esveoSearchableSetting } from "~/components/esveoSettings/EsveoSettingBadge";
import { weekdayShortLabel } from "~/components/settings/scheduledTasksSettings.logic";
import { SettingResetButton, SettingsRow } from "~/components/settings/settingsLayout";
import {
  useScopedSettings,
  useUpdateScopedSettings,
} from "~/components/settings/useScopedSettings";
import { Input } from "~/components/ui/input";
import { Switch } from "~/components/ui/switch";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";

const WEEK_FROM_MONDAY = [1, 2, 3, 4, 5, 6, 0];
const DEFAULT_WORK_HOURS = { start: 9 * 60, end: 18 * 60 };

const timeOf = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const minutesOf = (time: string) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours === undefined || minutes === undefined ? null : hours * 60 + minutes;
};

/** Fork: the days and hours the usage pace counts, in Settings → Threads → Usage limits. */
export function UsagePaceWorkdaysSettingRow() {
  const gt = useGT();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const days = settings.usagePaceWorkdays;
  const isDefault =
    days.length === DEFAULT_UNIFIED_SETTINGS.usagePaceWorkdays.length &&
    DEFAULT_UNIFIED_SETTINGS.usagePaceWorkdays.every((day) => days.includes(day));
  const hours = settings.usagePaceWorkHours;
  const setHour = (key: "start" | "end", time: string) => {
    const minutes = minutesOf(time);
    if (minutes === null || hours === null) return;
    const next = { ...hours, [key]: minutes };
    if (next.start < next.end) updateSettings({ usagePaceWorkHours: next });
  };
  return (
    <>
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
      <SettingsRow
        {...esveoSearchableSetting("usage-pace-work-hours")}
        serverScoped
        settingKeys={["usagePaceWorkHours"]}
        description={gt`Count only these hours of each working day, so the pace mark stands still in the evening and at night and a reset early in the morning adds no working time.`}
        control={
          <div className="flex items-center gap-2">
            {hours !== null ? (
              <>
                <Input
                  type="time"
                  nativeInput
                  className="w-32"
                  aria-label={gt`Working hours start`}
                  value={timeOf(hours.start)}
                  onChange={(event) => setHour("start", event.target.value)}
                />
                <span className="text-xs text-muted-foreground">
                  {gt({
                    context: "between the start and end of working hours, as in 09:00 to 18:00",
                  })`to`}
                </span>
                <Input
                  type="time"
                  nativeInput
                  className="w-32"
                  aria-label={gt`Working hours end`}
                  value={timeOf(hours.end)}
                  onChange={(event) => setHour("end", event.target.value)}
                />
              </>
            ) : null}
            <Switch
              checked={hours !== null}
              onCheckedChange={(checked) =>
                updateSettings({ usagePaceWorkHours: checked ? DEFAULT_WORK_HOURS : null })
              }
              aria-label={gt`Working hours`}
            />
          </div>
        }
      />
    </>
  );
}
