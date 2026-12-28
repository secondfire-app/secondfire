import { useLingui } from "@lingui/react/macro";
import type { ComputerDefaultScope, ComputerMode } from "@secondfire/contracts";
import { writeSaved } from "@secondfire/core/query";
import { computerDefaultOptions } from "@secondfire/i18n/secondfire-computer-defaults";
import { OptionSelect, toast } from "@secondfire/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SpaceQueries } from "../../lib/query/query";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { selectedSpaceId } from "../../lib/query/rpc";
import { SpaceRpcProvider } from "../../lib/query/space-rpc";
import { SettingsGroup, SettingsRow } from "../settings/SettingsRows";

export function SecondfireOrganizationComputerDefaults() {
  return (
    <SpaceRpcProvider spaceId={selectedSpaceId()}>
      <SecondfireComputerDefaults scope="organization" />
    </SpaceRpcProvider>
  );
}

export function SecondfireComputerDefaults({ scope }: { scope: ComputerDefaultScope }) {
  const queries = useSpaceQueries();
  const computerDefaults = queries?.computerDefaults?.get;
  if (!computerDefaults) return null;
  return <SecondfireComputerDefaultsControl scope={scope} computerDefaults={computerDefaults} />;
}

function SecondfireComputerDefaultsControl({
  scope,
  computerDefaults,
}: {
  scope: ComputerDefaultScope;
  computerDefaults: SpaceQueries["computerDefaults"]["get"];
}) {
  const { t } = useLingui();
  const queryClient = useQueryClient();
  const read = computerDefaults.queryOptions({ input: { scope } });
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
