#!/usr/bin/env python3
"""Shared pieces of the A boards: shell with sector tabs and command bar, panels, meters, tables, strips."""
from __future__ import annotations

from decimal import Decimal
from typing import Any, Dict, List, Optional, Sequence, Tuple

import fixtures as fx
from comps_a import PHASE_NAMES, STRIP_COLUMNS
from kit import BOARD_H, BOARD_W, Canvas, find

TABS = ("Panoramica", "Richieste", "Fornitori e fiducia", "Agenti e lavori", "Privacy e conformità", "Impostazioni e budget")


def board(c: Canvas, name: str, x: float, y: float) -> int:
    return c.frame(None, name, w=BOARD_W, h=BOARD_H, x=x, y=y, fill="pagina", layout="v", gap=0, sh="fixed", sv="fixed", clip=True)


def shell(c: Canvas, frame: int, active: str) -> Tuple[int, int]:
    top = c.row(frame, "Barra settori", h=44, sv="fixed", fill="pannello", stroke="bordo", sides=(0, 0, 1, 0), pad=[0, 16, 0, 16], gap=12)
    brand = c.row(top, "Marchio", gap=10, sh="fixed", w=250)
    ring = c.frame(brand, "Segno", w=18, h=18, sh="fixed", sv="fixed", radius=9, stroke="accento", weight=2)
    c.ellipse(ring, "Centro", 6, "accento", x=6, y=6)
    names = c.col(brand, "Nome", gap=0, sh="hug")
    c.text(names, "Wordmark", fx.WORDMARK, font="dati", size=13, lh=16, tracking="4%")
    c.text(names, "Prodotto", fx.PRODUCT_LINE, size=10, lh=13, color="testo-3")
    tabs = c.row(top, "Settori", gap=0, sh="hug")
    for tab in TABS:
        c.instance("Tab settore", tabs, name=f"Settore {tab}", props={"Stato": "Attivo" if tab == active else "Normale", "Etichetta": tab})
    c.spacer(top, "Spazio")
    live = c.row(top, "Dal vivo", gap=6, sh="hug")
    c.ellipse(live, "Spia", 7, "accento")
    c.text(live, "Ora", f"DAL VIVO · {fx.NOW_CLOCK}", font="dati", size=11, lh=14, color="accento")
    c.text(top, "Azienda", fx.COMPANY, size=12, lh=16, color="testo-2")
    who = c.frame(top, "Utente", w=26, h=26, sh="fixed", sv="fixed", radius=13, fill="pannello-3", layout="h", main="center")
    c.text(who, "Iniziali", fx.USER_INITIALS, font="dati", size=10, lh=12)
    bar = c.row(frame, "Barra comandi", h=44, sv="fixed", stroke="bordo", sides=(0, 0, 1, 0), pad=[0, 16, 0, 16], gap=10)
    content = c.col(frame, "Contenuto", gap=12, pad=16, sv="fill")
    return bar, content


def segmented(c: Canvas, parent: int, name: str, items: Sequence[str], selected: str) -> int:
    seg = c.row(parent, name, gap=0, sh="hug", fill="pannello", stroke="bordo", radius=4, pad=2)
    for item in items:
        on = item == selected
        cell = c.frame(seg, f"{name} {item}", layout="h", h=24, sv="fixed", sh="hug", pad=[0, 10, 0, 10], radius=3, fill="accento-tenue" if on else None)
        c.text(cell, "Etichetta", item, size=12, lh=16, style="SemiBold" if on else "Regular", color="accento" if on else "testo-2")
    return seg


def dropdown(c: Canvas, parent: int, label: str, value: str, w: Optional[float] = None) -> int:
    box = c.row(parent, f"Filtro {label}", gap=6, h=28, sv="fixed", sh="fixed" if w else "hug", w=w, fill="pannello", stroke="bordo", radius=4, pad=[0, 8, 0, 10])
    c.text(box, "Voce", f"{label}:", size=12, lh=16, color="testo-3")
    c.text(box, "Valore", value, size=12, lh=16, style="SemiBold")
    if w:
        c.spacer(box)
    c.icon(box, "chevron-down", "testo-3", size=12)
    return box


def button(c: Canvas, parent: int, label: str, kind: str = "Contorno", **layer: Any) -> int:
    return c.instance("Pulsante", parent, name=f"Pulsante {label}", props={"Tipo": kind, "Etichetta": label}, **layer)


def tag(c: Canvas, parent: int, tone: str, label: str, name: str = "Stato") -> int:
    return c.instance("Etichetta stato", parent, name=name, props={"Tono": tone, "Etichetta": label})


def simulated_tag(c: Canvas, parent: int) -> int:
    box = c.row(parent, "Marca SIMULATO", gap=0, sh="hug", h=18, sv="fixed", pad=[0, 6, 0, 6], radius=3, stroke="testo-3")
    c.text(box, "Etichetta", "SIMULATO", font="dati", size=9.5, lh=12, color="testo-2", tracking="6%")
    return box


