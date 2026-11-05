#!/usr/bin/env python3
"""Direction A «Torre di controllo»: A01 Panoramica. A02-A04 in boards_a2.py."""
from __future__ import annotations

from decimal import Decimal
from typing import Dict

import fixtures as fx
from kit import Canvas
from parts_a import board, button, dropdown, key_value, legend_item, meter, panel, segmented, shell, simulated_tag, strip, strip_header, tag

D = Decimal
INSTRUMENT_W = 272 - 24  # inner width of an instrument panel


def command_bar_overview(c: Canvas, bar: int) -> None:
    segmented(c, bar, "Periodo", ("Oggi", "7 giorni", "30 giorni", "Personalizzato"), "30 giorni")
    c.text(bar, "Intervallo", fx.PERIOD_RANGE, font="dati", size=11, lh=14, color="testo-2")
    dropdown(c, bar, "Team", "tutti")
    dropdown(c, bar, "Preset", "tutti")
    c.spacer(bar)
    mode = c.row(bar, "Modalità", gap=6, sh="hug")
    tag(c, mode, "Ok", "acquisti reali", name="Acquisti reali")
    simulated_tag(c, mode)
    c.text(mode, "Esclusa", "1 prova esclusa dai totali", size=11.5, lh=16, color="testo-3")
    c.text(bar, "Motore privacy", f"Pseudonimizzazione: {fx.PRIVACY_MODE}", size=11.5, lh=16, color="testo-3")
    button(c, bar, "Esporta per il DPO")


def instrument_spend(c: Canvas, row: int) -> None:
    box = panel(c, row, "Strumento spesa", "Spesa contro il listino", "USD · 30 giorni", gap=8)
    value = c.row(box, "Valore", gap=6, cross="baseline")
    c.text(value, "Pagato", fx.usd(fx.PAID_TOTAL), size=26, lh=32, style="SemiBold")
    c.text(value, "Etichetta", "pagato", size=12, lh=16, color="testo-2")
    meter(c, box, INSTRUMENT_W, fx.PAID_TOTAL / fx.LIST_TOTAL, best=fx.BEST_TOTAL / fx.LIST_TOTAL)
    scale(c, box, INSTRUMENT_W)
    legend = c.col(box, "Legenda", gap=2)
    line = c.row(legend, "Riga 1", gap=12)
    legend_item(c, line, "accento", f"pagato {fx.pct(fx.PAID_TOTAL, fx.LIST_TOTAL)}")
    legend_item(c, line, "testo-3", f"miglior endpoint {fx.usd(fx.BEST_TOTAL)}", w=2, h=10, radius=0)
    legend_item(c, legend, "tetto", f"100 = tetto, listino OpenRouter {fx.usd(fx.LIST_TOTAL)}", w=2, h=10, radius=0)


def scale(c: Canvas, parent: int, width: float) -> int:
    """Instrument scale under a meter: ticks every quarter of the list, labels in mono."""
    box = c.frame(parent, "Scala", w=width, h=16, sh="fixed", sv="fixed")
    for index, label in enumerate(("0", "25", "50", "75", "100")):
        x = round(width * index / 4, 1)
        c.rect(box, f"Tacca {index}", 1, 4, "bordo-forte", x=min(x, width - 1), y=0)
        text = c.text(box, f"Valore {index}", label, font="dati", size=9, lh=11, color="testo-3")
        size = c.m.call("get_node", {"id": text, "depth": 0})["width"]
        c.set(text, x=max(0.0, min(x - size / 2, width - size)), y=5)
    return box


def instrument_savings(c: Canvas, row: int) -> None:
    box = panel(c, row, "Strumento risparmio", "Risparmio", "due basi", gap=6)
    for label, amount, base in (("sul listino OpenRouter", fx.SAVE_LIST, fx.LIST_TOTAL), ("sul miglior endpoint OpenRouter", fx.SAVE_BEST, fx.BEST_TOTAL)):
        block = c.col(box, f"Base {label}", gap=0)
        head = c.row(block, "Testa", gap=8, main="spaceBetween")
        c.text(head, "Base", label, size=12, lh=16, color="testo-2")
        c.text(head, "Quota", fx.pct(amount, base), font="dati", size=11.5, lh=16, color="ok")
        c.text(block, "Importo", fx.usd(amount), size=21, lh=26, style="SemiBold")


