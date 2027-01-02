import type { ComponentType, ReactNode } from "react";
import { createContext, useContext, useState } from "react";
import type { useInbox } from "../../../../lib/inbox/use-inbox";
import type { useOnboardingChecklist } from "../../../inbox/onboarding-checklist";

export type PhoneTab = "home" | "chat" | "automations" | "more";
export type PhoneInbox = Pick<
  ReturnType<typeof useInbox>,
  "bots" | "groups" | "me" | "spaces" | "loadFailure" | "error" | "refreshBots"
>;
export type PhoneFrameProps = {
  chat: ReactNode;
  tab: PhoneTab;
  switchTo: (tab: PhoneTab) => void;
  inbox: PhoneInbox;
  checklist: ReturnType<typeof useOnboardingChecklist>;
  create: (id?: string) => void;
  select: (id: string) => Promise<void>;
};

export const PhoneFrame = createContext<ComponentType<PhoneFrameProps> | null>(null);

/** Never interpose a page in the share picker, split view or a reorder gesture. */
export function usePhoneTabs(standalone: boolean) {
  const Frame = useContext(PhoneFrame);
  const [tab, switchTo] = useState<PhoneTab>("home");
  if (!Frame || !standalone) return null;
  return {
    chat: tab === "chat",
    wrap: (
      chat: ReactNode,
      inbox: PhoneInbox,
      create: PhoneFrameProps["create"],
      select: PhoneFrameProps["select"],
      checklist: PhoneFrameProps["checklist"],
    ) => (
      <Frame
        key={JSON.stringify([inbox.me?.userId, inbox.me?.spaceId])}
        tab={tab}
        switchTo={switchTo}
        chat={chat}
        inbox={inbox}
        create={create}
        select={select}
        checklist={checklist}
      />
    ),
  };
}
