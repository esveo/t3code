import { isModifierPairShortcut, type SnapShotShortcut } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { formatSnapShotShortcutLabel } from "../../lib/snapShotShortcut";
import { isMacPlatform } from "../../lib/utils";
import { esveoSearchableSetting } from "../esveoSettings/EsveoSettingBadge";
import { SettingsRow } from "../settings/settingsLayout";

/** Fork: on macOS, Command with a modifier-pair SnapShot shortcut selects a screen region. */
export function SnapShotRegionSettingRow({ shortcut }: { shortcut: SnapShotShortcut }) {
  const gt = useGT();
  if (!isMacPlatform(navigator.platform) || !isModifierPairShortcut(shortcut)) return null;
  return (
    <SettingsRow
      {...esveoSearchableSetting("snap-shot-region")}
      description={gt`Hold Command while pressing ${{ shortcut: formatSnapShotShortcutLabel(shortcut) }} to select a screen region on any display instead of the window. Esc cancels.`}
    />
  );
}
