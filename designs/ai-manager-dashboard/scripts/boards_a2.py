#!/usr/bin/env python3
"""Direction A «Torre di controllo»: A02 Richieste with an open detail, A03 Fornitori e fiducia, A04 Agenti e lavori."""
from __future__ import annotations

from decimal import Decimal
from typing import Any, Dict, Optional, Sequence, Tuple

import fixtures as fx
from boards_a import scale
from kit import Canvas, find
from parts_a import board, button, dropdown, legend_item, meter, panel, segmented, shell, simulated_tag, table_head, tag

D = Decimal
TONE = {"ok": "Ok", "warning": "Attenzione", "critical": "Critico", "info": "Info", "neutral": "Neutro"}
BAR = {"ok": "ok", "warning": "attenzione-segno", "critical": "critico", "info": "accento", "neutral": "testo-3"}


def cell(c: Canvas, parent: int, name: str, text: str, width: float, *, mono: bool = False, color: str = "testo", strong: bool = False, size: float = 12) -> int:
    return c.text(parent, name, text, font="dati" if mono else "ui", size=size - (1 if mono else 0), lh=16, color=color, style="SemiBold" if strong and not mono else None, w=width, tnum=not mono)


def instrument(c: Canvas, row: int, title: str, meta: str, value: str, note: str, *, value_color: str = "testo") -> int:
    box = panel(c, row, f"Strumento {title}", title, meta, gap=6)
    c.text(box, "Valore", value, size=24, lh=30, style="SemiBold", color=value_color)
    c.text(box, "Nota", note, size=11.5, lh=15, color="testo-2", fill_width=True)
    return box


# ------------------------------------------------------------------ A02 Richieste

def request_list(c: Canvas, row: int) -> None:
    box = panel(c, row, "Elenco richieste", "Richieste di oggi", f"{fx.TODAY_REQUESTS} · {fx.IN_FLIGHT} in volo", w=440, gap=4)
    for item in fx.ROWS[:12]:
        selected = item.rid == fx.DETAIL_ID
        inst = c.instance("Riga richiesta", box, name=f"Richiesta {item.rid}", props={
            "Stato": "Selezionata" if selected else "Normale", "ID": item.rid, "Ora": item.time, "Agente": item.agent,
            "Costo": f"{fx.dec(item.paid, 6)} $" if item.paid is not None else ("in corso" if item.outcome == "in volo" else "nessun acquisto"),
            "Parte 2": len(item.tiers) > 1, "Parte 3": len(item.tiers) > 2})
        tree = c.tree(inst, 8)
        for index, tier in enumerate(item.tiers[:3]):
            c.m.cmd("instance.setProperties", {"ids": [find(tree, f"Parte {index + 1}")["id"]], "properties": {"Livello": tier}})
        short = {"consegnata con ripiego": "ripiego", "fermata: OCR sotto soglia": "fermata OCR", "ripiego su OpenRouter": "ripiego",
                 "simulata, fuori dai totali": "simulata", "fermata dalla verifica in uscita": "fermata"}.get(item.outcome, item.outcome)
        c.m.cmd("instance.setProperties", {"ids": [find(tree, "Esito")["id"]], "properties": {"Tono": TONE[item.tone], "Etichetta": short}})
        c.bind([find(tree, "Barra stato")["id"]], "fill", BAR[item.tone])


def journey(c: Canvas, parent: int) -> int:
    steps = (
        ("Allegati", "1 PDF, 6 pagine", "38 ms", "accento"),
        ("Pseudonimizzazione", "9 dati, 6 categorie", "412 ms", "accento"),
        ("Divisione", "2 parti", "3 ms", "accento"),
        ("Livello", "Medio e Punta", "1 ms", "accento"),
        ("Asta", f"{fx.P2_OFFER_COUNT} offerte, tetto ok", "140 ms", "accento"),
        ("Acquisto", "1 ripiego: 503", "9,4 s", "attenzione-segno"),
        ("Ripristino", "9 segnaposto, 0 orfani", "2 ms", "accento"),
    )
    box = c.col(parent, "Viaggio", gap=6)
    c.text(box, "Titolo", "VIAGGIO DELLA RICHIESTA", font="dati", size=9.5, lh=12, color="testo-3", tracking="4%")
    row = c.row(box, "Tappe", gap=6, cross="min")
    for index, (name, value, time, color) in enumerate(steps):
        step = c.col(row, f"Tappa {name}", gap=3, pad=[0, 0, 0, 0])
        c.rect(step, "Segno", 1, 4, color, radius=2)
        c.set(find(c.tree(step, 1), "Segno")["id"], sizingH="fill")
        c.text(step, "Nome", f"{index + 1} {name}", size=11.5, lh=15, style="SemiBold")
        c.text(step, "Valore", value, size=11, lh=14, color="testo-2")
        c.text(step, "Tempo", time, font="dati", size=10, lh=13, color="testo-3")
    return box


