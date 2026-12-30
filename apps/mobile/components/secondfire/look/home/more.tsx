import { useLingui } from "@lingui/react/macro";
import { enabledWorkspaceApps } from "@secondfire/contracts";
import type { IconName } from "@secondfire/secondfire-brand/look-icons";
import type { Href } from "expo-router";
import { useRouter } from "expo-router";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import type { MobileMe } from "../../../../lib/api/mobile-types";
import { WORKSPACE_APP_META } from "../../../../lib/navigation/workspace-apps";
import { Icon } from "./drawing";
import { Row, Tile } from "./parts";
import { type, useInk } from "./theme";

type Link = { name: string; icon: IconName; to: Href };
const appIcons = {
  dashboard: "dashboard",
  mail: "mail",
  calendar: "calendar",
  collections: "layers",
} as const;
export function More({ me }: { me: MobileMe }) {
  const { t } = useLingui();
  const ink = useInk();
  const router = useRouter();
  const { fontScale } = useWindowDimensions();
  const apps = enabledWorkspaceApps(me.labs, { showCollections: me.collectionsEnabled !== false });
  const links: Link[] = [
    { name: t`Computers`, icon: "screen", to: "/computers" },
    { name: t`Voice`, icon: "phone", to: "/voice" },
    { name: t`Files`, icon: "folder", to: "/artifacts" },
    { name: t`Memory`, icon: "book", to: "/memory" },
    ...apps
      .filter((app) => app.id !== "dashboard")
      .map((app) => ({
        name: WORKSPACE_APP_META[app.id].label(),
        icon: appIcons[app.id],
        to: app.mobilePath as Href,
      })),
    {
      name: t`People`,
      icon: "people",
      to: { pathname: "/space-members", params: { spaceId: me.spaceId } },
    },
  ];
  return (
    <>
      <Text
        accessibilityRole="header"
        style={[type("pageTitle", ink.text), { marginHorizontal: 6, marginBottom: 15 }]}
      >{t`More`}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: "3%", rowGap: 12 }}>
        {links.map(({ name, icon, to }) => (
          <Pressable
            key={name}
            onPress={() => router.push(to)}
            accessibilityRole="button"
            style={({ pressed }) => ({
              width: fontScale > 1.45 ? "100%" : "48.5%",
              gap: 8,
              flexDirection: "row",
              alignItems: "center",
              padding: 15,
              minHeight: 88,
              borderRadius: 22,
              borderWidth: 1,
              borderColor: ink.line,
              backgroundColor: pressed ? ink.raised : ink.tile,
            })}
          >
            <Icon name={icon} color={ink.textSoft} />
            <Text style={[type("row", ink.text), { flex: 1 }]}>{name}</Text>
          </Pressable>
        ))}
      </View>
      <Tile>
        <Row
          label={t({ message: "Connections", context: "phone Home" })}
          icon="plug"
          action={() => router.push("/integrations")}
        />
        <Row label={t`Meetings`} icon="meeting" action={() => router.push("/meetings")} />
        <Row label={t`Search`} icon="search" action={() => router.push("/search")} />
        <Row label={t`Settings`} icon="settings" action={() => router.push("/account")} />
      </Tile>
    </>
  );
}
