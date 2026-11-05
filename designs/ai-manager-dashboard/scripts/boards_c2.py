#!/usr/bin/env python3
"""Direction C «Catena di montaggio»: C02 Richieste (the route lit), C03 Fornitori e fiducia (the auction bench),
C04 Agenti e approvazioni (the feeder belts and their gates)."""
from __future__ import annotations

from decimal import Decimal
from typing import Optional, Sequence, Tuple

import fixtures as fx
from boards_c import synoptic
from kit import Canvas
from parts_c import board, body, button, figure_row, header, place, section_title, side_tabs, tag

D = Decimal
TONE = {"ok": "Ok", "warning": "Attenzione", "critical": "Critico", "info": "Info", "neutral": "Neutro"}


def panel(c: Canvas, parent: int, name: str, title: str, meta: str = "", *, w: Optional[float] = None, sv: str = "hug", gap: float = 6) -> int:
    box = c.col(parent, name, gap=gap, pad=16, fill="piastra", stroke="bordo-forte", radius=4, sh="fixed" if w else "fill", sv=sv, w=w)
    section_title(c, box, title, meta)
    return box


def head_row(c: Canvas, parent: int, columns: Sequence[Tuple[str, float]]) -> int:
    row = c.row(parent, "Intestazione", gap=8, h=18, sv="fixed", stroke="bordo", sides=(0, 0, 1, 0))
    for label, width in columns:
        c.text(row, f"Colonna {label}", label.upper(), font="targa", size=10, lh=13, color="testo-3", tracking="5%", w=width or None)
    return row


def num_text(c: Canvas, parent: int, name: str, text: str, w: Optional[float] = None, *, color: str = "testo", strong: bool = False, size: float = 12) -> int:
    return c.text(parent, name, text, size=size, lh=16, color=color, tnum=True, w=w, style="SemiBold" if strong else None)


# ------------------------------------------------------------------ C02 Richieste

ROUTE_SIGNS = (
    ("0", "Ingresso", "Contratti", "10:31:07 · bilanciato 0,70", "Attiva"),
    ("1", "Privacy", "9 coperti", "0 in chiaro", "Attiva"),
    ("2", "Divisione", "2 parti", "in parallelo", "Attiva"),
    ("3", "Livello", "Medio e Punta", "allegato condiviso", "Attiva"),
    ("4", "Asta", f"{fx.P2_OFFER_COUNT} offerte", "tetto rispettato", "Attiva"),
    ("5", "Acquisto", fx.usd(fx.DETAIL_PAID, 6), "1 ripiego: 503", "Attiva"),
    ("6", "Ripristino", "9 segnaposto", "0 orfani", "Attiva"),
    ("7", "Consegna", "al lavoro", "contratto F-0042", "Attiva"),
)


