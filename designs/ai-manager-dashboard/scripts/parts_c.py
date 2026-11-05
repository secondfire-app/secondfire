#!/usr/bin/env python3
"""Shared pieces of the C boards: header with departments, side panel, the synoptic line and its tracks."""
from __future__ import annotations

from decimal import Decimal
from typing import Any, Dict, List, Optional, Sequence, Tuple

import fixtures as fx
from kit import BOARD_H, BOARD_W, Canvas

TABS = ("Linea", "Richieste", "Fornitori e fiducia", "Agenti e lavori", "Privacy", "Impostazioni")
SIDE_W = 360
UNIT = 550  # requests or parts per pixel of track thickness
COLUMN = 126  # one station column in the synoptic, eight of them


def thickness(count: int) -> float:
    return max(2.0, round(count / UNIT, 1))


def board(c: Canvas, name: str, x: float, y: float) -> int:
    return c.frame(None, name, w=BOARD_W, h=BOARD_H, x=x, y=y, fill="pagina", layout="v", gap=0, sh="fixed", sv="fixed", clip=True)


def header(c: Canvas, frame: int, active: str) -> None:
    top = c.row(frame, "Testata", h=52, sv="fixed", fill="testata", pad=[0, 16, 0, 16], gap=14)
    plate = c.frame(top, "Targa marchio", layout="h", h=30, sv="fixed", sh="hug", pad=[0, 10, 0, 10], radius=3, stroke="testata-testo-2", weight=1.5)
    c.text(plate, "Wordmark", fx.WORDMARK, font="targa", style="Condensed Bold", size=15, lh=18, color="testata-testo", tracking="8%")
    tabs = c.row(top, "Reparti", gap=0, sh="hug", sv="fill")
    for tab in TABS:
        c.instance("Reparto", tabs, name=f"Reparto {tab}", props={"Stato": "Attivo" if tab == active else "Normale", "Etichetta": tab.upper()})
    c.spacer(top)
    for color, text in (("Verde", "LINEA IN MARCIA"), ("Blu", f"{fx.IN_FLIGHT} IN LAVORAZIONE"), ("Gialla", "3 AI CANCELLI")):
        lamp = c.row(top, f"Spia {text}", gap=6, sh="hug")
        c.instance("Spia", lamp, name="Spia", props={"Colore": color})
        c.text(lamp, "Testo", text, font="targa", size=11.5, lh=14, color="testata-testo", tracking="5%")
    period = c.row(top, "Periodo", gap=6, h=28, sv="fixed", sh="hug", pad=[0, 8, 0, 10], radius=3, fill="testata-attiva")
    c.text(period, "Valore", fx.PERIOD.upper(), font="targa", size=11.5, lh=14, color="testata-testo", tracking="5%")
    c.icon(period, "chevron-down", "testata-testo-2", size=12)
    who = c.frame(top, "Utente", w=28, h=28, sh="fixed", sv="fixed", radius=3, fill="testata-attiva", layout="h", main="center")
    c.text(who, "Iniziali", fx.USER_INITIALS, font="targa", size=11, lh=13, color="testata-testo")


def body(c: Canvas, frame: int) -> Tuple[int, int]:
    row = c.row(frame, "Corpo", gap=0, sv="fill", cross="min")
    main = c.col(row, "Linea", gap=12, pad=20, sv="fill")
    side = c.col(row, "Pannello", w=SIDE_W, sh="fixed", sv="fill", fill="piastra", stroke="bordo-forte", sides=(0, 0, 0, 1), gap=0)
    return main, side