def covered_data(c: Canvas, row: int) -> None:
    box = panel(c, row, "Dati coperti", "Dati coperti", "9 segnaposto · 6 categorie", w=300, gap=8, sv="fill")
    grid = c.frame(box, "Segnaposto", layout="h", wrap=True, gap=6, crossGap=6, sh="fill", sv="hug")
    for placeholder, category, valid in fx.DETAIL_PLACEHOLDERS:
        chip = c.row(grid, f"Segnaposto {placeholder}", gap=4, sh="hug", h=22, sv="fixed", pad=[0, 7, 0, 7], radius=3, fill="pannello-3")
        c.text(chip, "Codice", placeholder, font="dati", size=10.5, lh=14)
        if valid:
            c.icon(chip, "check", "ok", size=11, weight=1.8)
    note = c.row(box, "Nota valori", gap=6, cross="min", fill="pannello-2", radius=3, pad=[6, 8, 6, 8])
    c.icon(note, "check", "ok", size=12, weight=1.8)
    c.text(note, "Testo", "Valori mai registrati: la mappa resta in memoria per la durata della richiesta. Verifica in uscita superata.", size=11, lh=15, color="testo-2", fill_width=True)


def parts_panel(c: Canvas, row: int) -> None:
    box = panel(c, row, "Parti e livelli", "Parti e livelli", "in parallelo", w=300, gap=8, sv="fill")
    for number, tier, task, tokens, signals in (("1", "Medio", "Traduzione in inglese", "600 token attesi", "Allegato 1 condiviso · segnali: tradurre, allegato"),
                                               ("2", "Punta", "Rischi legali delle clausole di recesso", "1.200 token attesi", "Allegato 1 condiviso · segnali: legali, recesso")):
        item = c.col(box, f"Parte {number}", gap=2, fill="pannello-2", radius=3, pad=[7, 10, 7, 10])
        head = c.row(item, "Testa", gap=8)
        c.text(head, "Numero", f"PARTE {number}", font="dati", size=10.5, lh=14)
        c.instance("Livello", head, name="Livello", props={"Livello": tier})
        c.spacer(head)
        c.text(head, "Token", tokens, font="dati", size=10, lh=14, color="testo-3")
        c.text(item, "Compito", task, size=12, lh=16, style="SemiBold")
        c.text(item, "Segnali", signals, size=11, lh=14, color="testo-3")


def totals_panel(c: Canvas, row: int) -> None:
    box = panel(c, row, "Totali", "Costo della richiesta", "USD", gap=6, sv="fill")
    value = c.row(box, "Pagato", gap=6, cross="baseline")
    c.text(value, "Valore", fx.usd(fx.DETAIL_PAID, 6), size=22, lh=28, style="SemiBold")
    c.text(value, "Etichetta", "pagato", size=12, lh=16, color="testo-2")
    meter(c, box, 284, fx.DETAIL_PAID / fx.DETAIL_LIST, best=fx.DETAIL_BEST / fx.DETAIL_LIST, h=5)
    for label, text in (("Listino OpenRouter, tetto", fx.usd(fx.DETAIL_LIST, 6)), ("Miglior endpoint", fx.usd(fx.DETAIL_BEST, 6)),
                        ("Risparmio sul listino", f"{fx.usd(fx.DETAIL_SAVE_LIST, 6)} · {fx.pct(fx.DETAIL_SAVE_LIST, fx.DETAIL_LIST)}"),
                        ("sul miglior endpoint", f"{fx.usd(fx.DETAIL_SAVE_BEST, 6)} · {fx.pct(fx.DETAIL_SAVE_BEST, fx.DETAIL_BEST)}")):
        line = c.row(box, f"Totale {label}", gap=8)
        c.text(line, "Voce", label, size=11.5, lh=15, color="testo-2")
        c.spacer(line)
        c.text(line, "Valore", text, font="dati", size=10.5, lh=15)
    ok = c.row(box, "Tetto", gap=6)
    tag(c, ok, "Ok", "tetto rispettato", name="Tetto")
    c.text(ok, "Limite", f"limite {fx.usd(fx.REQUEST_LIMIT)} a richiesta", size=11, lh=15, color="testo-3")