def instrument_coverage(c: Canvas, row: int) -> None:
    box = panel(c, row, "Strumento copertura", "Copertura dei dati", "pseudonimizzazione", gap=8)
    pair = c.row(box, "Valori", gap=16, cross="min")
    left = c.col(pair, "Coperti", gap=0)
    c.text(left, "Numero", fx.num(fx.COVERED_TOTAL), size=26, lh=32, style="SemiBold")
    c.text(left, "Etichetta", "dati coperti", size=12, lh=16, color="testo-2")
    right = c.col(pair, "In chiaro", gap=0, sh="hug")
    zero = c.row(right, "Zero", gap=6, sh="hug")
    c.text(zero, "Numero", str(fx.LEFT_IN_CLEAR), size=26, lh=32, style="SemiBold", color="ok")
    mark = c.frame(zero, "Segno", w=18, h=18, sh="fixed", sv="fixed", radius=9, fill="ok-tenue", layout="h", main="center")
    c.icon(mark, "check", "ok", size=12, weight=1.8)
    c.text(right, "Etichetta", "usciti in chiaro", size=12, lh=16, color="testo-2")
    c.text(box, "Nota", f"{fx.STOPPED_OUTBOUND} richieste fermate dalla verifica in uscita · {fx.NOT_VALIDATED} coperti senza checksum valido", size=11, lh=15, color="testo-3", fill_width=True)


def instrument_tiers(c: Canvas, row: int) -> None:
    box = panel(c, row, "Strumento livelli", "Richieste per livello", "parti", gap=8)
    value = c.row(box, "Valore", gap=6, cross="baseline")
    c.text(value, "Richieste", fx.num(fx.REQUESTS), size=26, lh=32, style="SemiBold")
    c.text(value, "Etichetta", f"richieste · {fx.num(fx.PARTS)} parti", size=12, lh=16, color="testo-2")
    bar = c.frame(box, "Barra segmentata", w=INSTRUMENT_W, h=8, sh="fixed", sv="fixed")
    x = 0.0
    for tier in fx.TIERS:
        width = INSTRUMENT_W * tier.parts / fx.PARTS - 2
        c.rect(bar, f"Segmento {tier.label}", round(width, 1), 8, f"livello-{tier.key}", radius=4, x=round(x, 1), y=0)
        x += width + 2
    legend = c.row(box, "Legenda", gap=10)
    for tier in fx.TIERS:
        legend_item(c, legend, f"livello-{tier.key}", f"{tier.label} {fx.num(tier.parts)}", w=8, h=8, radius=4)


def instrument_fallbacks(c: Canvas, row: int) -> None:
    box = panel(c, row, "Strumento ripieghi", "Ripieghi su OpenRouter", fx.share(fx.FALLBACK_TOTAL, fx.PARTS), gap=6)
    value = c.row(box, "Valore", gap=6, cross="baseline")
    c.text(value, "Numero", fx.num(fx.FALLBACK_TOTAL), size=26, lh=32, style="SemiBold")
    c.text(value, "Etichetta", "parti passate alla riserva", size=12, lh=16, color="testo-2")
    reasons = c.col(box, "Motivi", gap=2)
    biggest = max(count for _, _, count in fx.FALLBACKS)
    for label, _code, count in fx.FALLBACKS:
        line = c.row(reasons, f"Motivo {label}", gap=8)
        c.text(line, "Conteggio", fx.num(count), font="dati", size=10.5, lh=13, color="testo-2", w=26, align="right")
        lane = c.frame(line, "Corsia", w=48, h=4, sh="fixed", sv="fixed", fill="traccia", radius=2)
        c.rect(lane, "Barra", round(48 * count / biggest, 1), 4, "attenzione-segno", radius=2, x=0, y=0)
        c.text(line, "Motivo", label, size=11, lh=13, color="testo-2")


