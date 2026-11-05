#!/usr/bin/env python3
"""Direction C «Catena di montaggio»: C01 Panoramica, the line. C02-C04 in boards_c2.py."""
from __future__ import annotations

from decimal import Decimal
from typing import Dict, Optional, Sequence, Tuple

import fixtures as fx
from kit import Canvas
from parts_c import COLUMN, board, body, button, curve, figure_row, header, label, lane, place, plate, section_title, side_tabs, tag, thickness

D = Decimal
TRACK_W, TRACK_H = 1008, 252
MAIN_Y = 125
TIER_Y = {"punta": 60, "medio": 125, "base": 190}
VENUE_Y = {"surplus-trusted": 72, "surplus-untrusted": 128, "openrouter": 170}
EU_Y = 212


def plates(c: Canvas, parent: int, states: Optional[Dict[int, str]] = None, signs: Optional[Sequence[Tuple[str, str, str, str, str]]] = None) -> int:
    states = states or {}
    row = c.row(parent, "Targhe", gap=8, cross="min")
    signs = signs or (
        ("0", "Ingresso", f"{fx.num(fx.REQUESTS)} richieste", "6 agenti", "Cancello"),
        ("1", "Privacy", f"{fx.num(fx.COVERED_TOTAL)} coperti", "0 in chiaro", "Normale"),
        ("2", "Divisione", f"{fx.num(fx.PARTS)} parti", "1,59 per richiesta", "Normale"),
        ("3", "Livello", "3 livelli", "Punta, Medio, Base", "Normale"),
        ("4", "Asta", "sotto il tetto", "voto per preset", "Cancello"),
        ("5", "Acquisto", fx.usd(fx.PAID_TOTAL), f"{fx.num(fx.FALLBACK_TOTAL)} ripieghi", "Normale"),
        ("6", "Ripristino", f"{fx.ORPHANS} orfano", f"{fx.PARTS_MISSING} parti mancanti", "Normale"),
        ("7", "Consegna", "ai lavori", "1 azione in attesa", "Cancello"),
    )
    for index, (number, name, value, detail, state) in enumerate(signs):  # noqa: B007
        plate(c, row, number, name, value, detail, states.get(index, state))
    return row


def feeders(c: Canvas, track: int, lit: Optional[Sequence[str]] = None) -> None:
    lit = set(lit or ())
    for index, agent in enumerate(fx.AGENTS):
        y = 30 + index * 40
        weight = thickness(agent.requests)
        paused = agent.status == "in pausa"
        color = "flusso" if agent.name in lit else ("binario-tenue" if paused else "binario")
        label(c, track, agent.name, 0, y - 28, color="testo-3" if paused else "testo-2", size=9.5)
        label(c, track, "in pausa" if paused else fx.num(agent.requests), 0, y - 16, color="testo-3", size=9.5)
        lane(c, track, f"Nastro {agent.name}", 0, 100, y, weight, color)
        curve(c, track, f"Raccordo {agent.name}", 100, y, COLUMN, MAIN_Y, weight, color)
        if agent.team == "Ufficio legale":
            place(c, "Cancello", track, 64, y - 11, name="Cancello budget")


def engine_tracks(c: Canvas, track: int, lit: Optional[Sequence[str]] = None) -> None:
    lit = set(lit or ())
    main = thickness(fx.REQUESTS)
    parts = thickness(fx.PARTS)
    flow = lambda key: "flusso" if key in lit else "binario"
    lane(c, track, "Binario richieste", COLUMN - 2, 2.5 * COLUMN, MAIN_Y, main, flow("richieste"))
    lane(c, track, "Binario parti", 2.5 * COLUMN, 3.5 * COLUMN, MAIN_Y, parts, flow("parti"))
    for tier in fx.TIERS:
        y = TIER_Y[tier.key]
        weight = thickness(tier.parts)
        color = flow(tier.key)
        if y != MAIN_Y:
            curve(c, track, f"Scambio {tier.label}", 3.5 * COLUMN, MAIN_Y, 3.5 * COLUMN + 40, y, weight, color)
            lane(c, track, f"Binario {tier.label}", 3.5 * COLUMN + 40, 640, y, weight, color)
        else:
            lane(c, track, f"Binario {tier.label}", 3.5 * COLUMN, 640, y, weight, color)
        label(c, track, f"{tier.label} · {fx.num(tier.parts)}", 3.5 * COLUMN + 46, y - 8 - weight / 2 - 10)
    c.rect(track, "Uscita asta", 4, 156, "binario", x=640, y=48)
    label(c, track, "voto minimo", 528, 6, color="testo-3", size=9.5)
    c.rect(track, "Soglia voto minimo", 3, 168, "testo-3", x=590, y=40)
    label(c, track, "tetto", 622, 6, color="sbarra", size=9.5)
    place(c, "Sbarra del tetto", track, 610, 40, name="Sbarra del tetto")
    curve(c, track, "Diramazione riferimento", 566, TIER_Y["base"], 596, 238, 2, "binario-tenue")
    lane(c, track, "Binario riferimento", 596, 626, 238, 2, "binario-tenue", dashed=True)
    c.rect(track, "Respingente", 4, 12, "binario-tenue", x=626, y=232)
    label(c, track, "6 sedi di riferimento: non acquistabili", 380, 232, color="testo-3", size=9.5)