def requests_table(c: Canvas, main: int) -> None:
    box = panel(c, main, "Richieste sulla linea", "Richieste sulla linea, oggi", f"{fx.TODAY_REQUESTS} richieste · {fx.IN_FLIGHT} in lavorazione", sv="fill", gap=4)
    filters = c.row(box, "Filtri", gap=8)
    for label, value in (("Livello", "tutti"), ("Preset", "tutti"), ("Fornitore", "tutti"), ("Periodo", "oggi")):
        pick = c.row(filters, f"Filtro {label}", gap=6, h=26, sv="fixed", sh="hug", pad=[0, 8, 0, 10], radius=3, fill="piastra-2", stroke="bordo")
        c.text(pick, "Voce", f"{label.upper()}:", font="targa", size=11, lh=14, color="testo-3", tracking="4%")
        c.text(pick, "Valore", value, size=12, lh=16, style="SemiBold")
        c.icon(pick, "chevron-down", "testo-3", size=12)
    c.spacer(filters)
    button(c, filters, "Esporta per il DPO", "Contorno")
    columns = (("Richiesta", 120), ("Ora", 66), ("Agente", 130), ("Livelli", 170), ("Sede", 170), ("Pagato", 84), ("Listino", 84), ("Esito", 0))
    head_row(c, box, columns)
    for rid in ("RQ-1104-0350", "RQ-1104-0349", "RQ-1104-0348", "RQ-1104-0344", "RQ-1104-0343", fx.DETAIL_ID):
        row = fx.ROW_BY_ID[rid]
        selected = rid == fx.DETAIL_ID
        line = c.row(box, f"Riga {rid}", gap=8, h=28, sv="fixed", fill="flusso-tenue" if selected else None, radius=3, pad=[0, 6, 0, 6], stroke=None if selected else "bordo", sides=None if selected else (0, 0, 1, 0))
        c.text(line, "ID", rid, font="targa", size=12.5, lh=16, tracking="3%", w=114)
        num_text(c, line, "Ora", row.time, 66, color="testo-2")
        c.text(line, "Agente", row.agent, size=12, lh=16, w=130)
        chips = c.row(line, "Livelli", gap=4, sh="fixed", w=170)
        for tier in row.tiers:
            c.instance("Livello", chips, name="Livello", props={"Livello": tier})
        c.text(line, "Sede", row.venue, size=12, lh=16, color="testo-2", w=170)
        num_text(c, line, "Pagato", fx.dec(row.paid, 6) if row.paid is not None else "—", 84)
        num_text(c, line, "Listino", fx.dec(row.list_cost, 6) if row.list_cost is not None else "—", 84, color="testo-2")
        short = {"consegnata con ripiego": "ripiego", "fermata: OCR sotto soglia": "fermata OCR", "ripiego su OpenRouter": "ripiego"}.get(row.outcome, row.outcome)
        tag(c, line, TONE[row.tone], short)


def side_detail(c: Canvas, side: int) -> None:
    content = side_tabs(c, side, "Dettaglio", ("Dettaglio", "Spesa", "Fornitori", "Privacy"))
    c.set(content, gap=10)
    head = c.row(content, "Richiesta", gap=8)
    c.text(head, "ID", fx.DETAIL_ID, font="targa", style="Condensed Bold", size=17, lh=20, tracking="3%")
    c.spacer(head)
    tag(c, head, "Attenzione", "ripiego")
    station(c, content, "1", "Privacy", "9 dati coperti, valori mai registrati")
    chips = c.frame(content, "Segnaposto", layout="h", wrap=True, gap=4, crossGap=4, sh="fill", sv="hug")
    for placeholder, _category, valid in fx.DETAIL_PLACEHOLDERS:
        chip = c.row(chips, f"Segnaposto {placeholder}", gap=3, sh="hug", h=20, sv="fixed", pad=[0, 6, 0, 6], radius=2, fill="piastra-3")
        c.text(chip, "Codice", placeholder, size=10.5, lh=13, tnum=True)
        if valid:
            c.icon(chip, "check", "ok", size=10, weight=1.8)
    station(c, content, "2·3", "Divisione e livello", "parte 1 Medio, traduzione · parte 2 Punta, rischi di recesso")
    station(c, content, "4", "Asta della parte Punta", f"vince Surplus · venice · grok-4.7 a {fx.dec(fx.p2_offer_cost('grok-4.7', 58), 6)} $ stimati")
    for text, color in (("esclusa: Surplus · a41c, non trusted, sotto il voto minimo 0,70", "critico"),
                        ("esclusa: Surplus · bedrock, mercato sotto la soglia di uptime", "critico"),
                        (f"tetto: listino OpenRouter di grok-4.7, {fx.dec(fx.P2_CAP, 6)} $", "sbarra")):
        c.text(content, "Nota asta", text, size=11.5, lh=15, color=color, fill_width=True)
    station(c, content, "5", "Acquisto", "Punta su Surplus in 9,4 s; Medio: 503 su Surplus · bedrock, poi riserva OpenRouter · deepseek-v4-pro")
    station(c, content, "6", "Ripristino", f"9 segnaposto, 0 orfani · registro: 3 righe, senza valori")
    costs = c.col(content, "Costo", gap=4, pad=[8, 0, 0, 0], stroke="bordo", sides=(1, 0, 0, 0))
    figure_row(c, costs, "Pagato", fx.usd(fx.DETAIL_PAID, 6))
    figure_row(c, costs, "Listino OpenRouter", fx.usd(fx.DETAIL_LIST, 6), strong=False)
    figure_row(c, costs, "Risparmio sul listino", f"{fx.usd(fx.DETAIL_SAVE_LIST, 6)} · {fx.pct(fx.DETAIL_SAVE_LIST, fx.DETAIL_LIST)}")
    figure_row(c, costs, "Sul miglior endpoint", f"{fx.usd(fx.DETAIL_SAVE_BEST, 6)} · {fx.pct(fx.DETAIL_SAVE_BEST, fx.DETAIL_BEST)}")


