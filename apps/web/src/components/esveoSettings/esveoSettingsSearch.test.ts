import { describe, expect, it } from "vite-plus/test";

import { searchSettings } from "../settings/settingsSearch";
import { ESVEO_SETTINGS_QUERY } from "./esveoSettingsSearch";

describe("esveo settings search", () => {
  it("lists exactly the settings esveo's fork adds", () => {
    expect(
      searchSettings(ESVEO_SETTINGS_QUERY)
        .map((item) => item.id)
        .toSorted(),
    ).toEqual(
      [
        "agent-stage",
        "citation-quick-replies",
        "citation-reply-suggestions-auto",
        "context-window-control",
        "cross-project-threads",
        "easter-eggs",
        "esveo-issue-links-open-in-app",
        "esveo-notion",
        "group-sidebar-threads-by-project",
        "idle-auto-compact",
        "idle-auto-compact-after",
        "idle-auto-compact-threshold",
        "next-step-buttons",
        "parents-answer-child-questions",
        "prompt-cache-timer",
        "sidebar-child-threads",
        "thread-decisions",
        "thread-details-open-by-default",
        "two-line-thread-cards",
        "usage-pace-work-hours",
        "usage-pace-workdays",
        "voice-call-enabled",
        "voice-call-follow-up",
        "voice-call-voice",
      ].toSorted(),
    );
  });

  it("still finds a fork setting by its own words", () => {
    expect(searchSettings("voice call follow-up esveo").map((item) => item.id)).toEqual([
      "voice-call-follow-up",
    ]);
  });
});
