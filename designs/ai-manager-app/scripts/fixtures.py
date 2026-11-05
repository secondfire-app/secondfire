#!/usr/bin/env python3
"""Synthetic data shared by the three directions: one source, checked sums.

Every figure on every board comes from here. Money is Decimal, never float. Prices follow the contract:
USD per 1k tokens with 6 decimals, comma on screen. No personal value ever appears: covered data are counts
and placeholders such as [CF_1], as the ledger holds them (contract 1.7). Clients and suppliers are codes.
"""
from __future__ import annotations

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

D = Decimal
CENT = D("0.01")
MICRO = D("0.000001")

COMPANY = "Valmora Componenti S.r.l."
USER_NAME = "Marta Ferri"
USER_ROLE = "Responsabile operativa"
USER_INITIALS = "MF"
WORDMARK = "[NOME]"
PRODUCT_LINE = "Motore di inferenza privatizzata"
PERIOD = "Ultimi 30 giorni"
PERIOD_RANGE = "6 ott – 4 nov 2026"
NOW = "4 nov 2026, 10:42"
NOW_CLOCK = "10:42"
PRIVACY_MODE = "Rizzo-PII 0.3B v1.5.0 e validatori"
LEDGER_FILE = "ledger/mip-2026-11-04.jsonl"
REQUEST_LIMIT = D("0.50")


# ---------------------------------------------------------------- formatting (Italian: dot thousands, comma decimals)

def group(digits: str) -> str:
    out = []
    while len(digits) > 3:
        out.insert(0, digits[-3:])
        digits = digits[:-3]
    out.insert(0, digits)
    return ".".join(out)


def num(value: int) -> str:
    sign = "−" if value < 0 else ""
    return sign + group(str(abs(value)))


def dec(value: Decimal, places: int = 2) -> str:
    quant = D(1).scaleb(-places)
    rounded = value.quantize(quant, rounding=ROUND_HALF_UP)
    sign = "−" if rounded < 0 else ""
    whole, _, frac = f"{abs(rounded):.{places}f}".partition(".")
    return sign + group(whole) + ("," + frac if places else "")


def usd(value: Decimal, places: int = 2) -> str:
    return f"{dec(value, places)} $"


def eur(value: Decimal, places: int = 2) -> str:
    return f"{dec(value, places)} €"


def signed_usd(value: Decimal, places: int = 2) -> str:
    return ("+" if value > 0 else "") + usd(value, places)


def pct(part: Decimal, whole: Decimal, places: int = 1) -> str:
    return f"{dec(part / whole * 100, places)}%"


def share(part: int, whole: int, places: int = 1) -> str:
    return pct(D(part), D(whole), places)


# ---------------------------------------------------------------- tiers and totals (30 days)

@dataclass(frozen=True)
class Tier:
    key: str
    label: str
    code: str
    parts: int
    list_cost: Decimal
    best_cost: Decimal
    paid: Decimal

    @property
    def save_list(self) -> Decimal:
        return self.list_cost - self.paid

    @property
    def save_best(self) -> Decimal:
        return self.best_cost - self.paid


TIERS = (
    Tier("punta", "Punta", "HIGH", 1974, D("1712.40"), D("1688.15"), D("790.35")),
    Tier("medio", "Medio", "MID", 4441, D("598.30"), D("571.92"), D("345.48")),
    Tier("base", "Base", "LOW", 3455, D("73.80"), D("37.95"), D("55.00")),
)
REQUESTS = 6214
PARTS = sum(t.parts for t in TIERS)
LIST_TOTAL = sum((t.list_cost for t in TIERS), D(0))
BEST_TOTAL = sum((t.best_cost for t in TIERS), D(0))
PAID_TOTAL = sum((t.paid for t in TIERS), D(0))
SAVE_LIST = LIST_TOTAL - PAID_TOTAL
SAVE_BEST = BEST_TOTAL - PAID_TOTAL
TIER_BY_KEY = {t.key: t for t in TIERS}

# Today, inside the period.
TODAY_REQUESTS = 184
TODAY_PARTS = 291
IN_FLIGHT = 3
TODAY_PAID = D("36.48")
TODAY_LIST = D("71.90")


# ---------------------------------------------------------------- venues used (30 days)

@dataclass(frozen=True)
class VenueUse:
    key: str
    label: str
    detail: str
    parts: int
    list_cost: Decimal
    paid: Decimal
    trust: str