FLOW = (  # row index in fx.ROWS, strip state, phases, tone, outcome label
    (0, "In volo", ("Fatta", "Fatta", "Attiva", "Attesa", "Attesa", "Attesa"), "Info", "in volo"),
    (1, "In volo", ("Fatta", "Fatta", "Fatta", "Attiva", "Attesa", "Attesa"), "Info", "in volo"),
    (2, "In volo", ("Fatta", "Fatta", "Fatta", "Fatta", "Attiva", "Attesa"), "Info", "in volo"),
    (3, "Ripiego", ("Fatta", "Fatta", "Fatta", "Fatta", "Ripiego", "Fatta"), "Attenzione", "ripiego"),
    (4, "Fermata", ("Errore", "Attesa", "Attesa", "Attesa", "Attesa", "Attesa"), "Critico", "fermata"),
    (5, "Consegnata", ("Fatta",) * 6, "Ok", "consegnata"),
)


def live_flow(c: Canvas, row: int) -> None:
    box = panel(c, row, "Flusso dal vivo", "Flusso dal vivo", f"{fx.IN_FLIGHT} in volo · oggi {fx.TODAY_REQUESTS} richieste, {fx.TODAY_PARTS} parti, {fx.usd(fx.TODAY_PAID)}", w=956, gap=8)
    legend = c.row(box, "Legenda fasi", gap=12)
    c.text(legend, "Fasi", "Fasi: pseudonimizzazione · divisione · livello · asta · acquisto · ripristino", size=11, lh=14, color="testo-3")
    c.spacer(legend)
    for color, label in (("accento", "fatta"), ("accento-tenue", "in corso"), ("attenzione-segno", "ripiego"), ("critico", "errore")):
        item = legend_item(c, legend, color, label, w=14, h=6)
        if label == "in corso":
            sample = c.tree(item, 1)["children"][0]["id"]
            c.bind([sample], "stroke", "accento")
            c.set(sample, strokeWeight=1, strokeAlign="inside")
    legend_item(c, legend, "tetto", "tetto", w=2, h=10, radius=0)
    strip_header(c, box)
    rack = c.col(box, "Rastrelliera", gap=4)
    for index, state, phases, tone, outcome in FLOW:
        strip(c, rack, fx.ROWS[index], state, phases, tone, outcome)


def alerts(c: Canvas, row: int) -> None:
    box = panel(c, row, "Avvisi", "Avvisi", f"{len(fx.ALERTS)} aperti", gap=6)
    tones = {"warning": "Attenzione", "critical": "Critico", "info": "Info"}
    for tone, title, text in fx.ALERTS_SHORT:
        c.instance("Riga avviso", box, name=f"Avviso {title}", props={"Tono": tones[tone], "Titolo": title, "Testo": text}, sizingH="fill")


def tier_spend(c: Canvas, row: int) -> None:
    box = panel(c, row, "Spesa per livello", "Spesa per livello", "pagato contro listino", w=400, gap=10)
    for tier in fx.TIERS:
        block = c.col(box, f"Livello {tier.label}", gap=4)
        head = c.row(block, "Testa", gap=8)
        c.instance("Livello", head, name="Livello", props={"Livello": tier.label})
        c.text(head, "Parti", f"{fx.num(tier.parts)} parti", size=12, lh=16, color="testo-2")
        c.spacer(head)
        c.text(head, "Pagato", f"{fx.usd(tier.paid)} di {fx.usd(tier.list_cost)}", font="dati", size=11, lh=16)
        meter(c, block, 376, tier.paid / tier.list_cost, best=tier.best_cost / tier.list_cost, h=5)
        foot = c.row(block, "Risparmio", gap=6)
        c.text(foot, "Listino", f"risparmio sul listino {fx.usd(tier.save_list)} ({fx.pct(tier.save_list, tier.list_cost)})", size=11, lh=14, color="testo-2")
        c.spacer(foot)
        negative = tier.save_best < 0
        if negative:
            c.icon(foot, "alert", "critico", size=11)
        c.text(foot, "Miglior endpoint", f"sul miglior endpoint {fx.usd(tier.save_best)}", size=11, lh=14, color="critico" if negative else "testo-2", style="SemiBold" if negative else None)


