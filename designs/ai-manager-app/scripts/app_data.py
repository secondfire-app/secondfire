#!/usr/bin/env python3
"""Synthetic content of the agentic app, shared by V1, V2 and V3.

Fictitious people with roles, clients and suppliers only as codes, business amounts in euro, engine costs in
dollars as in the engine contract. The engine numbers of the Privacy e costi panel come from fixtures.py, already
checked. Legal references are demonstrative examples only: no interest rate or amount is computed anywhere.
"""
from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import List, Tuple

import fixtures as fx

D = Decimal
COMPANY = fx.COMPANY
WORDMARK = fx.WORDMARK
TODAY = "mercoledì 4 novembre"  # 4 November 2026 is a Wednesday; the archived V1-01 and V1-05 PNG still say «martedì»
NOW = "10:42"


@dataclass(frozen=True)
class User:
    name: str
    initials: str
    role: str
    area: str
    permission: str
    online: bool


USERS = (
    User("Marta Ferri", "MF", "Responsabile operativa", "Direzione", "Amministratrice", True),
    User("Davide Greco", "DG", "Ufficio legale", "Legale", "Responsabile d'area", True),
    User("Luca Benedetti", "LB", "Contabilità", "Amministrazione", "Collaboratore", True),
    User("Sara Colombo", "SC", "Commerciale", "Vendite", "Responsabile d'area", False),
    User("Paolo Rinaldi", "PR", "Buyer", "Acquisti", "Collaboratore", True),
    User("Elena Martini", "EM", "Personale", "Risorse umane", "Responsabile d'area", False),
    User("Giorgio Sala", "GS", "Comunicazione", "Marketing", "Collaboratore", False),
)
ME = USERS[0]
USER_BY_INITIALS = {u.initials: u for u in USERS}


@dataclass(frozen=True)
class Agent:
    name: str
    area: str
    status: str  # attivo | in addestramento | proposto
    does: str
    data: Tuple[str, ...]
    users: Tuple[str, ...]  # initials
    month: int  # requests this month


@dataclass(frozen=True)
class Area:
    name: str
    code: str
    agents: Tuple[Agent, ...]


AREAS = (
    Area("Legale", "LE", (
        Agent("Solleciti di pagamento", "Legale", "attivo", "Prepara solleciti scalati per le fatture scadute", ("Scadenzario", "Fatture 2026", "Contratti clienti", "PEC in uscita"), ("DG", "LB", "MF"), 46),
        Agent("Contratti", "Legale", "attivo", "Rivede contratti di fornitura e clausole", ("Contratti clienti", "Contratti fornitori", "Condizioni generali"), ("DG", "MF"), 31),
    )),
    Area("Amministrazione", "AM", (
        Agent("Fatture", "Amministrazione", "attivo", "Registra fatture attive e passive", ("Fatture 2026", "Gestionale"), ("LB", "MF"), 212),
        Agent("Scadenze", "Amministrazione", "attivo", "Tiene lo scadenzario di incassi e pagamenti", ("Scadenzario", "Fatture 2026"), ("LB", "MF", "DG"), 88),
    )),
    Area("Vendite", "VE", (
        Agent("Preventivi", "Vendite", "attivo", "Prepara preventivi dai listini 2026", ("Listino 2026", "Clienti", "Condizioni generali"), ("SC", "MF"), 64),
        Agent("Offerte", "Vendite", "in addestramento", "Offerte per gare e clienti nuovi", ("Listino 2026", "Offerte 2025"), ("SC",), 0),
    )),
    Area("Acquisti", "AC", (
        Agent("Ordini", "Acquisti", "attivo", "Emette e segue gli ordini ai fornitori", ("Ordini", "Fornitori"), ("PR",), 57),
        Agent("Fornitori", "Acquisti", "attivo", "Confronta fornitori e condizioni", ("Fornitori", "Listini fornitori"), ("PR", "MF"), 19),
    )),
    Area("Risorse umane", "RU", (
        Agent("Contratti di lavoro", "Risorse umane", "in addestramento", "Bozze di contratti e lettere al personale", ("Modelli HR", "CCNL metalmeccanico"), ("EM",), 0),
        Agent("Ferie e permessi", "Risorse umane", "attivo", "Piani ferie e richieste di permesso", ("Calendario ferie", "Regolamento interno"), ("EM", "MF"), 23),
    )),
    Area("Marketing", "MK", (
        Agent("Email", "Marketing", "attivo", "Campagne e newsletter ai clienti", ("Clienti", "Listino 2026"), ("GS",), 12),
        Agent("Contenuti", "Marketing", "proposto", "Testi per il sito e le schede prodotto", ("Schede prodotto", "Manuale di stile"), (), 0),
    )),
)
AGENTS = tuple(agent for area in AREAS for agent in area.agents)
AGENT_BY_NAME = {a.name: a for a in AGENTS}
AREA_BY_NAME = {a.name: a for a in AREAS}
COUNTS = {s: sum(1 for a in AGENTS if a.status == s) for s in ("attivo", "in addestramento", "proposto")}