VENUES_USED = (
    VenueUse("surplus-trusted", "Surplus · trusted", "6 venditori", 8567, D("1884.10"), D("793.12"), "0,85 · 0,70"),
    VenueUse("surplus-untrusted", "Surplus · non trusted", "solo Traduzioni", 491, D("125.80"), D("34.35"), "0,45 · 0,30"),
    VenueUse("openrouter", "OpenRouter", "riserva e tetto", 812, D("374.60"), D("363.36"), "1,00"),
)
OPENROUTER_EU_NOTE = "OpenRouter UE: richiede piano Business"

SELLERS = (  # Surplus trusted sellers seen, parts served in 30 days, sentinel state
    ("venice", 2604, "verificato", "04/11 06:10"),
    ("bedrock", 2093, "verificato", "04/11 06:11"),
    ("openai", 1305, "verificato", "04/11 06:12"),
    ("anthropic", 1178, "verificato", "04/11 06:12"),
    ("groq", 761, "scaduto", "03/11 07:40"),
    ("together", 626, "scaduto", "03/11 07:41"),
)

FALLBACKS = (  # parts moved to OpenRouter: label, code, count
    ("Nessun venditore sano", "503 no_healthy_sellers", 236),
    ("Capacità esaurita", "cap_remaining", 88),
    ("Uptime sotto soglia", "uptime_pct", 61),
    ("Sconto minimo mancato", "404 minimum_discount_not_met", 27),
)
FALLBACK_TOTAL = sum(count for _, _, count in FALLBACKS)
OPENROUTER_BY_PRESET = 400  # conforme: OpenRouter by policy, not a fallback


# ---------------------------------------------------------------- coverage (30 days)

COVERAGE = (  # label, count, covered without a valid checksum
    ("Nome e cognome", 14862, 0),
    ("Email", 7315, 0),
    ("Altre categorie", 5402, 0),
    ("Telefono", 3904, 0),
    ("Partita IVA", 3210, 9),
    ("Indirizzo", 2118, 0),
    ("Codice fiscale", 1947, 23),
    ("IBAN", 842, 4),
)
COVERED_TOTAL = sum(count for _, count, _ in COVERAGE)
NOT_VALIDATED = sum(bad for _, _, bad in COVERAGE)
LEFT_IN_CLEAR = 0
STOPPED_OUTBOUND = 3
OCR_STOPPED = 2
OCR_ACCEPTED = 1
ORPHANS = 1
PARTS_MISSING = 0


# ---------------------------------------------------------------- agents, teams, presets

@dataclass(frozen=True)
class Agent:
    name: str
    team: str
    task: str
    preset: str
    trust_min: str
    tiers: str
    requests: int
    cost: Decimal
    budget: Decimal
    status: str


AGENTS = (
    Agent("Preventivi", "Commerciale", "Prepara i preventivi per i clienti", "bilanciato", "0,50", "Punta · Medio", 1482, D("318.40"), D("400.00"), "attivo"),
    Agent("Contratti", "Ufficio legale", "Analizza contratti e clausole", "bilanciato", "0,70", "Punta", 318, D("296.75"), D("350.00"), "attivo"),
    Agent("Posta clienti", "Assistenza", "Risponde alle email dei clienti", "bilanciato", "0,50", "Medio · Base", 2906, D("214.22"), D("300.00"), "attivo"),
    Agent("Analisi vendite", "Direzione", "Analisi mensile delle vendite da Excel", "bilanciato", "0,50", "Punta", 214, D("187.96"), D("250.00"), "attivo"),
    Agent("Fatture fornitori", "Amministrazione", "Estrae dati da fatture e scansioni", "conforme", "1,00", "Base · Medio", 1036, D("98.14"), D("150.00"), "attivo"),
    Agent("Traduzioni", "Export", "Traduce schede tecniche (EN, DE)", "risparmio-massimo", "0", "Medio", 258, D("75.36"), D("100.00"), "in pausa"),
)
AGENT_REQUESTS = sum(a.requests for a in AGENTS)
AGENT_COST = sum((a.cost for a in AGENTS), D(0))
BUDGET_TOTAL = sum((a.budget for a in AGENTS), D(0))

