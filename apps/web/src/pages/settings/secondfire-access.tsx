import type { Me } from "@secondfire/contracts";
import { accessLabel, deliveriesLabel } from "@secondfire/secondfire-brand/menu";
import { navLinkPath } from "@secondfire/secondfire-guide/nav-links";
import { useNavigate } from "react-router-dom";
import { SettingsGroup, SettingsListRow } from "../../components/settings/SettingsRows";

export function PixelAccess({
  section,
  workspace,
}: {
  section: string;
  workspace?: Pick<Me, "spaceId" | "navLinks"> | null;
}) {
  const page =
    section === "models"
      ? "koala-models"
      : section === "confirmations"
        ? "koala-permissions"
        : null;
  if (!page || !workspace?.navLinks?.some((link) => link.id === page)) return null;
  return <AccessRow page={page} spaceId={workspace.spaceId} />;
}

function AccessRow({ page, spaceId }: { page: string; spaceId: string }) {
  const navigate = useNavigate();
  return (
    <SettingsGroup className="mb-6">
      <SettingsListRow
        label={page === "koala-models" ? accessLabel : deliveriesLabel}
        onClick={() => navigate(navLinkPath(page, spaceId))}
      />
    </SettingsGroup>
  );
}
