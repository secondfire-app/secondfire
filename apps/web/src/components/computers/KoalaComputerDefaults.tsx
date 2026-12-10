import { useLingui } from "@lingui/react/macro";
import type { ComputerDefaultScope, ComputerMode } from "@rakazo/contracts";
import { writeSaved } from "@rakazo/core/query";
import { computerDefaultOptions } from "@rakazo/i18n/koala-computer-defaults";
import { OptionSelect, toast } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { selectedSpaceId } from "../../lib/query/rpc";
import { SpaceRpcProvider } from "../../lib/query/space-rpc";

export function KoalaOrganizationComputerDefaults() {
  return (
    <SpaceRpcProvider spaceId={selectedSpaceId()}>
      <KoalaComputerDefaults scope="organization" />
    </SpaceRpcProvider>
  );
}

import { SettingsGroup, SettingsRow } from "../settings/SettingsRows";

export function KoalaComputerDefaults({ scope }: { scope: ComputerDefaultScope }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const read = queries.computerDefaults.get.queryOptions({ input: { scope } });
  const { data } = useQuery(read);
  const change = useSave({
    save: async (mode: ComputerMode | null, rpc) => {
      const saved = await rpc.computerDefaults.set({ scope, mode });
      await writeSaved(queryClient, read.queryKey, () => saved);
    },
    failed: t`Could not save that preference`,
    onSaved: () => toast.success(t`Saved`),
  });
  if (!data) return null;
  const label = t`Computer for new bots`;
  const shown = change.pending ? change.input : data.mode;
  return (
    <SettingsGroup title={scope === "organization" ? t`Organization` : undefined}>
      <SettingsRow
        label={label}
        control={
          <OptionSelect
            aria-label={label}
            className="w-64 max-w-full"
            disabled={change.pending}
            value={shown ?? "inherit"}
            options={computerDefaultOptions(scope, data)}
            onValueChange={(value) => {
              const mode = value === "inherit" ? null : value;
              if (mode !== data.mode) change.run(mode);
            }}
          />
        }
      />
    </SettingsGroup>
  );
}
