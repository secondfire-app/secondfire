import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import { Import, Lock, Plus, Users } from "lucide-react";
import { useId } from "react";
import { KoalaAccessCreationCommand } from "../../../components/koala-access-create";

/**
 * Koala, second look (comparison, ritocco 10): the «+» menu offers three ways to start
 * something, as rows of a glass menu. The agents are on the page already, so the original's
 * search and list of agents are not drawn; `bots` and `onOpenBot` stay for the original's callers.
 */
export function BotCreatePicker({
  onCreateBot,
  onImportAgent,
  onCreateGroup,
  onCreateSpace,
}: {
  bots: Bot[];
  onCreateBot: () => void;
  onImportAgent: () => void;
  onOpenBot: (botId: string) => void;
  onCreateGroup: () => void;
  onCreateSpace: () => void;
}) {
  const { t } = useLingui();
  const spaceInfoId = useId();
  return (
    <div data-testid="bot-create-picker" data-koala-create-menu="" className="flex flex-col">
      <KoalaAccessCreationCommand>
        <button
          type="button"
          data-testid="create-new-bot"
          data-koala-create-row=""
          onClick={() => onCreateBot()}
        >
          <Plus aria-hidden="true" />
          <Trans>New bot</Trans>
        </button>
        <button
          type="button"
          data-testid="create-import-agent"
          data-koala-create-row=""
          onClick={() => onImportAgent()}
        >
          <Import aria-hidden="true" />
          <Trans>Import an agent</Trans>
        </button>
      </KoalaAccessCreationCommand>
      <button
        type="button"
        data-testid="create-new-group"
        data-koala-create-row=""
        onClick={() => onCreateGroup()}
      >
        <Users aria-hidden="true" />
        <Trans>New group chat</Trans>
      </button>
      <button
        type="button"
        data-testid="create-new-space"
        data-koala-create-row=""
        title={t`Private workspace with its own bots and groups.`}
        aria-describedby={spaceInfoId}
        onClick={() => onCreateSpace()}
      >
        <Lock aria-hidden="true" />
        <Trans>New private space</Trans>
      </button>
      <span id={spaceInfoId} hidden>
        {t`Private workspace with its own bots and groups.`}
      </span>
    </div>
  );
}