AUCTION_COLUMNS = (("Sede · venditore", 150), ("Modello", 124), ("Classe · voto", 104), ("Ingresso $/1k", 84), ("Uscita $/1k", 84), ("Costo stimato", 88), ("Esito", 0))
REASONS = {"prezzo minimo": "prezzo minimo", "sotto il voto minimo": "sotto il voto minimo 0,70", "uptime sotto soglia": "mercato sotto la soglia di uptime",
           "in catena": "riserva in catena, al listino", "solo prezzi": "solo prezzi", "": ""}


def auction(c: Canvas, row: int) -> None:
    box = panel(c, row, "Asta", "Asta · Parte 2 · Punta", f"stima: {fx.num(fx.EST_IN)} token in ingresso (14.820 caratteri / 3,5), 1.200 in uscita", gap=3, sv="hug")
    table_head(c, box, AUCTION_COLUMNS)
    colors = {"vincitrice": ("accento", "SemiBold"), "ammessa": ("testo-2", None), "esclusa": ("critico", None), "riserva": ("tetto", None), "non acquistabile": ("testo-3", None)}
    for venue, seller, model, klass, trust, discount, outcome, reason in fx.P2_OFFERS:
        price = fx.MODEL_BY_ID[model]
        price_in = fx.discounted(price.list_in, discount) if discount is not None else price.list_in
        price_out = fx.discounted(price.list_out, discount) if discount is not None else price.list_out
        winner = outcome == "vincitrice"
        line = c.row(box, f"Offerta {venue} {seller} {model}", gap=8, h=24, sv="fixed", fill="accento-tenue" if winner else None, radius=3, pad=[0, 4, 0, 4])
        ink = "testo-3" if outcome in ("esclusa", "non acquistabile") else "testo"
        cell(c, line, "Sede", venue if seller == "—" else f"{venue} · {seller}", 150, color=ink, strong=winner, size=11.5)
        cell(c, line, "Modello", model, 124, mono=True, color=ink, size=11.5)
        cell(c, line, "Classe", f"{klass} {trust}", 104, color=ink, size=11.5)
        cell(c, line, "Ingresso", fx.dec(price_in, 6), 84, mono=True, color=ink, size=11.5)
        cell(c, line, "Uscita", fx.dec(price_out, 6), 84, mono=True, color=ink, size=11.5)
        cell(c, line, "Costo", fx.dec(fx.p2_offer_cost(model, discount), 6), 88, mono=True, color=ink, size=11.5)
        result = c.row(line, "Esito", gap=6)
        ink2, style = colors[outcome]
        c.text(result, "Esito", outcome, size=11.5, lh=15, color=ink2, style=style)
        if reason:
            c.text(result, "Motivo", REASONS[reason], size=11, lh=15, color="testo-3")
    cap = c.row(box, "Riga tetto", gap=8, h=24, sv="fixed", fill="tetto-tenue", radius=3, pad=[0, 8, 0, 8])
    c.rect(cap, "Segno", 3, 14, "tetto")
    c.text(cap, "Testo", f"Tetto: listino OpenRouter di grok-4.7, {fx.dec(fx.P2_CAP, 6)} $ stimati. Ingresso, uscita e costo della vincitrice stanno sotto.", size=11.5, lh=15, color="tetto")
    chain = c.col(box, "Catena di acquisto", gap=3, pad=[6, 0, 0, 0])
    c.text(chain, "Titolo", "ACQUISTO E RIPRISTINO", font="dati", size=9.5, lh=12, color="testo-3", tracking="4%")
    steps = (
        ("Parte 2 · Punta", [("Surplus · venice · grok-4.7", "riuscito", "9,4 s")], fx.P2_PAID),
        ("Parte 1 · Medio", [("Surplus · bedrock · claude-sonnet-5.5", "503 no_healthy_sellers", "1,2 s"), ("OpenRouter · deepseek-v4-pro, riserva", "riuscito", "6,8 s")], fx.P1_PAID),
    )
    for title, attempts, paid in steps:
        line = c.row(chain, f"Catena {title}", gap=8)
        c.text(line, "Parte", title, size=11.5, lh=16, style="SemiBold", w=110)
        for index, (target, result, time) in enumerate(attempts):
            if index:
                c.icon(line, "arrow", "testo-3", size=12)
            c.text(line, "Destinazione", target, size=11.5, lh=16)
            failed = result != "riuscito"
            c.text(line, "Esito", result, font="dati" if failed else "ui", size=10.5 if failed else 11.5, lh=16, color="attenzione" if failed else "ok", style=None if failed else "SemiBold")
            c.text(line, "Tempo", time, font="dati", size=10, lh=16, color="testo-3")
        c.spacer(line)
        c.text(line, "Pagato", f"{fx.dec(paid, 6)} $", font="dati", size=10.5, lh=16)
    restore = c.row(chain, "Ripristino", gap=8)
    c.text(restore, "Parte", "Ripristino", size=11.5, lh=16, style="SemiBold", w=110)
    c.text(restore, "Testo", f"9 segnaposto in una sola passata, 0 orfani, nessuna parte mancante · registro: 3 righe in {fx.LEDGER_FILE}, senza valori", size=11.5, lh=16, color="testo-2")


