import { newLookShown } from "../look-shown";
import { openChatList, toggleChatList } from "./chat-list-state";

/** Beside the page, the new look's list takes the place of the chats' own sidebar. */
export const chatListReplacesSidebar = () => newLookShown() && window.innerWidth >= 768;

/** The sidebar's own shortcuts reach the list that replaced it. */
export function runChatListShortcut(type: string): boolean {
  if (!chatListReplacesSidebar()) return false;
  if (type === "toggle-sidebar") toggleChatList();
  else if (type === "search") openChatList({ search: true });
  else return false;
  return true;
}