CONVERSATIONS = (  # title, agent or None, shared with, when, private
    ("Solleciti di novembre", "Solleciti di pagamento", "Legale, Amministrazione", "oggi", False),
    ("Incassi in ritardo", None, "tutta l'azienda", "oggi", False),
    ("Preventivo stampi C-0211", "Preventivi", "Vendite", "ieri", False),
    ("Ferie di dicembre", "Ferie e permessi", "", "ieri", True),
    ("Confronto fornitori F-0042", "Fornitori", "Acquisti", "2 nov", False),
    ("Bozza newsletter", "Email", "", "1 nov", True),
)

# ------------------------------------------------------------------ 01: the ongoing conversation with the AI manager

LATE = (  # invoice, client, amount, days late, reminders sent
    ("2026/0418", "C-0187", D("12480.00"), 32, 1),
    ("2026/0402", "C-0203", D("7150.00"), 11, 0),
    ("2026/0397", "C-0154", D("3920.00"), 18, 1),
    ("2026/0410", "C-0119", D("1860.00"), 6, 0),
)
LATE_TOTAL = sum((amount for _, _, amount, _, _ in LATE), D(0))
HOME_QUESTION = "Quali incassi sono in ritardo questo mese?"
HOME_SIGNATURE = "6 dati coperti · Surplus · 0,003 $ · sotto il tetto"
HOME_SOURCES = ("Scadenzario · Amministrazione · aggiornato oggi alle 08:00", "Regola dei solleciti · Legale")
SUGGESTIONS = ("Cosa scade questa settimana?", "Riassumi i solleciti aperti", "Prepara il preventivo per C-0211")

# ------------------------------------------------------------------ 02: the payment reminder

REMINDER_ASK = "Sollecita la fattura 2026/0418 del cliente C-0187: è scaduta da 32 giorni."
INVOICE = {"number": "2026/0418", "client": "C-0187", "amount": D("12480.00"), "date": "4 agosto 2026", "due": "3 ottobre 2026",
           "terms": "60 giorni data fattura", "first": "15 ottobre", "late": 32}
REMINDER_USED = (
    ("Fattura 2026/0418", "Fatture 2026 · Amministrazione"),
    ("Termini: 60 giorni data fattura", "Contratto cliente C-0187 · Legale"),
    ("Primo sollecito del 15 ottobre, nessuna risposta", "PEC in uscita · Legale"),
    ("Regola: secondo sollecito a 30 giorni, poi diffida", "Memoria aziendale · Legale"),
)
REMINDER_SUBJECT = "Secondo sollecito di pagamento · fattura n. 2026/0418 del 4 agosto 2026"
REMINDER_BODY = (
    "Spett.le cliente C-0187,",
    "dalle nostre verifiche la fattura n. 2026/0418 del 4 agosto 2026, di 12.480,00 € IVA inclusa, con scadenza 3 ottobre 2026 secondo l'articolo «Pagamenti» del contratto, risulta ancora da saldare, nonostante il sollecito del 15 ottobre.",
    "Vi chiediamo di provvedere al pagamento entro 10 giorni dal ricevimento della presente, sul conto indicato in fattura. Se il pagamento è già stato disposto, vi preghiamo di inviarci la contabile e di considerare superata questa comunicazione.",
    "Restiamo a disposizione per ogni chiarimento.",
    "Cordiali saluti",
    "Ufficio amministrazione · Valmora Componenti S.r.l.",
)
REMINDER_NOTE = "Interessi di mora (D.Lgs. 231/2002): non inclusi. Esempio: decide il Legale se aggiungerli."
REMINDER_SIGNATURE = "5 dati coperti · Surplus · 0,004 $ · sotto il tetto"
REMINDER_APPROVER = "Davide Greco"

