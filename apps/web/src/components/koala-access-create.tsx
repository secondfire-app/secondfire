import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@rakazo/ui-web";
import { Building2 } from "lucide-react";
import type { ReactNode } from "react";
import { useKoalaAccessCompany } from "./koala-access-data";

/** The menu explains who creates agents without offering a command the member cannot use. */
export function KoalaAccessCreationCommand({ children }: { children: ReactNode }) {
  const { t } = useLingui();
  const company = useKoalaAccessCompany();
  if (!company.data) return null;
  if (company.data.me.canManageAgents) return children;
  const contact =
    company.data.people.find((person) => person.role === "companyAdmin")?.name ??
    company.data.people.find((person) => person.role === "owner")?.name ??
    t`a company administrator`;
  return (
    <div
      data-testid="koala-access-create-explanation"
      className="px-2 py-3 text-body-sm text-muted-foreground"
    >
      <p className="mb-1 font-medium">
        <Trans>New agent</Trans>
      </p>
      <p className="leading-relaxed">
        <Trans>Company administrators create agents. If you need one, ask {contact}.</Trans>
      </p>
    </div>
  );
}

/**
 * The account menu's way into the company settings. Before it they opened only from the small
 * "…" beside the space name. It shows only in a shared company, where those pages exist.
 */
export function KoalaCompanyMenuItem({ onOpen }: { onOpen: () => void }) {
  const company = useKoalaAccessCompany();
  if (!company.data?.me.shared) return null;
  const { canManageTeams, ledTeamIds } = company.data.me;
  return (
    <Button
      variant="ghost"
      data-testid="koala-company-menu-item"
      className="h-9 w-full justify-start gap-2.5 font-normal"
      onClick={onOpen}
    >
      <Building2 className="text-muted-foreground" strokeWidth={1.75} />
      <Trans>Company</Trans>
      <span className="ms-auto min-w-0 truncate text-body-sm text-muted-foreground">
        {canManageTeams ? (
          <Trans>People, teams, privacy</Trans>
        ) : ledTeamIds.length > 0 ? (
          <Trans>Teams, privacy</Trans>
        ) : (
          <Trans>Privacy</Trans>
        )}
      </span>
    </Button>
  );
}

/** The bell's list had no name: a small title says what the list is. */
export function KoalaActivityTitle() {
  return (
    <h2
      data-testid="koala-activity-title"
      className="px-2.5 pt-1 pb-1.5 text-body-lg font-semibold"
    >
      <Trans>Activity</Trans>
    </h2>
  );
}
