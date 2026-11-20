import { t } from "@lingui/core/macro";
import type { KoalaDataLevel, ThreadMessage } from "@rakazo/contracts";
import { previewMessageText as previewText } from "@rakazo/core";

export type PendingAttachment = {
  id: string;
  threadKey: string;
  file: File;
  previewUrl?: string;
  /** Koala fork, livelli: the level the person chose; unset is Privato. */
  level?: KoalaDataLevel;
};

/** Identity colour for bots the roster no longer knows about. */
export const FALLBACK_BOT_COLOR = "#85858A";

export function previewMessageText(message: ThreadMessage): string {
  return previewText(message, { photo: t`Photo`, attachment: t`Attachment`, message: t`Message` });
}