# ------------------------------------------------------------------ 03 and 04: team, brain, people

MEMORY = (  # fact, source, who, scope
    ("Termini di pagamento standard: 60 giorni data fattura", "Condizioni generali di vendita 2026", "Luca Benedetti", "tutta l'azienda"),
    ("Solleciti: primo a 10 giorni dalla scadenza, secondo a 30, poi diffida", "Regola dell'area Legale", "Davide Greco", "Legale, Amministrazione"),
    ("Tono verso i clienti: formale, con il «Voi»", "Manuale di stile", "Giorgio Sala", "tutta l'azienda"),
    ("Listino 2026 in vigore dal 1° gennaio", "Listino 2026", "Sara Colombo", "Vendite"),
    ("Chiusura aziendale dal 21 dicembre al 6 gennaio", "Calendario ferie", "Elena Martini", "tutta l'azienda"),
)
DOCUMENTS = (  # name, kind, count, sync, scope
    ("Scadenzario", "gestionale", "1 tabella", "oggi 08:00", "Amministrazione, Legale"),
    ("Fatture 2026", "PDF", "1.284 documenti", "oggi 08:00", "Amministrazione, Legale"),
    ("Contratti clienti", "PDF e Word", "212 documenti", "ieri 18:30", "Legale, Vendite"),
    ("Listino 2026", "Excel", "1 foglio", "1 nov", "Vendite"),
    ("Condizioni generali di vendita 2026", "PDF", "1 documento", "2 gen", "tutta l'azienda"),
    ("PEC in uscita", "posta", "sola lettura", "oggi 10:30", "Legale"),
)
SHARING = (("Conversazioni condivise", "42"), ("Conversazioni private", "18"), ("Ricordi nella memoria", "126"), ("Fonti collegate", "6"))
ROLES = (("Amministratrice", "gestisce persone, agenti, fonti e budget"), ("Responsabile d'area", "approva gli invii esterni e gli agenti della sua area"),
         ("Collaboratore", "usa gli agenti della sua area e la memoria condivisa"))

PRIVACY_EXAMPLE = "Sollecito a [ORG_1], alla cortese attenzione di [FULLNAME_1], PEC [EMAIL_1], codice fiscale [CF_1]."

TEAM_ROOM = (  # agent, doing, for whom, state
    ("Solleciti di pagamento", "prepara 2 solleciti di novembre", "Luca Benedetti", "al lavoro"),
    ("Preventivi", "preventivo stampi per C-0211", "Sara Colombo", "al lavoro"),
    ("Fornitori", "confronto acciaio per F-0042", "Paolo Rinaldi", "riportato"),
    ("Ferie e permessi", "piano ferie di dicembre", "Elena Martini", "in attesa di approvazione"),
    ("Scadenze", "scadenzario di novembre", "Marta Ferri", "riportato"),
)


def consistency_errors() -> List[str]:
    errors = fx.consistency_errors()
    if LATE_TOTAL != D("25410.00"):
        errors.append(f"late total {LATE_TOTAL}")
    if COUNTS != {"attivo": 9, "in addestramento": 2, "proposto": 1}:
        errors.append(f"agent counts {COUNTS}")
    if INVOICE["amount"] != LATE[0][2] or INVOICE["late"] != LATE[0][3]:
        errors.append("invoice and late list disagree")
    for agent in AGENTS:
        for initials in agent.users:
            if initials not in USER_BY_INITIALS:
                errors.append(f"unknown user {initials}")
    return errors


if __name__ == "__main__":
    print(consistency_errors() or "ok", fx.usd(fx.PAID_TOTAL), fx.dec(LATE_TOTAL), COUNTS)
