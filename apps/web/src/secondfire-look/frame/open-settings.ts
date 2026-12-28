import { useNavigate, useSearchParams } from "react-router-dom";
import type { SettingsSection, ShellOverlay } from "../../pages/shell/shell-overlay-url";
import { searchString, withShellOverlay } from "../../pages/shell/shell-overlay-url";

/** Opens settings or another panel over the page on screen, whatever page that is. */
export function useOpenPanel() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  return (panel: ShellOverlay) =>
    navigate({ search: searchString(withShellOverlay(params, panel)) }, { replace: true });
}

export function useOpenSettings() {
  const open = useOpenPanel();
  return (section: SettingsSection) => open({ kind: "settings", section, spaceId: null });
}
