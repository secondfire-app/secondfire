#!/usr/bin/env python3
"""Direction B «Manager conversazionale»: B01 Panoramica. B02-B04 in boards_b2.py."""
from __future__ import annotations

from decimal import Decimal

import fixtures as fx
from kit import Canvas
from parts_b import ai_message, board, board_pane, button, caption_text, card, composer, conversation_pane, hbar, tag, user_message

D = Decimal
SOURCES_OVERVIEW = (
    ("1", f"Registro del motore, {fx.PERIOD_RANGE}: {fx.num(fx.REQUESTS)} righe richiesta, {fx.num(fx.PARTS)} righe parte"),
    ("2", "Copertura: conteggi per categoria, nessun valore registrato"),
)


def overview_conversation(c: Canvas, frame: int) -> None:
    pane, thread = conversation_pane(c, frame)
    ai_message(c, thread, fx.NOW_CLOCK, [
        f"Buongiorno Marta. In 30 giorni gli agenti hanno mandato {{{fx.num(fx.REQUESTS)} richieste|1}} al motore. "
        f"Hai pagato {{{fx.usd(fx.PAID_TOTAL)}|1}} contro {{{fx.usd(fx.LIST_TOTAL)}|1}} di listino OpenRouter: "
        f"{{{fx.usd(fx.SAVE_LIST)}|1}} risparmiati, il {{{fx.pct(fx.SAVE_LIST, fx.LIST_TOTAL)}|1}}. "
        f"Nessun dato è uscito in chiaro: {{{fx.num(fx.COVERED_TOTAL)}|2}} dati coperti. "
        "Da guardare: la prova giornaliera è scaduta per {2 venditori|3} Surplus, scesi a voto 0,70.",
    ], sources=SOURCES_OVERVIEW + (("3", "Prova giornaliera del 4 nov, 06:10"),), name="Resoconto")
    ai_message(c, thread, fx.NOW_CLOCK, [
        f"Alzo il voto minimo del Commerciale a 0,85? Comprerebbe solo da venditori verificati. Costo stimato {{+{fx.usd(fx.COMMERCIALE_DELTA)}|1}} su 30 giorni.",
    ], actions=(("Approva", "Primario"), ("Rifiuta", "Contorno"), ("Dettagli", "Fantasma")), gate="Proposta", name="Proposta")
    user_message(c, thread, "Perché il livello Base risparmia meno?")
    base = fx.TIER_BY_KEY["base"]
    ai_message(c, thread, fx.NOW_CLOCK, [
        f"Sul livello Base il miglior endpoint OpenRouter è costato {{{fx.usd(-base.save_best)}|1}} meno del pagato: l'asta confronta "
        "le offerte col listino di default, non col miglior endpoint. Lo segnalo al fornitore del servizio?",
    ], actions=(("Segnala", "Contorno"),), name="Risposta")
    composer(c, pane, ("Spesa per team", "Richieste fermate", "Prova giornaliera"))


def spend_card(c: Canvas, row: int) -> None:
    box = card(c, row, "Spesa e risparmio", "Spesa e risparmio", "1", w=520, gap=10)
    hero = c.col(box, "Risparmio", gap=2)
    line = c.row(hero, "Numero", gap=10, cross="baseline")
    c.text(line, "Valore", fx.usd(fx.SAVE_LIST), size=48, lh=56, style="SemiBold")
    c.text(line, "Etichetta", f"risparmiati sul listino OpenRouter · {fx.pct(fx.SAVE_LIST, fx.LIST_TOTAL)}", size=13, lh=18, color="testo-2")
    second = c.row(hero, "Seconda base", gap=8, cross="baseline")
    c.text(second, "Valore", fx.usd(fx.SAVE_BEST), size=16, lh=22, style="SemiBold")
    c.text(second, "Etichetta", f"sul miglior endpoint OpenRouter · {fx.pct(fx.SAVE_BEST, fx.BEST_TOTAL)}", size=13, lh=18, color="testo-2")
    bars = c.col(box, "Confronto", gap=8, pad=[6, 0, 0, 0])
    for label, amount, color in (("Pagato", fx.PAID_TOTAL, "petrolio"), ("Miglior endpoint", fx.BEST_TOTAL, "bordo-forte"), ("Listino OpenRouter (tetto)", fx.LIST_TOTAL, "testo-3")):
        hbar(c, bars, label, fx.usd(amount), amount / fx.LIST_TOTAL, color, width=210, label_w=172)
    caption_text(c, box, "Una sola scala, da 0 al listino. Il listino OpenRouter è il tetto: nessuna parte lo supera.")


