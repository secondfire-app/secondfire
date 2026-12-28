import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { Space } from "@secondfire/contracts";
import { isRunWaitingOnUser } from "@secondfire/core";
import { SecondfireLogo } from "@secondfire/secondfire-brand/web";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@secondfire/ui-web";
import { ArrowUpRight, Building2, ChevronDown, House, Layers2, Lock, Plus } from "lucide-react";
import { landingSpaceId, useOrganizations } from "../../lib/spaces/organizations";
import { openNewSpace } from "../look-dialogs";
import { useOpenSpace } from "../open-space";
import { useOpenSettings } from "./open-settings";

const waits = (space: Space) => space.bots.some((bot) => isRunWaitingOnUser(bot.threadStatus));

/** Where the window is: the company and its Space, and the way to another one. */
export function SpaceMenu({
  spaces,
  currentSpaceId,
  canCreateSpace,
}: {
  spaces: readonly Space[];
  currentSpaceId: string | null;
  canCreateSpace: boolean;
}) {
  const { t } = useLingui();
  const openSpace = useOpenSpace();
  const openSettings = useOpenSettings();
  const { organizations, activeOrganizationId } = useOrganizations();
  const current = spaces.find((space) => space.id === currentSpaceId);
  const company = organizations.find((item) => item.id === activeOrganizationId)?.name;
  const otherCompanies = organizations.filter((item) => item.id !== activeOrganizationId);
  const waitsElsewhere = spaces.some((space) => space.id !== currentSpaceId && waits(space));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="look-space app-no-drag" data-testid="look-space-menu">
        <SecondfireLogo size={20} />
        {company && company !== current?.name ? <b>{company}</b> : null}
        <span>{current?.name}</span>
        {waitsElsewhere ? (
          <i className="look-dot">
            <span className="sr-only">
              <Trans>A bot waits for you in another Space</Trans>
            </span>
          </i>
        ) : null}
        <ChevronDown aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="look-menu" sideOffset={6}>
        <DropdownMenuRadioGroup
          aria-label={t({ message: "Spaces", context: "the Spaces to choose from" })}
          value={currentSpaceId}
          onValueChange={(id) => openSpace(id)}
        >
          {spaces.map((space) => (
            <DropdownMenuRadioItem key={space.id} value={space.id} closeOnClick>
              {space.shared === false ? <Lock /> : <Layers2 />}
              <span className="look-menu-text">
                <b>{space.name}</b>
                <SpaceLine space={space} />
              </span>
              {space.id !== currentSpaceId && waits(space) ? (
                <i className="look-dot">
                  <span className="sr-only">
                    <Trans context="a Space where a bot waits for the person">Needs you</Trans>
                  </span>
                </i>
              ) : null}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        {canCreateSpace ? (
          <DropdownMenuItem onClick={openNewSpace}>
            <Plus />
            <Trans>New Space</Trans>
          </DropdownMenuItem>
        ) : null}
        {company ? (
          <DropdownMenuItem onClick={() => openSettings("organization")}>
            <House />
            <Trans>{company} settings</Trans>
          </DropdownMenuItem>
        ) : null}
        {otherCompanies.length > 0 ? (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <ArrowUpRight />
              <Trans>Switch company</Trans>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="look-menu" sideOffset={8}>
              {otherCompanies.map((item) => (
                <DropdownMenuItem key={item.id} onClick={() => openSpace(landingSpaceId(item))}>
                  <Building2 />
                  <span className="look-menu-text">
                    <b>{item.name}</b>
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Who a Space holds, in one line. */
function SpaceLine({ space }: { space: Space }) {
  const count = space.bots.length;
  if (space.paused) return <Trans>Paused</Trans>;
  if (count === 0) return <Trans>No bots yet</Trans>;
  if (space.shared === false)
    return <Plural value={count} one="# bot, only you see it" other="# bots, only you see them" />;
  if (space.hasGuests)
    return <Plural value={count} one="# bot, with guests" other="# bots, with guests" />;
  return <Plural value={count} one="# bot" other="# bots" />;
}
