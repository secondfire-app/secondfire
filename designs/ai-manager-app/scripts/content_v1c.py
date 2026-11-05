#!/usr/bin/env python3
"""Content of V1C, V1 redone in the frame of the Claude desktop app, on top of the shared facts of app_data.

Only what the Claude frame needs beyond app_data: the sidebar lists, the home suggestions, the chat with the
reminder agent and the memory row that is private. Same company, people, codes and engine numbers as before.
"""
from __future__ import annotations

import re
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import app_data as ad
import fixtures as fx

GREETING = "Buongiorno, Marta"
NAV_TOP = ("Nuova chat", "Cerca")
NAV_PAGES = ("Agenti", "Cervello aziendale", "Pianificate", "Approvazioni", "Impostazioni")
# What waits for a human today: the second reminder to C-0187, the December holiday plan, the proposed agent Contenuti.
APPROVALS = ("Secondo sollecito a C-0187", "Piano ferie di dicembre", "Nuovo agente Contenuti")

PINNED = tuple(area.name for area in ad.AREAS)
OPEN_AREA = "Legale"
OPEN_AREA_ITEMS: Tuple[Tuple[str, str, str], ...] = (  # kind (agente | condivisa | privata), title, detail
    ("agente", "Solleciti di pagamento", ""),
    ("agente", "Contratti", ""),
    ("condivisa", "Solleciti di novembre", "Solleciti"),
    ("privata", "Revisione contratto C-0211", "Contratti"),
)
RECENTS: Tuple[Tuple[str, str, bool], ...] = (  # title, agent or area, private
    ("Incassi in ritardo", "AI manager", False),
    ("Preventivo stampi C-0211 per il cliente nuovo", "Preventivi", False),
    ("Ferie di dicembre e ponte dell'Immacolata", "Ferie e permessi", True),
    ("Confronto fornitori acciaio F-0042", "Fornitori", False),
)
ONLINE = tuple(u.initials for u in ad.USERS if u.online and u is not ad.ME)

COMPOSER = "Scrivi all'AI manager…"
PRIVACY_LINE = "Nessun dato personale esce in chiaro: pseudonimizzazione attiva."
SELECTORS = ("AI manager", "Preset: bilanciato", "Condivisa con l'azienda")
CHIPS = PINNED
OPEN_CHIP = "Amministrazione"
CHIP_NOTE = "agenti Fatture e Scadenze · leggono Scadenzario e Fatture 2026, aggiornati alle 08:00"
SUGGESTIONS = (
    "Quali incassi sono in ritardo questo mese?",
    "Cosa scade questa settimana, tra incassi e pagamenti?",
    "Prepara i solleciti per le fatture scadute da oltre 10 giorni",
)

# ------------------------------------------------------------------ 02: the reminder chat with the Legale agent

CHAT_TITLE = "Solleciti di novembre"
PARTICIPANTS = ("MF", "DG", "LB")
AGENT = "Solleciti di pagamento"
ASK = ad.REMINDER_ASK
INTRO = "Ho preparato il secondo sollecito per C-0187: lo trovi nel pannello. Ho usato:"
INTRO_BOLD = "secondo sollecito"
BULLETS: Tuple[Tuple[Optional[str], str], ...] = (  # inline code, text
    ("2026/0418", "12.480,00 €, scaduta il 3 ottobre"),
    (None, "il primo sollecito via PEC del 15 ottobre, senza risposta"),
    (None, "la regola dei solleciti del Legale: il secondo a 30 giorni"),
)
LINK = "regola dei solleciti"
CLOSE = "Gli invii esterni del Legale li approva un responsabile: tu come amministratrice, oppure Davide Greco."
SOURCES = ("Scadenzario · Amministrazione", "Regola dei solleciti · Legale")
SIGNATURE = ad.REMINDER_SIGNATURE
COLLEAGUE = ("DG", "Davide Greco", "Legale", "10:41",
             "Ho aggiunto il richiamo all'articolo «Pagamenti» del contratto. Per me va bene: approva pure tu.")
CHAT_SELECTORS = ("Solleciti di pagamento", "Bilanciato", "Condivisa")
CHAT_COMPOSER = "Scrivi a Solleciti di pagamento…"
ARTIFACT_TITLE = "Bozza · secondo sollecito"
ARTIFACT_KIND = "Documento · versione 2"
ARTIFACT_CARD = ("Bozza · secondo sollecito", "Documento · apri nel pannello")
ARTIFACT_STATUS = "Davide Greco ha dato l'ok alle 10:41 · parte via PEC quando approvi"
ARTIFACT_FOOT = "via PEC a C-0187 · registro del Legale"