PRESETS = (  # contract 2.11: name, minimum trust, what it buys from
    ("risparmio-massimo", "0", "anche Surplus non trusted (allow_untrusted impostato dall'owner)"),
    ("bilanciato", "0,50", "Surplus trusted e OpenRouter · predefinito"),
    ("conforme", "DPA richiesta", "solo OpenRouter, zero data retention"),
    ("eu-only", "residenza UE", "solo OpenRouter UE · richiede piano Business"),
)


# ---------------------------------------------------------------- daily discounts (best trusted offer vs OpenRouter list)

@dataclass(frozen=True)
class ModelPrice:
    tier: str
    model: str
    list_in: Decimal  # USD per 1k tokens
    list_out: Decimal
    discount: int  # best trusted Surplus offer, percent below list
    sellers: int


MODELS = (
    ModelPrice("Punta", "claude-opus-5.5", D("0.004"), D("0.020"), 65, 99),
    ModelPrice("Punta", "gpt-6-astra", D("0.010"), D("0.050"), 60, 78),
    ModelPrice("Punta", "grok-4.7", D("0.002"), D("0.006"), 58, 53),
    ModelPrice("Medio", "claude-sonnet-5.5", D("0.002"), D("0.010"), 78, 77),
    ModelPrice("Medio", "gpt-5.5", D("0.005"), D("0.030"), 72, 75),
    ModelPrice("Medio", "deepseek-v4-pro", D("0.00132"), D("0.00396"), 52, 41),
    ModelPrice("Base", "gpt-5.4-mini", D("0.00075"), D("0.0045"), 47, 64),
    ModelPrice("Base", "deepseek-v4.1-flash", D("0.0003"), D("0.0012"), 71, 110),
    ModelPrice("Base", "gpt-oss-120b", D("0.00015"), D("0.0006"), 44, 1142),
)
MODEL_BY_ID = {m.model: m for m in MODELS}


def discounted(price: Decimal, discount: int) -> Decimal:
    return (price * (100 - discount) / 100).quantize(MICRO, rounding=ROUND_HALF_UP)


# ---------------------------------------------------------------- the opened request: case 4 of the contract

def cost(tokens_in: int, tokens_out: int, price_in: Decimal, price_out: Decimal) -> Decimal:
    raw = D(tokens_in) * price_in / 1000 + D(tokens_out) * price_out / 1000
    return raw.quantize(MICRO, rounding=ROUND_HALF_UP)


DETAIL_ID = "RQ-1104-0342"
DETAIL_AGENT = "Contratti"
DETAIL_TEAM = "Ufficio legale"
DETAIL_TIME = "10:31:07"
DETAIL_PRESET = "bilanciato · voto minimo 0,70"
DETAIL_ATTACHMENT = "Allegato 1 · PDF · 6 pagine"
DETAIL_PLACEHOLDERS = (  # placeholder, category, validated
    ("[FULLNAME_1]", "Nome e cognome", None),
    ("[FULLNAME_2]", "Nome e cognome", None),
    ("[CF_1]", "Codice fiscale", True),
    ("[PIVA_1]", "Partita IVA", True),
    ("[PIVA_2]", "Partita IVA", True),
    ("[IBAN_1]", "IBAN", True),
    ("[EMAIL_1]", "Email", None),
    ("[PHONE_1]", "Telefono", None),
    ("[STREET_1]", "Indirizzo", None),
)
EST_IN = 4235  # ceil(14.820 characters / 3,5)

# Part 2, Punta: the auction. (venue, seller, model, class, trust, discount or None for list, outcome, reason)
P2_OFFERS = (
    ("Surplus", "venice", "grok-4.7", "trusted", "0,85", 58, "vincitrice", "prezzo minimo"),
    ("Surplus", "openrouter", "grok-4.7", "trusted", "0,70", 52, "ammessa", ""),
    ("Surplus", "anthropic", "claude-opus-5.5", "trusted", "0,85", 65, "ammessa", ""),
    ("Surplus", "venice", "gpt-6-astra", "trusted", "0,85", 60, "ammessa", ""),
    ("Surplus", "a41c", "grok-4.7", "non trusted", "0,30", 75, "esclusa", "sotto il voto minimo"),
    ("Surplus", "bedrock", "claude-opus-5.5", "trusted", "0,70", 62, "esclusa", "uptime sotto soglia"),
    ("OpenRouter", "—", "grok-4.7", "riserva", "1,00", None, "riserva", "in catena"),
    ("Vercel AI Gateway", "—", "grok-4.7", "riferimento", "0,00", None, "non acquistabile", "solo prezzi"),
)
P2_OUT = 1200  # expected output tokens, Punta
P2_WINNER = MODEL_BY_ID["grok-4.7"]
P2_USAGE_IN, P2_USAGE_OUT = 4198, 1044
P2_PAID = cost(P2_USAGE_IN, P2_USAGE_OUT, discounted(P2_WINNER.list_in, 58), discounted(P2_WINNER.list_out, 58))
P2_LIST = cost(P2_USAGE_IN, P2_USAGE_OUT, P2_WINNER.list_in, P2_WINNER.list_out)
P2_BEST = P2_LIST  # one provider behind the model: best endpoint equals list
P2_CAP = cost(EST_IN, P2_OUT, P2_WINNER.list_in, P2_WINNER.list_out)