def venue_tracks(c: Canvas, track: int, lit: Optional[Sequence[str]] = None) -> None:
    lit = set(lit or ())
    names = {"surplus-trusted": "Surplus trusted", "surplus-untrusted": "Non trusted", "openrouter": "OpenRouter"}
    for venue in fx.VENUES_USED:
        y = VENUE_Y[venue.key]
        weight = thickness(venue.parts)
        lane(c, track, f"Binario {venue.label}", 644, 800, y, weight, "flusso" if venue.key in lit else "binario")
        label(c, track, f"{names[venue.key]} {fx.num(venue.parts)}", 652, y - weight / 2 - 15)
    lane(c, track, "Binario OpenRouter UE", 644, 800, EU_Y, 2, "binario-tenue", dashed=True)
    label(c, track, "OpenRouter UE", 652, EU_Y - 16, color="testo-3")
    place(c, "Cancello", track, 772, EU_Y - 11, name="Cancello fornitore")
    curve(c, track, "Ripiego", 770, VENUE_Y["surplus-trusted"] + 8, 794, VENUE_Y["openrouter"], 2.5, "attenzione")
    label(c, track, f"{fx.num(fx.FALLBACK_TOTAL)} ripieghi", 700, VENUE_Y["openrouter"] + 6, color="attenzione")
    c.rect(track, "Raccolta", 4, 116, "binario", x=800, y=64)
    lane(c, track, "Binario ripristino", 804, TRACK_W - 14, MAIN_Y, thickness(fx.REQUESTS), "flusso" if "consegna" in lit else "binario")
    c.vector(track, "Freccia", f"M{TRACK_W - 16} {MAIN_Y - 10} L{TRACK_W} {MAIN_Y} L{TRACK_W - 16} {MAIN_Y + 10} Z", fill="binario", x=0, y=0)
    place(c, "Cancello", track, 922, MAIN_Y - 11, name="Cancello azione")
    label(c, track, "ai lavori", 940, MAIN_Y + 14, color="testo-2")


def tokens(c: Canvas, track: int) -> None:
    spots = {3: (3.5 * COLUMN - 6, MAIN_Y - 6), 4: (560, TIER_Y["punta"] - 6), 5: (694, VENUE_Y["surplus-trusted"] - 6)}
    for rid, station in fx.IN_FLIGHT_AT.items():
        x, y = spots[station]
        place(c, "Collo", track, x, y, props={"Stato": "In lavorazione"}, name=f"Collo {rid}")


def legend(c: Canvas, parent: int) -> None:
    row = c.row(parent, "Legenda", gap=16)
    c.text(row, "Spessore", "Spessore dei binari = volume del periodo, 1 px ogni 550 richieste o parti", size=11, lh=14, color="testo-3")
    c.spacer(row)
    item = c.row(row, "Legenda collo", gap=6, sh="hug")
    c.instance("Collo", item, name="Collo", props={"Stato": "In lavorazione"})
    c.text(item, "Testo", "richiesta in lavorazione", size=11, lh=14, color="testo-2")
    item = c.row(row, "Legenda cancello", gap=6, sh="hug")
    c.instance("Cancello", item, name="Cancello")
    c.text(item, "Testo", "serve un'approvazione", size=11, lh=14, color="testo-2")
    item = c.row(row, "Legenda tetto", gap=6, sh="hug")
    bar = c.frame(item, "Sbarra", w=24, h=6, sh="fixed", sv="fixed")
    for index in range(4):
        c.rect(bar, f"Blocco {index}", 6, 6, "sbarra" if index % 2 == 0 else "piastra", x=index * 6, y=0)
    c.text(item, "Testo", "tetto: listino OpenRouter", size=11, lh=14, color="testo-2")