def detail(c: Canvas, row: int) -> None:
    box = c.col(row, "Dettaglio richiesta", gap=10, pad=12, fill="pannello", stroke="bordo", radius=4, sv="fill")
    head = c.row(box, "Intestazione", gap=8)
    c.text(head, "ID", fx.DETAIL_ID, font="dati", size=18, lh=24)
    tag(c, head, "Attenzione", "consegnata con ripiego", name="Esito")
    tag(c, head, "Ok", "acquisto reale", name="Modalità")
    c.spacer(head)
    button(c, head, "Apri il lavoro")
    button(c, head, "Esporta per il DPO")
    c.text(box, "Contesto", f"{fx.DETAIL_AGENT} · {fx.DETAIL_TEAM} · 4 nov 2026, {fx.DETAIL_TIME} · preset {fx.DETAIL_PRESET} · {fx.DETAIL_ATTACHMENT} · motore {fx.PRIVACY_MODE}", size=12, lh=16, color="testo-2", fill_width=True)
    journey(c, box)
    mid = c.row(box, "Riga dati", gap=12, cross="min", h=208, sv="fixed")
    covered_data(c, mid)
    parts_panel(c, mid)
    totals_panel(c, mid)
    auction(c, box)


def a02_requests(c: Canvas, x: float, y: float, name: str = "A02 Richieste — Chiaro") -> int:
    frame = board(c, name, x, y)
    bar, content = shell(c, frame, "Richieste")
    segmented(c, bar, "Livello", ("Tutti", "Punta", "Medio", "Base"), "Tutti")
    dropdown(c, bar, "Preset", "tutti")
    dropdown(c, bar, "Fornitore", "tutti")
    dropdown(c, bar, "Periodo", "oggi, 4 nov")
    search = c.row(bar, "Cerca", gap=6, h=28, sv="fixed", sh="fixed", w=210, fill="pannello", stroke="bordo", radius=4, pad=[0, 10, 0, 10])
    c.text(search, "Segnaposto", "Cerca per ID richiesta", size=12, lh=16, color="testo-3")
    c.spacer(bar)
    simulated_tag(c, bar)
    c.text(bar, "Nota", "prove simulate marcate e fuori dai totali", size=11.5, lh=16, color="testo-3")
    button(c, bar, "Esporta per il DPO", "Primario")
    body = c.row(content, "Elenco e dettaglio", gap=12, sv="fill", cross="min")
    request_list(c, body)
    detail(c, body)
    return frame


