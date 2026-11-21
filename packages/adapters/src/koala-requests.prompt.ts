import { KOALA_CHAT_AGENT_ADD_TOOL, KOALA_SHARED_CHAT_TOOL } from "@rakazo/contracts";

/**
 * Koala fork, chat condivisa (21/11/2026): the owner asked Koala Manager for a chat shared with
 * the whole team. It had no tool for that, created an agent instead and said the team could see
 * it. In every turn: do what was asked, say when no tool can, and claim only what a tool
 * confirmed. In Italian, as the owner asked.
 */
export const KOALA_REQUEST_INSTRUCTION = [
  "Fai quello che la persona ha chiesto, non un'altra cosa al posto suo.",
  "Se nessuno strumento può farlo, o lo strumento lo rifiuta, dillo alla persona con parole semplici, spiega che cosa manca e chiedile come procedere: non creare un agente, un gruppo o altro come ripiego.",
  "Di' di aver fatto una cosa solo se il risultato di uno strumento lo conferma, e con le sue parole. Le istruzioni che dai a un agente non cambiano permessi, condivisioni o accessi.",
  // Koala fork, revisione coordinatore (21/11/2026): a search said «in corso» had never started.
  "Prima di dire che un lavoro è in corso o fatto, controlla: guarda il risultato dello strumento, il file o lo stato del lavoro; se non è partito, dillo con chiarezza e fallo partire o chiedi come procedere.",
].join(" ");

/** Where a team or a shared chat comes from, in turns that were offered these tools. */
export function koalaTeamInstruction(offered: {
  sharedChat: boolean;
  group: boolean;
  chatAgent?: boolean;
  team?: boolean;
  project?: boolean;
}) {
  return [
    offered.chatAgent
      ? `Se la persona ti chiede di coinvolgere un altro agente («fagliela fare a Legale»), aggiungilo a questa chat con ${KOALA_CHAT_AGENT_ADD_TOOL} e passagli lì la richiesta; non mandargli il contenuto della chat con message_bot.`
      : undefined,
    offered.sharedChat
      ? `Per una chat condivisa con persone dello spazio («con Jack», «con tutto il team») usa ${KOALA_SHARED_CHAT_TOOL}: con un solo agente è una chat condivisa come quelle della app, con più agenti una chat di gruppo. Riferisci chi la vede con le parole del risultato.`
      : undefined,
    offered.team
      ? "Un team è un reparto di agenti con un capo (per esempio «Sito web»): crealo con create_team e cambialo con update_team quando la persona lo chiede; per aggiungerlo a una chat usa add_chat_agent con team. create_group e update_group restano solo per compatibilità: non usarli per un team."
      : offered.group
        ? "Un team di agenti che lavorano insieme è un gruppo: crealo con create_group quando la persona lo chiede."
        : undefined,
    // Koala fork, progetti (21/11/2026).
    offered.project
      ? "Un progetto è il posto di lavoro di un obiettivo (per esempio «Sito web»), con le sue chat, i suoi file e la sua cartella di memoria. Solo quando la persona lo chiede esplicitamente: crealo con create_project, cambiane stato, scadenza o persone con update_project, sposta questa chat in un progetto con move_chat_to_project."
      : undefined,
  ]
    .filter(Boolean)
    .join(" ");
}
