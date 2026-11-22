import { Trans, useLingui } from "@lingui/react/macro";
import type { ThreadMessage } from "@rakazo/contracts";
import { DropdownMenuItem } from "@rakazo/ui-web";
import { Pencil } from "lucide-react";
import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { useKoalaChecksClient } from "./koala-check-data";
import type { KoalaCheckDraft } from "./koala-check-dialog";
import { KoalaCheckDialog } from "./koala-check-dialog";
import { isCorrectableReply } from "./koala-check-format";
import { useKoalaCheckOpener } from "./koala-check-opener";
import type { Panel } from "./right-panel-state";

/** Koala fork: the tabs of an agent's panel, the Checks tab included. */
export function isBotPanelTab(
  panel: Panel,
): panel is "computer" | "routines" | "pages" | "checks" | "settings" {
  return (
    panel === "computer" ||
    panel === "routines" ||
    panel === "pages" ||
    panel === "checks" ||
    panel === "settings"
  );
}

export type KoalaCheckScopeValue = {
  draft: KoalaCheckDraft | null;
  correct: (message: ThreadMessage) => void;
  close: () => void;
  openChecks: (botId: string) => void;
};

const KoalaCheckScopeContext = createContext<KoalaCheckScopeValue | null>(null);

/** The open chat's replies, ready to turn into checks; the Shell calls it once. */
export function useKoalaCheckScope({
  botName,
  ...opener
}: {
  botName: (botId: string) => string | undefined;
} & Parameters<typeof useKoalaCheckOpener>[0]): KoalaCheckScopeValue {
  const { t } = useLingui();
  const [draft, setDraft] = useState<KoalaCheckDraft | null>(null);
  const openChecks = useKoalaCheckOpener(opener);
  const client = useKoalaChecksClient();
  // Read when the menu is used, so a streaming chat does not rebuild every menu.
  const latest = useRef(botName);
  latest.current = botName;
  const correct = useCallback(
    (message: ThreadMessage) => {
      if (!isCorrectableReply(message)) return;
      const open = (botId: string, situation: string | null) =>
        setDraft({
          mode: "create",
          botId,
          botName: latest.current(botId) ?? t`the agent`,
          // The server fills it only when it is certain which request the reply answered.
          situation: situation ?? "",
          sourceMessageId: message.id,
        });
      void client.draft({ messageId: message.id }).then(
        (found) => open(found.botId, found.situation),
        () => open(message.botId, null),
      );
    },
    [client, t],
  );
  const close = useCallback(() => setDraft(null), []);
  return useMemo(
    () => ({ draft, correct, close, openChecks }),
    [draft, correct, close, openChecks],
  );
}

/** Lets reply menus below it offer "Correct and remember", and shows its form. */
export function KoalaCheckProvider({
  value,
  children,
}: {
  value: KoalaCheckScopeValue;
  children: ReactNode;
}) {
  return (
    <KoalaCheckScopeContext.Provider value={value}>
      {children}
      {value.draft ? (
        <KoalaCheckDialog
          draft={value.draft}
          onClose={value.close}
          onOpenChecks={value.openChecks}
        />
      ) : null}
    </KoalaCheckScopeContext.Provider>
  );
}

/**
 * What "Correct and remember" does for a message, or null where it is not offered: an agent's
 * replies only, in a chat or a group. The menu beside a bubble and the sheet of a phone ask here,
 * so both offer it under the same conditions.
 */
export function useKoalaCheckCorrect(message: ThreadMessage): (() => void) | null {
  const scope = useContext(KoalaCheckScopeContext);
  if (!scope || !isCorrectableReply(message)) return null;
  return () => scope.correct(message);
}

/** "Correct and remember" in a reply's menu: an agent's replies only, in a chat or a group. */
export function KoalaCheckMenuItem({
  message,
  onSelect,
}: {
  message: ThreadMessage;
  onSelect: () => void;
}) {
  const correct = useKoalaCheckCorrect(message);
  if (!correct) return null;
  return (
    <DropdownMenuItem
      data-testid="koala-check-correct"
      onClick={() => {
        onSelect();
        correct();
      }}
    >
      <Pencil size={14} strokeWidth={1.7} />
      <Trans>Correct and remember</Trans>
    </DropdownMenuItem>
  );
}
