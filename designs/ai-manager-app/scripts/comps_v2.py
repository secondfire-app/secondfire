#!/usr/bin/env python3
"""Components of V2 «Agenti come app»: area icon (the version's mark), agent app card, avatar with presence,
nav item, button, status tag, tool chip, engine signature, user message."""
from __future__ import annotations

from kit import Canvas, find

AREA_TOKEN = {"Legale": "area-legale", "Amministrazione": "area-amministrazione", "Vendite": "area-vendite", "Acquisti": "area-acquisti",
              "Risorse umane": "area-risorse-umane", "Marketing": "area-marketing"}
AREA_CODE = {"Legale": "LE", "Amministrazione": "AM", "Vendite": "VE", "Acquisti": "AC", "Risorse umane": "RU", "Marketing": "MK"}
ON_DARK = {"Legale", "Marketing"}  # white monogram; near black on the others
TONES = {
    "Ok": ("ok", "ok-tenue"),
    "Attenzione": ("attenzione", "attenzione-tenue"),
    "Critico": ("critico", "critico-tenue"),
    "Neutro": ("testo-2", "carta-3"),
}


def holder(c: Canvas, parent: int, name: str) -> int:
    box = c.col(parent, f"Gruppo {name}", gap=8, sh="hug")
    c.text(box, "Titolo gruppo", name, size=12, lh=16, style="SemiBold", color="testo-3")
    return c.row(box, name, gap=16, sh="hug", cross="min")


