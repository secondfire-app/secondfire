#!/usr/bin/env python3
"""Direction B «Manager conversazionale»: B02 Richieste, B03 Fornitori e fiducia, B04 Agenti e approvazioni."""
from __future__ import annotations

from decimal import Decimal
from typing import Optional, Sequence, Tuple

import fixtures as fx
from kit import Canvas, find
from parts_b import ai_message, board, board_pane, button, caption_text, card, composer, conversation_pane, tag, user_message

D = Decimal
TONE = {"ok": "Ok", "warning": "Attenzione", "critical": "Critico", "info": "Info", "neutral": "Neutro"}


def filter_bar(c: Canvas, pane: int, items: Sequence[Tuple[str, str]], action: Optional[str] = None) -> int:
    row = c.row(pane, "Filtri", gap=8)
    for label, value in items:
        pick = c.row(row, f"Filtro {label}", gap=6, h=30, sv="fixed", sh="hug", pad=[0, 10, 0, 12], radius=15, stroke="bordo-forte", fill="carta")
        c.text(pick, "Voce", f"{label}:", size=12, lh=16, color="testo-3")
        c.text(pick, "Valore", value, size=12, lh=16, style="SemiBold")
        c.icon(pick, "chevron-down", "testo-3", size=12)
    c.spacer(row)
    if action:
        button(c, row, action, "Contorno")
    return row


def mono(c: Canvas, parent: int, name: str, text: str, *, color: str = "testo", size: float = 12, w: Optional[float] = None, strong: bool = False) -> int:
    return c.text(parent, name, text, size=size, lh=16, color=color, tnum=True, w=w, style="SemiBold" if strong else None)


# ------------------------------------------------------------------ B02 Richieste

def b02_conversation(c: Canvas, frame: int) -> None:
    pane, thread = conversation_pane(c, frame)
    user_message(c, thread, "Fammi vedere la richiesta del legale di stamattina con il ripiego.")
    ai_message(c, thread, fx.NOW_CLOCK, [
        f"È la {{{fx.DETAIL_ID}|1}} delle 10:31: un PDF di 6 pagine e due domande, divise in una parte Medio e una Punta. "
        f"La Punta ha vinto l'asta su Surplus con grok-4.7 a {{{fx.usd(fx.P2_PAID, 6)}|1}}; la Medio ha avuto un 503 ed è passata alla riserva OpenRouter. "
        f"In tutto {{{fx.usd(fx.DETAIL_PAID, 6)}|1}} contro {{{fx.usd(fx.DETAIL_LIST, 6)}|1}} di listino.",
    ], sources=(("1", f"Registro: 1 riga richiesta e 2 righe parte di {fx.DETAIL_ID}"),), name="Risposta richiesta")
    ai_message(c, thread, fx.NOW_CLOCK, [
        "I dati coperti sono {9|2}, in sei categorie. Nel registro non c'è nessun valore: solo segnaposto e conteggi, e il nome del file non compare.",
    ], actions=(("Esporta per il DPO", "Contorno"), ("Apri il lavoro", "Fantasma")), sources=(("2", "Copertura della richiesta, conteggi per categoria"),), name="Copertura")
    user_message(c, thread, "Quante richieste di oggi sono passate alla riserva?")
    ai_message(c, thread, fx.NOW_CLOCK, [
        "Oggi {3|3} su {184|3}: RQ-1104-0350, RQ-1104-0344 e questa. Tutte sotto il tetto.",
    ], sources=(("3", "Registro di oggi, righe parte con ripiego"),), name="Ripieghi")
    composer(c, pane, ("Solo ripieghi", "Filtra per Punta", "Richieste fermate"))


