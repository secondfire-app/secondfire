import { useLingui } from "@lingui/react/macro";
import { BotAvatar, Button } from "@secondfire/ui-web";
import { X } from "lucide-react";
import type { PointAsk } from "./use-point-ask";

/** Live control without a bot chat has no data level, so the person picks the chat it belongs to. */
export function SecondfireLiveChatPicker({
  bots,
  onPick,
  close,
}: {
  bots: PointAsk["bots"];
  onPick: (botId: string) => void;
  close: () => void;
}) {
  const { t } = useLingui();
  return (
    <div className="flex w-full flex-wrap items-center gap-2 py-2 ps-4 pe-2 text-body-sm">
      <span className="flex-1">
        {bots.length
          ? t`Choose a bot chat for Live control.`
          : t`Live control needs a private chat with a bot.`}
      </span>
      {bots.map((bot) => (
        <Button key={bot.id} variant="secondary" className="gap-2" onClick={() => onPick(bot.id)}>
          <BotAvatar avatarSet={bot.avatarSet} color={bot.color} identity={bot.id} size={18} />
          <span className="max-w-40 truncate">{bot.name}</span>
        </Button>
      ))}
      <Button variant="ghost" size="icon" aria-label={t`Close`} onClick={close}>
        <X />
      </Button>
    </div>
  );
}