def coverage_card(c: Canvas, row: int) -> None:
    box = card(c, row, "Copertura dei dati", "Copertura dei dati", "2", gap=10)
    zero = c.row(box, "In chiaro", gap=10, cross="baseline")
    c.text(zero, "Valore", str(fx.LEFT_IN_CLEAR), size=30, lh=36, style="SemiBold", color="ok")
    c.text(zero, "Etichetta", "dati usciti in chiaro", size=13, lh=18, color="testo-2")
    c.text(box, "Coperti", f"{fx.num(fx.COVERED_TOTAL)} coperti · {fx.STOPPED_OUTBOUND} richieste fermate dalla verifica in uscita", size=12.5, lh=18, color="testo-2", fill_width=True)
    biggest = max(count for _, count, _ in fx.COVERAGE)
    for label, count, _bad in fx.COVERAGE[:4]:
        line = c.row(box, f"Categoria {label}", gap=8)
        c.text(line, "Voce", label, size=12, lh=16, color="testo-2", w=104)
        lane = c.frame(line, "Corsia", w=88, h=6, sh="fixed", sv="fixed", fill="traccia", radius=3)
        c.rect(lane, "Valore", max(6.0, round(88 * count / biggest, 1)), 6, "petrolio", radius=3, x=0, y=0)
        c.spacer(line)
        c.text(line, "Conteggio", fx.num(count), size=12, lh=16, style="SemiBold", tnum=True)


def tiers_card(c: Canvas, row: int) -> None:
    box = card(c, row, "Richieste per livello", "Richieste per livello", "1", gap=10)
    head = c.row(box, "Totale", gap=8, cross="baseline")
    c.text(head, "Valore", fx.num(fx.REQUESTS), size=24, lh=30, style="SemiBold")
    c.text(head, "Etichetta", f"richieste · {fx.num(fx.PARTS)} parti", size=13, lh=18, color="testo-2")
    width = 418 - 36
    bar = c.frame(box, "Barra segmentata", w=width, h=26, sh="fixed", sv="fixed")
    x = 0.0
    for tier in fx.TIERS:
        seg_w = width * tier.parts / fx.PARTS - 2
        seg = c.frame(bar, f"Segmento {tier.label}", w=round(seg_w, 1), h=26, x=round(x, 1), y=0, fill=f"livello-{tier.key}", radius=4, layout="h", pad=[0, 8, 0, 8])
        c.text(seg, "Quota", f"{tier.label} {fx.share(tier.parts, fx.PARTS, 0)}", size=11.5, lh=16, style="SemiBold", color="livello-testo" if tier.key != "base" else "testo")
        x += seg_w + 2
    for tier in fx.TIERS:
        line = c.row(box, f"Livello {tier.label}", gap=8)
        c.text(line, "Livello", tier.label, size=12.5, lh=16, style="SemiBold", w=48)
        c.text(line, "Pagato", f"{fx.usd(tier.paid)} di {fx.usd(tier.list_cost)}", size=12, lh=16, color="testo-2", tnum=True)
        c.spacer(line)
        negative = tier.save_best < 0
        c.text(line, "Miglior endpoint", f"sul miglior endpoint {fx.usd(tier.save_best)}", size=12, lh=16, style="SemiBold" if negative else None, color="critico" if negative else "testo-2", tnum=True)
    caption_text(c, box, "Base: l'asta confronta col listino di default; sui modelli aperti il miglior endpoint costa meno del vincitore.")