# Part 1, Medio: 503 on the only admissible Surplus offer, then the OpenRouter reserve.
P1_OUT = 600
P1_FIRST = MODEL_BY_ID["claude-sonnet-5.5"]
P1_RESERVE = MODEL_BY_ID["deepseek-v4-pro"]
P1_USAGE_IN, P1_USAGE_OUT = 4251, 571
P1_LIST = cost(P1_USAGE_IN, P1_USAGE_OUT, P1_RESERVE.list_in, P1_RESERVE.list_out)
P1_BEST_IN, P1_BEST_OUT = D("0.001155"), D("0.003465")  # cheapest OpenRouter endpoint of the model
P1_PAID = cost(P1_USAGE_IN, P1_USAGE_OUT, P1_BEST_IN, P1_BEST_OUT)  # provider.sort = price
P1_BEST = P1_PAID

DETAIL_PAID = P1_PAID + P2_PAID
DETAIL_LIST = P1_LIST + P2_LIST
DETAIL_BEST = P1_BEST + P2_BEST
DETAIL_SAVE_LIST = DETAIL_LIST - DETAIL_PAID
DETAIL_SAVE_BEST = DETAIL_BEST - DETAIL_PAID
P2_OFFER_COUNT = len(P2_OFFERS)
P1_ATTEMPTS = (
    ("1", "Surplus · bedrock · claude-sonnet-5.5", "503 no_healthy_sellers", "1,2 s"),
    ("2", "OpenRouter · deepseek-v4-pro (riserva)", "riuscito", "6,8 s"),
)
P2_ATTEMPTS = (("1", "Surplus · venice · grok-4.7", "riuscito", "9,4 s"),)


def p2_offer_cost(model: str, discount: int | None) -> Decimal:
    price = MODEL_BY_ID[model]
    if discount is None:
        return cost(EST_IN, P2_OUT, price.list_in, price.list_out)
    return cost(EST_IN, P2_OUT, discounted(price.list_in, discount), discounted(price.list_out, discount))


# ---------------------------------------------------------------- request list (today)

@dataclass(frozen=True)
class Row:
    rid: str
    time: str
    agent: str
    tiers: tuple[str, ...]
    venue: str
    paid: Decimal | None
    list_cost: Decimal | None
    outcome: str
    tone: str