def request_list(c: Canvas, row: int) -> None:
    box = card(c, row, "Richieste di oggi", "Richieste di oggi", "3", w=300, link="Tutte", gap=2)
    for item in fx.ROWS[3:12]:
        selected = item.rid == fx.DETAIL_ID
        line = c.col(box, f"Richiesta {item.rid}", gap=2, pad=[7, 10, 7, 10], radius=8, fill="petrolio-tenue" if selected else None, stroke="petrolio" if selected else None)
        head = c.row(line, "Testa", gap=8)
        c.text(head, "ID", item.rid, size=12, lh=16, style="SemiBold", tnum=True)
        c.spacer(head)
        short = {"consegnata con ripiego": "ripiego", "fermata: OCR sotto soglia": "fermata", "ripiego su OpenRouter": "ripiego"}.get(item.outcome, item.outcome)
        tag(c, head, TONE[item.tone], short)
        sub = c.row(line, "Sotto", gap=6)
        c.text(sub, "Agente", f"{item.agent} · {item.time}", size=11.5, lh=15, color="testo-2", tnum=True)
        c.spacer(sub)
        c.text(sub, "Livelli", " · ".join(item.tiers), size=11, lh=15, color="testo-3")


def step(c: Canvas, parent: int, number: str, title: str, summary: str, *, color: str = "petrolio", last: bool = False) -> int:
    row = c.row(parent, f"Tappa {title}", gap=10, cross="min")
    rail = c.col(row, "Binario", gap=0, sh="fixed", w=22)
    disc = c.frame(rail, "Disco", w=22, h=22, sh="fixed", sv="fixed", radius=11, fill=color, layout="h", main="center")
    c.text(disc, "Numero", number, size=10.5, lh=12, style="SemiBold", color="petrolio-testo")
    body = c.col(row, "Corpo", gap=2)
    head = c.row(body, "Testa", gap=8)
    c.text(head, "Titolo", title, size=13, lh=18, style="SemiBold")
    c.text(head, "Sintesi", summary, size=12, lh=18, color="testo-2")
    return body


def journey_card(c: Canvas, row: int) -> None:
    box = card(c, row, "Viaggio", f"Il viaggio di {fx.DETAIL_ID}", "1", gap=10)
    c.text(box, "Contesto", f"{fx.DETAIL_AGENT} · {fx.DETAIL_TEAM} · 10:31:07 · preset {fx.DETAIL_PRESET} · {fx.DETAIL_ATTACHMENT}", size=12, lh=17, color="testo-2", fill_width=True)
    covered = step(c, box, "1", "Pseudonimizzazione", "9 dati coperti, verifica in uscita superata")
    chips = c.frame(covered, "Segnaposto", layout="h", wrap=True, gap=5, crossGap=5, sh="fill", sv="hug")
    for placeholder, _category, valid in fx.DETAIL_PLACEHOLDERS:
        chip = c.row(chips, f"Segnaposto {placeholder}", gap=3, sh="hug", h=22, sv="fixed", pad=[0, 7, 0, 7], radius=6, fill="carta-3")
        c.text(chip, "Codice", placeholder, size=11, lh=14, tnum=True)
        if valid:
            c.icon(chip, "check", "ok", size=11, weight=1.8)
    split = step(c, box, "2", "Divisione e livello", "2 parti in parallelo sullo stesso allegato")
    parts = c.row(split, "Parti", gap=8)
    for tier, text in (("Medio", "Parte 1 · traduzione"), ("Punta", "Parte 2 · rischi di recesso")):
        item = c.row(parts, f"Parte {tier}", gap=6, sh="hug")
        c.instance("Livello", item, name="Livello", props={"Livello": tier})
        c.text(item, "Testo", text, size=12, lh=16, color="testo-2")
    auction = step(c, box, "3", "Asta della parte Punta", f"{fx.P2_OFFER_COUNT} offerte viste, tetto rispettato")
    table = c.col(auction, "Offerte", gap=0, radius=8, stroke="bordo", fill="carta-2", pad=[4, 10, 4, 10])
    short = {"sotto il voto minimo": "voto basso", "uptime sotto soglia": "uptime basso", "in catena": "in catena", "prezzo minimo": ""}
    for venue, seller, model, klass, trust, discount, outcome, reason in fx.P2_OFFERS[:3] + fx.P2_OFFERS[4:7]:
        line = c.row(table, f"Offerta {seller} {model}", gap=8, h=24, sv="fixed")
        who = venue if seller == "—" else f"{venue} · {seller}"
        winner = outcome == "vincitrice"
        dim = outcome == "esclusa"
        c.text(line, "Sede", who, size=12, lh=16, w=128, style="SemiBold" if winner else None, color="testo-3" if dim else "testo")
        c.text(line, "Modello", model, size=12, lh=16, w=104, color="testo-3" if dim else "testo-2")
        mono(c, line, "Costo", fx.dec(fx.p2_offer_cost(model, discount), 6), w=66, color="testo-3" if dim else "testo")
        c.spacer(line)
        ink = {"vincitrice": "petrolio", "ammessa": "testo-2", "esclusa": "critico", "riserva": "testo-2"}[outcome]
        label = outcome if not short.get(reason) else f"{outcome}: {short[reason]}"
        c.text(line, "Esito", label, size=11.5, lh=16, color=ink, style="SemiBold" if winner else None)
    cap = c.row(auction, "Tetto", gap=8)
    c.text(cap, "Testo", f"Tetto: listino OpenRouter di grok-4.7, {fx.dec(fx.P2_CAP, 6)} $ stimati", size=11.5, lh=16, color="testo-3")
    buy = step(c, box, "4", "Acquisto", "una parte su Surplus, una sulla riserva", color="attenzione-segno")
    for text in (f"Punta: Surplus · venice · grok-4.7, riuscito in 9,4 s, {fx.usd(fx.P2_PAID, 6)}",
                 f"Medio: 503 no_healthy_sellers su Surplus · bedrock, poi OpenRouter · deepseek-v4-pro, {fx.usd(fx.P1_PAID, 6)}"):
        c.text(buy, "Tentativo", text, size=12, lh=17, color="testo-2", fill_width=True)
    restore = step(c, box, "5", "Ripristino", "9 segnaposto, 0 orfani, nessuna parte mancante", last=True)
    c.text(restore, "Registro", f"Registro: 3 righe in {fx.LEDGER_FILE}, senza valori coperti.", size=12, lh=17, color="testo-2", fill_width=True)
    costs = c.row(box, "Costo", gap=16, pad=[10, 0, 0, 0], stroke="bordo", sides=(1, 0, 0, 0))
    for label, value in (("Pagato", fx.usd(fx.DETAIL_PAID, 6)), ("Risparmio sul listino", f"{fx.usd(fx.DETAIL_SAVE_LIST, 6)} · {fx.pct(fx.DETAIL_SAVE_LIST, fx.DETAIL_LIST)}"),
                         ("Sul miglior endpoint", f"{fx.usd(fx.DETAIL_SAVE_BEST, 6)} · {fx.pct(fx.DETAIL_SAVE_BEST, fx.DETAIL_BEST)}")):
        block = c.col(costs, f"Costo {label}", gap=0, sh="hug")
        c.text(block, "Voce", label, size=11.5, lh=15, color="testo-3")
        mono(c, block, "Valore", value, size=13, strong=True)


