import { useLingui } from "@lingui/react/macro";
import { companyBotCount } from "@secondfire/core/secondfire-home";
import { workspaceAppLabel } from "@secondfire/i18n/workspace-apps";
import type { IconName } from "@secondfire/secondfire-brand/look-icons";
import { hasPixelMenu, pixelMenu } from "@secondfire/secondfire-brand/menu";
import {
  isLocalNavLink,
  navLinkPath,
  navLinkSegment,
} from "@secondfire/secondfire-guide/nav-links";
import { useQuery } from "@tanstack/react-query";
import { desktopBridge } from "../../lib/platform/desktop";
import { lastChatPath } from "../../lib/spaces/last-chat";
import { useCollectionsEnabled, useLab } from "../../lib/use-lab";
import type { SettingsSection } from "../../pages/shell/shell-overlay-url";
import { useMenuStatus } from "../../pages/shell/sidebar/secondfire-menu";
import { useVoiceSettingsOnly } from "../calls/use-phone-follow-ups";
import { ANY_CHAT_PATH } from "../look-address";
import { rosterQuery, useLookQueries, useWindowSpaceId } from "../look-reads";
import { barPreference, useBarGrowth } from "./bar-preferences";

export type Section = {
  id: string;
  name: string;
  short?: string;
  icon: IconName;
  line: string;
  work?: boolean;
} & ({ path: string; settings?: never } | { path?: never; settings: SettingsSection });

const sectionIcons: Record<string, IconName> = {
  "secondfire-projects": "briefcase",
  "secondfire-chats": "chat",
  "secondfire-teams": "people",
  "secondfire-memoria": "book",
  "secondfire-permissions": "shield",
  "secondfire-news": "bell",
  guida: "help",
};

/** Both the chooser and the bar use the frame's reads and the same set of real destinations. */
export function useSections(open: boolean, current = "") {
  const { t } = useLingui();
  const queries = useLookQueries();
  const me = useQuery({ ...queries.me.queryOptions(), enabled: false }).data;
  const roster = useQuery({ ...rosterQuery(queries), enabled: false }).data;
  const spaceId = useWindowSpaceId() ?? me?.spaceId;
  const count = roster && companyBotCount(roster);
  // Incoming voice and outbound telephony have independent switches. Only the Space read confirms access.
  const voiceOnly = useVoiceSettingsOnly(roster?.current.bots.length);
  const links = me?.navLinks ?? [];
  const status = useMenuStatus(open && hasPixelMenu(links), spaceId);
  useBarGrowth(me?.userId, spaceId, count);
  const preference = barPreference(me?.userId ?? "", spaceId ?? "");
  const saved = preference.use();
  const mail = useLab("mail");
  const calendar = useLab("calendar");
  const collections = useCollectionsEnabled();
  const sections: Section[] = [
    {
      id: "home",
      name: t({ message: "Home", context: "app section" }),
      icon: "dashboard",
      path: "/app",
      line: t`Who needs you and what's happening now`,
      work: true,
    },
    {
      id: "chat",
      name: t`Chat`,
      icon: "chat",
      path: lastChatPath() ?? ANY_CHAT_PATH,
      line: t`Talk to a bot or a group`,
      work: true,
    },
    {
      id: "automations",
      name: t`Automations`,
      icon: "repeat",
      path: "/app?automations",
      line: t`Jobs that start by themselves`,
      work: true,
    },
    {
      id: "computer",
      name: t`Bot computers`,
      short: t`Computer`,
      icon: "screen",
      path: "/app?computers",
      line: t`Bots that work on a site or in an app`,
      work: true,
    },
    {
      id: "phone",
      name: t({ message: "Calls", context: "phone section" }),
      short: t({ message: "Phone", context: "phone section" }),
      icon: "phone",
      ...(voiceOnly
        ? { settings: "voice" as const, line: t`Set up the voice for calls` }
        : { path: "/app?calls", line: t`Calls and people to call back` }),
      work: true,
    },
  ];
  if (mail || me?.labsAvailable.includes("mail")) {
    sections.push({
      id: "mail",
      name: workspaceAppLabel("mail"),
      icon: "mail",
      ...(mail
        ? { path: "/app/mail", line: t`Email bots read and draft` }
        : { settings: "labs", line: t`Turn on Mail in Settings` }),
    });
  }
  if (calendar || me?.labsAvailable.includes("calendar")) {
    sections.push({
      id: "calendar",
      name: workspaceAppLabel("calendar"),
      icon: "calendar",
      ...(calendar
        ? { path: "/app/calendar", line: t`Appointments, commitments and bookings` }
        : { settings: "labs", line: t`Turn on Calendar in Settings` }),
    });
  }
  sections.push({
    id: "files",
    name: t`Files`,
    icon: "folder",
    path: "/app/artifacts",
    line: t`Documents, tables and photos`,
  });
  if (collections)
    sections.push({
      id: "collections",
      name: workspaceAppLabel("collections"),
      icon: "table",
      path: "/app/collections",
      line: t`Your own tables, such as job sites`,
    });
  const lines: Record<string, string> = {
    "secondfire-projects": t`Clients and their documents`,
    "secondfire-chats": t`Chats about a project or with a team`,
    "secondfire-teams": t`Bots that work together`,
    "secondfire-memoria": t`What the company's bots know`,
    "secondfire-permissions": t`Documents to approve`,
    "secondfire-news": t`What changed`,
    guida: t`How Secondfire works`,
  };
  const { work, help, other } = pixelMenu(
    links.filter((link) => !desktopBridge() || isLocalNavLink(link.id)),
    {
      hasNews: current === "secondfire-news" || status?.hasNews === true,
      pendingDeliveries: current === "secondfire-permissions" || status?.pendingDeliveries === true,
    },
  );
  const pages = [...work, ...help, ...other].map((link): Section => {
    const id = navLinkSegment(link.id);
    return {
      id,
      name: link.label,
      icon: sectionIcons[id] ?? "link",
      path: navLinkPath(link.id, spaceId),
      line: lines[id] ?? t`Open the linked page`,
    };
  });
  const memory = pages.find(({ id }) => id === "secondfire-memoria");
  sections.push(
    memory ?? {
      id: "memory",
      name: t`Memory`,
      icon: "book",
      settings: "memory",
      line: t`What bots remember between chats`,
    },
  );
  sections.push({
    id: "people",
    name: t`People and permissions`,
    short: t({ message: "People", context: "short name in section bar" }),
    icon: "people",
    settings: "organization",
    line: t`Who's here and what they can decide`,
  });
  sections.push(...pages.filter((page) => page !== memory));
  return { sections, count, saved, preference, ready: Boolean(me && spaceId) };
}