# ------------------------------------------------------------------ A03 Fornitori e fiducia

VENUE_COLUMNS = (("Sede", 150), ("Ruolo", 132), ("Voto", 74), ("Controparte", 70), ("DPA e SCC", 62), ("Residenza UE", 74), ("Modello verificato", 96),
                 ("Continuità", 104), ("Prova giornaliera", 138), ("Disponibilità", 110), ("Sconti", 76), ("Parti 30 g", 64), ("Stato", 0))


def criterion(c: Canvas, parent: int, value: Optional[bool], width: float, name: str) -> None:
    holder = c.row(parent, name, gap=0, sh="fixed", w=width)
    c.instance("Criterio", holder, name="Criterio", props={"Esito": {True: "Sì", False: "No", None: "Nd"}[value]})


def venue_table(c: Canvas, row: int) -> None:
    box = panel(c, row, "Sedi e criteri", "Sedi e criteri di fiducia", "voto da 0 a 1, criteri registrati per sede", gap=4, sv="hug")
    table_head(c, box, VENUE_COLUMNS)
    for venue in fx.VENUE_TABLE:
        line = c.row(box, f"Sede {venue.name}", gap=8, h=38, sv="fixed", stroke="bordo", sides=(0, 0, 1, 0))
        cell(c, line, "Sede", venue.name, 150, strong=True)
        cell(c, line, "Ruolo", venue.role, 132, color="testo-2", size=11.5)
        cell(c, line, "Voto", venue.trust, 74, mono=True)
        criterion(c, line, venue.identified, 70, "Controparte")
        criterion(c, line, venue.dpa, 62, "DPA")
        criterion(c, line, venue.eu, 74, "Residenza UE")
        cell(c, line, "Verificato", venue.verified, 96, size=11.5)
        cell(c, line, "Continuità", venue.continuity, 104, color="testo-2", size=11.5)
        cell(c, line, "Prova", venue.probe, 138, size=11.5, color="attenzione" if "scadute" in venue.probe or "fallita" in venue.probe else "testo")
        cell(c, line, "Disponibilità", venue.availability, 110, color="testo-2", size=11.5)
        cell(c, line, "Sconti", venue.discount, 76, size=11.5)
        cell(c, line, "Parti", venue.parts, 64, mono=True)
        tone = "Ok" if venue.state == "attiva" else "Neutro"
        tag(c, line, tone, venue.state)
    ref = c.row(box, "Sedi di riferimento", gap=8, h=34, sv="fixed", fill="pannello-2", radius=3, pad=[0, 8, 0, 8])
    c.text(ref, "Titolo", "Sedi di solo riferimento", size=12, lh=16, style="SemiBold", w=142)
    c.text(ref, "Elenco", " · ".join(fx.REFERENCE_VENUES), size=12, lh=16, color="testo-2")
    c.spacer(ref)
    c.text(ref, "Regola", "solo prezzi in quotazione · non acquistabili · voto 0,00 · non vincono mai", size=11.5, lh=16, color="testo-3")


def discounts(c: Canvas, row: int) -> None:
    box = panel(c, row, "Sconti del giorno", "Sconti del giorno per modello", "migliore offerta trusted sul listino", w=560, gap=3)
    table_head(c, box, (("Livello", 56), ("Modello", 128), ("Listino in · out $/1k", 132), ("Offerta trusted", 132), ("Sconto", 0)))
    for model in fx.MODELS:
        line = c.row(box, f"Modello {model.model}", gap=8, h=24, sv="fixed")
        chip = c.row(line, "Livello", gap=0, sh="fixed", w=56)
        c.instance("Livello", chip, name="Livello", props={"Livello": model.tier})
        cell(c, line, "Modello", model.model, 128, mono=True, size=11.5)
        cell(c, line, "Listino", f"{fx.dec(model.list_in, 6)} · {fx.dec(model.list_out, 6)}", 132, mono=True, color="testo-2", size=11)
        cell(c, line, "Offerta", f"{fx.dec(fx.discounted(model.list_in, model.discount), 6)} · {fx.dec(fx.discounted(model.list_out, model.discount), 6)}", 132, mono=True, size=11)
        cell(c, line, "Sconto", f"{model.discount}%", 44, mono=True, color="ok", size=11.5)