def b02_requests(c: Canvas, x: float, y: float, name: str = "B02 Richieste — Chiaro") -> int:
    frame = board(c, name, x, y)
    b02_conversation(c, frame)
    pane = board_pane(c, frame, "Richieste")
    filter_bar(c, pane, (("Livello", "tutti"), ("Preset", "tutti"), ("Fornitore", "tutti"), ("Periodo", "oggi")), "Esporta per il DPO")
    body = c.row(pane, "Elenco e viaggio", gap=16, sv="fill", cross="min")
    request_list(c, body)
    journey_card(c, body)
    return frame


# ------------------------------------------------------------------ B03 Fornitori e fiducia

def b03_conversation(c: Canvas, frame: int) -> None:
    pane, thread = conversation_pane(c, frame)
    ai_message(c, thread, fx.NOW_CLOCK, [
        "Oggi compriamo da tre sedi. I venditori Surplus trusted hanno voto {0,85|1} se la prova del giorno conferma il modello, {0,70|1} se no; "
        "i non trusted {0,30|1} ed entrano solo con risparmio-massimo. OpenRouter vale {1,00|1}: è la riserva, e il suo listino è il tetto.",
    ], sources=(("1", "Tabella di fiducia e prova giornaliera del 4 nov"),), name="Sedi")
    ai_message(c, thread, fx.NOW_CLOCK, [
        "La prova di stamattina è scaduta per groq e together: {2 venditori|2} scesi a 0,70. Lo sconto trusted migliore è il {78%|2} su claude-sonnet-5.5.",
    ], actions=(("Ripeti la prova", "Contorno"),), sources=(("2", "Prova giornaliera e mercati Surplus, 4 nov"),), name="Prova")
    ai_message(c, thread, fx.NOW_CLOCK, [
        f"Per il Commerciale propongo voto minimo {{0,85|1}}: solo venditori verificati. Costo stimato {{+{fx.usd(fx.COMMERCIALE_DELTA)}|1}} su 30 giorni.",
    ], actions=(("Approva", "Primario"), ("Rifiuta", "Contorno")), gate="Fornitore", name="Proposta voto")
    user_message(c, thread, "E OpenRouter UE?")
    ai_message(c, thread, fx.NOW_CLOCK, [
        "È configurato ma non attivo: richiede il piano Business, {8%|3} sugli acquisti di credito.",
    ], sources=(("3", "Condizioni OpenRouter per l'instradamento UE"),), name="OpenRouter UE")
    composer(c, pane, ("Confronta le sedi", "Venditori scaduti", "Preset per team"))


