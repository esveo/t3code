import { claudeCloudSubagentUrl } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { CloudIcon } from "lucide-react";

/** Fork: marks an agent row whose agent works in a Claude cloud session. */
export function ClaudeCloudBadge(props: {
  readonly subagent: Parameters<typeof claudeCloudSubagentUrl>[0];
  readonly childThreadId: string | null;
}) {
  const gt = useGT();
  if (claudeCloudSubagentUrl(props.subagent, props.childThreadId) === null) return null;
  return (
    <CloudIcon
      role="img"
      aria-label={gt`Claude cloud session`}
      className="size-3.5 shrink-0 text-muted-foreground"
    />
  );
}
