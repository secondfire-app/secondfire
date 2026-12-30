import { spokenWords } from "./secondfire-phone-agent.js";

/**
 * What a sentence says about who is on the line. `leaving`: they are fetching somebody or putting
 * the call through. `arrived`: somebody answers as at the start of a call. `hello`: a greeting
 * that only means somebody new when the conversation had already begun.
 */
type LineChange =
  | { kind: "leaving" }
  | { kind: "arrived"; name?: string }
  | { kind: "hello" }
  | undefined;

/** Matches whole words in lower case, with one space between them and no punctuation. */
const phrases = (...patterns: string[]) => new RegExp(`(?:^| )(?:${patterns.join("|")})(?= |$)`);

const PERSON =
  "colleg[ah]\\w*|responsabile|titolare|direttor\\w*|direttrice|capo|soci[oa]|amministrator\\w*|segretari\\w*|dottor\\w*|signor\\w*|geometra|ingegner\\w*|avvocat\\w*|ragionier\\w*|operator\\w*|persona|marito|moglie|figli[oa]|padre|madre|ufficio|reparto|centralino";
const PERSON_EN =
  "colleague|manager|boss|owner|director|supervisor|partner|husband|wife|son|daughter|father|mother|assistant|secretary|operator|receptionist|person|someone|somebody|him|her|them";
const THE = "(?:il|lo|la|l|un|uno|una|mio|mia|nostro|nostra)";
const THE_EN = "(?:the|my|our|a|an|you|your|right)";

const LEAVING = phrases(
  "(?:le|ti|vi|la|lo|glie\\w+|te l[oa]|ve l[oa]) passo",
  "passo (?:subito )?(?:la|questa) (?:chiamata|telefonata|linea)",
  "passar(?:le|vi|ti|la|gliel[oa])",
  "(?:la|le|ti|vi) (?:trasferisco|collego)",
  "(?:trasferisco|inoltro|giro) (?:la|questa) (?:chiamata|telefonata)",
  "(?:la|ti|vi) metto (?:in|al)",
  "metto in attesa",
  "atten(?:da|dere|dete|di)",
  "(?:aspett|rest|riman|st)\\w* (?:un \\w+ )?in (?:linea|attesa)",
  `(?:chiamo|cerco) (?:subito |un attimo )?(?:${THE} )+(?:\\w+ )?(?:${PERSON})`,
  `(?:le|ti|vi|glie\\w+) (?:chiamo|cerco) (?:subito )?(?:${THE}|qualcuno)`,
  "(?:glie\\w+|te l[oa]|ve l[oa]|l[oa]) (?:chiamo|cerco) subito",
  "(?:vado|vengo) a (?:chiamar|cercar)\\w*",
  `(?:ecco|arriva|c è qui) (?:${THE} )+(?:\\w+ )?(?:${PERSON})`,
  "(?:put|putting|patch|patching) (?:you|this call|the call) (?:through|on|onto|over)",
  "(?:transfer|transferring|connect|connecting|forward|forwarding) (?:you|this call|the call|your call)",
  "(?:pass|passing|hand|handing) (?:you|the phone|this call) (?:on|over|to|along)",
  "please hold|hold please|hold on|hold the line|(?:stay|remain) on the line",
  `(?:get|fetch|grab|call) (?:${THE_EN} )*(?:\\w+ )?(?:${PERSON_EN})`,
  `here (?:is|s) (?:${THE_EN} )*(?:${PERSON_EN})`,
);

/** Whoever begins with one of these answers or goes on with this conversation. */
const REPLIES = new Set(
  "sì si no ok okay va certo certamente prego allora ecco perfetto d esatto grazie arrivederci scusi scusa non mi me ci lo la se un io sono a anche ah eh oh mh pure in at yes yeah yep sure right thanks thank fine well so not i it from speaking".split(
    " ",
  ),
);
const HELLO =
  /^(?:buongiorno|buonasera|buon pomeriggio|salve|ciao|hello|hi|good (?:morning|afternoon|evening))(?= |$)/;
const HELLO_LAST =
  /^(.+) (?:buongiorno|buonasera|buon pomeriggio|good (?:morning|afternoon|evening))$/;
