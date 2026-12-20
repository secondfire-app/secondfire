import type { Job, Scene } from "./scenes";

export function taskFor(text: string): Job | undefined {
  if (/rispond|risposta|scadenz|pagament|customer reply|reply|payment|c-219/.test(text))
    return "customer";
  if (/preventiv|sconto|offerta|quote|discount|p-073/.test(text)) return "quotes";
  if (/fattur|fornitor|invoic|supplier|f-28/.test(text)) return "invoices";
  if (/ordin|scort|spediz|order|stock|ship|o-4827/.test(text)) return "orders";
  if (/client|customer/.test(text)) return "customer";
}

// Match only explicit decisions. A question or a reference to an amount is not approval.
const answers = {
  invoices: [
    /^(?:(?:registra|approva)(?: le)? (?:due|2)(?: fatture)?(?: corrette)?|post (?:the )?two(?: matching)? invoices)$/,
    /^(?:lascia (?:tutto|tutte|le tre fatture) in bozza|non registrare nulla|keep all as drafts|do not post anything)$/,
  ],
  orders: [
    /^(?:8 subito|otto subito|due spedizioni|split shipment|8 now)$/,
    /^(?:12 venerdì|tutti venerdì|una spedizione|one shipment|all on friday)$/,
  ],
  quotes: [
    /^(?:mantieni il |keep |approva il |approve )?4\s*%$/,
    /^(?:concedi l['’]|approve |autorizza l['’])?8\s*%$/,
  ],
  customer: [
    /^(?:mantieni |keep )?30(?: giorni| days)?$/,
    /^(?:concedi |allow )?45(?: giorni| days)?$/,
  ],
} as const;

export function answerFor(request: string, scene: Scene): 0 | 1 | undefined {
  const text = request
    .toLowerCase()
    .replace(/[.!]+$/, "")
    .trim();
  if (/^(a|1|prima|first)$/.test(text) || text === scene.choices[0].toLowerCase()) return 0;
  if (/^(b|2|seconda|second)$/.test(text) || text === scene.choices[1].toLowerCase()) return 1;
  const [first, second] = answers[scene.kind];
  if (first.test(text)) return 0;
  if (second.test(text)) return 1;
}
