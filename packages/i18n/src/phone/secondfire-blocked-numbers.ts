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
};
export function blockCopy(locale: string) {
  const copy = locale.startsWith("it") ? it : en;
  return {
    ...copy,
    confirmation: (input: BlockChange) =>
      input.action === "add"
        ? copy.stop
        : [input.origin === "caller" ? copy.warning : "", copy.resume].filter(Boolean).join(" "),
    detail: (row: Blocks["rows"][number]) =>
      copy[row.origin] +
      " · " +
      new Date(row.date).toLocaleDateString(locale || "en", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
  };
}
export function visibleBlocks(rows: Blocks["rows"], query: string) {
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