ROWS = (
    Row("RQ-1104-0353", "10:41:58", "Analisi vendite", ("Punta", "Punta"), "in livello", None, None, "in volo", "info"),
    Row("RQ-1104-0352", "10:41:55", "Preventivi", ("Punta",), "in asta", None, None, "in volo", "info"),
    Row("RQ-1104-0351", "10:41:52", "Posta clienti", ("Base",), "Surplus · groq", None, None, "in volo", "info"),
    Row("RQ-1104-0350", "10:41:30", "Preventivi", ("Punta", "Medio"), "Surplus · OpenRouter", D("0.011870"), D("0.026440"), "consegnata con ripiego", "warning"),
    Row("RQ-1104-0349", "10:40:58", "Fatture fornitori", ("Base",), "—", None, None, "fermata: OCR sotto soglia", "warning"),
    Row("RQ-1104-0348", "10:39:12", "Traduzioni", ("Medio", "Medio", "Medio"), "Surplus · non trusted", D("0.004912"), D("0.014880"), "consegnata", "ok"),
    Row("RQ-1104-0347", "10:38:40", "Posta clienti", ("Base",), "Surplus · groq", D("0.000412"), D("0.000690"), "consegnata", "ok"),
    Row("RQ-1104-0346", "10:36:05", "Analisi vendite", ("Punta", "Punta"), "Surplus · venice", D("0.018240"), D("0.047310"), "consegnata", "ok"),
    Row("RQ-1104-0345", "10:35:47", "Preventivi", ("Punta",), "Surplus · bedrock", D("0.009870"), D("0.024610"), "consegnata", "ok"),
    Row("RQ-1104-0344", "10:34:10", "Posta clienti", ("Medio",), "OpenRouter", D("0.006120"), D("0.006120"), "ripiego su OpenRouter", "warning"),
    Row("RQ-1104-0343", "10:32:55", "Fatture fornitori", ("Base",), "OpenRouter · ZDR", D("0.000980"), D("0.001020"), "consegnata", "ok"),
    Row(DETAIL_ID, DETAIL_TIME, DETAIL_AGENT, ("Medio", "Punta"), "Surplus · OpenRouter", DETAIL_PAID, DETAIL_LIST, "consegnata con ripiego", "warning"),
    Row("RQ-1104-0341", "10:29:31", "Posta clienti", ("Base",), "Surplus · openai", D("0.000530"), D("0.000880"), "consegnata", "ok"),
    Row("RQ-1104-0340", "10:27:02", "Preventivi", ("Medio", "Base"), "Surplus · venice", D("0.004410"), D("0.011260"), "consegnata", "ok"),
    Row("RQ-1104-0339", "10:25:44", "Prova del preset", ("Medio",), "SIMULATO", D("0.002150"), D("0.004300"), "simulata, fuori dai totali", "neutral"),
    Row("RQ-1104-0338", "10:22:16", "Contratti", ("Punta",), "—", None, None, "fermata dalla verifica in uscita", "critical"),
)
ROW_BY_ID = {row.rid: row for row in ROWS}
STATIONS = ("Ingresso", "Privacy", "Divisione", "Livello", "Asta", "Acquisto", "Ripristino", "Consegna")
IN_FLIGHT_AT = {"RQ-1104-0353": 3, "RQ-1104-0352": 4, "RQ-1104-0351": 5}  # station index of each request in flight


# ---------------------------------------------------------------- alerts, recommendations, approvals, jobs

ALERTS = (  # tone, title, text
    ("warning", "Prova giornaliera scaduta", "2 venditori Surplus (groq, together) non sono verificati da 27 ore: voto 0,85 → 0,70."),
    ("warning", "OCR sotto soglia", f"{OCR_STOPPED} scansioni di Fatture fornitori fermate sotto 0,80; {OCR_ACCEPTED} accettata con avviso."),
    ("info", "Segnaposto orfano", f"{ORPHANS} in RQ-1103-1187: resta letterale nella risposta, nessun dato esce."),
    ("critical", "Verifica in uscita", f"{STOPPED_OUTBOUND} richieste fermate prima dell'invio: un valore coperto era ancora nel testo."),
)
ALERTS_SHORT = (  # the same four, one line each, for dense boards
    ("warning", "Prova giornaliera scaduta", "groq e together non verificati da 27 ore: voto 0,85 → 0,70."),
    ("warning", "OCR sotto soglia", f"{OCR_STOPPED} scansioni di Fatture fornitori fermate, {OCR_ACCEPTED} accettata con avviso."),
    ("info", "Segnaposto orfano", f"{ORPHANS} in RQ-1103-1187: resta letterale, nessun dato esce."),
    ("critical", "Verifica in uscita", f"{STOPPED_OUTBOUND} richieste fermate prima dell'invio: valore ritrovato nel testo."),
)
RECOMMENDATIONS = (  # title, text, effect
    ("Commerciale a voto minimo 0,85", "Solo venditori verificati dalla prova giornaliera.", "+6,10 $ su 30 giorni"),
    ("Livello Base sopra il miglior endpoint", "L'asta confronta col listino di default: il miglior endpoint OpenRouter costava 17,05 $ meno.", "Da segnalare al fornitore"),
    ("Ufficio legale su eu-only", "Solo OpenRouter UE, dati trattati in Europa.", "Piano Business, commissione 8%"),
)
COMMERCIALE_DELTA = D("6.10")
RECOMMENDATIONS_SHORT = (  # the same three, for dense boards
    ("Commerciale a voto minimo 0,85", "Solo venditori verificati dalla prova.", "+6,10 $ su 30 giorni."),
    ("Base sopra il miglior endpoint", "L'asta confronta col listino di default:", "−17,05 $ nel periodo."),
    ("Ufficio legale su eu-only", "Solo OpenRouter UE, dati in Europa.", "Piano Business, 8%."),
)