def station(c: Canvas, parent: int, number: str, title: str, text: str) -> int:
    block = c.col(parent, f"Stazione {title}", gap=2)
    head = c.row(block, "Testa", gap=6)
    disc = c.frame(head, "Disco", h=18, sh="hug", sv="fixed", radius=9, fill="flusso", layout="h", pad=[0, 5, 0, 5], main="center")
    c.text(disc, "Numero", number, font="targa", size=10.5, lh=12, color="flusso-testo")
    c.text(head, "Titolo", title.upper(), font="targa", size=11.5, lh=14, tracking="5%")
    c.text(block, "Testo", text, size=11.5, lh=15, color="testo-2", fill_width=True)
    return block


def c02_requests(c: Canvas, x: float, y: float, name: str = "C02 Richieste — Chiaro") -> int:
    frame = board(c, name, x, y)
    header(c, frame, "Richieste")
    main, side = body(c, frame)
    synoptic(c, main, title=f"Percorso di {fx.DETAIL_ID}", meta="in blu il percorso della richiesta · spessore: volume del periodo",
             lit=("Contratti", "richieste", "parti", "medio", "punta", "surplus-trusted", "openrouter", "consegna"), with_tokens=False, signs=ROUTE_SIGNS)
    requests_table(c, main)
    side_detail(c, side)
    return frame


# ------------------------------------------------------------------ C03 Fornitori e fiducia

LAMP = {True: "Verde", False: "Rossa", None: "Spenta"}


def lamp_cell(c: Canvas, parent: int, label: str, color: str, w: float = 64) -> int:
    cell = c.col(parent, f"Spia {label}", gap=2, sh="fixed", w=w, cross="center")
    c.instance("Spia", cell, name="Spia", props={"Colore": color})
    c.text(cell, "Etichetta", label.upper(), font="targa", size=9, lh=11, color="testo-3", tracking="4%")
    return cell


def trust_scale(c: Canvas, parent: int, scores: Sequence[Decimal], width: float = 200) -> int:
    """0 to 1, with the presets' minimum votes as gates (0,50 bilanciato, 0,70 Ufficio legale) and the venue's votes as markers."""
    box = c.frame(parent, "Scala voto", w=width, h=30, sh="fixed", sv="fixed")
    c.rect(box, "Traccia", width, 4, "binario-tenue", x=0, y=12, radius=2)
    for threshold, label in ((D("0.50"), "0,50"), (D("0.70"), "0,70")):
        x = float(threshold) * width
        c.rect(box, f"Cancello {label}", 3, 14, "cancello", x=round(x - 1.5, 1), y=7)
        text = c.text(box, f"Soglia {label}", label, size=9.5, lh=11, color="testo-3", tnum=True)
        c.set(text, x=round(x - 9, 1), y=20)
    for index, score in enumerate(scores):
        x = float(score) * width
        c.rect(box, f"Voto {index}", 10, 10, "flusso" if index == 0 else "flusso-tenue", x=round(min(x - 5, width - 10), 1), y=9, radius=5)
    return box


