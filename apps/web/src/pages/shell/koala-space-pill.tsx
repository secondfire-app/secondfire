import { useLingui } from "@lingui/react/macro";
import { BOT_COLOR_LIST } from "@rakazo/contracts";
import type { KoalaCompanyFaceHandle } from "@rakazo/ui-web";
import { KoalaCompanyFace, Popover, PopoverContent, PopoverTrigger } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, Plus, SlidersHorizontal } from "lucide-react";
import { useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQueryUserId, useSpaceQueries } from "../../lib/query/query";
import { selectedSpaceId } from "../../lib/query/rpc";
import { switchOrganization, useOrganizations } from "../../lib/spaces/organizations";
import { KOALA_PRODUCT_NAME, koalaSpaceLabel } from "./koala-look";
import { withShellOverlay } from "./shell-overlay-url";

/** Turquoise until the owner or an administrator chooses (as the server answers). */
const KOALA_SPACE_DEFAULT_COLOR =
  BOT_COLOR_LIST.find((color) => color.id === "cyan")?.hex ?? BOT_COLOR_LIST[0]?.hex;

/**
 * Koala fork, progetti (21/11/2026), bozza 8 di Leonardo: the pill at the top shows the space (the
 * company) with the brand's koala and an arrow. It opens the list of spaces, «Nuovo spazio» and
 * «Impostazioni dello spazio». The account keeps its own key.
 */
export function KoalaSpacePill({
  agents,
  onNewSpace,
}: {
  /** Agents of the open space, for its line in the list. */
  agents?: number;
  onNewSpace?: () => void;
}) {
  const { t } = useLingui();
  const userId = useQueryUserId();
  const queries = useSpaceQueries();
  const [params, setParams] = useSearchParams();
  const { organizations, activeOrganizationId } = useOrganizations();
  const projects = useQuery(queries.practices.projects.queryOptions({ input: {} }));
  // Koala fork, koala dell'azienda: each space's koala, in its company's color.
  const looks = useQuery(queries.koalaSpaceLook.list.queryOptions());
  const face = useRef<KoalaCompanyFaceHandle>(null);
  const [open, setOpen] = useState(false);
  // The first of the given spaces with a chosen color: the company's default space first.
  const colorOf = (spaceIds: readonly string[]) =>
    spaceIds
      .map((id) => looks.data?.looks.find((look) => look.spaceId === id)?.color)
      .find(Boolean) ?? KOALA_SPACE_DEFAULT_COLOR;
  // The pill names the space the person is in (the company), as the owner asked: «Studio Rossi».
  const navigation = useQuery(queries.spaces.list.queryOptions());
  const space = navigation.data?.current;
  const active = organizations.find((item) => item.id === activeOrganizationId);
  const name = space?.name
    ? koalaSpaceLabel(space.name, t`Agents`)
    : active
      ? koalaSpaceLabel(active.name, t`Agents`)
      : KOALA_PRODUCT_NAME;
  const agentCount = agents ?? space?.bots.filter((bot) => !bot.archivedAt).length;
  const count = projects.data?.projects.length;
  const activeLine = [
    agentCount !== undefined ? (agentCount === 1 ? t`1 agent` : t`${agentCount} agents`) : null,
    count !== undefined ? (count === 1 ? t`1 project` : t`${count} projects`) : null,
  ]
    .filter(Boolean)
    .join(", ");
  const row =
    "flex min-h-14 w-full items-center gap-3 border-border border-b px-4 text-left last:border-b-0";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            data-koala-glass="capsule"
            data-koala-company
            data-koala-press
            className="app-no-drag"
          />
        }
        aria-label={t`Spaces: ${name}`}
        onClick={() => face.current?.play()}
      >
        <KoalaCompanyFace
          size={28}
          color={looks.data?.color}
          playOnMount
          handle={face}
          className="koala-mark"
        />
        <span data-koala-name dir="auto">
          {name}
        </span>
        <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(92vw,22rem)] overflow-hidden rounded-3xl p-0">
        <ul aria-label={t`Spaces`}>
          {organizations.map((organization) => {
            const current = organization.id === activeOrganizationId;
            const label = current ? name : koalaSpaceLabel(organization.name, t`Agents`);
            return (
              <li key={organization.id}>
                <button
                  type="button"
                  aria-current={current ? "true" : undefined}
                  className={row}
                  onClick={() => {
                    setOpen(false);
                    if (!current) void switchOrganization(userId, organization);
                  }}
                >
                  <KoalaCompanyFace
                    size={40}
                    color={
                      current
                        ? looks.data?.color
                        : colorOf([organization.defaultSpaceId, ...organization.spaceIds])
                    }
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{label}</span>
                    <span className="block truncate text-body-sm text-muted-foreground">
                      {current
                        ? activeLine
                        : organization.role === "owner"
                          ? ""
                          : t`Shared with you`}
                    </span>
                  </span>
                  {current ? <Check size={20} aria-hidden="true" /> : null}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="border-muted border-t-8">
          {onNewSpace ? (
            <button
              type="button"
              className={row}
              onClick={() => {
                setOpen(false);
                onNewSpace();
              }}
            >
              <span className="flex-1">{t`New space`}</span>
              <Plus size={20} aria-hidden="true" />
            </button>
          ) : null}
          <button
            type="button"
            className={row}
            onClick={() => {
              setOpen(false);
              setParams(
                withShellOverlay(params, {
                  kind: "settings",
                  section: "space",
                  spaceId: selectedSpaceId(),
                }),
              );
            }}
          >
            <span className="flex-1">{t`Space settings`}</span>
            <SlidersHorizontal size={20} aria-hidden="true" />
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
