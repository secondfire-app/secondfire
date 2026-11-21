import { Trans, useLingui } from "@lingui/react/macro";
import type { NavLink } from "@rakazo/contracts";
import {
  AppMarkStack,
  Button,
  buttonVariants,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@rakazo/ui-web";
import {
  BookOpen,
  Building2,
  Check,
  ChevronRight,
  Download,
  FolderOpen,
  Gauge,
  Link2,
  LogOut,
  Plug,
  Plus,
  ScrollText,
  Settings,
  SquareKanban,
  UserPlus,
  UserRound,
} from "lucide-react";
import type { ReactNode } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { useSidebarUpdate } from "../../../components/DesktopUpdates";
import { IconTooltip } from "../../../components/IconTooltip";
import type { Organization } from "../../../lib/spaces/organizations";
import { KOALA_ORIGINAL_SPACE_NAME, koalaSpaceLabel } from "../koala-look";

type Props = {
  mini?: boolean;
  name: string;
  initials: string | null;
  image?: string | null;
  email?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onIntegrations: () => void;
  onSkills: () => void;
  onBoard?: () => void;
  links?: NavLink[];
  onLink?: (link: NavLink) => void;
  onArtifacts: () => void;
  onSharedPages?: () => void;
  onSettings: () => void;
  /** Koala: rows the fork adds right under Settings. */
  extra?: ReactNode;
  /** How much of the member's allowance is used; the Usage row shows only with one. */
  usage?: string | null;
  onUsage?: () => void;
  onInvite?: () => void;
  onLogOut: () => void;
  signingOut: boolean;
  logOutError: string | null;
  organizations?: Organization[];
  activeOrganizationId?: string | null;
  onSwitchOrganization?: (organization: Organization) => void;
  onCreateOrganization?: () => void;
  /** Koala fork, bacheca «Novità»: the dot over the account key when news waits unread. */
  accountDot?: ReactNode;
};

export function SidebarFooter({
  mini = false,
  name,
  initials,
  image,
  email,
  open,
  onOpenChange,
  onIntegrations,
  onSkills,
  onBoard,
  links = [],
  onLink,
  onArtifacts,
  onSharedPages,
  onSettings,
  extra,
  usage,
  onUsage,
  onInvite,
  onLogOut,
  signingOut,
  logOutError,
  organizations = [],
  activeOrganizationId,
  onSwitchOrganization,
  onCreateOrganization,
  accountDot,
}: Props) {
  const { t } = useLingui();
  const update = useSidebarUpdate();
  const [failedImage, setFailedImage] = useState<string | null>(null);
  // Koala: beside the account key stand the person's name and the company's; a company still
  // called by the original's default name is not shown.
  const company = organizations.find((item) => item.id === activeOrganizationId)?.name;
  const companyName = company && company !== KOALA_ORIGINAL_SPACE_NAME ? company : null;
  return (
    <div
      data-testid="sidebar-footer"
      data-koala-menu-foot
      className={`flex shrink-0 items-center gap-2.5 bg-transparent ${mini ? "flex-col px-1 py-2" : "border-t border-sidebar-border px-3 py-2.5"}`}
    >
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger
          data-testid="user-menu-trigger"
          data-koala-menu-key="account"
          aria-label={t`Account menu for ${name}`}
          className="relative grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-body font-semibold text-secondary-foreground outline-none hover:ring-2 hover:ring-foreground/15 focus-visible:ring-2 focus-visible:ring-ring"
        >
          {/* Koala fork, bacheca «Novità»: the image is round itself, so a dot can sit outside. */}
          {image && failedImage !== image ? (
            <img
              src={image}
              alt=""
              className="size-full rounded-full object-cover"
              onError={() => setFailedImage(image)}
            />
          ) : initials ? (
            initials
          ) : (
            <UserRound size={18} aria-hidden="true" />
          )}
          {accountDot}
        </PopoverTrigger>
        {open ? (
          <PopoverContent
            side="top"
            sideOffset={8}
            align="start"
            data-koala-touch-rows
            data-koala-glass-menu="account"
            className="max-h-(--available-height) w-[295px] max-w-[calc(100vw-69px)] gap-0 overflow-y-auto p-1 *:shrink-0 data-closed:animate-none"
          >
            <div
              data-testid="account-menu-header"
              className="mb-1 min-w-0 border-b border-border px-2.5 py-2.5"
            >
              <p className="truncate text-body font-medium">{name}</p>
              {email && email !== name ? (
                <p className="truncate text-label text-muted-foreground">{email}</p>
              ) : null}
            </div>
            <OrganizationRow
              organizations={organizations}
              activeOrganizationId={activeOrganizationId}
              onSwitch={onSwitchOrganization}
              onCreate={onCreateOrganization}
            />
            <Button
              variant="ghost"
              className="h-9 w-full justify-start gap-2.5 font-normal"
              onClick={onIntegrations}
              data-koala-menu-connect=""
            >
              <Plug className="text-muted-foreground" strokeWidth={1.75} />
              <Trans>Connect apps</Trans>
            </Button>
            {usage ? (
              <Button
                variant="ghost"
                size="lg"
                className="w-full justify-start gap-2.5 font-normal"
                onClick={onUsage}
              >
                <Gauge className="text-muted-foreground" strokeWidth={1.75} />
                <Trans>Usage</Trans>
                <span className="ms-auto text-body-sm tabular-nums text-muted-foreground">
                  {usage}
                </span>
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="lg"
              className="w-full justify-start gap-2.5 font-normal"
              aria-label={t`Settings`}
              onClick={onSettings}
            >
              <Settings className="text-muted-foreground" strokeWidth={1.75} />
              <Trans>Settings</Trans>
            </Button>
            {extra}
            <Button
              variant="ghost"
              size="lg"
              className="w-full justify-start gap-2.5 font-normal"
              onClick={onSkills}
            >
              <ScrollText className="text-muted-foreground" strokeWidth={1.75} />
              <Trans>Skills</Trans>
            </Button>
            <Button
              variant="ghost"
              size="lg"
              className="w-full justify-start gap-2.5 font-normal"
              onClick={onArtifacts}
            >
              <FolderOpen className="text-muted-foreground" strokeWidth={1.75} />
              <Trans>Artifacts</Trans>
            </Button>
            {onSharedPages ? (
              <Button
                variant="ghost"
                size="lg"
                className="w-full justify-start gap-2.5 font-normal"
                onClick={onSharedPages}
              >
                <BookOpen className="text-muted-foreground" strokeWidth={1.75} />
                <Trans>Pages shared with you</Trans>
              </Button>
            ) : null}
            {/* From md up the rail opens the Board, so only the phone drawer lists it here. */}
            {onBoard ? (
              <Button
                variant="ghost"
                size="lg"
                className="w-full justify-start gap-2.5 font-normal md:hidden"
                onClick={onBoard}
              >
                <SquareKanban className="text-muted-foreground" strokeWidth={1.75} />
                <Trans>Board</Trans>
              </Button>
            ) : null}
            {links.map((link) => (
              <Button
                key={link.id}
                variant="ghost"
                size="lg"
                className="w-full justify-start gap-2.5 font-normal"
                onClick={() => onLink?.(link)}
              >
                <Link2 className="text-muted-foreground" strokeWidth={1.75} />
                {link.label}
              </Button>
            ))}
            <div data-koala-menu-line className="my-1 border-t border-border" />
            {/* Koala: one line between groups, also when there is no invitation row. */}
            {onInvite ? (
              <>
                <Button
                  variant="ghost"
                  className="h-9 w-full justify-start gap-2.5 font-normal"
                  onClick={onInvite}
                >
                  <UserPlus className="text-muted-foreground" strokeWidth={1.75} />
                  <Trans>Invite friends</Trans>
                </Button>
                <div data-koala-menu-line className="my-1 border-t border-border" />
              </>
            ) : null}
            <Button
              variant="ghost"
              size="lg"
              className="w-full justify-start gap-2.5 font-normal"
              disabled={signingOut}
              onClick={onLogOut}
            >
              <LogOut className="text-muted-foreground" strokeWidth={1.75} />
              <Trans>Log out</Trans>
            </Button>
            {logOutError ? (
              <p role="alert" className="px-2.5 pt-1 pb-2 text-body-sm text-destructive">
                {logOutError}
              </p>
            ) : null}
          </PopoverContent>
        ) : null}
      </Popover>
      {!mini ? (
        <>
          <span
            data-koala-account
            data-koala-foot-wide=""
            className="flex min-w-[4.5rem] flex-1 flex-col"
          >
            <span className="truncate text-body font-medium text-foreground">{name}</span>
            {companyName ? (
              <span className="truncate text-body-sm text-muted-foreground">{companyName}</span>
            ) : null}
          </span>
          {/* Koala: a button, not a pill that reads as a field. */}
          {/* A long label («Connecter des applications») is cut, never the person's name. */}
          <Button
            variant="outline"
            onClick={onIntegrations}
            data-koala-foot-wide=""
            className="koala-button-secondary h-9 max-w-[62%] min-w-0 shrink gap-2 px-3"
          >
            <Plug strokeWidth={1.6} aria-hidden="true" className="shrink-0" />
            <span className="min-w-0 truncate">
              <Trans>Connect apps</Trans>
            </span>
          </Button>
        </>
      ) : null}
      {update.available ? (
        <IconTooltip label={t`Install update`}>
          <Button
            size="icon-lg"
            className="rounded-full"
            aria-label={t`Install update`}
            data-koala-menu-key="update"
            disabled={update.busy}
            onClick={update.install}
          >
            <Download aria-hidden="true" />
          </Button>
        </IconTooltip>
      ) : null}
    </div>
  );
}

/** The organization in use; its submenu switches to another or starts a new one. */
function OrganizationRow({
  organizations,
  activeOrganizationId,
  onSwitch,
  onCreate,
}: {
  organizations: Organization[];
  activeOrganizationId?: string | null;
  onSwitch?: (organization: Organization) => void;
  onCreate?: () => void;
}) {
  const { t } = useLingui();
  const active = organizations.find((organization) => organization.id === activeOrganizationId);
  if (!active) return null;
  // Koala fork, collaudo 21/11/2026: a company still called «Personal» (the original's default)
  // is shown as «Agents», as the space menus and the settings do; a name a person gave stays.
  const label = (organization: Organization) => koalaSpaceLabel(organization.name, t`Agents`);
  return (
    <>
      <Popover>
        <PopoverTrigger
          openOnHover
          delay={100}
          data-testid="organization-menu-trigger"
          render={
            <Button
              variant="ghost"
              size="lg"
              className="w-full justify-start gap-2.5 font-normal"
            />
          }
        >
          <Building2 className="text-muted-foreground" strokeWidth={1.75} />
          <span className="min-w-0 truncate">{label(active)}</span>
          <ChevronRight className="ms-auto text-muted-foreground" strokeWidth={1.75} />
        </PopoverTrigger>
        <PopoverContent
          side="right"
          align="start"
          sideOffset={4}
          className="max-h-(--available-height) w-60 gap-0 overflow-y-auto p-1 *:shrink-0"
        >
          {organizations.map((organization) => {
            const current = organization.id === active.id;
            return (
              <Button
                key={organization.id}
                variant="ghost"
                aria-current={current ? "true" : undefined}
                size="lg"
                className="w-full justify-between gap-2.5 font-normal"
                onClick={() => onSwitch?.(organization)}
              >
                <span className="min-w-0 truncate">{label(organization)}</span>
                {current ? <Check aria-hidden="true" strokeWidth={1.75} /> : null}
              </Button>
            );
          })}
          {onCreate ? (
            <>
              <div className="my-1 border-t border-border" />
              <Button
                variant="ghost"
                size="lg"
                className="w-full justify-start gap-2.5 font-normal"
                onClick={onCreate}
              >
                <Plus className="text-muted-foreground" strokeWidth={1.75} />
                <Trans>New organization</Trans>
              </Button>
            </>
          ) : null}
        </PopoverContent>
      </Popover>
      <div className="my-1 border-t border-border" />
    </>
  );
}