def venues_used(c: Canvas, row: int) -> None:
    box = panel(c, row, "Fornitori usati", "Fornitori usati", "voto di affidabilità", w=330, gap=8)
    for venue in fx.VENUES_USED:
        block = c.col(box, f"Sede {venue.label}", gap=3)
        head = c.row(block, "Testa", gap=8)
        c.text(head, "Sede", venue.label, size=12, lh=16, style="SemiBold")
        c.spacer(head)
        c.text(head, "Voto", f"voto {venue.trust}", font="dati", size=10.5, lh=14, color="testo-2")
        line = c.row(block, "Quota", gap=8)
        c.rect(line, "Barra", round(150 * venue.parts / fx.PARTS, 1) + 2, 4, "accento", radius=2)
        c.spacer(line)
        c.text(line, "Parti", f"{fx.num(venue.parts)} parti · {fx.share(venue.parts, fx.PARTS)}", font="dati", size=10.5, lh=14, color="testo-2")
    eu = c.row(box, "Sede OpenRouter UE", gap=8)
    c.text(eu, "Sede", "OpenRouter UE", size=12, lh=16, style="SemiBold", color="testo-2")
    c.spacer(eu)
    tag(c, eu, "Neutro", "richiede piano Business")


def coverage_bars(c: Canvas, row: int) -> None:
    box = panel(c, row, "Copertura per categoria", "Copertura per categoria", "0 in chiaro", w=300, gap=5)
    biggest = max(count for _, count, _ in fx.COVERAGE)
    for label, count, _bad in fx.COVERAGE:
        line = c.row(box, f"Categoria {label}", gap=8)
        c.text(line, "Categoria", label, size=11.5, lh=15, color="testo-2", w=100)
        c.rect(line, "Barra", round(96 * count / biggest, 1) + 2, 6, "accento", radius=3)
        c.spacer(line)
        c.text(line, "Conteggio", fx.num(count), font="dati", size=10.5, lh=14)


def recommendations(c: Canvas, row: int) -> None:
    box = panel(c, row, "Raccomandazioni", "Raccomandazioni dell'AI manager", "proposte", gap=6)
    actions = ("Proponi", "Segnala", "Valuta")
    for (title, text, effect), action in zip(fx.RECOMMENDATIONS_SHORT, actions):
        item = c.row(box, f"Proposta {title}", gap=10, fill="pannello-2", radius=4, pad=[7, 8, 7, 10])
        body = c.col(item, "Corpo", gap=1)
        c.text(body, "Titolo", title, size=12, lh=16, style="SemiBold")
        c.text(body, "Testo", f"{text} {effect}", size=11, lh=14, color="testo-2", fill_width=True)
        button(c, item, action, "Contorno")


def a01_overview(c: Canvas, x: float, y: float, name: str = "A01 Panoramica — Chiaro") -> int:
    frame = board(c, name, x, y)
    bar, content = shell(c, frame, "Panoramica")
    command_bar_overview(c, bar)
    row1 = c.row(content, "Strumenti", gap=12, h=166, sv="fixed", cross="min")
    for build in (instrument_spend, instrument_savings, instrument_coverage, instrument_tiers, instrument_fallbacks):
        build(c, row1)
    row2 = c.row(content, "Flusso e avvisi", gap=12, h=316, sv="fixed", cross="min")
    live_flow(c, row2)
    alerts(c, row2)
    row3 = c.row(content, "Spesa, fornitori, copertura", gap=12, sv="fill", cross="min")
    for build in (tier_spend, venues_used, coverage_bars, recommendations):
        build(c, row3)
    return frame


BOARDS = (("A01", "Panoramica", "Chiaro", a01_overview),)


def build_boards(c: Canvas, step: float) -> Dict[str, int]:
    return {code: fn(c, index * step, 0) for index, (code, _title, _mode, fn) in enumerate(BOARDS)}