CRITERIA = (("Controparte", "identified"), ("DPA e SCC", "dpa"), ("UE", "eu"))


def criteria_pill(c: Canvas, parent: int, label: str, value: Optional[bool]) -> int:
    ink, back, glyph = {True: ("ok", "ok-tenue", "check"), False: ("critico", "critico-tenue", "cross"), None: ("testo-3", "carta-3", "dash")}[value]
    pill = c.row(parent, f"Criterio {label}", gap=4, sh="hug", h=22, sv="fixed", pad=[0, 8, 0, 6], radius=11, fill=back)
    c.icon(pill, glyph, ink, size=11, weight=1.8)
    c.text(pill, "Etichetta", label, size=11, lh=14, color=ink, style="SemiBold")
    return pill


def venues_card(c: Canvas, pane: int) -> None:
    box = card(c, pane, "Sedi e criteri", "Sedi e criteri di fiducia", "1", gap=4, h=None)
    c.set(box, sizingV="hug")
    for venue in fx.VENUE_TABLE:
        line = c.row(box, f"Sede {venue.name}", gap=12, h=48, sv="fixed", stroke="bordo", sides=(0, 0, 1, 0))
        who = c.col(line, "Sede", gap=0, sh="fixed", w=170)
        c.text(who, "Nome", venue.name, size=13, lh=18, style="SemiBold")
        c.text(who, "Ruolo", venue.role, size=11.5, lh=15, color="testo-3")
        vote = c.col(line, "Voto", gap=0, sh="fixed", w=78)
        c.text(vote, "Valore", venue.trust, size=13, lh=18, style="SemiBold", tnum=True)
        c.text(vote, "Etichetta", "voto", size=11, lh=14, color="testo-3")
        pills = c.row(line, "Criteri", gap=4, sh="fixed", w=272)
        for label, attr in CRITERIA:
            criteria_pill(c, pills, label, getattr(venue, attr))
        facts = c.col(line, "Prova", gap=0, sh="fixed", w=150)
        c.text(facts, "Prova", venue.probe, size=12, lh=16, color="attenzione" if "scadute" in venue.probe or "fallita" in venue.probe else "testo")
        c.text(facts, "Verificato", f"modello verificato: {venue.verified}", size=11, lh=14, color="testo-3")
        c.spacer(line)
        tag(c, line, "Ok" if venue.state == "attiva" else "Neutro", venue.state if venue.state == "attiva" else "non attiva")
    ref = c.row(box, "Riferimento", gap=8, h=36, sv="fixed")
    c.text(ref, "Titolo", "Solo riferimento, voto 0,00, non acquistabili:", size=12, lh=16, color="testo-2")
    c.text(ref, "Elenco", " · ".join(fx.REFERENCE_VENUES), size=12, lh=16, style="SemiBold", color="testo-2")


def discounts_card(c: Canvas, row: int) -> None:
    box = card(c, row, "Sconti del giorno", "Sconti del giorno", "2", gap=0)
    c.set(box, sizingV="hug")
    for model in fx.MODELS:
        line = c.row(box, f"Modello {model.model}", gap=8, h=25, sv="fixed")
        holder = c.row(line, "Livello", gap=0, sh="fixed", w=60)
        c.instance("Livello", holder, name="Livello", props={"Livello": model.tier})
        c.text(line, "Modello", model.model, size=12, lh=16, w=150)
        lane = c.frame(line, "Corsia", w=90, h=6, sh="fixed", sv="fixed", fill="traccia", radius=3)
        c.rect(lane, "Valore", round(90 * model.discount / 100, 1), 6, "petrolio", radius=3, x=0, y=0)
        c.spacer(line)
        mono(c, line, "Sconto", f"{model.discount}%", strong=True)