def sellers(c: Canvas, row: int) -> None:
    box = panel(c, row, "Venditori Surplus", "Venditori Surplus visti", "trusted, prova del 4 nov", w=380, gap=4)
    table_head(c, box, (("Venditore", 84), ("Parti 30 g", 64), ("Prova", 96), ("Ultima", 0)))
    for seller, parts, state, last in fx.SELLERS:
        line = c.row(box, f"Venditore {seller}", gap=8, h=26, sv="fixed")
        cell(c, line, "Venditore", seller, 84, mono=True, size=11.5)
        cell(c, line, "Parti", fx.num(parts), 64, mono=True, color="testo-2", size=11.5)
        holder = c.row(line, "Prova", gap=0, sh="fixed", w=96)
        tag(c, holder, "Ok" if state == "verificato" else "Attenzione", state)
        cell(c, line, "Ultima", last, 84, mono=True, color="testo-3", size=11)
    c.text(box, "Non trusted", "Non trusted: 12 venditori, 3 verificati, 1 prova fallita (modello dichiarato diverso). Ammessi solo con risparmio-massimo.", size=11.5, lh=15, color="testo-2", fill_width=True)


def presets(c: Canvas, row: int) -> None:
    box = panel(c, row, "Preset per team", "Preset per team", "voto minimo", gap=4)
    table_head(c, box, (("Team", 104), ("Agente", 100), ("Preset", 112), ("Voto", 0)))
    for team, preset, trust, agent in fx.TEAM_PRESETS:
        line = c.row(box, f"Team {team}", gap=8, h=24, sv="fixed")
        cell(c, line, "Team", team, 104, strong=True, size=11.5)
        cell(c, line, "Agente", agent, 100, color="testo-2", size=11.5)
        cell(c, line, "Preset", preset, 112, mono=True, size=11)
        cell(c, line, "Voto", trust, 48, mono=True, size=11)
    legend = c.col(box, "Preset", gap=2, pad=[6, 0, 0, 0], stroke="bordo", sides=(1, 0, 0, 0))
    for name, threshold, what in fx.PRESETS:
        c.text(legend, f"Preset {name}", f"{name} · {threshold}: {what}", size=11, lh=15, color="testo-2", fill_width=True)


def a03_venues(c: Canvas, x: float, y: float, name: str = "A03 Fornitori e fiducia — Chiaro") -> int:
    frame = board(c, name, x, y)
    bar, content = shell(c, frame, "Fornitori e fiducia")
    c.text(bar, "Prova", "Prova giornaliera: 04/11 06:10 · prossima 05/11 06:10", font="dati", size=11, lh=14, color="testo-2")
    button(c, bar, "Ripeti la prova")
    dropdown(c, bar, "Livello", "tutti")
    dropdown(c, bar, "Modello", "tutti")
    c.spacer(bar)
    c.text(bar, "Sedi", "Sedi attive 3 di 4 · 6 di solo riferimento", size=11.5, lh=16, color="testo-3")
    button(c, bar, "Esporta per il DPO")
    top = c.row(content, "Strumenti", gap=12, h=112, sv="fixed", cross="min")
    instrument(c, top, "Sedi acquistabili", "oggi", "3 di 4", "OpenRouter UE richiede il piano Business")
    instrument(c, top, "Prova giornaliera", "04/11 06:10", "21 superate", "1 fallita · 2 scadute da 27 ore", value_color="testo")
    instrument(c, top, "Disponibilità", "mercati Surplus", "60–92%", "uptime dei mercati di punta: sotto soglia si passa alla riserva")
    instrument(c, top, "Sconto migliore", "trusted, oggi", "78%", "claude-sonnet-5.5 · listino 0,002 / 0,010 $ per 1k")
    instrument(c, top, "Ripieghi", "30 giorni", f"{fx.num(fx.FALLBACK_TOTAL)} · {fx.share(fx.FALLBACK_TOTAL, fx.PARTS)}", "parti passate a OpenRouter")
    mid = c.row(content, "Tabella sedi", gap=12, sv="hug", cross="min")
    venue_table(c, mid)
    low = c.row(content, "Sconti, venditori, preset", gap=12, sv="fill", cross="min")
    discounts(c, low)
    sellers(c, low)
    presets(c, low)
    return frame


