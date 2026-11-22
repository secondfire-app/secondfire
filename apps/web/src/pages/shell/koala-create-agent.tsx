/**
 * Koala fork, nome dalla scheda (22/11/2026): the sheet «Nuovo agente» with the names already
 * used in the whole space, also by agents the person does not see, so that the name it proposes
 * is free for everybody. Until the server answers, the names the person sees are used.
 */
import type { ComponentProps } from "react";
import { CreateBotDialog } from "./bots/create-bot-dialog";
import { useKoalaTakenNames, useKoalaTakenNamesRefresh } from "./koala-name-ideas";

export function KoalaCreateBotDialog(props: ComponentProps<typeof CreateBotDialog>) {
  const taken = useKoalaTakenNames();
  const refresh = useKoalaTakenNamesRefresh();
  return (
    <CreateBotDialog
      {...props}
      takenNames={[...(props.takenNames ?? []), ...(taken ?? [])]}
      onCreate={async (input, client) => {
        await props.onCreate(input, client);
        void refresh();
      }}
    />
  );
}