APPROVALS = (  # kind, title, context, agent, cost, ask
    ("Azione", "Invia il preventivo 2026/412 al cliente C-0187", "Totale del preventivo 18.400,00 €, 3 pagine. Costo del lavoro finora 0,41 $.", "Preventivi", "0,41 $", "Approva l'invio"),
    ("Budget", "Ufficio legale: budget da 350 $ a 450 $ su 30 giorni", "Usati 296,75 $ (84,8%). Il ritmo attuale arriva a 341 $.", "Contratti", "+100,00 $", "Approva il budget"),
    ("Fornitore", "Attivare OpenRouter UE per l'Ufficio legale", "Preset eu-only: solo endpoint in Europa. Richiede il piano Business, commissione 8% sugli acquisti di credito.", "Contratti", "piano Business", "Approva il fornitore"),
)

JOBS_RUNNING = (  # agent, title, progress, requests, cost
    ("Preventivi", "Preventivo 2026/413 per il cliente C-0211", "bozza 2 di 3", 6, "0,22 $"),
    ("Contratti", "Revisione del contratto di fornitura F-0042", "clausole 9 di 14", 11, "0,31 $"),
    ("Posta clienti", "Risposte alle email del 4 novembre", "38 di 52", 38, "0,18 $"),
    ("Analisi vendite", "Analisi delle vendite di ottobre", "foglio 3 di 4", 9, "0,47 $"),
    ("Fatture fornitori", "Registrazione di 12 fatture PDF", "7 di 12", 7, "0,02 $"),
)
JOBS_DONE_30D = 1418
JOBS_DONE = (  # recent completed jobs: title, agent, when, cost
    ("Preventivo 2026/409 per il cliente C-0154", "Preventivi", "3 nov, 16:20", "0,38 $"),
    ("Risposte alle email del 3 novembre (61)", "Posta clienti", "3 nov, 18:02", "0,29 $"),
    ("Registrazione di 9 fatture PDF", "Fatture fornitori", "3 nov, 17:15", "0,02 $"),
)
JOBS_HISTORY = (  # when, what, who, outcome
    ("3 nov, 16:20", "Preventivo 2026/409 inviato al cliente C-0154", "Marta Ferri", "approvato"),
    ("3 nov, 11:05", "Traduzioni in pausa: budget Export al 75%", "Marta Ferri", "approvato"),
    ("2 nov, 17:48", "Budget Export da 100 $ a 150 $", "Marta Ferri", "rifiutato"),
    ("2 nov, 09:12", "Preset conforme per Fatture fornitori", "Marta Ferri", "approvato"),
)


# ---------------------------------------------------------------- venues and trust (contract 2.11, 3.2)

@dataclass(frozen=True)
class VenueRow:
    name: str
    role: str
    trust: str
    identified: bool | None
    dpa: bool | None
    eu: bool | None
    verified: str
    continuity: str
    probe: str
    availability: str
    discount: str
    parts: str
    state: str


VENUE_TABLE = (
    VenueRow("Surplus · trusted", "acquisto", "0,85 · 0,70", True, False, False, "4 di 6", "uptime 60–92%", "4 superate · 2 scadute", "77 venditori sani", "fino a 78%", num(8567), "attiva"),
    VenueRow("Surplus · non trusted", "solo risparmio-massimo", "0,45 · 0,30", False, False, False, "3 di 12", "variabile", "1 fallita", "12 venditori", "fino a 78%", num(491), "attiva"),
    VenueRow("OpenRouter", "riserva e tetto", "1,00", True, True, False, "sì", "riserva garantita", "superata", "sempre", "listino", num(812), "attiva"),
    VenueRow("OpenRouter UE", "eu-only", "1,00", True, True, True, "—", "—", "non provata", "69 modelli", "listino", "0", "piano Business"),
)
REFERENCE_VENUES = ("Vercel AI Gateway", "DeepInfra", "NanoGPT", "HF router", "The Grid", "Orbio")
PROBE_SUMMARY = "Prova giornaliera 04/11 06:10 · 21 superate · 1 fallita · 2 scadute"

TEAM_PRESETS = tuple((a.team, a.preset, a.trust_min, a.name) for a in AGENTS)


# ---------------------------------------------------------------- consistency

