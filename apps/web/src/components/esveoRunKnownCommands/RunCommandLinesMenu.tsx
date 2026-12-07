import { useGT } from "gt-react";
import { PlayIcon } from "lucide-react";

import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

/** esveo fork: "Run in terminal" for a block of several commands, all at once or one line. */
export function RunCommandLinesMenu({
  lines,
  chainable,
  onRun,
}: {
  lines: readonly string[];
  chainable: boolean;
  onRun: (command: string) => void;
}) {
  const gt = useGT();
  return (
    <Menu>
      <SharedTooltipTrigger
        label={gt`Run in terminal`}
        render={
          <MenuTrigger
            render={
              <Button
                type="button"
                variant="ghost-muted"
                size="icon-xs"
                aria-label={gt`Run in terminal`}
              />
            }
          />
        }
      >
        <PlayIcon className="size-3" />
      </SharedTooltipTrigger>
      <MenuPopup align="end" className="max-w-[min(36rem,90vw)]">
        {chainable ? (
          <>
            <MenuItem onClick={() => onRun(lines.join(" && "))}>
              {gt`Run all, stop at the first error`}
            </MenuItem>
            <MenuSeparator />
          </>
        ) : null}
        {[...new Set(lines)].map((line) => (
          <MenuItem key={line} onClick={() => onRun(line)}>
            <code className="font-mono text-xs break-all whitespace-pre-wrap">{line}</code>
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}
