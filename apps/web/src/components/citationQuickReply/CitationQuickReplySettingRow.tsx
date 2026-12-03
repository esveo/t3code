import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts";
import { useGT } from "gt-react";

import { esveoSearchableSetting } from "../esveoSettings/EsveoSettingBadge";
import { SettingResetButton, SettingsRow } from "../settings/settingsLayout";
import { useScopedSettings, useUpdateScopedSettings } from "../settings/useScopedSettings";
import { DraftInput } from "../ui/draft-input";
import { Switch } from "../ui/switch";

const MAX_OWN_REPLIES = 5;

/** Fork: own quick replies beside Cite, Yes and No, and whether suggestions load by themselves. */
export function CitationQuickReplySettingRow() {
  const gt = useGT();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const replies = settings.citationQuickReplies;
  return (
    <>
      <SettingsRow
        {...esveoSearchableSetting("citation-quick-replies")}
        description={gt(
          "Extra replies beside Cite, Yes and No when you select text in an agent's reply, separated by commas. The lightbulb button asks the text generation model for up to three more that fit the selection, its options when it asks you to choose. The agent's reply around the selection goes to that model's provider.",
        )}
        resetAction={
          replies.length > 0 ? (
            <SettingResetButton
              ariaLabel={gt("Reset own quick replies to default")}
              onClick={() =>
                updateSettings({
                  citationQuickReplies: DEFAULT_UNIFIED_SETTINGS.citationQuickReplies,
                })
              }
            />
          ) : null
        }
        control={
          <DraftInput
            size="sm"
            className="w-full sm:w-72"
            value={replies.join(", ")}
            onCommit={(next) =>
              updateSettings({
                citationQuickReplies: next
                  .split(",")
                  .map((reply) => reply.trim())
                  .filter((reply) => reply.length > 0)
                  .slice(0, MAX_OWN_REPLIES),
              })
            }
            placeholder={gt("later, explain more")}
            aria-label={gt("Own quick replies")}
          />
        }
      />
      <SettingsRow
        {...esveoSearchableSetting("citation-reply-suggestions-auto")}
        description={gt(
          "Ask the text generation model for replies to every selection as soon as the popover opens, instead of only on the lightbulb. Every selection, even one only made to copy, sends the reply to that model's provider and costs one call.",
        )}
        resetAction={
          settings.citationReplySuggestionsAuto !==
          DEFAULT_UNIFIED_SETTINGS.citationReplySuggestionsAuto ? (
            <SettingResetButton
              ariaLabel={gt("Reset automatic reply suggestions to default")}
              onClick={() =>
                updateSettings({
                  citationReplySuggestionsAuto:
                    DEFAULT_UNIFIED_SETTINGS.citationReplySuggestionsAuto,
                })
              }
            />
          ) : null
        }
        control={
          <Switch
            checked={settings.citationReplySuggestionsAuto}
            onCheckedChange={(checked) =>
              updateSettings({ citationReplySuggestionsAuto: Boolean(checked) })
            }
            aria-label={gt("Suggest replies automatically")}
          />
        }
      />
    </>
  );
}
