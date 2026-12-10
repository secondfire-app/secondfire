import { ScrollText } from "lucide-react";
import type { CommandPaletteAction } from "./command-palette";
import type { ShellOverlay } from "./shell-overlay-url";

export function skillPaletteAction(
  label: string,
  setOverlay: (overlay: ShellOverlay) => void,
): CommandPaletteAction {
  return { id: "skills", label, icon: ScrollText, onSelect: () => setOverlay({ kind: "skills" }) };
}