def presets_card(c: Canvas, row: int) -> None:
    box = card(c, row, "Preset per team", "Preset per team", "", gap=4)
    for team, preset, trust, agent in fx.TEAM_PRESETS:
        line = c.row(box, f"Team {team}", gap=8, h=24, sv="fixed")
        c.text(line, "Team", team, size=12.5, lh=16, style="SemiBold", w=118)
        c.text(line, "Agente", agent, size=12, lh=16, color="testo-3", w=104)
        c.spacer(line)
        c.text(line, "Preset", f"{preset} · {trust}", size=12, lh=16, color="testo-2", tnum=True)
    rules = c.col(box, "Regole", gap=3, pad=[8, 0, 0, 0], stroke="bordo", sides=(1, 0, 0, 0))
    for name, threshold, what in fx.PRESETS:
        caption_text(c, rules, f"{name} ({threshold}): {what}", size=11.5)


def b03_venues(c: Canvas, x: float, y: float, name: str = "B03 Fornitori e fiducia — Chiaro") -> int:
    frame = board(c, name, x, y)
    b03_conversation(c, frame)
    pane = board_pane(c, frame, "Fornitori e fiducia")
    venues_card(c, pane)
    row = c.row(pane, "Sconti e preset", gap=16, sv="fill", cross="min")
    left = c.col(row, "Sconti e venditori", gap=16, sh="fixed", w=418, sv="fill")
    discounts_card(c, left)
    sellers = card(c, left, "Venditori Surplus", "Venditori Surplus visti", "2", gap=2)
    for seller, parts, state, last in fx.SELLERS:
        line = c.row(sellers, f"Venditore {seller}", gap=8, h=26, sv="fixed")
        c.text(line, "Venditore", seller, size=12.5, lh=16, style="SemiBold", w=96)
        mono(c, line, "Parti", f"{fx.num(parts)} parti", size=12, color="testo-2", w=90)
        c.spacer(line)
        tag(c, line, "Ok" if state == "verificato" else "Attenzione", state)
    presets_card(c, row)
    return frame


# ------------------------------------------------------------------ B04 Agenti e approvazioni

def b04_conversation(c: Canvas, frame: int) -> None:
    pane, thread = conversation_pane(c, frame)
    ai_message(c, thread, fx.NOW_CLOCK, [
        "Preventivi vuole inviare il preventivo 2026/412 al cliente C-0187: 18.400,00 €, 3 pagine. Costo del lavoro finora {0,41 $|1}.",
    ], actions=(("Approva l'invio", "Primario"), ("Rifiuta", "Contorno"), ("Apri il preventivo", "Fantasma")), gate="Azione", name="Cancello azione")
    ai_message(c, thread, fx.NOW_CLOCK, [
        "L'Ufficio legale ha usato {296,75 $|2} di {350,00 $|2} su 30 giorni; al ritmo attuale arriva a {341 $|2}. Propongo {450,00 $|2}.",
    ], actions=(("Approva il budget", "Primario"), ("Rifiuta", "Contorno")), gate="Budget", name="Cancello budget")
    ai_message(c, thread, fx.NOW_CLOCK, [
        "Attivo OpenRouter UE per l'Ufficio legale? Piano Business, {8%|3} sugli acquisti di credito.",
    ], actions=(("Approva il fornitore", "Primario"), ("Rifiuta", "Contorno")), gate="Fornitore", sources=(("1", "Lavoro Preventivo 2026/412"), ("2", "Budget su 30 giorni, registro"), ("3", "Condizioni OpenRouter")), name="Cancello fornitore")
    composer(c, pane, ("Storico delle decisioni", "Budget per team", "Metti in pausa"))


