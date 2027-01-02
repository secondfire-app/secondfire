import { portraitRoster } from "@secondfire/core";
import type { ReactNode } from "react";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { Platform } from "react-native";
import { currentApiBase, subscribeApiBase } from "../../../lib/api/api";
import { currentSessionAccount, subscribeParkedAccounts } from "../../../lib/api/server-sessions";
import { inboxCache } from "../../../lib/inbox/inbox-cache";
import { useAppForeground } from "../../../lib/platform/app-foreground";
import { accountKey } from "../../../lib/preferences/all-accounts";
import { changeChoice, phoneChoices } from "./choice";
import { PhoneLookChoice, PhonePortraits } from "./context";
import { PhoneHome } from "./home/frame";
import { PhoneFrame } from "./home/tabs";

const noSubscription = () => () => {};

function currentKey() {
  const apiBase = currentApiBase();
  const account = currentSessionAccount(apiBase);
  return account ? accountKey({ apiBase, userId: account.userId }) : null;
}

function watchKey(listener: () => void) {
  const server = subscribeApiBase(listener);
  const account = subscribeParkedAccounts(listener);
  return () => {
    server();
    account();
  };
}

export function PhoneLookProvider({
  children,
  signedIn,
}: {
  children: ReactNode;
  signedIn: boolean;
}) {
  const available = signedIn && Platform.OS === "ios" && !Platform.isPad;
  const key = useSyncExternalStore(available ? watchKey : noSubscription, () =>
    available ? currentKey() : null,
  );
  const { keys: choices, ready } = useSyncExternalStore(
    key ? phoneChoices.subscribe : noSubscription,
    phoneChoices.get,
  );
  const foreground = useAppForeground();
  useEffect(() => {
    if (key && foreground && !ready) void phoneChoices.load();
  }, [key, foreground, ready]);
  const enabled = !!key && choices.includes(key);
  const choice = useMemo(
    () =>
      key && ready
        ? {
            enabled,
            change: (next: boolean) => {
              if (currentKey() === key)
                void phoneChoices.set({
                  keys: changeChoice(phoneChoices.get().keys, key, next),
                  ready: true,
                });
            },
          }
        : null,
    [enabled, key, ready],
  );
  const inbox = useSyncExternalStore(enabled ? inboxCache.subscribe : noSubscription, () =>
    enabled && key ? inboxCache.snapshot().get(key)?.active : null,
  );
  const portraits = useMemo(() => {
    if (!enabled) return null;
    if (!inbox) return new Map();
    const selected = inbox.spaces.find(({ id }) => id === inbox.spaceId);
    const summaries = new Map(selected?.bots.map((bot) => [bot.id, bot]));
    const bots = inbox.bots.map((bot) => ({ ...summaries.get(bot.id), ...bot }));
    return portraitRoster({
      spaces: inbox.spaces,
      current: { id: inbox.spaceId, paused: selected?.paused, bots },
    });
  }, [enabled, inbox]);
  return (
    <PhoneLookChoice.Provider value={choice}>
      <PhonePortraits.Provider value={portraits}>
        <PhoneFrame.Provider value={enabled ? PhoneHome : null}>{children}</PhoneFrame.Provider>
      </PhonePortraits.Provider>
    </PhoneLookChoice.Provider>
  );
}
