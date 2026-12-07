import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { CornerLeftUpIcon } from "lucide-react";

import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { openThreadFindOnQuery } from "../chat/threadFindStore";
import { ContextChip, ContextChipLabel } from "../ContextChip";
import { formatMessageRefLink } from "./messageRefLink";

/**
 * Fork: an agent's reference to an earlier message. Clicking it opens thread
 * find on the quoted words, which starts at the thread's first match: the
 * message that said them, however far up, since find loads the history it needs.
 */
export function MessageRefChip(props: {
  threadRef: ScopedThreadRef;
  quote: string;
  label: string;
}) {
  const gt = useGT();
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <ContextChip
            kind="citation"
            render={<button type="button" />}
            aria-label={gt`Jump to the earlier message: ${{ label: props.label }}`}
            data-markdown-copy={formatMessageRefLink(props.label, props.quote)}
            onClick={() =>
              openThreadFindOnQuery(scopedThreadKey(props.threadRef), { query: props.quote })
            }
          />
        }
      >
        <CornerLeftUpIcon aria-hidden="true" />
        <ContextChipLabel>{props.label}</ContextChipLabel>
      </TooltipTrigger>
      <TooltipPopup side="top">“{props.quote}”</TooltipPopup>
    </Tooltip>
  );
}
