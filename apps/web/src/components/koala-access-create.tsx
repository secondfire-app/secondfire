import { Trans, useLingui } from "@lingui/react/macro";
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
      className="my-1 border-t border-border px-2 py-3 text-body-sm text-muted-foreground"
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
