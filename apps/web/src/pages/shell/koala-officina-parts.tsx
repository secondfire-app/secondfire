import { i18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import { BOT_COLOR_LIST } from "@rakazo/contracts";
import { BotAvatar } from "@rakazo/ui-web";
import { FALLBACK_BOT_COLOR } from "./chat/chat-shared";
import "./koala-officina.css";

/**
 * Koala fork, «Officina» (23/11/2026), asked by the owner: «crea un sistema diverso per
 * riconoscere questo genere di chat, non voglio vedere la scritta in fondo». The chats Johnny
 * follows are «tavoli»: they have a section of their own at the top of the sidebar, two koalas
 * (the agent's and Johnny's), and nothing fixed inside the chat.
 *
 * The section's name is written here and nowhere else, so that it can change.
 */
export function koalaOfficinaName(): string {
  return i18n._(msg`Officina`);
}

/**
 * Johnny's koala, the designer's proposal: slate grey (the palette's «Slate Silver», the
 * draft's 94A3B8), tall ears, a wide nose.
 */
export const KOALA_JOHNNY_COLOR =
  BOT_COLOR_LIST.find((color) => color.id === "gray")?.hex ?? FALLBACK_BOT_COLOR;
const JOHNNY_LOOK = { ears: "alte", nose: "largo", fur: "chiaro" } as const;

export function KoalaJohnnyKoala({ size }: { size: number }) {
  return (
    <BotAvatar
      color={KOALA_JOHNNY_COLOR}
      koalaAppearance={JOHNNY_LOOK}
      identity="koala-johnny"
      size={size}
    />
  );
}

export type KoalaDuoBot = Pick<Bot, "id"> &
  Partial<Pick<Bot, "color" | "avatarSet" | "koalaAppearance">>;

/**
 * The two koalas of a table: the agent's, large, and Johnny's, small, at the bottom right with
 * a ring of the ground's colour. The measures are the draft's (`duo` in officina.html).
 */
export function KoalaDuo({ bot, size = 40 }: { bot: KoalaDuoBot | undefined; size?: number }) {
  const large = Math.round(size * 0.86);
  const small = Math.round(size * 0.56);
  const narrow = size < 40;
  return (
    <span
      data-koala-duo={narrow ? "narrow" : "wide"}
      aria-hidden="true"
      style={{ width: narrow ? large + Math.round(small * 0.6) : size, height: size }}
    >
      <BotAvatar
        color={bot?.color ?? FALLBACK_BOT_COLOR}
        avatarSet={bot?.avatarSet}
        koalaAppearance={bot?.koalaAppearance}
        identity={bot?.id}
        size={large}
      />
      <span data-koala-duo-johnny="" style={{ width: small + 4, height: small + 4 }}>
        <KoalaJohnnyKoala size={small} />
      </span>
    </span>
  );
}

/** «Mario e Johnny»: under a table's name, and in its writing field («Scrivi a Mario e Johnny»). */
export function koalaTableWith(agentName: string): string {
  return i18n._(msg`${agentName} and Johnny`);
}

/** What a person must know before writing in a table. One text, shown wherever it is said. */
export function KoalaTableSentence() {
  return (
    <Trans>In this table Johnny reads every message and answers even without being named.</Trans>
  );
}
