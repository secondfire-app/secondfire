import { Plural, Trans } from "@lingui/react/macro";
import type { McpServerHealth } from "@rakazo/contracts";

/** Operator-managed memory has no personal-server controls or endpoint details. */
export function SpaceMemoryServerRow({ health }: { health: McpServerHealth }) {
  return (
    <li className="flex items-center justify-between gap-3 py-3" data-testid="space-memory-server">
      <div className="min-w-0">
        <p className="text-body font-medium text-foreground">
          <Trans>Space memory</Trans>
        </p>
        <p className="text-label text-muted-foreground">
          {health.status === "ok" ? <Trans>Available</Trans> : <Trans>Unavailable</Trans>}
        </p>
      </div>
      {health.toolCount !== null ? (
        <span className="shrink-0 text-label text-muted-foreground">
          <Plural value={health.toolCount} one="# tool" other="# tools" />
        </span>
      ) : null}
    </li>
  );
}