BENCH = (  # venue row, scores, model-verified lamp, continuity lamp, probe lamp
    (0, (D("0.85"), D("0.70")), "Gialla", "Gialla", "Gialla"),
    (1, (D("0.45"), D("0.30")), "Gialla", "Rossa", "Rossa"),
    (2, (D("1.00"),), "Verde", "Verde", "Verde"),
    (3, (D("1.00"),), "Spenta", "Spenta", "Spenta"),
)


def bench(c: Canvas, main: int) -> None:
    box = panel(c, main, "Banco d'asta", "Banco d'asta e acquisto", "spie dei criteri · voto contro i cancelli dei preset", gap=4)
    head_row(c, box, (("Sede", 196), ("Criteri", 336), ("Voto e cancelli", 200), ("Prova", 120), ("Sconti", 76), ("Parti 30 g", 70), ("Stato", 0)))
    for index, scores, verified, continuity, probe in BENCH:
        venue = fx.VENUE_TABLE[index]
        line = c.row(box, f"Sede {venue.name}", gap=8, h=58, sv="fixed", stroke="bordo", sides=(0, 0, 1, 0))
        plate = c.col(line, "Targa", gap=1, sh="fixed", w=196)
        c.text(plate, "Nome", venue.name.upper(), font="targa", size=12.5, lh=16, tracking="4%")
        c.text(plate, "Ruolo", f"{venue.role} · voto {venue.trust}", size=11, lh=14, color="testo-3")
        lamps = c.row(line, "Spie", gap=4, sh="fixed", w=336)
        lamp_cell(c, lamps, "Controparte", LAMP[venue.identified])
        lamp_cell(c, lamps, "DPA e SCC", LAMP[venue.dpa])
        lamp_cell(c, lamps, "Residenza UE", LAMP[venue.eu])
        lamp_cell(c, lamps, "Modello", verified)
        lamp_cell(c, lamps, "Continuità", continuity)
        trust_scale(c, line, scores)
        probe_cell = c.row(line, "Prova", gap=6, sh="fixed", w=120)
        c.instance("Spia", probe_cell, name="Spia", props={"Colore": probe})
        c.text(probe_cell, "Testo", venue.probe, size=11.5, lh=15, color="testo-2", w=100)
        c.text(line, "Sconti", venue.discount, size=12, lh=16, w=76)
        num_text(c, line, "Parti", venue.parts, 70)
        tag(c, line, "Ok" if venue.state == "attiva" else "Neutro", venue.state)
    ref = c.row(box, "Fuori linea", gap=10, h=34, sv="fixed", fill="piastra-2", radius=3, pad=[0, 8, 0, 8])
    c.text(ref, "Titolo", "FUORI LINEA", font="targa", size=11.5, lh=14, tracking="5%", color="testo-2")
    c.text(ref, "Elenco", " · ".join(fx.REFERENCE_VENUES), size=12, lh=16, color="testo-2")
    c.spacer(ref)
    c.text(ref, "Regola", "solo prezzi, voto 0,00, non acquistabili", size=11.5, lh=15, color="testo-3")


def discounts(c: Canvas, row: int) -> None:
    box = panel(c, row, "Sconti del giorno", "Sconti del giorno", "migliore offerta trusted sul listino", w=560, sv="fill", gap=2)
    head_row(c, box, (("Livello", 62), ("Modello", 150), ("Listino in · out $/1k", 150), ("Sconto", 110), ("Venditori", 0)))
    for model in fx.MODELS:
        line = c.row(box, f"Modello {model.model}", gap=8, h=25, sv="fixed")
        chip = c.row(line, "Livello", gap=0, sh="fixed", w=62)
        c.instance("Livello", chip, name="Livello", props={"Livello": model.tier})
        c.text(line, "Modello", model.model, size=12, lh=16, w=150)
        num_text(c, line, "Listino", f"{fx.dec(model.list_in, 6)} · {fx.dec(model.list_out, 6)}", 150, color="testo-2", size=11.5)
        bar = c.row(line, "Sconto", gap=6, sh="fixed", w=110)
        lane = c.frame(bar, "Corsia", w=60, h=6, sh="fixed", sv="fixed", fill="piastra-3", radius=1)
        c.rect(lane, "Valore", round(60 * model.discount / 100, 1), 6, "flusso", x=0, y=0, radius=1)
        num_text(c, bar, "Valore", f"{model.discount}%", strong=True)
        num_text(c, line, "Venditori", fx.num(model.sellers), 60, color="testo-2")


