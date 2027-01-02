import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { Space } from "@secondfire/contracts";
import { waitsInSpace } from "@secondfire/core/secondfire-home";
import { spaceLabel } from "@secondfire/secondfire-brand/look";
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
import { landingSpaceId, useOrganizations } from "../../lib/spaces/organizations";
import { useSpaceName } from "../company/space-names";
import { Icon } from "../icons";
import { openNewSpace } from "../look-dialogs";
import { useOpenSpace } from "../open-space";
import { useOpenSettings } from "./open-settings";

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
  const displayName = useSpaceName();
  const current = spaces.find((space) => space.id === currentSpaceId);
  const spaceName = current && displayName(current.id, current.name);
  const active = organizations.find((item) => item.id === activeOrganizationId);
  const company = active && displayName(active.id, active.name);
  const otherCompanies = organizations.filter((item) => item.id !== activeOrganizationId);
  const waitsElsewhere = spaces.some((space) => space.id !== currentSpaceId && waitsInSpace(space));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="look-space app-no-drag" data-testid="look-space-menu">
        <SecondfireLogo size={20} />
        {company && company !== spaceName ? <b>{company}</b> : null}
        <span>{spaceName}</span>
        {waitsElsewhere ? (
          <i className="look-dot">
            <span className="sr-only">
              <Trans>A bot waits for you in another {spaceLabel}</Trans>
            </span>
          </i>
        ) : null}
        <Icon name="downSmall" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="look-menu" sideOffset={6}>
        <DropdownMenuRadioGroup
          aria-label={t`Choose a ${spaceLabel}`}
          value={currentSpaceId}
          onValueChange={(id) => openSpace(id)}
        >
          {spaces.map((space) => (
            <DropdownMenuRadioItem key={space.id} value={space.id} closeOnClick>
              {space.shared === false ? <Icon name="lock" /> : <Icon name="layers" />}
              <span className="look-menu-text">
                <b>{displayName(space.id, space.name)}</b>
                <SpaceLine space={space} />
              </span>
              {space.id !== currentSpaceId && waitsInSpace(space) ? (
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
            <Icon name="plus" />
            <Trans>New {spaceLabel}</Trans>
          </DropdownMenuItem>
        ) : null}
        {company ? (
          <DropdownMenuItem onClick={() => openSettings("organization")}>
            <Icon name="home" />
            <Trans>{company} settings</Trans>
          </DropdownMenuItem>
        ) : null}
        {otherCompanies.length > 0 ? (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Icon name="exit" />
              <Trans>Switch company</Trans>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="look-menu" sideOffset={8}>
              {otherCompanies.map((item) => (
                <DropdownMenuItem key={item.id} onClick={() => openSpace(landingSpaceId(item))}>
                  <Icon name="briefcase" />
                  <span className="look-menu-text">
                    <b>{displayName(item.id, item.name)}</b>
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
