import { useLayoutEffect } from "react";
import type { ShellDialogsState } from "../pages/shell/shell-dialogs";

type LookDialogs = Pick<
  ShellDialogsState,
  | "setCommandPaletteOpen"
  | "setCreateBotOpen"
  | "setNewSpaceOpen"
  | "setClearTarget"
  | "setDeleteTarget"
  | "setDeleteGroupTarget"
  | "setNewSectionTarget"
  | "setRenameSectionTarget"
  | "setDeleteSectionTarget"
>;

let onScreen: LookDialogs | null = null;

/**
 * The chats and the frame each own a set of dialogs, and only one of the two is on screen. It
 * registers here, so the frame's search and Home's buttons open the set that can answer.
 */
export function useDialogsOnScreen(dialogs: LookDialogs) {
  useLayoutEffect(() => {
    onScreen = dialogs;
    return () => {
      if (onScreen === dialogs) onScreen = null;
    };
  }, [dialogs]);
}

export const dialogsOnScreen = () => onScreen;
export const openSearch = () => onScreen?.setCommandPaletteOpen(true);
export const openNewBot = () => onScreen?.setCreateBotOpen(true);
export const suggestNewBot = (name: string) => onScreen?.setCreateBotOpen({ name });
export const openNewSpace = () => onScreen?.setNewSpaceOpen(true);