def venues_card(c: Canvas, row: int) -> None:
    box = card(c, row, "Fornitori usati", "Fornitori usati", "1", gap=10)
    for venue in fx.VENUES_USED:
        block = c.col(box, f"Sede {venue.label}", gap=4)
        head = c.row(block, "Testa", gap=8)
        c.text(head, "Sede", venue.label, size=13, lh=18, style="SemiBold")
        c.text(head, "Dettaglio", venue.detail, size=12, lh=16, color="testo-3")
        c.spacer(head)
        c.text(head, "Voto", f"voto {venue.trust}", size=12, lh=16, color="testo-2", tnum=True)
        line = c.row(block, "Quota", gap=10)
        lane = c.frame(line, "Corsia", w=240, h=6, sh="fixed", sv="fixed", fill="traccia", radius=3)
        c.rect(lane, "Valore", max(6.0, round(240 * venue.parts / fx.PARTS, 1)), 6, "petrolio", radius=3, x=0, y=0)
        c.spacer(line)
        c.text(line, "Parti", f"{fx.num(venue.parts)} parti · {fx.share(venue.parts, fx.PARTS)}", size=12, lh=16, color="testo-2", tnum=True)
    eu = c.row(box, "OpenRouter UE", gap=8)
    c.text(eu, "Sede", "OpenRouter UE", size=13, lh=18, style="SemiBold", color="testo-2")
    c.spacer(eu)
    tag(c, eu, "Neutro", "richiede piano Business")


def alerts_card(c: Canvas, row: int) -> None:
    box = card(c, row, "Avvisi", "Avvisi", "3", link="Tutti gli avvisi", gap=10)
    tones = {"warning": "Attenzione", "critical": "Critico", "info": "Info"}
    for tone, title, text in fx.ALERTS_SHORT:
        c.instance("Riga avviso", box, name=f"Avviso {title}", props={"Tono": tones[tone], "Titolo": title, "Testo": text}, sizingH="fill")


def fallbacks_card(c: Canvas, row: int) -> None:
    box = card(c, row, "Ripieghi su OpenRouter", "Ripieghi su OpenRouter", "1", gap=10)
    head = c.row(box, "Totale", gap=8, cross="baseline")
    c.text(head, "Valore", fx.num(fx.FALLBACK_TOTAL), size=24, lh=30, style="SemiBold")
    c.text(head, "Etichetta", f"parti passate alla riserva · {fx.share(fx.FALLBACK_TOTAL, fx.PARTS)} delle parti", size=13, lh=18, color="testo-2")
    biggest = max(count for _, _, count in fx.FALLBACKS)
    for label, code, count in fx.FALLBACKS:
        line = c.row(box, f"Motivo {label}", gap=8)
        c.text(line, "Voce", label, size=12, lh=16, color="testo-2", w=150)
        lane = c.frame(line, "Corsia", w=120, h=6, sh="fixed", sv="fixed", fill="traccia", radius=3)
        c.rect(lane, "Valore", max(6.0, round(120 * count / biggest, 1)), 6, "attenzione-segno", radius=3, x=0, y=0)
        c.spacer(line)
        c.text(line, "Conteggio", fx.num(count), size=12, lh=16, style="SemiBold", tnum=True)
    caption_text(c, box, f"Altre {fx.num(fx.OPENROUTER_BY_PRESET)} parti vanno a OpenRouter per scelta del preset conforme, non per ripiego.")


def b01_overview(c: Canvas, x: float, y: float, name: str = "B01 Panoramica — Chiaro") -> int:
    frame = board(c, name, x, y)
    overview_conversation(c, frame)
    pane = board_pane(c, frame, "Panoramica")
    row_a = c.row(pane, "Riga spesa", gap=16, h=262, sv="fixed", cross="min")
    spend_card(c, row_a)
    coverage_card(c, row_a)
    row_b = c.row(pane, "Riga livelli", gap=16, h=258, sv="fixed", cross="min")
    tiers_card(c, row_b)
    venues_card(c, row_b)
    row_c = c.row(pane, "Riga avvisi", gap=16, sv="fill", cross="min")
    alerts_card(c, row_c)
    fallbacks_card(c, row_c)
    return frame


BOARDS = (("B01", "Panoramica", "Chiaro", b01_overview),)
