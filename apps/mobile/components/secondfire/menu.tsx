import type { NavLink } from "@secondfire/contracts";
import type { MenuStatus } from "@secondfire/secondfire-brand/menu";
import { pixelMenu } from "@secondfire/secondfire-brand/menu";
import { useRouter } from "expo-router";
import type { ComponentProps } from "react";
import { useMobileTokens } from "../../lib/native/native";
import { NativeSymbol } from "../native/native-symbol";
import { SettingsGroup, SettingsRow } from "../settings/settings-group";
import { usePilotRead, usePilotRefresh, usePilotSpace } from "./api";

const icons = {
  "koala-projects": { ios: "folder", android: "folder-outline" },
  "koala-chats": { ios: "bubble.left.and.bubble.right", android: "chatbubbles-outline" },
  "koala-teams": { ios: "person.3", android: "people-outline" },
  "koala-memoria": { ios: "brain", android: { material: "brain" } },
  "koala-permissions": { ios: "doc.badge.clock", android: "time-outline" },
  guida: { ios: "book", android: "book-outline" },
  "koala-news": { ios: "newspaper", android: "newspaper-outline" },
} as const satisfies Record<string, ComponentProps<typeof NativeSymbol>>;

export function PixelMenu({ links }: { links: NavLink[] }) {
  const space = usePilotSpace();
  usePilotRefresh(space, false);
  const { data } = usePilotRead<MenuStatus>(space, "menu");
  const { work, help } = pixelMenu(links, data);
  return (
    <>
      {work.length > 0 && (
        <SettingsGroup>
          {work.map((link) => (
            <PixelRow key={link.id} page={link.id} label={link.label} />
          ))}
        </SettingsGroup>
      )}
      {help.length > 0 && (
        <SettingsGroup>
          {help.map((link) => (
            <PixelRow key={link.id} page={link.id} label={link.label} />
          ))}
        </SettingsGroup>
      )}
    </>
  );
}

export function PixelRow({ page, label }: { page: string; label: string }) {
  const router = useRouter();
  const tokens = useMobileTokens();
  const icon = icons[page as keyof typeof icons];
  return (
    <SettingsRow
      accessibilityRole="button"
      title={label}
      chevron="right"
      leading={icon && <NativeSymbol {...icon} color={tokens.mutedForeground} />}
      onPress={() => {
        if (page === "guida") router.push("/secondfire-info");
        else if (page === "koala-news")
          router.push({ pathname: "/secondfire-info", params: { page: "news" } });
        else router.push({ pathname: "/secondfire-workspace", params: { page, label } });
      }}
    />
  );
}
