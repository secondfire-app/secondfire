#!/usr/bin/env python3
"""Components of V3 «Il manager che delega»: handoff step on the delegation thread (the version's mark),
agent desk of the team room, memory item of the slab, avatar, button, status tag, engine signature, user message."""
from __future__ import annotations

from kit import Canvas

TONES = {
    "Al lavoro": ("manager", "manager-tenue"),
    "Riportato": ("ok", "ok-tenue"),
    "Attenzione": ("attenzione", "attenzione-tenue"),
    "Critico": ("critico", "critico-tenue"),
    "Neutro": ("testo-2", "carta-3"),
}
STEPS = {"Affidato": "agente", "Al lavoro": "manager", "Riportato": "ok", "Approvazione": "attenzione"}


def holder(c: Canvas, parent: int, name: str) -> int:
    box = c.col(parent, f"Gruppo {name}", gap=8, sh="hug")
    c.text(box, "Titolo gruppo", name, size=12, lh=16, style="SemiBold", color="testo-3")
    return c.row(box, name, gap=16, sh="hug", cross="min")


def avatar(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Avatar")
    made, labels = [], []
    for kind, (fill, ink, radius) in {"Persona": ("carta-3", "testo-2", 14), "Agente": ("agente-tenue", "agente", 8), "Manager": ("manager", "manager-testo", 8)}.items():
        frame = c.frame(row, f"Tipo={kind}", w=28, h=28, sh="fixed", sv="fixed", radius=radius, fill=fill, stroke="carta", weight=2, layout="h", main="center")
        labels.append(c.text(frame, "Sigla", "MF", font="dati", size=10, lh=12, color=ink))
        made.append(c.component(frame, f"Tipo={kind}"))
    c.variants("Avatar", made, [("Sigla", labels, "MF")])


def button(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Pulsante")
    specs = {"Primario": ("manager", None, "manager-testo"), "Contorno": ("carta", "bordo-forte", "testo"), "Fantasma": (None, None, "manager")}
    made, labels = [], []
    for kind, (fill, stroke, ink) in specs.items():
        frame = c.frame(row, f"Tipo={kind}", layout="h", h=32, sv="fixed", sh="hug", pad=[0, 14, 0, 14], radius=6, fill=fill, stroke=stroke, main="center")
        labels.append(c.text(frame, "Etichetta", "Approva", size=13, lh=17, style="SemiBold", color=ink))
        made.append(c.component(frame, f"Tipo={kind}"))
    c.variants("Pulsante", made, [("Etichetta", labels, "Approva")])


def status(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Etichetta stato")
    made, labels = [], []
    for tone, (ink, back) in TONES.items():
        frame = c.frame(row, f"Tono={tone}", layout="h", gap=5, h=22, sv="fixed", sh="hug", pad=[0, 9, 0, 8], radius=4, fill=back)
        c.ellipse(frame, "Punto", 6, ink)
        labels.append(c.text(frame, "Etichetta", tone.lower(), size=12, lh=16, style="SemiBold", color=ink))
        made.append(c.component(frame, f"Tono={tone}"))
    c.variants("Etichetta stato", made, [("Etichetta", labels, "stato")])


def handoff(c: Canvas, sheet: int) -> None:
    """One step on the delegation thread: a knot on the line, the step's name, who, what."""
    row = holder(c, sheet, "Passaggio")
    made, whos, whats = [], [], []
    for step, color in STEPS.items():
        frame = c.frame(row, f"Fase={step}", layout="h", gap=12, w=560, sh="fixed", sv="hug", cross="min")
        knot = c.frame(frame, "Nodo", w=26, h=26, sh="fixed", sv="fixed", radius=13, fill="carta", stroke=color, weight=2, layout="h", main="center")
        c.ellipse(knot, "Centro", 10, color)
        body = c.col(frame, "Corpo", gap=1, pad=[2, 0, 0, 0])
        head = c.row(body, "Testa", gap=8)
        c.text(head, "Fase", step.upper(), font="dati", size=10, lh=13, color=color, tracking="6%")
        whos.append(c.text(head, "Chi", "Agente · Area", size=13, lh=17, style="SemiBold"))
        whats.append(c.text(body, "Cosa", "cosa fa", size=13, lh=18, color="testo-2", fill_width=True))
        made.append(c.component(frame, f"Fase={step}"))
    c.variants("Passaggio", made, [("Chi", whos, "Agente · Area"), ("Cosa", whats, "cosa fa")])


def desk(c: Canvas, sheet: int) -> None:
    """A desk of the team room: agent, what it is doing, for whom, state."""
    row = holder(c, sheet, "Scrivania")
    frame = c.frame(row, "Scrivania", layout="h", gap=12, w=580, sh="fixed", sv="hug", pad=[12, 14, 12, 14], radius=10, fill="carta", stroke="bordo", cross="min")
    c.instance("Avatar", frame, name="Agente", props={"Tipo": "Agente", "Sigla": "LE"})
    body = c.col(frame, "Corpo", gap=1)
    name = c.text(body, "Nome", "Agente", size=13.5, lh=18, style="SemiBold")
    what = c.text(body, "Lavoro", "lavoro in corso · per collega", size=13, lh=18, color="testo-2", fill_width=True)
    c.instance("Etichetta stato", frame, name="Stato", props={"Tono": "Al lavoro", "Etichetta": "al lavoro"})
    c.component(frame, "Scrivania", texts=[("Nome", name, "Agente"), ("Lavoro", what, "lavoro in corso · per collega")])


def memory_item(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Ricordo")
    made, facts, origins = [], [], []
    for state in ("Usato qui", "Normale"):
        used = state == "Usato qui"
        frame = c.frame(row, f"Stato={state}", layout="h", gap=10, w=560, sh="fixed", sv="hug", pad=[10, 12, 10, 12], radius=8, fill="lastra-2" if used else None, stroke="lastra-bordo", cross="min")
        c.rect(frame, "Segno", 3, 34, "lastra-accento" if used else "lastra-bordo", radius=2)
        body = c.col(frame, "Corpo", gap=2)
        facts.append(c.text(body, "Fatto", "Fatto della memoria", font="voce", size=14.5, lh=20, color="lastra-testo", fill_width=True))
        origins.append(c.text(body, "Origine", "origine", size=11.5, lh=15, color="lastra-testo-2", fill_width=True))
        made.append(c.component(frame, f"Stato={state}"))
    c.variants("Ricordo", made, [("Fatto", facts, "Fatto della memoria"), ("Origine", origins, "origine")])


def signature(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Firma del motore")
    frame = c.frame(row, "Firma del motore", layout="h", gap=6, sh="hug", sv="hug", pad=[2, 0, 2, 0])
    c.icon(frame, "lock", "testo-3", size=11, weight=1.2)
    text = c.text(frame, "Testo", "3 dati coperti · Surplus · 0,004 $ · sotto il tetto", font="dati", size=10.5, lh=14, color="testo-3")
    c.component(frame, "Firma del motore", texts=[("Testo", text, "firma")])


def user_message(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Messaggio utente")
    frame = c.frame(row, "Messaggio utente", layout="v", gap=0, sh="hug", sv="hug", pad=[10, 14, 10, 14], radius=[12, 12, 3, 12], fill="carta-3")
    text = c.text(frame, "Testo", "Messaggio", size=14.5, lh=21)
    c.component(frame, "Messaggio utente", texts=[("Testo", text, "Messaggio")])


def make_components(c: Canvas, x: float, y: float) -> int:
    sheet = c.frame(None, "Componenti V3", x=x, y=y, layout="v", gap=28, pad=40, fill="pagina", sh="hug", sv="hug")
    c.text(sheet, "Titolo", "Componenti · Il manager che delega", font="voce", style="SemiBold", size=24, lh=30)
    lastra = c.col(sheet, "Lastra", gap=16, pad=24, fill="lastra", radius=16, sh="hug")
    for build in (avatar, button, status, handoff, desk, signature, user_message):
        build(c, sheet)
    memory_item(c, lastra)
    return sheet
