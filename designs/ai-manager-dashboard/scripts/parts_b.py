#!/usr/bin/env python3
"""Shared pieces of the B boards: conversation pane, board pane, prose with cited numbers, cards, bars."""
from __future__ import annotations

import re
from decimal import Decimal
from typing import Any, List, Optional, Sequence, Tuple

import fixtures as fx
from kit import BOARD_H, BOARD_W, Canvas

TABS = ("Panoramica", "Richieste", "Fornitori e fiducia", "Agenti e lavori", "Privacy e conformità", "Impostazioni e budget")
CITE = re.compile(r"\{([^|}]+)\|(\d+)\}([.,:;!?)]*)")
CONVERSATION_W = 540


def board(c: Canvas, name: str, x: float, y: float) -> int:
    return c.frame(None, name, w=BOARD_W, h=BOARD_H, x=x, y=y, fill="pagina", layout="h", gap=0, sh="fixed", sv="fixed", clip=True, cross="min")


def conversation_pane(c: Canvas, frame: int) -> Tuple[int, int]:
    pane = c.col(frame, "Conversazione", w=CONVERSATION_W, sh="fixed", sv="fill", fill="carta", stroke="bordo", sides=(0, 1, 0, 0))
    head = c.row(pane, "Testata", h=64, sv="fixed", pad=[0, 24, 0, 24], gap=12, stroke="bordo", sides=(0, 0, 1, 0))
    names = c.col(head, "Marchio", gap=1, sh="hug")
    c.text(names, "Wordmark", fx.WORDMARK, font="voce", style="Bold", size=18, lh=24)
    c.text(names, "Sottotitolo", f"AI manager di {fx.COMPANY}", size=12, lh=16, color="testo-3")
    c.spacer(head)
    state = c.col(head, "Contesto", gap=2, sh="hug", cross="max")
    pick = c.row(state, "Periodo", gap=6, h=28, sv="fixed", sh="hug", pad=[0, 10, 0, 12], radius=14, stroke="bordo-forte", fill="carta")
    c.text(pick, "Valore", fx.PERIOD, size=12.5, lh=16, style="SemiBold")
    c.icon(pick, "chevron-down", "testo-3", size=12)
    live = c.row(state, "Aggiornamento", gap=5, sh="hug")
    c.ellipse(live, "Spia", 6, "ok")
    c.text(live, "Testo", f"dati delle {fx.NOW_CLOCK}", size=11, lh=14, color="testo-3")
    thread = c.col(pane, "Conversazione in corso", gap=14, pad=[16, 24, 10, 24], sv="fill")
    return pane, thread


def composer(c: Canvas, pane: int, suggestions: Sequence[str], placeholder: str = "Chiedi all'AI manager…") -> int:
    box = c.col(pane, "Composizione", gap=10, pad=[12, 24, 16, 24], stroke="bordo", sides=(1, 0, 0, 0))
    chips = c.row(box, "Suggerimenti", gap=8)
    for text in suggestions:
        c.instance("Suggerimento", chips, name=f"Suggerimento {text}", props={"Testo": text})
    field = c.row(box, "Campo", gap=8, h=44, sv="fixed", pad=[0, 6, 0, 14], radius=12, stroke="bordo-forte", fill="carta")
    c.text(field, "Segnaposto", placeholder, size=13.5, lh=18, color="testo-3")
    c.spacer(field)
    send = c.frame(field, "Invia", w=32, h=32, sh="fixed", sv="fixed", radius=8, fill="petrolio", layout="h", main="center")
    c.icon(send, "send", "petrolio-testo", size=12)
    return box


def board_pane(c: Canvas, frame: int, active: str, *, period: bool = True) -> int:
    pane = c.col(frame, "Lavagna", sh="fill", sv="fill", pad=24, gap=16)
    head = c.row(pane, "Testata lavagna", gap=10)
    tabs = c.row(head, "Schede", gap=2, sh="hug", fill="carta-3", radius=18, pad=3)
    for tab in TABS:
        c.instance("Scheda della lavagna", tabs, name=f"Scheda {tab}", props={"Stato": "Attiva" if tab == active else "Normale", "Etichetta": tab})
    return pane


def words(c: Canvas, parent: int, text: str, *, size: float, lh: float, color: str, font: str, style: Optional[str] = None) -> None:
    for word in text.split():
        c.text(parent, "Parola", word, font=font, size=size, lh=lh, color=color, style=style)