def synoptic(c: Canvas, main: int, *, title: str, meta: str, states: Optional[Dict[int, str]] = None, lit: Sequence[str] = (), with_tokens: bool = True,
             signs: Optional[Sequence[Tuple[str, str, str, str, str]]] = None) -> Tuple[int, int]:
    box = c.col(main, "Sinottico", gap=10, pad=16, fill="piastra", stroke="bordo-forte", radius=4)
    section_title(c, box, title, meta)
    plates(c, box, states, signs)
    track = c.frame(box, "Binari", w=TRACK_W, h=TRACK_H, sh="fixed", sv="fixed")
    feeders(c, track, lit)
    engine_tracks(c, track, lit)
    venue_tracks(c, track, lit)
    if with_tokens:
        tokens(c, track)
    legend(c, box)
    return box, track


GATES = (  # station index, title, detail
    (0, "Budget · Ufficio legale", "da 350 $ a 450 $ su 30 giorni · usati 296,75 $"),
    (4, "Fornitore · OpenRouter UE", "preset eu-only per l'Ufficio legale · piano Business, commissione 8%"),
    (7, "Azione · preventivo 2026/412", "invio al cliente C-0187 · totale 18.400,00 €"),
)
RECENT = (("RQ-1104-0350", 5, "Ripiego", "consegnata"), ("RQ-1104-0349", 1, "Fermo", "fermata: OCR"))


def line_now(c: Canvas, main: int) -> int:
    box = c.col(main, "Sulla linea adesso", gap=4, pad=[14, 16, 14, 16], fill="piastra", stroke="bordo-forte", radius=4, sv="fill")
    section_title(c, box, "Sulla linea adesso e ai cancelli", f"{fx.IN_FLIGHT} richieste · 3 approvazioni · 2 appena uscite")
    for rid, station in fx.IN_FLIGHT_AT.items():
        progress_row(c, box, rid, fx.ROW_BY_ID[rid].agent, station, "In lavorazione", f"in {fx.STATIONS[station].lower()}")
    for rid, station, state, text in RECENT:
        progress_row(c, box, rid, fx.ROW_BY_ID[rid].agent, station, state, text)
    for station, title, detail in GATES:
        gate_row(c, box, station, title, detail)
    return box


def progress_row(c: Canvas, parent: int, head: str, sub: str, station: int, state: str, end: str) -> int:
    """One request against the eight columns of the line: travelled path, token at its station, the rest still ahead."""
    row = c.frame(parent, f"Riga {head}", w=TRACK_W, h=30, sh="fixed", sv="fixed", fill="piastra-2", radius=3)
    who = c.col(row, "Chi", gap=0, sh="fixed", w=COLUMN - 8)
    c.set(who, x=8, y=1)
    c.text(who, "Titolo", head, font="targa", size=12, lh=14, tracking="3%")
    c.text(who, "Dettaglio", sub, size=10.5, lh=13, color="testo-2")
    colors = {"In lavorazione": "flusso", "Ripiego": "attenzione", "Fermo": "critico"}
    start, end_x = COLUMN + 8, (station + 0.5) * COLUMN
    if state == "Ripiego":
        end_x = 7 * COLUMN - 10
    c.rect(row, "Percorso fatto", round(end_x - start, 1), 4, colors[state] if state != "Ripiego" else "flusso", x=start, y=13, radius=2)
    if end_x < 7 * COLUMN - 10:
        c.rect(row, "Percorso da fare", round(7 * COLUMN - 10 - end_x, 1), 2, "binario-tenue", x=end_x, y=14)
    marker = (5.5 * COLUMN) if state == "Ripiego" else end_x
    place(c, "Collo", row, marker - 6, 9, props={"Stato": state}, name="Collo")
    text = c.text(row, "Stazione", end, font="targa", size=11, lh=14, color=colors[state], tracking="4%", upper=True)
    c.set(text, x=7 * COLUMN, y=8)
    return row


def gate_row(c: Canvas, parent: int, station: int, title: str, detail: str) -> int:
    row = c.row(parent, f"Cancello {title}", gap=12, h=32, sv="fixed", fill="cancello-tenue", radius=3, pad=[0, 4, 0, 8])
    c.instance("Cancello", row, name="Cancello")
    text = c.col(row, "Testo", gap=0)
    c.text(text, "Titolo", title, size=12.5, lh=15, style="SemiBold")
    c.text(text, "Dettaglio", detail, size=11, lh=14, color="testo-2")
    c.text(row, "Stazione", f"stazione {station} · {fx.STATIONS[station].lower()}", font="targa", size=11, lh=14, color="testo-2", tracking="4%", upper=True)
    button(c, row, "Decidi", "Cancello")
    return row