def panel(c: Canvas, parent: int, name: str, title: str, meta: str = "", *, w: Optional[float] = None, h: Optional[float] = None, gap: float = 10, sv: Optional[str] = None) -> int:
    box = c.col(parent, name, gap=gap, pad=12, fill="pannello", stroke="bordo", radius=4, sh="fixed" if w else "fill", sv=sv or ("fixed" if h else "fill"), w=w, h=h)
    c.instance("Testata pannello", box, name="Testata", props={"Titolo": title, "Dettaglio": meta}, sizingH="fill")
    return box


def meter(c: Canvas, parent: int, width: float, ratio: Decimal, *, best: Optional[Decimal] = None, h: float = 6, fill: str = "accento", ceiling: bool = True, name: str = "Misuratore") -> int:
    """Track = the OpenRouter list (the ceiling, magenta tick at its end), fill = paid, grey tick = best endpoint."""
    track = c.frame(parent, name, w=width, h=h + 6, sh="fixed", sv="fixed")
    c.rect(track, "Traccia", width, h, "traccia", radius=h / 2, x=0, y=3)
    paid = max(2.0, float(ratio) * width)
    c.rect(track, "Pagato", round(paid, 1), h, fill, radius=h / 2, x=0, y=3)
    if best is not None:
        c.rect(track, "Miglior endpoint", 2, h + 6, "testo-3", x=round(float(best) * width - 2, 1), y=0)
    if ceiling:
        c.rect(track, "Tetto", 2, h + 6, "tetto", x=width - 2, y=0)
    return track


def key_value(c: Canvas, parent: int, label: str, value: str, *, value_color: str = "testo", mono: bool = True, size: float = 12) -> int:
    line = c.row(parent, f"Voce {label}", gap=8, main="spaceBetween")
    c.text(line, "Voce", label, size=12, lh=16, color="testo-2")
    c.text(line, "Valore", value, font="dati" if mono else "ui", size=size - (0.5 if mono else 0), lh=16, color=value_color, style=None if mono else "SemiBold", tnum=not mono)
    return line


def table_head(c: Canvas, parent: int, columns: Sequence[Tuple[str, float]], name: str = "Intestazione") -> int:
    head = c.row(parent, name, gap=8, h=20, sv="fixed", stroke="bordo", sides=(0, 0, 1, 0))
    for label, width in columns:
        c.text(head, f"Colonna {label}", label.upper(), font="dati", size=9.5, lh=12, color="testo-3", tracking="4%", w=width or None)
    return head


def strip(c: Canvas, parent: int, row: fx.Row, state: str, phases: Sequence[str], tone: str, outcome: str) -> int:
    inst = c.instance("Striscia richiesta", parent, name=f"Striscia {row.rid}", props={
        "Stato": state, "ID": row.rid, "Ora": row.time, "Agente": row.agent, "Sede": row.venue,
        "Costo": cost_text(row), "Parte 2": len(row.tiers) > 1, "Parte 3": len(row.tiers) > 2})
    tree = c.tree(inst, 6)
    for index, tier in enumerate(row.tiers[:3]):
        c.m.cmd("instance.setProperties", {"ids": [find(tree, f"Parte {index + 1}")["id"]], "properties": {"Livello": tier}})
    for name, phase in zip(PHASE_NAMES, phases):
        c.m.cmd("instance.setProperties", {"ids": [find(tree, f"Fase {name}")["id"]], "properties": {"Stato": phase}})
    esito = find(tree, "Esito")["id"]
    c.m.cmd("instance.setProperties", {"ids": [esito], "properties": {"Tono": tone, "Etichetta": outcome}})
    width = STRIP_COLUMNS[6][1]
    paid = find(tree, "Pagato")["id"]
    ratio = (row.paid / row.list_cost) if row.paid is not None and row.list_cost else Decimal(0)
    c.set(paid, width=max(2.0, round(float(ratio) * width, 1)), visible=row.paid is not None)
    return inst


def cost_text(row: fx.Row) -> str:
    if row.paid is None or row.list_cost is None:
        return "in corso" if row.outcome == "in volo" else "nessun acquisto"
    return f"{fx.dec(row.paid, 4)} / {fx.dec(row.list_cost, 4)} $"


def strip_header(c: Canvas, parent: int) -> int:
    cols: List[Tuple[str, float]] = [("", 3)] + [(label, width) for label, width in STRIP_COLUMNS]
    head = c.row(parent, "Intestazione strisce", gap=8, h=16, sv="fixed", pad=[0, 10, 0, 0])
    for label, width in cols:
        text = "Fasi 1–6" if label == "Fasi" else label
        if width:
            c.text(head, f"Colonna {label or 'stato'}", text.upper(), font="dati", size=9.5, lh=12, color="testo-3", tracking="4%", w=width)
        else:
            c.text(head, f"Colonna {label}", text.upper(), font="dati", size=9.5, lh=12, color="testo-3", tracking="4%")
    return head


def legend_item(c: Canvas, parent: int, color: str, label: str, *, w: float = 10, h: float = 6, radius: float = 2) -> int:
    item = c.row(parent, f"Legenda {label}", gap=5, sh="hug")
    c.rect(item, "Campione", w, h, color, radius=radius)
    c.text(item, "Etichetta", label, size=11, lh=14, color="testo-2")
    return item