def prose(c: Canvas, parent: int, text: str, *, name: str = "Paragrafo", size: float = 14.5, lh: float = 24, color: str = "testo", font: str = "voce") -> int:
    """A paragraph as a wrapping row of words, so a cited number sits in the line like a word."""
    para = c.frame(parent, name, layout="h", wrap=True, gap=4, sh="fill", sv="hug", cross="baseline", crossGap=0)
    cursor = 0
    for match in CITE.finditer(text):
        words(c, para, text[cursor:match.start()], size=size, lh=lh, color=color, font=font)
        value, source, trail = match.groups()
        group = c.frame(para, f"Citazione {value}", layout="h", gap=1, sh="hug", sv="hug", cross="baseline")
        c.instance("Numero citato", group, name="Numero citato", props={"Valore": value, "Fonte": source})
        if trail:
            c.text(group, "Punteggiatura", trail, font=font, size=size, lh=lh, color=color)
        cursor = match.end()
    words(c, para, text[cursor:], size=size, lh=lh, color=color, font=font)
    return para


def ai_message(c: Canvas, thread: int, time: str, paragraphs: Sequence[str], *, sources: Sequence[Tuple[str, str]] = (),
               actions: Sequence[Tuple[str, str]] = (), gate: Optional[str] = None, name: str = "Messaggio AI") -> int:
    msg = c.col(thread, name, gap=8)
    c.instance("Intestazione messaggio", msg, name="Intestazione", props={"Mittente": "AI manager", "Ora": time})
    body = c.col(msg, "Corpo", gap=8, pad=[0, 0, 0, 32])
    target = body
    if gate:
        target = c.col(body, "Cancello", gap=10, pad=[12, 14, 14, 14], radius=10, fill="carta-2", stroke="petrolio", sides=(0, 0, 0, 3), weight=3)
        c.instance("Testata cancello", target, name="Testata cancello", props={"Tipo": gate})
    for paragraph in paragraphs:
        prose(c, target, paragraph)
    if actions:
        row = c.row(target, "Azioni", gap=8)
        for label, kind in actions:
            c.instance("Pulsante", row, name=f"Pulsante {label}", props={"Tipo": kind, "Etichetta": label})
    if sources:
        listing = c.col(body, "Fonti", gap=3)
        for number, text in sources:
            c.instance("Fonte", listing, name=f"Fonte {number}", props={"Numero": number, "Testo": text}, sizingH="fill")
    return msg


def user_message(c: Canvas, thread: int, text: str) -> int:
    row = c.row(thread, "Messaggio del manager", gap=0, main="max")
    c.instance("Messaggio del manager", row, name="Domanda", props={"Testo": text})
    return row


def card(c: Canvas, parent: int, name: str, title: str, index: str = "", *, w: Optional[float] = None, h: Optional[float] = None, link: str = "Apri i dati", gap: float = 12) -> int:
    box = c.col(parent, name, gap=gap, pad=18, fill="carta", stroke="bordo", radius=12, sh="fixed" if w else "fill", sv="fixed" if h else "fill", w=w, h=h)
    props: dict = {"Titolo": title, "Apri": link, "Con indice": bool(index)}
    if index:
        props["Numero"] = index
    c.instance("Testata scheda", box, name="Testata", props=props, sizingH="fill")
    return box


def hbar(c: Canvas, parent: int, label: str, value: str, ratio: Decimal, color: str, *, width: float, label_w: float = 150, h: float = 10) -> int:
    row = c.row(parent, f"Barra {label}", gap=10)
    c.text(row, "Voce", label, size=12, lh=16, color="testo-2", w=label_w)
    lane = c.frame(row, "Corsia", w=width, h=h, sh="fixed", sv="fixed", fill="traccia", radius=h / 2)
    c.rect(lane, "Valore", max(h, round(float(ratio) * width, 1)), h, color, radius=h / 2, x=0, y=0)
    c.spacer(row)
    c.text(row, "Importo", value, size=12.5, lh=16, style="SemiBold", tnum=True)
    return row


def tag(c: Canvas, parent: int, tone: str, label: str, name: str = "Stato") -> int:
    return c.instance("Etichetta stato", parent, name=name, props={"Tono": tone, "Etichetta": label})


def button(c: Canvas, parent: int, label: str, kind: str = "Contorno", **layer: Any) -> int:
    return c.instance("Pulsante", parent, name=f"Pulsante {label}", props={"Tipo": kind, "Etichetta": label}, **layer)


def caption_text(c: Canvas, parent: int, text: str, *, color: str = "testo-3", size: float = 12) -> int:
    return c.text(parent, "Nota", text, size=size, lh=round(size * 1.4), color=color, fill_width=True)
