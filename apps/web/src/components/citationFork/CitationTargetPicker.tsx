import { useGT } from "gt-react";
import { GitForkIcon, Minimize2Icon, QuoteIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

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
 * goes and opens a three-row menu to pick it. The menu stays inside the pill's DOM, since the
 * selection toolbar closes on a pointerdown outside it.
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
  const containerRef = useRef<HTMLSpanElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the inline menu on a pointerdown outside it, like a popup would
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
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
  const triggerLabel = gt`Citation goes to: ${labels[forkTarget.target]}. Hold ${key} for a new thread, ${key}+Shift to also compact it.`;
  return (
    <>
      <GroupSeparator />
      <span ref={containerRef} className="relative inline-flex">
        <Button
          type="button"
          size={variant === "glass" ? "xs" : "icon-xs"}
          variant={variant}
          aria-label={triggerLabel}
          title={triggerLabel}
          aria-haspopup="menu"
          aria-expanded={open}
          disabled={forkTarget.busy}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => setOpen((value) => !value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && open) {
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
            }
          }}
        >
          <CitationTargetIcon target={forkTarget.target} />
        </Button>
        {open ? (
          <div
            role="menu"
            aria-label={gt`Where the citation goes`}
            className="dropdown-glass absolute end-0 top-full z-10 mt-1 flex w-max flex-col rounded-lg p-1 shadow-lg"
            onPointerDown={(event) => event.preventDefault()}
          >
            {rows.map((row) => {
              const disabled = row === "compact" && !forkTarget.canCompact;
              const item = (
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={forkTarget.picked === row}
                  disabled={disabled}
                  className={cn(
                    "flex min-h-7 w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1 text-start text-sm text-foreground outline-none hover:bg-accent focus-visible:bg-accent disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-64",
                    forkTarget.picked === row && "font-medium",
                  )}
                  onClick={() => {
                    forkTarget.pick(row);
                    setOpen(false);
                  }}
                >
                  <CitationTargetIcon target={row} className="size-3.5 text-muted-foreground" />
                  {labels[row]}
                </button>
              );
              if (!disabled)
                return (
                  <span key={row} className="flex">
                    {item}
                  </span>
                );
              // A disabled button gets no pointer events, so the reason hangs on its wrapper.
              return (
                <Tooltip key={row}>
                  <TooltipTrigger render={<span className="flex" />}>{item}</TooltipTrigger>
                  <TooltipPopup>{forkTarget.compactUnavailableReason}</TooltipPopup>
                </Tooltip>
              );
            })}
          </div>
        ) : null}
      </span>
    </>
  );
}
