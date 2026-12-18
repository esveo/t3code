import { useGT } from "gt-react";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  GitForkIcon,
  MessagesSquareIcon,
  Minimize2Icon,
  QuoteIcon,
} from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { cn } from "~/lib/utils";
import { composerFloatingLayerProps } from "../chat/composerEventScope";
import { Button } from "../ui/button";
import { GroupSeparator } from "../ui/group";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuShortcut,
  MenuTrigger,
} from "../ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { CitationTarget } from "./citationTarget.logic";
import type { CitationForkTarget } from "./useCitationFork";

/** Fork: the icon of a citation target; a new compacted thread adds a small compact mark beside it. */
export function CitationTargetIcon({
  target,
  className = "size-3.5",
}: {
  readonly target: CitationTarget;
  readonly className?: string;
}) {
  if (target === "here") return <QuoteIcon aria-hidden="true" className={className} />;
  if (target === "sideChat") return <MessagesSquareIcon aria-hidden="true" className={className} />;
  return (
    <span aria-hidden="true" className="inline-flex items-center gap-px">
      <GitForkIcon className={className} />
      {/* Beside the fork, not over it: an overlapping mark blurs into it at button size. */}
      {target === "compact" ? <Minimize2Icon strokeWidth={2.5} className="size-2.5" /> : null}
    </span>
  );
}

/** Fork: a menu action the comment editor adds below the targets, such as Save and send. */
export type CitationEditorMenuAction = {
  readonly label: string;
  readonly shortcut: string;
  readonly disabled?: boolean;
  readonly onSelect: () => void;
};

/**
 * Fork: a small icon in the citation pill that shows where the citation goes and opens a menu to
 * pick it. In the comment editor it is the dropdown half of Save, holding the targets and Send.
 */
export function CitationTargetPicker({
  forkTarget,
  variant,
  action,
}: {
  readonly forkTarget: CitationForkTarget;
  /** `default` is the dropdown half of the editor's Save button. */
  readonly variant: "glass" | "default";
  readonly action?: CitationEditorMenuAction | undefined;
}) {
  const canPick = forkTarget.canFork || forkTarget.canSideChat;
  if (variant === "glass") return canPick ? <ToolbarTargetPicker forkTarget={forkTarget} /> : null;
  if (!canPick && !action) return null;
  return <EditorTargetPicker forkTarget={forkTarget} action={action} />;
}

/** Fork: the label of the editor's Save button, naming the target when it is not this thread. */
export function useCitationSaveLabel(forkTarget: CitationForkTarget, save: string) {
  const { labels } = useTargetTexts(forkTarget);
  return forkTarget.target === "here" ? save : labels[forkTarget.target];
}

function useTargetTexts(forkTarget: CitationForkTarget) {
  const gt = useGT();
  const key = forkTarget.isMac ? "⌘" : "Ctrl";
  const labels: Record<CitationTarget, string> = {
    here: gt({ context: "citation target: cite in this thread" })`Here`,
    thread: gt({ context: "citation target" })`New thread`,
    compact: gt({ context: "citation target" })`New thread, compacted`,
    sideChat: gt`Side chat`,
  };
  const current = labels[forkTarget.target];
  // The key hint only helps while the citation would stay here.
  const triggerLabel =
    forkTarget.target !== "here" || !forkTarget.canFork
      ? gt`Citation goes to: ${current}.`
      : forkTarget.canCompact
        ? gt`Citation goes to: ${current}. Hold ${key} for a new thread, ${key}+Shift to also compact it.`
        : gt`Citation goes to: ${current}. Hold ${key} for a new thread.`;
  return { labels, triggerLabel, menuLabel: gt`Where the citation goes` };
}

const TARGET_ROWS: ReadonlyArray<CitationTarget> = ["here", "thread", "compact", "sideChat"];

function offeredRows(forkTarget: CitationForkTarget) {
  return TARGET_ROWS.filter((row) =>
    row === "sideChat" ? forkTarget.canSideChat : row === "here" || forkTarget.canFork,
  );
}

/**
 * The comment editor's popover is too low to hold the menu, so it is a portaled `Menu`, which
 * the popover counts as its own child. Save's label names the target, so the trigger is a plain
 * chevron.
 */