def agent_card(c: Canvas, parent: int, agent: fx.Agent) -> None:
    box = c.col(parent, f"Agente {agent.name}", gap=6, pad=14, fill="carta", stroke="bordo", radius=12, sh="fill", sv="fill")
    head = c.row(box, "Testa", gap=8)
    c.text(head, "Nome", agent.name, size=14, lh=20, style="SemiBold")
    c.spacer(head)
    tag(c, head, "Ok" if agent.status == "attivo" else "Neutro", agent.status)
    c.text(box, "Compito", f"{agent.team} · {agent.task}", size=12, lh=17, color="testo-2", fill_width=True)
    c.text(box, "Preset", f"preset {agent.preset} · voto minimo {agent.trust_min} · {agent.tiers}", size=11.5, lh=16, color="testo-3", fill_width=True)
    ratio = agent.cost / agent.budget
    lane = c.frame(box, "Budget", w=234, h=6, sh="fixed", sv="fixed", fill="traccia", radius=3)
    c.rect(lane, "Usato", round(234 * float(ratio), 1), 6, "attenzione-segno" if ratio > D("0.8") else "petrolio", radius=3, x=0, y=0)
    foot = c.row(box, "Piede", gap=8)
    mono(c, foot, "Costo", f"{fx.usd(agent.cost)} di {fx.usd(agent.budget, 0)}", size=12)
    c.spacer(foot)
    mono(c, foot, "Richieste", f"{fx.num(agent.requests)} richieste", size=12, color="testo-3")


def b04_agents(c: Canvas, x: float, y: float, name: str = "B04 Agenti e approvazioni — Chiaro") -> int:
    frame = board(c, name, x, y)
    b04_conversation(c, frame)
    pane = board_pane(c, frame, "Agenti e lavori")
    grid = c.col(pane, "Agenti", gap=12)
    for start in (0, 3):
        row = c.row(grid, f"Agenti {start + 1}-{start + 3}", gap=12, cross="min", h=168, sv="fixed")
        for agent in fx.AGENTS[start:start + 3]:
            agent_card(c, row, agent)
    low = c.row(pane, "Lavori e storico", gap=16, sv="fill", cross="min")
    jobs = card(c, low, "Lavori in corso", "Lavori in corso", "1", w=500, gap=4)
    for agent, title, step_text, requests, cost in fx.JOBS_RUNNING:
        line = c.row(jobs, f"Lavoro {title}", gap=8, h=40, sv="fixed", stroke="bordo", sides=(0, 0, 1, 0))
        who = c.col(line, "Chi", gap=0)
        c.text(who, "Lavoro", title, size=12.5, lh=17, style="SemiBold")
        c.text(who, "Agente", f"{agent} · {step_text}", size=11.5, lh=15, color="testo-3")
        mono(c, line, "Costo", cost, size=12)
    caption_text(c, jobs, f"{fx.num(fx.JOBS_DONE_30D)} lavori conclusi in 30 giorni.")
    right = c.col(low, "Storico e conclusi", gap=16, sv="fill")
    history = card(c, right, "Storico", "Storico delle decisioni", "", gap=6)
    c.set(history, sizingV="hug")
    for when, what, who, outcome in fx.JOBS_HISTORY:
        item = c.col(history, f"Decisione {what}", gap=1)
        head = c.row(item, "Testa", gap=8)
        c.text(head, "Quando", when, size=11.5, lh=15, color="testo-3", tnum=True)
        c.spacer(head)
        tag(c, head, "Ok" if outcome == "approvato" else "Critico", outcome)
        c.text(item, "Cosa", what, size=12, lh=16, fill_width=True)
    done = card(c, right, "Conclusi", "Conclusi di recente", "1", gap=4)
    for title, agent, when, cost in fx.JOBS_DONE:
        line = c.row(done, f"Concluso {title}", gap=8, h=40, sv="fixed", stroke="bordo", sides=(0, 0, 1, 0))
        who = c.col(line, "Chi", gap=0)
        c.text(who, "Lavoro", title, size=12, lh=16, style="SemiBold")
        c.text(who, "Agente", f"{agent} · {when}", size=11.5, lh=15, color="testo-3")
        mono(c, line, "Costo", cost, size=12)
    return frame


BOARDS = (
    ("B02", "Richieste", "Chiaro", b02_requests),
    ("B03", "Fornitori e fiducia", "Chiaro", b03_venues),
    ("B04", "Agenti e approvazioni", "Chiaro", b04_agents),
)
