import { Trans, useLingui } from "@lingui/react/macro";
import type { ThreadMessage } from "@rakazo/contracts";
import { DropdownMenuItem } from "@rakazo/ui-web";
import { Pencil } from "lucide-react";
import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import type { Panel } from "../../lib/right-panel-state";
import type { KoalaCheckDraft } from "./koala-check-dialog";
import { KoalaCheckDialog } from "./koala-check-dialog";
import { isCorrectableReply, situationForReply } from "./koala-check-format";
import { useKoalaCheckOpener } from "./koala-check-opener";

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
  messages,
  botName,
  ...opener
}: {
  messages: readonly ThreadMessage[] | undefined;
  botName: (botId: string) => string | undefined;
} & Parameters<typeof useKoalaCheckOpener>[0]): KoalaCheckScopeValue {
  const { t } = useLingui();
  const [draft, setDraft] = useState<KoalaCheckDraft | null>(null);
  const openChecks = useKoalaCheckOpener(opener);
  // Read when the menu is used, so a streaming chat does not rebuild every menu.
  const latest = useRef({ messages, botName });
  latest.current = { messages, botName };
  const correct = useCallback(
    (message: ThreadMessage) => {
      if (!isCorrectableReply(message)) return;
      const { messages: current, botName: nameOf } = latest.current;
      setDraft({
        mode: "create",
        botId: message.botId,
        botName: nameOf(message.botId) ?? t`the agent`,
        situation: situationForReply(current ?? [], message),
        sourceMessageId: message.id,
      });
    },
    [t],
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

/** "Correct and remember" in a reply's menu: an agent's replies only, in a chat or a group. */
export function KoalaCheckMenuItem({
  message,
  onSelect,
}: {
  message: ThreadMessage;
  onSelect: () => void;
}) {
  const scope = useContext(KoalaCheckScopeContext);
  if (!scope || !isCorrectableReply(message)) return null;
  return (
    <DropdownMenuItem
      data-testid="koala-check-correct"
      onClick={() => {
        onSelect();
        scope.correct(message);
      }}
    >
      <Pencil size={14} strokeWidth={1.7} />
      <Trans>Correct and remember</Trans>
    </DropdownMenuItem>
  );
}