# ------------------------------------------------------------------ A04 Agenti e lavori

AGENT_COLUMNS = (("Agente e compito", 206), ("Team", 96), ("Preset · voto", 144), ("Richieste", 52), ("Costo", 64), ("Budget 30 g", 104), ("Stato", 0))
LEFT_W = 800


def agents_table(c: Canvas, row: int) -> None:
    box = panel(c, row, "Agenti configurati", "Agenti configurati", "6 agenti · budget su 30 giorni", w=LEFT_W, gap=3, sv="hug")
    table_head(c, box, AGENT_COLUMNS)
    for agent in fx.AGENTS:
        line = c.row(box, f"Agente {agent.name}", gap=8, h=44, sv="fixed", stroke="bordo", sides=(0, 0, 1, 0))
        who = c.col(line, "Agente", gap=1, sh="fixed", w=206)
        c.text(who, "Nome", agent.name, size=12.5, lh=16, style="SemiBold")
        c.text(who, "Compito", agent.task, size=11, lh=14, color="testo-3")
        cell(c, line, "Team", agent.team, 96, color="testo-2", size=11.5)
        cell(c, line, "Preset", f"{agent.preset} · {agent.trust_min}", 144, mono=True, size=11)
        cell(c, line, "Richieste", fx.num(agent.requests), 52, mono=True)
        cell(c, line, "Costo", fx.usd(agent.cost), 64, mono=True, size=11)
        budget = c.col(line, "Budget", gap=3, sh="fixed", w=104)
        ratio = agent.cost / agent.budget
        meter(c, budget, 104, ratio, h=4, fill="attenzione-segno" if ratio > D("0.8") else "accento", ceiling=False)
        c.text(budget, "Quota", f"{fx.pct(agent.cost, agent.budget)} di {fx.usd(agent.budget, 0)}", font="dati", size=10, lh=13, color="testo-2")
        tag(c, line, "Ok" if agent.status == "attivo" else "Neutro", agent.status)


def approvals(c: Canvas, row: int) -> None:
    box = panel(c, row, "Approvazioni", "In attesa di approvazione", "3", w=360, gap=8)
    tones = {"Azione": "Info", "Budget": "Attenzione", "Fornitore": "Neutro"}
    for kind, title, context, agent, amount, ask in fx.APPROVALS:
        item = c.col(box, f"Approvazione {kind}", gap=5, fill="pannello-2", radius=4, pad=[10, 10, 10, 12], stroke="bordo")
        head = c.row(item, "Testa", gap=8)
        tag(c, head, tones[kind], kind.lower(), name="Tipo")
        c.text(head, "Agente", f"agente {agent}", size=11.5, lh=16, color="testo-3")
        c.spacer(head)
        c.text(head, "Importo", amount, font="dati", size=11, lh=16)
        c.text(item, "Titolo", title, size=12.5, lh=17, style="SemiBold", fill_width=True)
        c.text(item, "Contesto", context, size=11.5, lh=15, color="testo-2", fill_width=True)
        actions = c.row(item, "Azioni", gap=8)
        button(c, actions, ask, "Primario")
        button(c, actions, "Rifiuta")


