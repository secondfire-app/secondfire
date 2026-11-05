#!/usr/bin/env python3
"""Components of direction A «Torre di controllo»: sector tab, button, tier chip, phase cell, status tag,
alert row, criterion mark, panel header and the request strip, the direction's signature."""
from __future__ import annotations

from typing import Dict, List, Tuple

from kit import Canvas, find

TONES = {  # tone: (text and dot, background)
    "Ok": ("ok", "ok-tenue"),
    "Attenzione": ("attenzione", "attenzione-tenue"),
    "Critico": ("critico", "critico-tenue"),
    "Info": ("accento", "accento-tenue"),
    "Neutro": ("testo-2", "pannello-3"),
}
TIER_TEXT = {"Punta": "livello-testo", "Medio": "livello-testo", "Base": "testo"}
PHASES = ("Fatta", "Attiva", "Attesa", "Ripiego", "Errore")
STRIP_STATES = {"In volo": "accento", "Consegnata": "ok", "Ripiego": "attenzione-segno", "Fermata": "critico", "Simulata": "testo-3"}
STRIP_COLUMNS = (("Richiesta", 88), ("Ora", 56), ("Agente", 92), ("Parti", 140), ("Fasi", 135), ("Sede", 116), ("Costo e tetto", 100), ("Esito", 0))
STRIP_W = 932
PHASE_NAMES = ("Pseud.", "Div.", "Liv.", "Asta", "Acq.", "Ripr.")


def holder(c: Canvas, parent: int, name: str) -> int:
    box = c.col(parent, f"Gruppo {name}", gap=8, sh="hug")
    c.text(box, "Titolo gruppo", name, size=11, color="testo-3", font="dati")
    return c.row(box, name, gap=16, sh="hug", cross="min")


