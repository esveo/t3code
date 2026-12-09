// Fork: "What's new in esveo code". Shows the changelog entries that arrived
// since the client's last start, and the whole changelog from the command
// palette. Mounted once in the root route.
import { msg, T, useGT } from "gt-react";
import { NewspaperIcon } from "lucide-react";
import { useEffect } from "react";

import { m } from "~/i18n/messages";

import { type CommandPaletteActionItem, ITEM_ICON_CLASS } from "../CommandPalette.logic";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import type { ForkChangelogEntry, ForkChangelogSection } from "./forkChangelog.logic";
import { FORK_CHANGELOG_ENTRIES, useForkChangelogStore } from "./forkChangelogStore";

export const forkChangelogCommandItem: CommandPaletteActionItem = {
  kind: "action",
  value: "action:fork-whats-new",
  searchTerms: ["what's new", "whats new", "changelog", "features", "release notes", "neu"],
  get title() {
    return m(msg("What's new"));
  },
  icon: <NewspaperIcon className={ITEM_ICON_CLASS} />,
  run: async () => useForkChangelogStore.getState().showAll(),
};

export function ForkChangelogDialog() {
  const open = useForkChangelogStore((state) => state.open);
  const view = useForkChangelogStore((state) => state.view);
  const newEntries = useForkChangelogStore((state) => state.newEntries);
  const entries = view === "new" ? newEntries : FORK_CHANGELOG_ENTRIES;
  const gt = useGT();
  const sections = [
    { section: "feature", title: gt`New features`, badge: gt`New`, variant: "success" },
    { section: "change", title: gt`Changes`, badge: gt`Changed`, variant: "info" },
    { section: "fix", title: gt`Fixes`, badge: gt`Fixed`, variant: "warning" },
    { section: null, title: null, badge: null, variant: "outline" },
  ] satisfies ReadonlyArray<{
    readonly section: ForkChangelogSection | null;
    readonly title: string | null;
    readonly badge: string | null;
    readonly variant: "success" | "info" | "warning" | "outline";
  }>;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- compares the commits seen at the last start, kept in local storage, once on mount
  useEffect(() => {
    useForkChangelogStore.getState().showNewSinceLastStart();
  }, []);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) useForkChangelogStore.getState().close();
      }}
    >
      <DialogPopup className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{gt`What's new in esveo code`}</DialogTitle>
          <DialogDescription>
            {view === "new"
              ? gt`Added by your colleagues since you last started the app.`
              : gt`Everything esveo's fork adds to T3 Code, newest first. Marked upstream: built on T3 Code's own work.`}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="space-y-5">
            {sections.map(({ section, title, badge, variant }) => {
              const sectionEntries = entries.filter((entry) => entry.section === section);
              if (sectionEntries.length === 0) return null;
              return (
                <section key={section ?? "other"}>
                  {title ? (
                    <h3 className="mb-2 font-semibold text-foreground text-sm">{title}</h3>
                  ) : null}
                  <ul className="space-y-1.5 text-sm leading-relaxed">
                    {sectionEntries.map((entry) => (
                      <li key={entry.commits[0] ?? entry.text}>
                        {badge ? (
                          <Badge className="me-1.5 align-text-bottom" size="sm" variant={variant}>
                            {badge}
                          </Badge>
                        ) : null}
                        {entry.upstream ? (
                          <Badge className="me-1.5 align-text-bottom" size="sm" variant="outline">
                            <T>upstream</T>
                          </Badge>
                        ) : null}
                        <ForkChangelogText entry={entry} />
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        </DialogPanel>
        <DialogFooter>
          {view === "new" ? (
            <Button onClick={() => useForkChangelogStore.getState().showAll()} variant="outline">
              <T>Show all</T>
            </Button>
          ) : null}
          <Button onClick={() => useForkChangelogStore.getState().close()}>
            <T>Got it</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

/** The entry's sentence, with its `code` spans set in code and its `**bold**` lead in bold. */
function ForkChangelogText({ entry }: { readonly entry: ForkChangelogEntry }) {
  let offset = 0;
  return entry.text.split(/(`[^`]*`|\*\*[^*]+\*\*)/).map((part) => {
    const start = offset;
    offset += part.length;
    if (part.startsWith("`") && part.endsWith("`") && part.length > 1) {
      return (
        <code className="rounded bg-muted px-1 font-mono text-xs" key={start}>
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong className="font-semibold text-foreground" key={start}>
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part;
  });
}