function EditorTargetPicker({
  forkTarget,
  action,
}: {
  readonly forkTarget: CitationForkTarget;
  readonly action: CitationEditorMenuAction | undefined;
}) {
  const canPick = forkTarget.canFork || forkTarget.canSideChat;
  const [open, setOpen] = useState(false);
  const reasonId = useId();
  const { labels, triggerLabel, menuLabel } = useTargetTexts(forkTarget);
  const gt = useGT();
  const moreLabel = gt`More save options`;
  // Escape closes only the menu; the comment editor around it would cancel on it.
  const closeOnEscape = (event: KeyboardEvent<HTMLElement>) => {
    if (!open || event.key !== "Escape" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
  };
  return (
    <>
      <GroupSeparator />
      <Menu open={open} onOpenChange={setOpen}>
        <MenuTrigger
          render={
            <Button
              size="xs"
              aria-label={canPick ? triggerLabel : moreLabel}
              title={canPick ? triggerLabel : moreLabel}
              disabled={forkTarget.busy}
              onKeyDown={closeOnEscape}
            />
          }
        >
          <ChevronUpIcon aria-hidden="true" className="size-3.5" />
        </MenuTrigger>
        <MenuPopup
          {...composerFloatingLayerProps}
          align="end"
          side="top"
          aria-label={menuLabel}
          onKeyDown={closeOnEscape}
        >
          {canPick ? (
            <MenuRadioGroup
              value={forkTarget.picked}
              onValueChange={(value: CitationTarget) => forkTarget.pick(value)}
            >
              {offeredRows(forkTarget).map((row) => {
                const disabled = row === "compact" && !forkTarget.canCompact;
                return (
                  <MenuRadioItem
                    key={row}
                    value={row}
                    closeOnClick
                    disabled={disabled}
                    aria-describedby={disabled ? reasonId : undefined}
                  >
                    <span className="flex items-center gap-2">
                      <CitationTargetIcon target={row} className="size-3.5 text-muted-foreground" />
                      {labels[row]}
                    </span>
                  </MenuRadioItem>
                );
              })}
            </MenuRadioGroup>
          ) : null}
          {canPick && !forkTarget.canCompact ? (
            <p id={reasonId} className="max-w-56 px-2 pt-1 pb-0.5 text-muted-foreground text-xs">
              {forkTarget.compactUnavailableReason}
            </p>
          ) : null}
          {/* A new thread sends right away, so Send only adds something while the citation stays here. */}
          {action && forkTarget.target === "here" ? (
            <>
              {canPick ? <MenuSeparator /> : null}
              <MenuItem disabled={action.disabled} onClick={action.onSelect}>
                {action.label}
                <MenuShortcut>{action.shortcut}</MenuShortcut>
              </MenuItem>
            </>
          ) : null}
        </MenuPopup>
      </Menu>
    </>
  );
}

/**
 * The selection toolbar closes on a pointerdown outside its DOM, so its menu is drawn inline,
 * positioned by the toolbar's fixed `Group`.
 */
function ToolbarTargetPicker({ forkTarget }: { readonly forkTarget: CitationForkTarget }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const reasonId = useId();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the inline menu on a pointerdown outside it, like a popup would
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", close, true);
    return () => document.removeEventListener("pointerdown", close, true);
  }, [open]);

  const { labels, triggerLabel, menuLabel } = useTargetTexts(forkTarget);
  const closeMenu = () => {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };
  return (
    <>
      <Button
        ref={triggerRef}
        type="button"
        size="sm"
        variant="ghost"
        aria-label={triggerLabel}
        title={triggerLabel}
        aria-expanded={open}
        disabled={forkTarget.busy}
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => setOpen((value) => !value)}
      >
        <CitationTargetIcon target={forkTarget.target} />
        <ChevronDownIcon aria-hidden="true" className="-ms-1 size-3 opacity-64" />
      </Button>
      {open ? (
        <div
          ref={menuRef}
          role="radiogroup"
          aria-label={menuLabel}
          className={cn(
            "absolute end-0 top-full z-10 mt-1 flex w-max flex-col rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg",
          )}
          onPointerDown={(event) => event.preventDefault()}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
            // Escape closes only the menu, not the toolbar or comment editor around it.
            event.preventDefault();
            event.stopPropagation();
            closeMenu();
          }}
        >
          {forkTarget.canCompact ? null : (
            <span id={reasonId} className="sr-only">
              {forkTarget.compactUnavailableReason}
            </span>
          )}
          {offeredRows(forkTarget).map((row) => {
            const disabled = row === "compact" && !forkTarget.canCompact;
            const item = (
              <button
                key={row}
                type="button"
                role="radio"
                aria-checked={forkTarget.picked === row}
                aria-disabled={disabled || undefined}
                aria-describedby={disabled ? reasonId : undefined}
                className={cn(
                  "flex min-h-7 w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1 text-start text-sm text-foreground outline-none hover:bg-accent focus-visible:bg-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-64 aria-disabled:hover:bg-transparent",
                  forkTarget.picked === row && "font-medium",
                )}
                onClick={() => {
                  if (disabled) return;
                  forkTarget.pick(row);
                  closeMenu();
                }}
              >
                <CitationTargetIcon target={row} className="size-3.5 text-muted-foreground" />
                {labels[row]}
              </button>
            );
            if (!disabled) return item;
            return (
              <Tooltip key={row}>
                <TooltipTrigger render={item} />
                <TooltipPopup>{forkTarget.compactUnavailableReason}</TooltipPopup>
              </Tooltip>
            );
          })}
        </div>
      ) : null}
    </>
  );
}
