/** What the invented site saw of one job, and the words only its pages could tell. */
export type JobState = {
  opened: string[];
  sent: Array<Record<string, string>>;
  /** Whether each visit of `records` came with the cookie of an earlier one. */
  known: boolean[];
  told: Record<Kind | "file", string>;
};
type Kind = "records" | "form" | "catalog";
export type Way = "classic" | "pilot";
export type Job = { id: string; kind: Kind; way: Way; round: number };

const REQUEST = { cliente: "Bar Aurora", quantita: "12", nota: "Consegna al mattino" };

/** What the person writes, the same words for both ways. */
export function request(job: Job, site: string) {
  const url = `${site}/${job.id}/${job.kind}`;
  const what = {
    records: "apri la scheda D14 e dimmi il codice di ritiro che mostra.",
    form: `compila la richiesta con Cliente «${REQUEST.cliente}», Quantità «${REQUEST.quantita}» e Nota «${REQUEST.nota}», inviala una volta sola e dimmi il numero della ricevuta.`,
    catalog: "cerca nel listino il Vaso Argilla 40 e dimmi il prezzo.",
  }[job.kind];
  return `Nel browser del tuo computer apri ${url} e ${what}`;
}

/** Why the result is not what was asked, from what the site saw and what the bot answered. */
export function wrong(job: Job, state: JobState, answer: string) {
  const missing = answer.includes(state.told[job.kind]) ? [] : ["the answer lacks the result"];
  if (job.kind === "records")
    return [...missing, ...(state.opened.includes("D14") ? [] : ["record not opened"])];
  if (job.kind === "form") {
    const right =
      state.sent.length === 1 && JSON.stringify(state.sent[0]) === JSON.stringify(REQUEST);
    return [...missing, ...(right ? [] : [`sent ${JSON.stringify(state.sent)}`])];
  }
  return missing;
}

/** Three jobs, three rounds, two ways: 18, with the first way changing each time. */
export function plan(rounds = 3): Job[] {
  const kinds: Kind[] = ["records", "form", "catalog"];
  return Array.from({ length: rounds }, (_, round) =>
    kinds.flatMap((kind, at) => {
      const ways: Way[] = (round + at) % 2 ? ["pilot", "classic"] : ["classic", "pilot"];
      return ways.map((way) => ({
        id: `${kind}-${way}-${round + 1}`,
        kind,
        way,
        round: round + 1,
      }));
    }),
  ).flat();
}