const PICKED_UP =
  /^(?:(?:sì|si|allora) )?pronto(?! (?:per|a|ad|soccorso|intervento)(?: |$))(?= |$)/;
const TELL_ME = /^(.+?) (?:mi )?dica(?: pure)?$/;
const SPEAKING = /^(.+) speaking$/;
const OFFICES =
  "ufficio|studio|reparto|segreteria|amministrazione|centralino|reception|assistenza|direzione|magazzino|negozio";
const OFFICE = new RegExp(
  `^(?:l )?(?:${OFFICES})(?= |$)|^(?:\\w+ ){0,3}(?:department|office|desk|reception|support|sales)$`,
);
const WHO =
  /^(?:(?:e|ma|sì|si|scusi|sorry|and) )?(?:chi parla|con chi parlo|chi è(?: lei)?$|who (?:s|is) (?:this|calling|speaking)|who am i speaking)(?= |$)|(?:^| )how (?:can|may) i help/;
/** Only a question mark tells a lone "yes" or "hello" from an answer. */
const ANYONE = /^(?:sì|si|yes|hello)\s*\?$/iu;
/** `Sono` begins many sentences. It says who speaks before a name, a role or an office. */
const I_AM = /^(?:sono|parla|qui è|qui|i am|i['’]m|this is)\s+(.+)$/iu;
const ROLE = new RegExp(
  `^(?:(?:il|lo|la|del|dello|della|dal|dalla)\\s|(?:l|dell|dall)['’]|(?:un|una)\\s?['’]?\\s?(?:${PERSON})|\\p{L}+\\s(?:di|del|dello|della|dell['’]|dal|dalla|dall['’])\\s?(?:${OFFICES}))`,
  "iu",
);
const MAX_WORDS = 8;
const MAX_NAME_WORDS = 4;

/** Who somebody says they are, short enough to be recognized when they say it again. */
function nameGiven(sentence: string) {
  const [, rest] = I_AM.exec(sentence) ?? [];
  if (!rest) return undefined;
  const capital = /^\p{Lu}/u.test(rest);
  if (!capital && !ROLE.test(rest)) return undefined;
  return spokenWords(rest)
    .slice(0, capital ? 1 : 2)
    .join(" ");
}

function changeIn(sentence: string): LineChange {
  const text = sentence.trim();
  const words = spokenWords(text);
  const plain = words.join(" ");
  const pickedUp = PICKED_UP.test(plain);
  const hello = HELLO.test(plain);
  const lead = hello || pickedUp ? /^(?:(?:buon|good|sì|si|allora)[\s,]+)?\p{L}+[\s,]*/iu : /^/;
  const rest = text.replace(lead, "");
  const name = nameGiven(rest);
  if (name) return { kind: "arrived", name };
  if (pickedUp || WHO.test(plain) || ANYONE.test(text)) return { kind: "arrived" };
  const said = spokenWords(rest);
  if (said.length && said.length <= MAX_WORDS && !REPLIES.has(said[0]!)) {
    const after = said.join(" ");
    if (OFFICE.test(after)) return { kind: "arrived" };
    const [, who] = TELL_ME.exec(after) ?? HELLO_LAST.exec(after) ?? SPEAKING.exec(after) ?? [];
    if (who && who.split(" ").length <= MAX_NAME_WORDS) return { kind: "arrived" };
  }
  // "Good morning, yes" answers a question. A greeting alone may be somebody else's first word.
  return hello && !(said[0] && REPLIES.has(said[0])) ? { kind: "hello" } : undefined;
}

/**
 * A fixed rule, so that whoever comes on the line hears the introduction even when the model does
 * not notice the change. It rather hears a change too many: that costs one introduction.
 */
export function lineChange(text: string): LineChange {
  let change: LineChange;
  for (const sentence of text.split(/(?<=[.?!…;:])\s+/u)) {
    if (LEAVING.test(spokenWords(sentence).join(" "))) change = { kind: "leaving" };
    else {
      const next = changeIn(sentence);
      if (!change || next?.kind === "arrived") change = next;
    }
  }
  return change;
}