def tab(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Tab settore")
    made, labels = [], []
    for state in ("Attivo", "Normale"):
        active = state == "Attivo"
        frame = c.frame(row, f"Stato={state}", layout="h", h=44, sv="fixed", sh="hug", pad=[0, 12, 0, 12], stroke="accento" if active else None, sides=(0, 0, 2, 0) if active else None, weight=2)
        labels.append(c.text(frame, "Etichetta", "Panoramica", size=13, lh=18, style="SemiBold" if active else "Regular", color="testo" if active else "testo-2"))
        made.append(c.component(frame, f"Stato={state}"))
    c.variants("Tab settore", made, [("Etichetta", labels, "Panoramica")])


def button(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Pulsante")
    specs = {"Primario": ("accento", None, "accento-testo"), "Contorno": ("pannello", "bordo-forte", "testo"), "Fantasma": (None, None, "accento")}
    made, labels = [], []
    for kind, (fill, stroke, ink) in specs.items():
        frame = c.frame(row, f"Tipo={kind}", layout="h", h=28, sv="fixed", sh="hug", pad=[0, 12, 0, 12], radius=4, fill=fill, stroke=stroke, main="center")
        labels.append(c.text(frame, "Etichetta", "Approva", size=12, lh=16, style="SemiBold", color=ink))
        made.append(c.component(frame, f"Tipo={kind}"))
    c.variants("Pulsante", made, [("Etichetta", labels, "Approva")])


def tier_chip(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Livello")
    made = []
    for tier in ("Punta", "Medio", "Base"):
        frame = c.frame(row, f"Livello={tier}", layout="h", h=18, sv="fixed", sh="hug", pad=[0, 6, 0, 6], radius=3, fill=f"livello-{tier.lower()}", main="center")
        c.text(frame, "Etichetta", tier, size=10.5, lh=14, style="SemiBold", color=TIER_TEXT[tier])
        made.append(c.component(frame, f"Livello={tier}"))
    c.variants("Livello", made)


def phase_cell(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Cella fase")
    fills = {"Fatta": ("accento", None), "Attiva": ("accento-tenue", "accento"), "Attesa": ("traccia", None), "Ripiego": ("attenzione-segno", None), "Errore": ("critico", None)}
    made = []
    for state in PHASES:
        fill, stroke = fills[state]
        frame = c.frame(row, f"Stato={state}", w=20, h=8, sh="fixed", sv="fixed", radius=2, fill=fill, stroke=stroke, weight=1.5)
        made.append(c.component(frame, f"Stato={state}"))
    c.variants("Cella fase", made)


def status(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Etichetta stato")
    made, labels = [], []
    for tone, (ink, back) in TONES.items():
        frame = c.frame(row, f"Tono={tone}", layout="h", gap=6, h=20, sv="fixed", sh="hug", pad=[0, 8, 0, 7], radius=10, fill=back)
        c.ellipse(frame, "Punto", 6, ink)
        labels.append(c.text(frame, "Etichetta", tone.lower(), size=11.5, lh=16, style="SemiBold", color=ink))
        made.append(c.component(frame, f"Tono={tone}"))
    c.variants("Etichetta stato", made, [("Etichetta", labels, "stato")])


def alert_row(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Riga avviso")
    made, titles, texts = [], [], []
    for tone in ("Attenzione", "Critico", "Info"):
        ink, back = TONES[tone]
        frame = c.frame(row, f"Tono={tone}", layout="h", gap=10, w=420, sh="fixed", sv="hug", pad=[8, 10, 8, 10], radius=4, fill="pannello-2", cross="min")
        mark = c.frame(frame, "Segno", w=20, h=20, sh="fixed", sv="fixed", radius=10, fill=back, layout="h", main="center")
        c.icon(mark, "alert" if tone != "Info" else "dash", ink, size=12)
        body = c.col(frame, "Corpo", gap=2)
        titles.append(c.text(body, "Titolo", "Titolo dell'avviso", size=12.5, lh=17, style="SemiBold"))
        texts.append(c.text(body, "Testo", "Testo dell'avviso", size=12, lh=16, color="testo-2", fill_width=True))
        made.append(c.component(frame, f"Tono={tone}"))
    c.variants("Riga avviso", made, [("Titolo", titles, "Titolo dell'avviso"), ("Testo", texts, "Testo dell'avviso")])


def criterion(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Criterio")
    specs = {"Sì": ("ok-tenue", "check", "ok"), "No": ("critico-tenue", "cross", "critico"), "Nd": ("pannello-3", "dash", "testo-3")}
    made = []
    for value, (back, glyph, ink) in specs.items():
        frame = c.frame(row, f"Esito={value}", w=18, h=18, sh="fixed", sv="fixed", radius=4, fill=back, layout="h", main="center")
        c.icon(frame, glyph, ink, size=12, weight=1.8)
        made.append(c.component(frame, f"Esito={value}"))
    c.variants("Criterio", made)


def panel_head(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Testata pannello")
    frame = c.frame(row, "Testata pannello", layout="h", gap=8, w=420, sh="fixed", sv="fixed", h=24)
    title = c.text(frame, "Titolo", "Titolo", size=13, lh=18, style="SemiBold")
    c.set(frame, mainAlign="spaceBetween")
    meta = c.text(frame, "Dettaglio", "dettaglio", size=11, lh=14, font="dati", color="testo-3")
    c.component(frame, "Testata pannello", texts=[("Titolo", title, "Titolo"), ("Dettaglio", meta, "dettaglio")])


def strip(c: Canvas, sheet: int) -> None:
    """One request as a flight strip: state bar, id, time, agent, parts, six phases, venue, cost against the ceiling, outcome."""
    row = holder(c, sheet, "Striscia richiesta")
    made: List[int] = []
    fields: Dict[str, List[int]] = {name: [] for name in ("ID", "Ora", "Agente", "Sede", "Costo")}
    for state, bar in STRIP_STATES.items():
        frame = c.frame(row, f"Stato={state}", layout="h", gap=8, w=STRIP_W, h=32, sh="fixed", sv="fixed", pad=[0, 10, 0, 0], radius=3, fill="pannello-2")
        c.rect(frame, "Barra stato", 3, 32, bar)
        fields["ID"].append(c.text(frame, "ID", "RQ-1104-0000", font="dati", size=11.5, lh=16, w=STRIP_COLUMNS[0][1]))
        fields["Ora"].append(c.text(frame, "Ora", "10:00:00", font="dati", size=11, lh=16, color="testo-2", w=STRIP_COLUMNS[1][1]))
        fields["Agente"].append(c.text(frame, "Agente", "Agente", size=12, lh=16, w=STRIP_COLUMNS[2][1]))
        parts = c.row(frame, "Parti", gap=4, sh="fixed", w=STRIP_COLUMNS[3][1])
        for index in range(3):
            chip = c.instance("Livello", parts, name=f"Parte {index + 1}")
        phases = c.row(frame, "Fasi", gap=3, sh="fixed", w=STRIP_COLUMNS[4][1])
        for name in PHASE_NAMES:
            c.instance("Cella fase", phases, name=f"Fase {name}")
        fields["Sede"].append(c.text(frame, "Sede", "Surplus · venice", size=12, lh=16, w=STRIP_COLUMNS[5][1]))
        meter = c.col(frame, "Costo e tetto", gap=3, sh="fixed", w=STRIP_COLUMNS[6][1])
        track = c.frame(meter, "Traccia", w=STRIP_COLUMNS[6][1], h=4, sh="fixed", sv="fixed", fill="traccia", radius=2)
        c.rect(track, "Pagato", 60, 4, "accento", radius=2, x=0, y=0)
        c.rect(track, "Tetto", 2, 8, "tetto", x=STRIP_COLUMNS[6][1] - 2, y=-2)
        fields["Costo"].append(c.text(meter, "Costo", "0,000 / 0,000 $", font="dati", size=10.5, lh=13, color="testo-2"))
        c.instance("Etichetta stato", frame, name="Esito")
        made.append(c.component(frame, f"Stato={state}"))
    set_id = c.variants("Striscia richiesta", made, [(name, layers, name) for name, layers in fields.items()])
    tree = c.tree(made[0], 4)
    for index in (2, 3):
        layer = find(tree, f"Parte {index}")["id"]
        c.m.cmd("component.addProperty", {"id": set_id, "name": f"Parte {index}", "type": "boolean", "layer": layer, "default": True})
        for other in made[1:]:
            c.m.cmd("component.bindProperty", {"layer": find(c.tree(other, 4), f"Parte {index}")["id"], "property": f"Parte {index}", "field": "visible"})


def request_row(c: Canvas, sheet: int) -> None:
    """Compact request row of the list: two lines, state bar, parts, outcome; a selected variant."""
    row = holder(c, sheet, "Riga richiesta")
    made: List[int] = []
    fields: Dict[str, List[int]] = {name: [] for name in ("ID", "Ora", "Agente", "Costo")}
    for state in ("Normale", "Selezionata"):
        on = state == "Selezionata"
        frame = c.frame(row, f"Stato={state}", layout="h", gap=10, w=416, h=46, sh="fixed", sv="fixed", pad=[0, 10, 0, 0], radius=3,
                        fill="accento-tenue" if on else "pannello-2", stroke="accento" if on else None, weight=1)
        c.rect(frame, "Barra stato", 3, 46, "accento")
        body = c.col(frame, "Corpo", gap=3)
        line1 = c.row(body, "Riga 1", gap=8)
        fields["ID"].append(c.text(line1, "ID", "RQ-1104-0000", font="dati", size=11.5, lh=15))
        fields["Ora"].append(c.text(line1, "Ora", "10:00:00", font="dati", size=10.5, lh=15, color="testo-3"))
        c.spacer(line1)
        c.instance("Etichetta stato", line1, name="Esito")
        line2 = c.row(body, "Riga 2", gap=8)
        fields["Agente"].append(c.text(line2, "Agente", "Agente", size=12, lh=16))
        fields["Costo"].append(c.text(line2, "Costo", "0,000000 $", font="dati", size=10.5, lh=16, color="testo-2"))
        c.spacer(line2)
        parts = c.row(line2, "Parti", gap=4, sh="hug")
        for index in range(3):
            c.instance("Livello", parts, name=f"Parte {index + 1}")
        made.append(c.component(frame, f"Stato={state}"))
    set_id = c.variants("Riga richiesta", made, [(name, layers, name) for name, layers in fields.items()])
    for index in (2, 3):
        layer = find(c.tree(made[0], 6), f"Parte {index}")["id"]
        c.m.cmd("component.addProperty", {"id": set_id, "name": f"Parte {index}", "type": "boolean", "layer": layer, "default": True})
        c.m.cmd("component.bindProperty", {"layer": find(c.tree(made[1], 6), f"Parte {index}")["id"], "property": f"Parte {index}", "field": "visible"})


def make_components(c: Canvas, x: float, y: float) -> int:
    sheet = c.frame(None, "Componenti A", x=x, y=y, layout="v", gap=28, pad=40, fill="pagina", sh="hug", sv="hug")
    c.text(sheet, "Titolo", "Componenti · Torre di controllo", size=20, lh=28, style="SemiBold")
    for build in (tab, button, tier_chip, phase_cell, status, alert_row, criterion, panel_head, strip, request_row):
        build(c, sheet)
    return sheet