def consistency_errors() -> list[str]:
    errors: list[str] = []

    def expect(name: str, got: object, want: object) -> None:
        if got != want:
            errors.append(f"{name}: {got} != {want}")

    expect("parts by tier", PARTS, 9870)
    expect("list total", LIST_TOTAL, D("2384.50"))
    expect("best total", BEST_TOTAL, D("2298.02"))
    expect("paid total", PAID_TOTAL, D("1190.83"))
    expect("savings vs list", SAVE_LIST, D("1193.67"))
    expect("savings vs best", SAVE_BEST, D("1107.19"))
    expect("tier savings vs list", sum((t.save_list for t in TIERS), D(0)), SAVE_LIST)
    expect("tier savings vs best", sum((t.save_best for t in TIERS), D(0)), SAVE_BEST)
    expect("base savings vs best", TIER_BY_KEY["base"].save_best, D("-17.05"))
    expect("venue parts", sum(v.parts for v in VENUES_USED), PARTS)
    expect("venue list", sum((v.list_cost for v in VENUES_USED), D(0)), LIST_TOTAL)
    expect("venue paid", sum((v.paid for v in VENUES_USED), D(0)), PAID_TOTAL)
    expect("trusted sellers", sum(count for _, count, _, _ in SELLERS), VENUES_USED[0].parts)
    expect("openrouter parts", FALLBACK_TOTAL + OPENROUTER_BY_PRESET, VENUES_USED[2].parts)
    expect("agent requests", AGENT_REQUESTS, REQUESTS)
    expect("agent cost", AGENT_COST, PAID_TOTAL)
    expect("covered total", COVERED_TOTAL, 39600)
    expect("not validated", NOT_VALIDATED, 36)
    expect("venue shares", [share(v.parts, PARTS) for v in VENUES_USED], ["86,8%", "5,0%", "8,2%"])
    expect("tier shares", [share(t.parts, PARTS, 0) for t in TIERS], ["20%", "45%", "35%"])
    expect("detail placeholders", len(DETAIL_PLACEHOLDERS), 9)
    for discount in [m.discount for m in MODELS]:
        if not 40 <= discount <= 78:
            errors.append(f"discount out of range: {discount}")
    if not P2_PAID <= P2_CAP:
        errors.append("part 2 over the cap")
    for row in ROWS:
        if row.paid is not None and row.list_cost is not None and row.paid > row.list_cost:
            errors.append(f"{row.rid} paid over list")
    winner = min((o for o in P2_OFFERS if o[6] in ("vincitrice", "ammessa")), key=lambda o: p2_offer_cost(o[2], o[5]))
    expect("auction winner", winner[6], "vincitrice")
    if p2_offer_cost("grok-4.7", 58) >= p2_offer_cost("grok-4.7", None):
        errors.append("winner not under the cap")
    if DETAIL_PAID > REQUEST_LIMIT:
        errors.append("detail over the request limit")
    if TODAY_PAID > PAID_TOTAL or TODAY_REQUESTS > REQUESTS:
        errors.append("today exceeds the period")
    expect("in flight", sum(1 for row in ROWS if row.outcome == "in volo"), IN_FLIGHT)
    expect("in flight stations", sorted(IN_FLIGHT_AT), sorted(row.rid for row in ROWS if row.outcome == "in volo"))
    expect("detail is the 12th row", ROWS[11].rid, DETAIL_ID)
    return errors


if __name__ == "__main__":
    problems = consistency_errors()
    print("ok" if not problems else "\n".join(problems))
    print("save list", usd(SAVE_LIST), pct(SAVE_LIST, LIST_TOTAL), "save best", usd(SAVE_BEST), pct(SAVE_BEST, BEST_TOTAL))
    print("detail paid", usd(DETAIL_PAID, 6), "list", usd(DETAIL_LIST, 6), "best", usd(DETAIL_BEST, 6))
    print("save", usd(DETAIL_SAVE_LIST, 6), pct(DETAIL_SAVE_LIST, DETAIL_LIST), usd(DETAIL_SAVE_BEST, 6), pct(DETAIL_SAVE_BEST, DETAIL_BEST))
    print("p1", P1_PAID, P1_LIST, "p2", P2_PAID, P2_LIST, "cap", P2_CAP)
    for offer in P2_OFFERS:
        print(offer[0], offer[1], offer[2], offer[6], p2_offer_cost(offer[2], offer[5]))
