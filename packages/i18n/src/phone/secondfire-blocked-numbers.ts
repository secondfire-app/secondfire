import type { RpcInput, RpcOutput } from "@secondfire/contracts";
export type BlockChange = RpcInput<"spaceSettings/changeBlock">;
export type Blocks = NonNullable<RpcOutput<"spaceSettings/blockedNumbers">>;
const en = {
  title: "Blocked numbers",
  back: "Back",
  add: "Add",
  block: "Block",
  remove: "Unblock",
  cancel: "Cancel",
  name: "Name (optional)",
  number: "International number",
  search: "Search by name or number",
  empty: "No blocked numbers.",
  none: "No matches.",
  caller: "Requested by the caller",
  manual: "Added manually",
  scope: (space: string) => `Nobody in ${space} can call these numbers.`,
  duplicate: "This number is already blocked.",
  prefix: "Include the international calling code, for example +39.",
  warning: "This person asked not to be called again.",
  resume: "Everyone in this Space will be able to call this number again.",
  stop: "Nobody in this Space will be able to call this number.",
  invalid: "Check the number and country code.",
  failed: "Could not update blocked numbers. Try again.",
  retry: "Try again",
  unchanged: "The list has already changed. Check it again.",
  loading: "Loading…",
  check: "Being checked: they may have asked not to be called again",
  decide: "Decide",
  release: "Allow calls",
  reread: "Read the transcript of the call before you decide.",
  purchase: "Phone number to check",
  look: (name: string, date: string) =>
    `On ${date}, buying a number for your calls got no clear answer. In the phone service account, look for a number named “${name}”. If it is there, do nothing: your next call will use it. If it is not, say so here and another can be bought.`,
  absent: "It was not bought",
  twice: "If the number is there after all, you may pay for two. Your answer is kept on record.",
  found: "The number is there. Your calls will use it.",
  unavailable: "The account gave no clear answer. Try again later.",
};
const it: typeof en = {
  title: "Numeri bloccati",
  back: "Indietro",
  add: "Aggiungi",
  block: "Blocca",
  remove: "Sblocca",
  cancel: "Annulla",
  name: "Nome (facoltativo)",
  number: "Numero con prefisso internazionale",
  search: "Cerca nome o numero",
  empty: "Nessun numero bloccato.",
  none: "Nessun risultato.",
  caller: "Richiesta della persona",
  manual: "Aggiunto a mano",
  scope: (space: string) => `Nessuno nello Space ${space} può chiamare questi numeri.`,
  duplicate: "Questo numero è già bloccato.",
  prefix: "Scrivi il numero con il prefisso internazionale, per esempio +39.",
  warning: "Questa persona ha chiesto di non essere richiamata.",
  resume: "Tutti nello Space potranno chiamare di nuovo questo numero.",
  stop: "Nessuno nello Space potrà chiamare questo numero.",
  invalid: "Controlla il numero e il prefisso internazionale.",
  failed: "Non ho potuto aggiornare i numeri bloccati. Riprova.",
  retry: "Riprova",
  unchanged: "L’elenco è già cambiato. Controllalo di nuovo.",
  loading: "Caricamento…",
  check: "In verifica: potrebbe aver chiesto di non essere richiamato",
  decide: "Decidi",
  release: "Libera",
  reread: "Prima di decidere rileggi la trascrizione della chiamata.",
  purchase: "Numero di telefono da controllare",
  look: (name: string, date: string) =>
    `Il ${date} l’acquisto di un numero per le tue telefonate non ha avuto una risposta chiara. Nell’account del servizio telefonico cerca un numero di nome «${name}». Se c’è, non fare nulla: lo userà la prossima telefonata. Se non c’è, dillo qui e se ne potrà comprare un altro.`,
  absent: "Non risulta acquistato",
  twice: "Se invece il numero c’è, potresti pagarne due. La tua risposta resta registrata.",
  found: "Il numero c’è. Lo useranno le tue telefonate.",
  unavailable: "L’account non dà una risposta chiara. Riprova più tardi.",
};
export type BlockRow = Omit<Blocks["rows"][number], "origin"> & {
  origin: Blocks["rows"][number]["origin"] | "check";
};
/** The numbers somebody has to decide about come first. */
export const blockRows = ({ rows, checks = [] }: Pick<Blocks, "rows" | "checks">): BlockRow[] => [
  ...checks.map((row) => ({ ...row, origin: "check" as const })),
  ...rows,
];
/** What whoever manages the Space can do about a number in the list. */
export function changesFor({ origin, number, version }: BlockRow): BlockChange[] {
  if (origin !== "check") return [{ action: "remove", number, origin, version }];
  return [
    { action: "release", number, version },
    { action: "confirm", number, version },
  ];
}
export function blockCopy(locale: string) {
  const copy = locale.startsWith("it") ? it : en;
  const day = (date: string) =>
    new Date(date).toLocaleDateString(locale || "en", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  return {
    ...copy,
    look: (purchase: { name: string; date: string }) =>
      copy.look(purchase.name, day(purchase.date)),
    actionLabel: ({ action }: Pick<BlockChange, "action">) =>
      ({ add: copy.block, confirm: copy.block, remove: copy.remove, release: copy.release })[
        action
      ],
    confirmation: (input: BlockChange) => {
      if (input.action === "add") return copy.stop;
      if (input.action === "confirm") return `${copy.reread} ${copy.stop}`;
      if (!("origin" in input)) return `${copy.reread} ${copy.resume}`;
      return input.origin === "caller" ? `${copy.warning} ${copy.resume}` : copy.resume;
    },
    detail: (row: Pick<BlockRow, "origin" | "date">) => `${copy[row.origin]} · ${day(row.date)}`,
  };
}
export function visibleBlocks<Row extends { name: string | null; number: string }>(
  rows: Row[],
  query: string,
) {
  const searchable = rows.length >= 6;
  const clean = (text: string) => text.toLowerCase().replace(/[ ().-]/g, "");
  const term = clean(query);
  return {
    searchable,
    items:
      searchable && term
        ? rows.filter(
            (row) => clean(row.name ?? "").includes(term) || clean(row.number).includes(term),
          )
        : rows,
  };
}
