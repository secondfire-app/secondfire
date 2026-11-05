#!/usr/bin/env python3
"""Components of direction B «Manager conversazionale»: cited number (the signature), message header,
source line, user bubble, suggestion, button, board tab, card header, gate header, tier chip, status, alert."""
from __future__ import annotations

from kit import Canvas

TONES = {
    "Ok": ("ok", "ok-tenue"),
    "Attenzione": ("attenzione", "attenzione-tenue"),
    "Critico": ("critico", "critico-tenue"),
    "Info": ("petrolio", "petrolio-tenue"),
    "Neutro": ("testo-2", "carta-3"),
}
TIER_TEXT = {"Punta": "livello-testo", "Medio": "livello-testo", "Base": "testo"}


def holder(c: Canvas, parent: int, name: str) -> int:
    box = c.col(parent, f"Gruppo {name}", gap=8, sh="hug")
    c.text(box, "Titolo gruppo", name, size=12, color="testo-3", style="SemiBold")
    return c.row(box, name, gap=16, sh="hug", cross="min")


def cited_number(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Numero citato")
    chip = c.frame(row, "Numero citato", layout="h", gap=2, sh="hug", sv="hug", pad=[1, 5, 1, 6], radius=5, fill="citazione", cross="min")
    value = c.text(chip, "Valore", "1.190,83 $", size=14, lh=21, style="SemiBold", color="citazione-testo", tnum=True)
    source = c.text(chip, "Fonte", "1", size=9, lh=11, style="SemiBold", color="petrolio")
    c.component(chip, "Numero citato", texts=[("Valore", value, "1.190,83 $"), ("Fonte", source, "1")])


def message_head(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Intestazione messaggio")
    made = []
    for who in ("AI manager", "Marta Ferri"):
        frame = c.frame(row, f"Mittente={who}", layout="h", gap=8, sh="hug", sv="hug")
        ai = who == "AI manager"
        mark = c.frame(frame, "Segno", w=24, h=24, sh="fixed", sv="fixed", radius=7 if ai else 12, fill="petrolio" if ai else "carta-3", layout="h", main="center")
        c.text(mark, "Sigla", "AI" if ai else "MF", size=10, lh=12, style="SemiBold", color="petrolio-testo" if ai else "testo-2")
        c.text(frame, "Nome", who, size=12.5, lh=16, style="SemiBold")
        c.text(frame, "Ora", "10:42", size=12, lh=16, color="testo-3")
        made.append(c.component(frame, f"Mittente={who}"))
    c.variants("Intestazione messaggio", made)
    tree_texts = []
    for variant in made:
        tree = c.tree(variant, 2)
        tree_texts.append(next(child["id"] for child in tree["children"] if child["name"] == "Ora"))
    c.m.cmd("component.addProperty", {"id": c.parts["Intestazione messaggio"], "name": "Ora", "type": "text", "layer": tree_texts[0], "default": "10:42"})
    for layer in tree_texts[1:]:
        c.m.cmd("component.bindProperty", {"layer": layer, "property": "Ora", "field": "characters"})


def source_line(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Fonte")
    frame = c.frame(row, "Fonte", layout="h", gap=6, w=440, sh="fixed", sv="hug", cross="min")
    index = c.frame(frame, "Indice", w=16, h=16, sh="fixed", sv="fixed", radius=4, fill="citazione", layout="h", main="center")
    number = c.text(index, "Numero", "1", size=9.5, lh=12, style="SemiBold", color="petrolio")
    text = c.text(frame, "Testo", "Registro del motore, 9.870 righe parte", size=11.5, lh=16, color="testo-3", fill_width=True)
    c.component(frame, "Fonte", texts=[("Numero", number, "1"), ("Testo", text, "Registro del motore")])


def user_bubble(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Messaggio del manager")
    frame = c.frame(row, "Messaggio del manager", layout="v", gap=0, sh="hug", sv="hug", pad=[9, 14, 9, 14], radius=[14, 14, 4, 14], fill="utente")
    text = c.text(frame, "Testo", "Perché il livello Base risparmia meno?", size=13.5, lh=20)
    c.component(frame, "Messaggio del manager", texts=[("Testo", text, "Domanda")])


def suggestion(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Suggerimento")
    frame = c.frame(row, "Suggerimento", layout="h", gap=0, h=28, sh="hug", sv="fixed", pad=[0, 12, 0, 12], radius=14, stroke="bordo-forte")
    text = c.text(frame, "Testo", "Spesa per team", size=12, lh=16, color="testo-2")
    c.component(frame, "Suggerimento", texts=[("Testo", text, "Suggerimento")])


def button(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Pulsante")
    specs = {"Primario": ("petrolio", None, "petrolio-testo"), "Contorno": ("carta", "bordo-forte", "testo"), "Fantasma": (None, None, "petrolio")}
    made, labels = [], []
    for kind, (fill, stroke, ink) in specs.items():
        frame = c.frame(row, f"Tipo={kind}", layout="h", h=32, sv="fixed", sh="hug", pad=[0, 14, 0, 14], radius=8, fill=fill, stroke=stroke, main="center")
        labels.append(c.text(frame, "Etichetta", "Approva", size=12.5, lh=16, style="SemiBold", color=ink))
        made.append(c.component(frame, f"Tipo={kind}"))
    c.variants("Pulsante", made, [("Etichetta", labels, "Approva")])


def board_tab(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Scheda della lavagna")
    made, labels = [], []
    for state in ("Attiva", "Normale"):
        on = state == "Attiva"
        frame = c.frame(row, f"Stato={state}", layout="h", h=30, sv="fixed", sh="hug", pad=[0, 11, 0, 11], radius=15, fill="carta" if on else None, stroke="bordo" if on else None)
        labels.append(c.text(frame, "Etichetta", "Panoramica", size=12.5, lh=16, style="SemiBold" if on else "Regular", color="testo" if on else "testo-2"))
        made.append(c.component(frame, f"Stato={state}"))
    c.variants("Scheda della lavagna", made, [("Etichetta", labels, "Panoramica")])


def card_head(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Testata scheda")
    frame = c.frame(row, "Testata scheda", layout="h", gap=8, w=400, h=22, sh="fixed", sv="fixed")
    title = c.text(frame, "Titolo", "Spesa e risparmio", size=14, lh=20, style="SemiBold")
    index = c.frame(frame, "Indice", w=16, h=16, sh="fixed", sv="fixed", radius=4, fill="citazione", layout="h", main="center")
    number = c.text(index, "Numero", "1", size=9.5, lh=12, style="SemiBold", color="petrolio")
    c.spacer(frame)
    link = c.row(frame, "Apri", gap=4, sh="hug")
    label = c.text(link, "Etichetta", "Apri i dati", size=12, lh=16, style="SemiBold", color="petrolio")
    c.icon(link, "external", "petrolio", size=12)
    c.component(frame, "Testata scheda", texts=[("Titolo", title, "Titolo"), ("Numero", number, "1"), ("Apri", label, "Apri i dati")], bools=[("Con indice", index, True)])


def gate_head(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Testata cancello")
    made = []
    for kind in ("Proposta", "Azione", "Budget", "Fornitore"):
        frame = c.frame(row, f"Tipo={kind}", layout="h", gap=6, h=22, sh="hug", sv="fixed", pad=[0, 8, 0, 6], radius=6, fill="petrolio-tenue")
        c.icon(frame, "chevron", "petrolio", size=12)
        c.text(frame, "Etichetta", f"{kind} · serve la tua approvazione", size=11.5, lh=16, style="SemiBold", color="petrolio-forte")
        made.append(c.component(frame, f"Tipo={kind}"))
    c.variants("Testata cancello", made)


def tier_chip(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Livello")
    made = []
    for tier in ("Punta", "Medio", "Base"):
        frame = c.frame(row, f"Livello={tier}", layout="h", h=20, sv="fixed", sh="hug", pad=[0, 8, 0, 8], radius=10, fill=f"livello-{tier.lower()}", main="center")
        c.text(frame, "Etichetta", tier, size=11, lh=14, style="SemiBold", color=TIER_TEXT[tier])
        made.append(c.component(frame, f"Livello={tier}"))
    c.variants("Livello", made)


def status(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Etichetta stato")
    made, labels = [], []
    for tone, (ink, back) in TONES.items():
        frame = c.frame(row, f"Tono={tone}", layout="h", gap=6, h=22, sv="fixed", sh="hug", pad=[0, 9, 0, 8], radius=11, fill=back)
        c.ellipse(frame, "Punto", 6, ink)
        labels.append(c.text(frame, "Etichetta", tone.lower(), size=12, lh=16, style="SemiBold", color=ink))
        made.append(c.component(frame, f"Tono={tone}"))
    c.variants("Etichetta stato", made, [("Etichetta", labels, "stato")])


def alert_row(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Riga avviso")
    made, titles, texts = [], [], []
    for tone in ("Attenzione", "Critico", "Info"):
        ink, back = TONES[tone]
        frame = c.frame(row, f"Tono={tone}", layout="h", gap=10, w=380, sh="fixed", sv="hug", pad=[2, 0, 2, 0], cross="min")
        mark = c.frame(frame, "Segno", w=22, h=22, sh="fixed", sv="fixed", radius=11, fill=back, layout="h", main="center")
        c.icon(mark, "alert" if tone != "Info" else "dash", ink, size=12)
        body = c.col(frame, "Corpo", gap=1)
        titles.append(c.text(body, "Titolo", "Titolo", size=12.5, lh=17, style="SemiBold"))
        texts.append(c.text(body, "Testo", "Testo", size=12, lh=17, color="testo-2", fill_width=True))
        made.append(c.component(frame, f"Tono={tone}"))
    c.variants("Riga avviso", made, [("Titolo", titles, "Titolo"), ("Testo", texts, "Testo")])


def make_components(c: Canvas, x: float, y: float) -> int:
    sheet = c.frame(None, "Componenti B", x=x, y=y, layout="v", gap=28, pad=40, fill="pagina", sh="hug", sv="hug")
    c.text(sheet, "Titolo", "Componenti · Manager conversazionale", font="voce", style="Bold", size=22, lh=30)
    for build in (cited_number, message_head, source_line, user_bubble, suggestion, button, board_tab, card_head, gate_head, tier_chip, status, alert_row):
        build(c, sheet)
    return sheet
