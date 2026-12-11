import { useGT } from "gt-react";
import { GitForkIcon, Minimize2Icon, QuoteIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { GroupSeparator } from "../ui/group";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { CitationTarget } from "./citationTarget.logic";
import type { CitationForkTarget } from "./useCitationFork";

/** Fork: the icon of a citation target; a new compacted thread adds a small compact mark. */
export function CitationTargetIcon({
  target,
  className = "size-3.5",
}: {
  readonly target: CitationTarget;
  readonly className?: string;
}) {
  if (target === "here") return <QuoteIcon aria-hidden="true" className={className} />;
  return (
    <span aria-hidden="true" className="relative inline-flex">
      <GitForkIcon className={className} />
      {target === "compact" ? (
        <Minimize2Icon className="-right-1 -bottom-1 absolute size-2.5 rounded-full bg-background" />
      ) : null}
    </span>
  );
}

/**
 * Fork: a small icon in the citation pill and the comment editor that shows where the citation
 * goes and opens a three-row menu to pick it. Icon and menu sit directly in the pill's `Group`,
 * which positions the menu: the selection toolbar closes on a pointerdown outside its DOM, and
 * the comment editor's popover clips what hangs below it, so there the menu opens upwards.
 */
export function CitationTargetPicker({
  forkTarget,
  variant,
}: {
  readonly forkTarget: CitationForkTarget;
  readonly variant: "glass" | "default";
}) {
  const gt = useGT();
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

  if (!forkTarget.canFork) return null;
  const key = forkTarget.isMac ? "⌘" : "Ctrl";
  const labels: Record<CitationTarget, string> = {
    here: gt({ context: "citation target: cite in this thread" })`Here`,
    thread: gt({ context: "citation target" })`New thread`,
    compact: gt({ context: "citation target" })`New thread, compacted`,
  };
  const rows: ReadonlyArray<CitationTarget> = ["here", "thread", "compact"];
  const current = labels[forkTarget.target];
  const triggerLabel = forkTarget.canCompact
    ? gt`Citation goes to: ${current}. Hold ${key} for a new thread, ${key}+Shift to also compact it.`
    : gt`Citation goes to: ${current}. Hold ${key} for a new thread.`;
  const closeMenu = () => {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };
  return (
    <>
      <GroupSeparator />
      <Button
        ref={triggerRef}
        type="button"
        size={variant === "glass" ? "xs" : "icon-xs"}
        variant={variant}
        aria-label={triggerLabel}
        title={triggerLabel}
        aria-expanded={open}
        disabled={forkTarget.busy}
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => setOpen((value) => !value)}
      >
        <CitationTargetIcon target={forkTarget.target} />
      </Button>
      {open ? (
        <div
          ref={menuRef}
          role="radiogroup"
          aria-label={gt`Where the citation goes`}
          className={cn(
            "dropdown-glass absolute end-0 z-10 flex w-max flex-col rounded-lg p-1 shadow-lg",
            variant === "glass" ? "top-full mt-1" : "bottom-full mb-1",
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
          {rows.map((row) => {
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