# ------------------------------------------------------------------ 03 and 04

AGENT_STATES = {"attivo": "Attivo", "in addestramento": "In addestramento", "proposto": "Proposto"}
PROPOSER = "Giorgio Sala"


def agent_usage(agent: ad.Agent) -> str:
    if agent.status == "attivo":
        return f"{agent.month} richieste a novembre"
    if agent.status == "in addestramento":
        return f"in prova con {ad.USER_BY_INITIALS[agent.users[0]].name}"
    return f"proposto da {PROPOSER} · da approvare"


MEMORY: Tuple[Tuple[str, str, str, bool], ...] = (  # fact, origin, scope, private
    (ad.MEMORY[0][0], f"{ad.MEMORY[0][1]} · {ad.MEMORY[0][2]}", ad.MEMORY[0][3], False),
    (ad.MEMORY[1][0], f"{ad.MEMORY[1][1]} · {ad.MEMORY[1][2]}", ad.MEMORY[1][3], False),
    (ad.MEMORY[2][0], f"{ad.MEMORY[2][1]} · {ad.MEMORY[2][2]}", ad.MEMORY[2][3], False),
    (ad.MEMORY[4][0], f"{ad.MEMORY[4][1]} · {ad.MEMORY[4][2]}", ad.MEMORY[4][3], False),
    ("Riepiloghi in tabella, importi in euro con IVA", "Preferenza personale · Marta Ferri", "solo tu", True),
)
SOURCES_ROWS = tuple((name, f"{kind} · {count} · {scope}") for name, kind, count, _sync, scope in ad.DOCUMENTS)
# Votes and preset read from the engine's own config/trust.yml (score, and verified_score once the model is verified).
TRUST_FILE = Path(__file__).resolve().parents[3] / "config" / "trust.yml"


def trust_config() -> Tuple[Dict[str, Tuple[str, Optional[str]]], str, str]:
    text = TRUST_FILE.read_text()
    venues = {name: (score, verified) for name, score, verified in
              re.findall(r"^  ([a-z/-]+):\n    score: '([0-9.]+)'(?:\n    verified_score: '([0-9.]+)')?", text, re.M)}
    preset = re.search(r"^default_preset: (\S+)", text, re.M).group(1)
    minimum = re.search(rf"^  {re.escape(preset)}:\n    trust_min: '([0-9.]+)'", text, re.M).group(1)
    return venues, preset, minimum


def comma(value: str) -> str:
    return value.replace(".", ",")


_VENUES, PRESET, PRESET_MIN = trust_config()
VENUES = (
    ("Surplus · trusted", f"voto {comma(_VENUES['surplus/trusted'][0])} · {comma(_VENUES['surplus/trusted'][1])} se verificato"),
    ("Surplus · non trusted", f"voto {comma(_VENUES['surplus/untrusted'][0])} · {comma(_VENUES['surplus/untrusted'][1])} se verificato"),
    ("OpenRouter", f"voto {comma(_VENUES['openrouter'][0])}"),
    ("OpenRouter UE", "non attivo · piano Business"),
)
PRESET_NOTE = f"Preset {PRESET}: soglia {comma(PRESET_MIN)}, nessuna offerta non trusted; le ammette solo «risparmio-massimo»."
ALLOWS_UNTRUSTED = re.compile(r"^  risparmio-massimo:\n    trust_min: '0\.00'\n    required_criteria: \[\]\n    requires_account_allow_untrusted: true", re.M)


def consistency_errors() -> List[str]:
    errors = ad.consistency_errors()
    if len(APPROVALS) != 3:
        errors.append("approvals")
    if INTRO_BOLD not in INTRO or LINK not in BULLETS[2][1]:
        errors.append("styled ranges")
    if ad.AGENT_BY_NAME[AGENT].area != OPEN_AREA:
        errors.append("agent area")
    if sum(1 for *_x, private in MEMORY if private) != 1:
        errors.append("private memory")
    if SELECTORS[1] != f"Preset: {PRESET}":
        errors.append("preset selector differs from config/trust.yml")
    untrusted = _VENUES["surplus/untrusted"]
    if not all(float(v) < float(PRESET_MIN) for v in untrusted if v):
        errors.append("untrusted venue not excluded by the default preset")
    if not ALLOWS_UNTRUSTED.search(TRUST_FILE.read_text()):
        errors.append("risparmio-massimo no longer the preset that admits untrusted offers")
    return errors


if __name__ == "__main__":
    print(consistency_errors() or "ok", ONLINE, len(SOURCES_ROWS), VENUES)
