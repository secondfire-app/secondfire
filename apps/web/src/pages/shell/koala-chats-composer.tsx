import type { ComponentProps } from "react";
import { Composer } from "./composer/composer";
import { useKoalaChatsContext } from "./koala-chats-data";

/** A revoked or retained conversation never mounts a composer with active send handlers. */
export function KoalaChatComposer(props: ComponentProps<typeof Composer>) {
  const state = useKoalaChatsContext();
  return state?.removed || state?.chat?.readOnly ? null : <Composer {...props} />;
}