def sellers(c: Canvas, row: int) -> None:
    box = panel(c, row, "Venditori Surplus", "Venditori Surplus", "prova del 4 nov", sv="fill", gap=2)
    head_row(c, box, (("Venditore", 100), ("Parti 30 g", 80), ("Prova", 0)))
    for seller, parts, state, last in fx.SELLERS:
        line = c.row(box, f"Venditore {seller}", gap=8, h=25, sv="fixed")
        c.text(line, "Venditore", seller.upper(), font="targa", size=12, lh=16, tracking="3%", w=100)
        num_text(c, line, "Parti", fx.num(parts), 80, color="testo-2")
        c.instance("Spia", line, name="Spia", props={"Colore": "Verde" if state == "verificato" else "Gialla"})
        c.text(line, "Stato", f"{state} · {last}", size=11.5, lh=15, color="testo-2")
    c.text(box, "Non trusted", "Non trusted: 12 venditori, 3 verificati, 1 prova fallita.", size=11.5, lh=15, color="testo-3", fill_width=True)


def side_venues(c: Canvas, side: int) -> None:
    content = side_tabs(c, side, "Fornitori")
    section_title(c, content, "Cancelli del voto minimo", "per team")
    for team, preset, trust, agent in fx.TEAM_PRESETS:
        line = c.row(content, f"Team {team}", gap=8, h=24, sv="fixed")
        c.instance("Cancello", line, name="Cancello")
        c.text(line, "Team", team, size=12.5, lh=16, style="SemiBold", w=104)
        c.spacer(line)
        c.text(line, "Preset", f"{preset} · {trust}", size=12, lh=16, color="testo-2", tnum=True)
    rules = c.col(content, "Preset", gap=3)
    section_title(c, rules, "Preset", "contratto del motore")
    for name, threshold, what in fx.PRESETS:
        c.text(rules, f"Preset {name}", f"{name} · {threshold}: {what}", size=11.5, lh=15, color="testo-2", fill_width=True)
    probe = c.col(content, "Prova giornaliera", gap=6)
    section_title(c, probe, "Prova giornaliera", "04/11 06:10")
    c.text(probe, "Esito", fx.PROBE_SUMMARY.replace("Prova giornaliera 04/11 06:10 · ", ""), size=12.5, lh=17)
    c.text(probe, "Prossima", "prossima: 05/11 06:10 · solo prompt sintetici, nessun dato reale", size=11.5, lh=15, color="testo-3", fill_width=True)
    button(c, probe, "Ripeti la prova", "Contorno")
    active = c.col(content, "Sedi attive", gap=4)
    section_title(c, active, "Sedi attive", "3 di 4")
    for label, color in (("Surplus", "Verde"), ("OpenRouter", "Verde"), ("OpenRouter UE · piano Business", "Spenta")):
        line = c.row(active, f"Attiva {label}", gap=8)
        c.instance("Spia", line, name="Spia", props={"Colore": color})
        c.text(line, "Sede", label, size=12.5, lh=16)


def c03_venues(c: Canvas, x: float, y: float, name: str = "C03 Fornitori e fiducia — Chiaro") -> int:
    frame = board(c, name, x, y)
    header(c, frame, "Fornitori e fiducia")
    main, side = body(c, frame)
    bench(c, main)
    low = c.row(main, "Sconti e venditori", gap=12, sv="fill", cross="min")
    discounts(c, low)
    sellers(c, low)
    side_venues(c, side)
    return frame


