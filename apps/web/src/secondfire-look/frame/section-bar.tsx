import { Trans, useLingui } from "@lingui/react/macro";
import type { NavLink } from "@secondfire/contracts";
import { accountDisplay } from "@secondfire/core";
import { initials } from "@secondfire/core/secondfire-home";
import { workspaceAppLabel } from "@secondfire/i18n/workspace-apps";
import type { MenuStatus } from "@secondfire/secondfire-brand/menu";
import { hasPixelMenu, pixelMenu } from "@secondfire/secondfire-brand/menu";
import {
  isLocalNavLink,
  navLinkPath,
  navLinkSegment,
} from "@secondfire/secondfire-guide/nav-links";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@secondfire/ui-web";
import { useIsMobile } from "@secondfire/ui-web/hooks/use-mobile";
import type { LucideIcon } from "lucide-react";
import {
  Bolt,
  Book,
  Calendar,
  Ellipsis,
  Folder,
  LayoutGrid,
  Link2,
  Mail,
  MessageSquare,
  Table2,
} from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { desktopBridge } from "../../lib/platform/desktop";
import { lastChatPath } from "../../lib/spaces/last-chat";
import { useCollectionsEnabled, useLab } from "../../lib/use-lab";
import { menuIcons, useMenuStatus } from "../../pages/shell/sidebar/secondfire-menu";
import { ANY_CHAT_PATH } from "../look-address";
import { useOpenSettings } from "./open-settings";
import type { SectionId } from "./section";
import { arrangeSections } from "./section";

type Section = { id: SectionId; name: string; icon: LucideIcon; path: string; line?: string };

/** The company's pages this person can open, in the order of the bar. */
function useSections(
  links: readonly NavLink[],
  spaceId: string | null,
  status: MenuStatus,
): Section[] {
  const { t } = useLingui();
  const mail = useLab("mail");
  const calendar = useLab("calendar");
  const collections = useCollectionsEnabled();
  const lines: Record<string, string> = {
    "secondfire-projects": t`Clients and their documents`,
    "secondfire-chats": t`Chats about a project or with a team`,
    "secondfire-teams": t`Bots that work together`,
    "secondfire-memoria": t`What the company's bots know`,
    "secondfire-permissions": t`Documents to approve`,
    "secondfire-news": t`What changed`,
    guida: t`How Secondfire works`,
  };
  // The desktop app opens only Secondfire's own pages, as its sidebar does.
  const { work, help, other } = pixelMenu(
    links.filter((link) => !desktopBridge() || isLocalNavLink(link.id)),
    status,
  );
  return [
    ...(mail
      ? [{ id: "mail", name: workspaceAppLabel("mail"), icon: Mail, path: "/app/mail" }]
      : []),
    ...(calendar
      ? [
          {
            id: "calendar",
            name: workspaceAppLabel("calendar"),
            icon: Calendar,
            path: "/app/calendar",
          },
        ]
      : []),
    { id: "files", name: t`Files`, icon: Folder, path: "/app/artifacts" },
    ...(collections
      ? [
          {
            id: "collections",
            name: workspaceAppLabel("collections"),
            icon: Table2,
            path: "/app/collections",
            line: t`Your own tables`,
          },
        ]
      : []),
    ...[...work, ...help, ...other].map((link) => {
      const id = navLinkSegment(link.id);
      return {
        id,
        name: link.label,
        icon:
          id === "secondfire-memoria"
            ? Book
            : (menuIcons[link.id as keyof typeof menuIcons] ?? Link2),
        path: navLinkPath(link.id, spaceId ?? undefined),
        line: lines[id],
      };
    }),
  ];
}

/** Every section by its name, so nobody has to remember what a drawing means. */
export function SectionBar({
  section,
  links,
  spaceId,
  botCount,
  person,
}: {
  section: SectionId;
  links: readonly NavLink[];
  spaceId: string | null;
  botCount: number | undefined;
  person: { name?: string; email?: string; image?: string | null };
}) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const openSettings = useOpenSettings();
  const [moreOpen, setMoreOpen] = useState(false);
  // News and deliveries have a place only when there are some, as in the chats' own menu.
  const status = useMenuStatus(moreOpen && hasPixelMenu(links), spaceId ?? undefined);
  const sections = useSections(links, spaceId, {
    hasNews: section === "secondfire-news" || status?.hasNews === true,
    pendingDeliveries: status?.pendingDeliveries === true,
  });
  const bottom = useIsMobile();
  const { bar, more } = arrangeSections(
    sections.map(({ id }) => id),
    section,
    botCount,
    bottom,
  );
  const pick = (ids: readonly SectionId[]) =>
    ids.flatMap((id) => sections.find((item) => item.id === id) ?? []);
  const waiting = pick(more);
  const account = accountDisplay(person, t`You`);
  return (
    <nav className="look-bar" aria-label={t`Sections`} data-testid="look-bar">
      <SectionLink
        icon={LayoutGrid}
        name={<Trans context="app section">Home</Trans>}
        path="/app"
        current={section === "home"}
      />
      <SectionLink
        icon={MessageSquare}
        name={<Trans>Chat</Trans>}
        path={lastChatPath() ?? ANY_CHAT_PATH}
        current={section === "chat"}
      />
      <hr />
      {pick(bar).map(({ id, ...item }) => (
        <SectionLink key={id} {...item} current={section === id} />
      ))}
      {waiting.length > 0 ? (
        <DropdownMenu open={moreOpen} onOpenChange={setMoreOpen}>
          <DropdownMenuTrigger className="look-item">
            <Ellipsis aria-hidden="true" />
            <span>
              <Trans context="more app sections">More</Trans>
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="look-menu look-menu-more"
            side={bottom ? "top" : "right"}
            align="center"
            sideOffset={9}
          >
            {waiting.map(({ id, name, icon: Icon, path, line }) => (
              <DropdownMenuItem key={id} onClick={() => navigate(path)}>
                <Icon />
                <span className="look-menu-text">
                  <b>{name}</b>
                  {line}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      <span className="look-bar-gap" />
      <button type="button" className="look-item" onClick={() => openSettings("general")}>
        <Bolt aria-hidden="true" />
        <span>
          <Trans>Settings</Trans>
        </span>
      </button>
      <button
        type="button"
        className="look-me"
        aria-label={t`${account.label}, your profile`}
        onClick={() => openSettings("general")}
      >
        {account.image ? (
          <img src={account.image} alt="" />
        ) : (
          initials(person.name ?? "") || account.initial
        )}
      </button>
    </nav>
  );
}

function SectionLink({
  icon: Icon,
  name,
  path,
  current,
}: {
  icon: LucideIcon;
  name: ReactNode;
  path: string;
  current: boolean;
}) {
  return (
    <Link to={path} className="look-item" aria-current={current ? "page" : undefined}>
      <Icon aria-hidden="true" />
      <span>{name}</span>
    </Link>
  );
}
