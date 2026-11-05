#!/usr/bin/env python3
"""Components of V1 «Chat con team a lato»: conversation item, agent item, button, user message, engine
signature (the version's mark), source bookmark, avatar, status tag, suggestion."""
from __future__ import annotations

from kit import Canvas, find

TONES = {
    "Ok": ("ok", "ok-tenue"),
    "Attenzione": ("attenzione", "attenzione-tenue"),
    "Critico": ("critico", "critico-tenue"),
    "Condiviso": ("condiviso", "condiviso-tenue"),
    "Neutro": ("testo-2", "carta-3"),
    "Accento": ("accento", "accento-tenue"),
}
STATUS_DOT = {"attivo": "ok", "in addestramento": "attenzione", "proposto": "testo-3"}


def holder(c: Canvas, parent: int, name: str) -> int:
    box = c.col(parent, f"Gruppo {name}", gap=8, sh="hug")
    c.text(box, "Titolo gruppo", name, size=12, lh=16, style="Bold", color="testo-3")
    return c.row(box, name, gap=16, sh="hug", cross="min")


def conversation_item(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Voce conversazione")
    made, titles, details = [], [], []
    for state in ("Attiva", "Normale"):
        for kind in ("Condivisa", "Privata"):
            frame = c.frame(row, f"Stato={state}, Tipo={kind}", layout="h", gap=8, w=240, sh="fixed", sv="hug", pad=[6, 8, 6, 8], radius=8,
                            fill="carta-3" if state == "Attiva" else None, cross="min")
            mark = c.frame(frame, "Segno", w=14, h=16, sh="fixed", sv="fixed", layout="h", main="center")
            if kind == "Privata":
                c.icon(mark, "lock", "testo-3", size=12, weight=1.3)
            else:
                c.ellipse(mark, "Punto", 7, "condiviso")
            body = c.col(frame, "Corpo", gap=0)
            titles.append(c.text(body, "Titolo", "Conversazione", size=13.5, lh=18, style="Bold" if state == "Attiva" else "Regular"))
            details.append(c.text(body, "Dettaglio", "dettaglio", size=11.5, lh=15, color="testo-3"))
            made.append(c.component(frame, f"Stato={state}, Tipo={kind}"))
    c.variants("Voce conversazione", made, [("Titolo", titles, "Conversazione"), ("Dettaglio", details, "dettaglio")])


def agent_item(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Voce agente")
    made, names = [], []
    for state, dot in STATUS_DOT.items():
        frame = c.frame(row, f"Stato={state}", layout="h", gap=8, w=232, sh="fixed", sv="hug", pad=[4, 8, 4, 22], radius=6)
        c.ellipse(frame, "Stato", 6, dot)
        names.append(c.text(frame, "Nome", "Agente", size=13, lh=17, color="testo" if state == "attivo" else "testo-2"))
        made.append(c.component(frame, f"Stato={state}"))
    c.variants("Voce agente", made, [("Nome", names, "Agente")])


def button(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Pulsante")
    specs = {"Primario": ("accento", None, "accento-testo"), "Contorno": ("carta", "bordo-forte", "testo"), "Fantasma": (None, None, "accento")}
    made, labels = [], []
    for kind, (fill, stroke, ink) in specs.items():
        frame = c.frame(row, f"Tipo={kind}", layout="h", h=32, sv="fixed", sh="hug", pad=[0, 14, 0, 14], radius=8, fill=fill, stroke=stroke, main="center")
        labels.append(c.text(frame, "Etichetta", "Approva", size=13, lh=17, style="Bold", color=ink))
        made.append(c.component(frame, f"Tipo={kind}"))
    c.variants("Pulsante", made, [("Etichetta", labels, "Approva")])


def user_message(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Messaggio utente")
    frame = c.frame(row, "Messaggio utente", layout="v", gap=3, sh="hug", sv="hug", cross="max")
    author = c.text(frame, "Autore", "Marta Ferri", size=11.5, lh=15, color="testo-3")
    bubble = c.frame(frame, "Bolla", layout="v", sh="hug", sv="hug", pad=[10, 14, 10, 14], radius=[16, 16, 4, 16], fill="carta-3")
    text = c.text(bubble, "Testo", "Messaggio", font="voce", size=15, lh=23)
    c.component(frame, "Messaggio utente", texts=[("Testo", text, "Messaggio"), ("Autore", author, "Marta Ferri")], bools=[("Con autore", author, True)])


def signature(c: Canvas, sheet: int) -> None:
    """The engine, under every answer: one quiet typographic line."""
    row = holder(c, sheet, "Firma del motore")
    frame = c.frame(row, "Firma del motore", layout="h", gap=6, sh="hug", sv="hug", pad=[3, 0, 3, 0])
    c.icon(frame, "lock", "testo-3", size=11, weight=1.2)
    text = c.text(frame, "Testo", "3 dati coperti · Surplus · 0,004 $ · sotto il tetto", size=11.5, lh=15, color="testo-3", tracking="1%")
    c.component(frame, "Firma del motore", texts=[("Testo", text, "firma")])


def source(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Fonte")
    frame = c.frame(row, "Fonte", layout="h", gap=5, h=24, sh="hug", sv="fixed", pad=[0, 9, 0, 7], radius=12, stroke="bordo", fill="carta")
    c.icon(frame, "bookmark", "accento", size=11, weight=1.3)
    text = c.text(frame, "Testo", "Scadenzario · Amministrazione", size=12, lh=16, color="testo-2")
    c.component(frame, "Fonte", texts=[("Testo", text, "Fonte")])


def avatar(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Avatar")
    made, labels = [], []
    for kind, (fill, ink, radius) in {"Persona": ("carta-3", "testo-2", 14), "Agente": ("accento-tenue", "accento", 7), "Manager": ("accento", "accento-testo", 7)}.items():
        frame = c.frame(row, f"Tipo={kind}", w=28, h=28, sh="fixed", sv="fixed", radius=radius, fill=fill, layout="h", main="center", stroke="carta", weight=2)
        labels.append(c.text(frame, "Sigla", "MF", size=11, lh=13, style="Bold", color=ink))
        made.append(c.component(frame, f"Tipo={kind}"))
    c.variants("Avatar", made, [("Sigla", labels, "MF")])


def status(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Etichetta stato")
    made, labels = [], []
    for tone, (ink, back) in TONES.items():
        frame = c.frame(row, f"Tono={tone}", layout="h", gap=5, h=22, sv="fixed", sh="hug", pad=[0, 9, 0, 8], radius=11, fill=back)
        c.ellipse(frame, "Punto", 6, ink)
        labels.append(c.text(frame, "Etichetta", tone.lower(), size=12, lh=16, style="Bold", color=ink))
        made.append(c.component(frame, f"Tono={tone}"))
    c.variants("Etichetta stato", made, [("Etichetta", labels, "stato")])


def suggestion(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Suggerimento")
    frame = c.frame(row, "Suggerimento", layout="h", gap=0, h=32, sh="hug", sv="fixed", pad=[0, 14, 0, 14], radius=16, stroke="bordo-forte", fill="carta")
    text = c.text(frame, "Testo", "Suggerimento", font="voce", size=13.5, lh=18, color="testo-2")
    c.component(frame, "Suggerimento", texts=[("Testo", text, "Suggerimento")])


def make_components(c: Canvas, x: float, y: float) -> int:
    sheet = c.frame(None, "Componenti V1", x=x, y=y, layout="v", gap=28, pad=40, fill="pagina", sh="hug", sv="hug")
    c.text(sheet, "Titolo", "Componenti · Chat con team a lato", font="voce", style="Bold", size=22, lh=30)
    for build in (conversation_item, agent_item, button, user_message, signature, source, avatar, status, suggestion):
        build(c, sheet)
    return sheet