def area_icon(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Icona area")
    made = []
    for area, token in AREA_TOKEN.items():
        frame = c.frame(row, f"Area={area}", w=40, h=40, sh="fixed", sv="fixed", radius=11, fill=token, layout="h", main="center")
        c.text(frame, "Sigla", AREA_CODE[area], font="dati", size=13, lh=16, color="su-area-scura" if area in ON_DARK else "su-area-chiara", tracking="4%")
        made.append(c.component(frame, f"Area={area}"))
    c.variants("Icona area", made)


def avatar(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Avatar")
    made, labels = [], []
    for state in ("Presente", "Assente"):
        frame = c.frame(row, f"Stato={state}", w=28, h=28, sh="fixed", sv="fixed")
        disc = c.frame(frame, "Disco", w=28, h=28, x=0, y=0, radius=14, fill="carta-3", stroke="pagina", weight=2, layout="h", main="center")
        labels.append(c.text(disc, "Sigla", "MF", size=10.5, lh=13, style="SemiBold", color="testo-2"))
        if state == "Presente":
            c.ellipse(frame, "Presenza", 9, "presenza", x=19, y=19, stroke="pagina", weight=2)
        made.append(c.component(frame, f"Stato={state}"))
    c.variants("Avatar", made, [("Sigla", labels, "MF")])


def nav_item(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Voce di navigazione")
    made, labels = [], []
    for state in ("Attiva", "Normale"):
        on = state == "Attiva"
        frame = c.frame(row, f"Stato={state}", layout="h", h=34, sv="fixed", sh="hug", pad=[0, 12, 0, 12], radius=17, fill="selezione" if on else None)
        labels.append(c.text(frame, "Etichetta", "Home", size=13.5, lh=18, style="SemiBold" if on else "Regular", color="testo" if on else "testo-2"))
        made.append(c.component(frame, f"Stato={state}"))
    c.variants("Voce di navigazione", made, [("Etichetta", labels, "Home")])


def button(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Pulsante")
    specs = {"Primario": ("azione", None, "azione-testo"), "Contorno": ("carta", "bordo-forte", "testo"), "Fantasma": (None, None, "testo-2")}
    made, labels = [], []
    for kind, (fill, stroke, ink) in specs.items():
        frame = c.frame(row, f"Tipo={kind}", layout="h", h=34, sv="fixed", sh="hug", pad=[0, 16, 0, 16], radius=17, fill=fill, stroke=stroke, main="center")
        labels.append(c.text(frame, "Etichetta", "Approva", size=13, lh=17, style="SemiBold", color=ink))
        made.append(c.component(frame, f"Tipo={kind}"))
    c.variants("Pulsante", made, [("Etichetta", labels, "Approva")])


def status(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Etichetta stato")
    made, labels = [], []
    for tone, (ink, back) in TONES.items():
        frame = c.frame(row, f"Tono={tone}", layout="h", gap=5, h=22, sv="fixed", sh="hug", pad=[0, 8, 0, 7], radius=11, fill=back)
        c.ellipse(frame, "Punto", 6, ink)
        labels.append(c.text(frame, "Etichetta", tone.lower(), size=11.5, lh=15, style="SemiBold", color=ink))
        made.append(c.component(frame, f"Tono={tone}"))
    c.variants("Etichetta stato", made, [("Etichetta", labels, "stato")])


def tool_chip(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Strumento")
    frame = c.frame(row, "Strumento", layout="h", gap=6, h=28, sh="hug", sv="fixed", pad=[0, 11, 0, 9], radius=8, fill="carta-2", stroke="bordo")
    c.icon(frame, "bookmark", "testo-2", size=11, weight=1.3)
    text = c.text(frame, "Testo", "Scadenzario", size=12.5, lh=16, color="testo-2")
    c.component(frame, "Strumento", texts=[("Testo", text, "Strumento")])


def signature(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Firma del motore")
    frame = c.frame(row, "Firma del motore", layout="h", gap=6, h=24, sh="hug", sv="fixed", pad=[0, 10, 0, 8], radius=12, fill="pagina-2")
    c.icon(frame, "lock", "testo-3", size=11, weight=1.2)
    text = c.text(frame, "Testo", "3 dati coperti · Surplus · 0,004 $ · sotto il tetto", font="dati", size=10.5, lh=14, color="testo-3")
    c.component(frame, "Firma del motore", texts=[("Testo", text, "firma")])


def user_message(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Messaggio utente")
    frame = c.frame(row, "Messaggio utente", layout="v", gap=0, sh="hug", sv="hug", pad=[10, 16, 10, 16], radius=20, fill="carta-3")
    text = c.text(frame, "Testo", "Messaggio", size=14.5, lh=21)
    c.component(frame, "Messaggio utente", texts=[("Testo", text, "Messaggio")])


def agent_card(c: Canvas, sheet: int) -> None:
    """An agent as an installed app: icon and state, name on its own line, area, what it does, who uses it."""
    row = holder(c, sheet, "Scheda agente")
    frame = c.frame(row, "Scheda agente", layout="v", gap=6, w=210, sh="fixed", sv="hug", pad=14, radius=16, fill="carta", stroke="bordo")
    top = c.row(frame, "Testa", gap=6)
    c.instance("Icona area", top, name="Icona")
    c.spacer(top)
    c.instance("Etichetta stato", top, name="Stato")
    name = c.text(frame, "Nome", "Agente", size=14.5, lh=19, style="SemiBold", fill_width=True)
    area = c.text(frame, "Area", "Area", size=12, lh=16, color="testo-3")
    does = c.text(frame, "Descrizione", "Cosa fa", size=12.5, lh=17, color="testo-2", fill_width=True)
    foot = c.row(frame, "Piede", gap=6)
    stack = c.row(foot, "Colleghi", gap=-6, sh="hug")
    for index in range(3):
        c.instance("Avatar", stack, name=f"Collega {index + 1}", props={"Stato": "Assente"})
    c.spacer(foot)
    usage = c.text(foot, "Uso", "0 a novembre", font="dati", size=10.5, lh=14, color="testo-3")
    comp = c.component(frame, "Scheda agente", texts=[("Nome", name, "Agente"), ("Area", area, "Area"), ("Descrizione", does, "Cosa fa"), ("Uso", usage, "uso")])
    tree = c.tree(comp, 6)
    for index in (2, 3):
        c.m.cmd("component.addProperty", {"id": comp, "name": f"Collega {index}", "type": "boolean", "layer": find(tree, f"Collega {index}")["id"], "default": True})


def app_tile(c: Canvas, sheet: int) -> None:
    """The compact tile of the home: an installed app."""
    row = holder(c, sheet, "App agente")
    frame = c.frame(row, "App agente", layout="h", gap=12, w=230, h=66, sh="fixed", sv="fixed", pad=[0, 12, 0, 12], radius=16, fill="carta", stroke="bordo")
    c.instance("Icona area", frame, name="Icona")
    names = c.col(frame, "Nomi", gap=0)
    name = c.text(names, "Nome", "Agente", size=13.5, lh=18, style="SemiBold")
    usage = c.text(names, "Uso", "area · uso", size=12, lh=16, color="testo-3")
    c.component(frame, "App agente", texts=[("Nome", name, "Agente"), ("Uso", usage, "uso")])


def make_components(c: Canvas, x: float, y: float) -> int:
    sheet = c.frame(None, "Componenti V2", x=x, y=y, layout="v", gap=28, pad=40, fill="pagina", sh="hug", sv="hug")
    c.text(sheet, "Titolo", "Componenti · Agenti come app", size=22, lh=30, style="SemiBold")
    for build in (area_icon, avatar, nav_item, button, status, tool_chip, signature, user_message, agent_card, app_tile):
        build(c, sheet)
    return sheet