# ------------------------------------------------------------------ C04 Agenti e approvazioni

BELTS = {  # agent name: jobs on its belt (label, position 0..1, state)
    "Preventivi": (("2026/413 · bozza 2 di 3", 0.34, "In lavorazione"), ("2026/412 · invio al cliente", 0.86, "Al cancello")),
    "Contratti": (("F-0042 · clausole 9 di 14", 0.52, "In lavorazione"),),
    "Posta clienti": (("email del 4 nov · 38 di 52", 0.62, "In lavorazione"),),
    "Analisi vendite": (("vendite di ottobre · foglio 3 di 4", 0.66, "In lavorazione"),),
    "Fatture fornitori": (("12 fatture · 7 di 12", 0.48, "In lavorazione"),),
    "Traduzioni": (),
}
BELT_W = 430


def belts(c: Canvas, main: int) -> None:
    box = panel(c, main, "Nastri d'ingresso", "Nastri d'ingresso", "un nastro per agente · colli = lavori in corso · cancelli = approvazioni", gap=4)
    head_row(c, box, (("Agente", 196), ("Nastro dei lavori", BELT_W), ("Richieste", 70), ("Costo 30 g", 76), ("Budget 30 g", 0)))
    for agent in fx.AGENTS:
        paused = agent.status == "in pausa"
        line = c.row(box, f"Nastro {agent.name}", gap=8, h=58, sv="fixed", stroke="bordo", sides=(0, 0, 1, 0))
        plate = c.col(line, "Targa", gap=1, sh="fixed", w=196)
        top = c.row(plate, "Nome", gap=6)
        c.instance("Spia", top, name="Spia", props={"Colore": "Spenta" if paused else "Verde"})
        c.text(top, "Agente", agent.name.upper(), font="targa", size=12.5, lh=16, tracking="4%")
        c.text(plate, "Team", f"{agent.team} · {agent.preset} {agent.trust_min}", size=11, lh=14, color="testo-3")
        belt = c.frame(line, "Nastro", w=BELT_W, h=40, sh="fixed", sv="fixed")
        c.rect(belt, "Binario", BELT_W, 6, "binario-tenue" if paused else "binario", x=0, y=24, radius=1)
        for index in range(0, BELT_W, 24):
            c.rect(belt, f"Rullo {index}", 2, 6, "piastra", x=index + 10, y=24)
        if agent.team == "Ufficio legale":
            place(c, "Cancello", belt, 0, 16, name="Cancello budget")
            label = c.text(belt, "Cancello", "budget 84,8%", size=10.5, lh=13, color="attenzione")
            c.set(label, x=30, y=2)
        if paused:
            label = c.text(belt, "Pausa", "IN PAUSA · budget Export al 75%", font="targa", size=11, lh=13, color="testo-3", tracking="4%")
            c.set(label, x=8, y=4)
        for text, position, state in BELTS[agent.name]:
            x = round(position * BELT_W, 1)
            gate = state == "Al cancello"
            if gate:
                place(c, "Cancello", belt, x - 13, 16, name="Cancello azione")
            else:
                place(c, "Collo", belt, x - 6, 21, props={"Stato": state}, name="Collo")
            label = c.text(belt, "Lavoro", text, size=10.5, lh=13, color="attenzione" if gate else "testo-2")
            width = c.m.call("get_node", {"id": label, "depth": 0})["width"]
            c.set(label, x=round(min(max(0.0, x - width / 2), BELT_W - width), 1), y=2)
        num_text(c, line, "Richieste", fx.num(agent.requests), 70)
        num_text(c, line, "Costo", fx.usd(agent.cost), 76)
        budget = c.col(line, "Budget", gap=3)
        ratio = agent.cost / agent.budget
        lane = c.frame(budget, "Corsia", w=96, h=8, sh="fixed", sv="fixed", fill="piastra-3", radius=1)
        c.rect(lane, "Usato", round(96 * float(ratio), 1), 8, "attenzione" if ratio > D("0.8") else "flusso", x=0, y=0, radius=1)
        num_text(c, budget, "Quota", f"{fx.pct(agent.cost, agent.budget)} di {fx.usd(agent.budget, 0)}", size=11, color="testo-2")