def side_tabs(c: Canvas, side: int, active: str, tabs: Sequence[str] = ("Spesa", "Fornitori", "Privacy", "Impostazioni")) -> int:
    head = c.col(side, "Testata pannello", gap=2, pad=[14, 18, 12, 18])
    c.text(head, "Azienda", fx.COMPANY.upper(), font="targa", size=12, lh=15, color="testo-2", tracking="5%")
    c.text(head, "Periodo", f"{fx.PERIOD} · {fx.PERIOD_RANGE}", size=12, lh=16, color="testo-3")
    strip = c.row(side, "Schede", gap=0)
    for tab in tabs:
        c.instance("Scheda pannello", strip, name=f"Scheda {tab}", props={"Stato": "Attiva" if tab == active else "Normale", "Etichetta": tab.upper()}, sizingH="fill")
    return c.col(side, "Contenuto pannello", gap=14, pad=[16, 18, 16, 18], sv="fill")


def section_title(c: Canvas, parent: int, text: str, meta: str = "") -> int:
    row = c.row(parent, f"Sezione {text}", gap=8)
    c.text(row, "Titolo", text.upper(), font="targa", size=12.5, lh=16, tracking="6%")
    if meta:
        c.spacer(row)
        c.text(row, "Dettaglio", meta, size=11.5, lh=15, color="testo-3")
    return row


def plate(c: Canvas, parent: int, number: str, name: str, value: str, detail: str, state: str = "Normale", **layer: Any) -> int:
    return c.instance("Targa stazione", parent, name=f"Stazione {name}", props={"Stato": state, "Numero": number, "Nome": name.upper(), "Valore": value, "Dettaglio": detail}, **layer)


def lane(c: Canvas, parent: int, name: str, x1: float, x2: float, y: float, weight: float, color: str = "binario", dashed: bool = False) -> int:
    """A straight track centred on y."""
    if dashed:
        node = c.vector(parent, name, f"M{x1} {y} L{x2} {y}", stroke=color, weight=weight, x=0, y=0, cap="none")
        c.set(node, dashes=[6, 4])
        return node
    return c.rect(parent, name, round(x2 - x1, 1), weight, color, x=x1, y=round(y - weight / 2, 1), radius=min(weight / 2, 2))


def curve(c: Canvas, parent: int, name: str, x1: float, y1: float, x2: float, y2: float, weight: float, color: str = "binario") -> int:
    """An S-bend between two tracks, drawn as a stroked cubic so the thickness holds."""
    mid = (x1 + x2) / 2
    path = f"M{x1} {y1} C{mid} {y1} {mid} {y2} {x2} {y2}"
    return c.vector(parent, name, path, stroke=color, weight=weight, x=0, y=0, cap="none")


def label(c: Canvas, parent: int, text: str, x: float, y: float, *, color: str = "testo-2", size: float = 10.5, w: Optional[float] = None) -> int:
    node = c.text(parent, f"Etichetta {text}", text, font="targa", size=size, lh=13, color=color, tracking="4%", upper=True, w=w)
    c.set(node, x=x, y=y)
    return node


def place(c: Canvas, part: str, parent: int, x: float, y: float, props: Optional[Dict[str, Any]] = None, name: Optional[str] = None) -> int:
    node = c.instance(part, parent, name=name, props=props)
    c.set(node, x=x, y=y)
    return node


def button(c: Canvas, parent: int, label_text: str, kind: str = "Contorno", **layer: Any) -> int:
    return c.instance("Pulsante", parent, name=f"Pulsante {label_text}", props={"Tipo": kind, "Etichetta": label_text.upper()}, **layer)


def tag(c: Canvas, parent: int, tone: str, text: str, name: str = "Stato") -> int:
    return c.instance("Etichetta stato", parent, name=name, props={"Tono": tone, "Etichetta": text.upper()})


def figure_row(c: Canvas, parent: int, label_text: str, value: str, *, color: str = "testo", strong: bool = True) -> int:
    row = c.row(parent, f"Voce {label_text}", gap=8)
    c.text(row, "Voce", label_text, size=12.5, lh=17, color="testo-2")
    c.spacer(row)
    c.text(row, "Valore", value, size=13, lh=17, style="SemiBold" if strong else None, color=color, tnum=True)
    return row