def side_spend(c: Canvas, side: int) -> None:
    content = side_tabs(c, side, "Spesa")
    hero = c.col(content, "Spesa", gap=2)
    c.text(hero, "Valore", fx.usd(fx.PAID_TOTAL), size=36, lh=42, style="SemiBold")
    c.text(hero, "Etichetta", f"pagati contro {fx.usd(fx.LIST_TOTAL)} di listino OpenRouter", size=12.5, lh=17, color="testo-2")
    meter = c.frame(content, "Misuratore", w=324, h=14, sh="fixed", sv="fixed")
    c.rect(meter, "Traccia", 312, 10, "piastra-3", x=0, y=2, radius=2)
    c.rect(meter, "Pagato", round(312 * float(fx.PAID_TOTAL / fx.LIST_TOTAL), 1), 10, "flusso", x=0, y=2, radius=2)
    c.rect(meter, "Miglior endpoint", 2, 14, "testo-3", x=round(312 * float(fx.BEST_TOTAL / fx.LIST_TOTAL) - 2, 1), y=0)
    for index in range(2):
        c.rect(meter, f"Tetto {index}", 6, 7, "sbarra" if index == 0 else "piastra", x=312 + 6 * index, y=0 if index == 0 else 7)
        c.rect(meter, f"Tetto {index + 2}", 6, 7, "piastra" if index == 0 else "sbarra", x=312 + 6 * index, y=7 if index == 0 else 0)
    figure_row(c, content, "Risparmio sul listino OpenRouter", f"{fx.usd(fx.SAVE_LIST)} · {fx.pct(fx.SAVE_LIST, fx.LIST_TOTAL)}")
    figure_row(c, content, "Risparmio sul miglior endpoint", f"{fx.usd(fx.SAVE_BEST)} · {fx.pct(fx.SAVE_BEST, fx.BEST_TOTAL)}")
    tiers = c.col(content, "Per livello", gap=6)
    section_title(c, tiers, "Per livello", "risparmio sul miglior endpoint")
    for tier in fx.TIERS:
        line = c.row(tiers, f"Livello {tier.label}", gap=8)
        c.instance("Livello", line, name="Livello", props={"Livello": tier.label})
        c.text(line, "Pagato", f"{fx.usd(tier.paid)} di {fx.usd(tier.list_cost)}", size=12, lh=16, color="testo-2", tnum=True)
        c.spacer(line)
        negative = tier.save_best < 0
        c.text(line, "Miglior endpoint", fx.usd(tier.save_best), size=12.5, lh=16, style="SemiBold", color="critico" if negative else "testo", tnum=True)
    alerts = c.col(content, "Avvisi", gap=0)
    section_title(c, alerts, "Avvisi", f"{len(fx.ALERTS)} aperti")
    tones = {"warning": "Attenzione", "critical": "Critico", "info": "Info"}
    for tone, title, text in fx.ALERTS_SHORT:
        c.instance("Riga avviso", alerts, name=f"Avviso {title}", props={"Tono": tones[tone], "Titolo": title.upper(), "Testo": text}, sizingH="fill")
    recs = c.col(content, "Raccomandazioni", gap=6)
    section_title(c, recs, "Raccomandazioni dell'AI manager", "proposte")
    for title, text, effect in fx.RECOMMENDATIONS_SHORT:
        item = c.col(recs, f"Proposta {title}", gap=1, pad=[6, 8, 6, 8], fill="piastra-2", radius=3)
        c.text(item, "Titolo", title, size=12, lh=16, style="SemiBold")
        c.text(item, "Testo", f"{text} {effect}", size=11.5, lh=15, color="testo-2", fill_width=True)


def c01_overview(c: Canvas, x: float, y: float, name: str = "C01 Panoramica — Chiaro") -> int:
    frame = board(c, name, x, y)
    header(c, frame, "Linea")
    main, side = body(c, frame)
    synoptic(c, main, title="Linea delle richieste", meta=f"{fx.PERIOD} · {fx.num(fx.REQUESTS)} richieste · {fx.num(fx.PARTS)} parti")
    line_now(c, main)
    side_spend(c, side)
    return frame


BOARDS = (("C01", "Panoramica", "Chiaro", c01_overview),)