def done_and_history(c: Canvas, main: int) -> None:
    row = c.row(main, "Conclusi e storico", gap=12, sv="fill", cross="min")
    done = panel(c, row, "Conclusi", "Usciti dalla linea", f"{fx.num(fx.JOBS_DONE_30D)} lavori in 30 giorni", w=520, sv="fill", gap=2)
    for title, agent, when, cost in fx.JOBS_DONE:
        line = c.row(done, f"Concluso {title}", gap=8, h=36, sv="fixed", stroke="bordo", sides=(0, 0, 1, 0))
        who = c.col(line, "Chi", gap=0)
        c.text(who, "Lavoro", title, size=12, lh=16, style="SemiBold")
        c.text(who, "Agente", f"{agent} · {when}", size=11, lh=14, color="testo-3")
        num_text(c, line, "Costo", cost)
    history = panel(c, row, "Storico", "Storico dei cancelli", "decisioni", sv="fill", gap=2)
    for when, what, who, outcome in fx.JOBS_HISTORY[:3]:
        line = c.row(history, f"Decisione {what}", gap=8, h=36, sv="fixed", stroke="bordo", sides=(0, 0, 1, 0))
        info = c.col(line, "Cosa", gap=0)
        c.text(info, "Testo", what, size=12, lh=16)
        c.text(info, "Quando", f"{when} · {who}", size=11, lh=14, color="testo-3")
        tag(c, line, "Ok" if outcome == "approvato" else "Critico", outcome)


def side_approvals(c: Canvas, side: int) -> None:
    content = side_tabs(c, side, "Approvazioni", ("Approvazioni", "Spesa", "Fornitori", "Impostazioni"))
    section_title(c, content, "Ai cancelli", "3 in attesa")
    stations = {"Azione": "stazione 7 · consegna", "Budget": "stazione 0 · ingresso", "Fornitore": "stazione 4 · asta"}
    for kind, title, context, agent, amount, ask in fx.APPROVALS:
        card = c.col(content, f"Cancello {kind}", gap=6, pad=[10, 12, 12, 12], fill="cancello-tenue", radius=3, stroke="cancello", weight=1.5)
        head = c.row(card, "Testa", gap=8)
        c.instance("Cancello", head, name="Cancello")
        c.text(head, "Tipo", kind.upper(), font="targa", size=12, lh=15, tracking="5%")
        c.spacer(head)
        c.text(head, "Stazione", stations[kind].upper(), font="targa", size=10, lh=13, color="testo-2", tracking="4%")
        c.text(card, "Titolo", title, size=12.5, lh=17, style="SemiBold", fill_width=True)
        c.text(card, "Contesto", context, size=11.5, lh=15, color="testo-2", fill_width=True)
        actions = c.row(card, "Azioni", gap=8)
        button(c, actions, "Approva", "Primario")
        button(c, actions, "Rifiuta", "Contorno")
        c.spacer(actions)
        c.text(actions, "Importo", amount, size=12, lh=16, tnum=True, style="SemiBold")


def c04_agents(c: Canvas, x: float, y: float, name: str = "C04 Agenti e approvazioni — Chiaro") -> int:
    frame = board(c, name, x, y)
    header(c, frame, "Agenti e lavori")
    main, side = body(c, frame)
    belts(c, main)
    done_and_history(c, main)
    side_approvals(c, side)
    return frame


BOARDS = (
    ("C02", "Richieste", "Chiaro", c02_requests),
    ("C03", "Fornitori e fiducia", "Chiaro", c03_venues),
    ("C04", "Agenti e approvazioni", "Chiaro", c04_agents),
)