def jobs(c: Canvas, row: int) -> None:
    box = panel(c, row, "Lavori in corso", "Lavori in corso", f"{len(fx.JOBS_RUNNING)} · {fx.num(fx.JOBS_DONE_30D)} conclusi in 30 giorni", w=LEFT_W, gap=4)
    table_head(c, box, (("Agente", 112), ("Lavoro", 270), ("Avanzamento", 178), ("Richieste", 58), ("Costo", 52), ("Stato", 0)))
    progress = {"bozza 2 di 3": D("0.66"), "clausole 9 di 14": D("0.64"), "38 di 52": D("0.73"), "foglio 3 di 4": D("0.75"), "7 di 12": D("0.58")}
    for agent, title, step, requests, cost in fx.JOBS_RUNNING:
        line = c.row(box, f"Lavoro {title}", gap=8, h=34, sv="fixed", stroke="bordo", sides=(0, 0, 1, 0))
        cell(c, line, "Agente", agent, 112, strong=True, size=11.5)
        cell(c, line, "Lavoro", title, 270, size=11.5)
        bar = c.row(line, "Avanzamento", gap=8, sh="fixed", w=178)
        meter(c, bar, 64, progress[step], h=4, ceiling=False)
        c.text(bar, "Passo", step, font="dati", size=10, lh=13, color="testo-2")
        cell(c, line, "Richieste", str(requests), 58, mono=True)
        cell(c, line, "Costo", cost, 52, mono=True)
        tag(c, line, "Info", "in corso")


def history(c: Canvas, row: int) -> None:
    box = panel(c, row, "Storico", "Storico delle decisioni", "3 giorni", gap=4)
    for when, what, who, outcome in fx.JOBS_HISTORY:
        line = c.col(box, f"Decisione {what}", gap=1, stroke="bordo", sides=(0, 0, 1, 0), pad=[4, 0, 6, 0])
        head = c.row(line, "Testa", gap=8)
        c.text(head, "Quando", when, font="dati", size=10.5, lh=14, color="testo-3")
        c.spacer(head)
        tag(c, head, "Ok" if outcome == "approvato" else "Critico", outcome)
        c.text(line, "Cosa", what, size=12, lh=16, fill_width=True)
        c.text(line, "Chi", f"deciso da {who}", size=11, lh=14, color="testo-3")


def a04_agents(c: Canvas, x: float, y: float, name: str = "A04 Agenti e approvazioni — Chiaro") -> int:
    frame = board(c, name, x, y)
    bar, content = shell(c, frame, "Agenti e lavori")
    segmented(c, bar, "Stato", ("Tutti", "Attivi", "In pausa"), "Tutti")
    dropdown(c, bar, "Team", "tutti")
    c.spacer(bar)
    c.text(bar, "Budget", f"Budget su 30 giorni: {fx.usd(fx.AGENT_COST)} di {fx.usd(fx.BUDGET_TOTAL)} · {fx.pct(fx.AGENT_COST, fx.BUDGET_TOTAL)}", size=11.5, lh=16, color="testo-3")
    button(c, bar, "Nuovo agente", "Primario")
    top = c.row(content, "Strumenti", gap=12, h=104, sv="fixed", cross="min")
    instrument(c, top, "Agenti", "configurati", "6", "5 attivi · Traduzioni in pausa")
    instrument(c, top, "Lavori in corso", "adesso", str(len(fx.JOBS_RUNNING)), f"{sum(j[3] for j in fx.JOBS_RUNNING)} richieste finora")
    instrument(c, top, "In attesa", "approvazioni", str(len(fx.APPROVALS)), "un'azione, un budget, un fornitore", value_color="attenzione")
    instrument(c, top, "Conclusi", "30 giorni", fx.num(fx.JOBS_DONE_30D), "lavori consegnati dagli agenti")
    instrument(c, top, "Budget usato", "30 giorni", fx.pct(fx.AGENT_COST, fx.BUDGET_TOTAL), f"{fx.usd(fx.AGENT_COST)} di {fx.usd(fx.BUDGET_TOTAL)}")
    body = c.row(content, "Agenti e approvazioni", gap=12, sv="fill", cross="min")
    left = c.col(body, "Sinistra", gap=12, sh="fixed", w=LEFT_W, sv="fill")
    agents_table(c, left)
    jobs(c, left)
    approvals(c, body)
    history(c, body)
    return frame


BOARDS = (
    ("A02", "Richieste", "Chiaro", a02_requests),
    ("A03", "Fornitori e fiducia", "Chiaro", a03_venues),
    ("A04", "Agenti e approvazioni", "Chiaro", a04_agents),
)
