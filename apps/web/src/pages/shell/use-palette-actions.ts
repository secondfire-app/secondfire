import { useLingui } from "@lingui/react/macro";
import type { Me } from "@secondfire/contracts";
import {
  FolderPlus,
  Import,
  Keyboard,
  LayoutTemplate,
  Lock,
  Monitor,
  Moon,
  Plug,
  Plus,
  // SECONDFIRE: guests
  Sun,
  Users,
} from "lucide-react";
import { computersAreUnavailable } from "../../lib/computers/computer-sandbox";
import { desktopBridge } from "../../lib/platform/desktop";
import type { AppearancePreference } from "../../lib/preferences/ui-appearance";
import { uiAppearancePreference } from "../../lib/preferences/ui-appearance";
import { useMemberLimits } from "../../lib/spaces/space-policy";
import { useSettingsNavItems } from "../settings/settings-nav";
import type { CommandPaletteAction } from "./command-palette";
import type { SettingsSection, ShellOverlay } from "./shell-overlay-url";
import { skillPaletteAction } from "./skill-palette-action-secondfire"; // SECONDFIRE: guests

/** What the command menu offers: create, connect, settings sections, and appearance. */
export function usePaletteActions({
  me,
  canCreateSkills = true, // SECONDFIRE: guests
  messagingEnabled,
  onNewBot,
  onNewGroup,
  onNewSection,
  onNewSpace,
  onShortcuts,
  setOverlay,
  openSettings,
}: {
  me: Me | null | undefined;
  canCreateSkills?: boolean; // SECONDFIRE: guests
  messagingEnabled: boolean;
  onNewBot: () => void;
  onNewGroup: () => void;
  onNewSection: () => void;
  onNewSpace: () => void;
  onShortcuts: () => void;
  setOverlay: (overlay: ShellOverlay) => void;
  openSettings: (section: SettingsSection) => void;
}): CommandPaletteAction[] {
  const { t } = useLingui();
  const webAliasRestricted = me?.webAliasRestricted === true; // SECONDFIRE: web-alias-access
  const { navItems } = useSettingsNavItems({
    messaging: messagingEnabled,
    wallet: Boolean(me?.paymentWalletProvider),
    computer: me?.computerSettingsEnabled === true && computersAreUnavailable(me?.sandboxProvider),
    billing: me?.billingEnabled === true,
    updates: Boolean(desktopBridge()?.update),
    labs: Boolean(me?.labsAvailable.length),
    usage: !webAliasRestricted, // SECONDFIRE: web-alias-access
  });
  // The sidebar disables the same choice where only the Space's owner can create bots.
  const { botsLocked } = useMemberLimits();
  return [
    ...(botsLocked
      ? []
      : [
          {
            id: "new-bot",
            label: t`New bot`,
            icon: Plus,
            onSelect: onNewBot,
          },
        ]),
    {
      id: "new-group",
      label: t`New group chat`,
      icon: Users,
      onSelect: onNewGroup,
    },
    {
      id: "new-section",
      label: t`New section`,
      icon: FolderPlus,
      onSelect: onNewSection,
    },
    // SECONDFIRE: web-alias-access
    ...(webAliasRestricted
      ? []
      : [
          {
            id: "new-space",
            label: t`New private space`,
            icon: Lock,
            onSelect: onNewSpace,
          },
          {
            id: "integrations",
            label: t`Connect apps`,
            icon: Plug,
            onSelect: () => setOverlay({ kind: "integrations" }),
          },
        ]),
    {
      id: "bot-templates",
      label: t`Bot templates`,
      icon: LayoutTemplate,
      onSelect: () => setOverlay({ kind: "templates" }),
    },
    ...(webAliasRestricted // SECONDFIRE: web-alias-access
      ? []
      : [
          {
            id: "import-agent",
            label: t`Import an agent`,
            icon: Import,
            onSelect: () => setOverlay({ kind: "import" }),
          },
        ]),
    {
      id: "keyboard-shortcuts",
      label: t`Keyboard shortcuts`,
      icon: Keyboard,
      onSelect: onShortcuts,
    },
    ...(canCreateSkills ? [skillPaletteAction(t`Skills`, setOverlay)] : []), // SECONDFIRE: guests
    ...navItems.map(({ id, label, icon, keywords }) => ({
      id: `settings-${id}`,
      label: t`Settings: ${label}`,
      keywords,
      icon,
      onSelect: () => openSettings(id),
    })),
    ...(
      [
        { value: "system", label: t`System`, icon: Monitor },
        { value: "light", label: t`Light`, icon: Sun },
        { value: "dark", label: t`Dark`, icon: Moon },
      ] satisfies { value: AppearancePreference; label: string; icon: typeof Sun }[]
    ).map(({ value, label, icon }) => ({
      id: `appearance-${value}`,
      label: t`Appearance: ${label}`,
      icon,
      checked: uiAppearancePreference.get() === value,
      onSelect: () => uiAppearancePreference.set(value),
    })),
  ];
}
