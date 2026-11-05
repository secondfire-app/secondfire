#!/usr/bin/env python3
"""Components of direction C «Catena di montaggio»: department tab, station sign, lamp, gate, ceiling bar,
request token, button, status tag, tier chip, panel tab, alert row."""
from __future__ import annotations

from kit import Canvas

TONES = {
    "Ok": ("ok", "ok-tenue"),
    "Attenzione": ("attenzione", "attenzione-tenue"),
    "Critico": ("critico", "critico-tenue"),
    "Info": ("flusso", "flusso-tenue"),
    "Neutro": ("testo-2", "piastra-3"),
}
LAMPS = {"Verde": "ok", "Gialla": "cancello", "Rossa": "critico", "Blu": "flusso", "Spenta": "lampada-spenta"}
TIER_TEXT = {"Punta": "livello-testo", "Medio": "livello-testo", "Base": "testo"}


def holder(c: Canvas, parent: int, name: str) -> int:
    box = c.col(parent, f"Gruppo {name}", gap=8, sh="hug")
    c.text(box, "Titolo gruppo", name.upper(), font="targa", size=12, lh=16, color="testo-3", tracking="6%")
    return c.row(box, name, gap=16, sh="hug", cross="min")


def department_tab(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Reparto")
    made, labels = [], []
    for state in ("Attivo", "Normale"):
        on = state == "Attivo"
        frame = c.frame(row, f"Stato={state}", layout="h", h=52, sv="fixed", sh="hug", pad=[0, 12, 0, 12], fill="testata-attiva" if on else "testata",
                        stroke="cancello" if on else None, sides=(0, 0, 3, 0) if on else None, weight=3)
        labels.append(c.text(frame, "Etichetta", "LINEA", font="targa", size=12.5, lh=16, color="testata-testo" if on else "testata-testo-2", tracking="6%", upper=True))
        made.append(c.component(frame, f"Stato={state}"))
    c.variants("Reparto", made, [("Etichetta", labels, "Linea")])


def station_sign(c: Canvas, sheet: int) -> None:
    """A station plate: number disc, name in condensed capitals, a key figure and a detail line."""
    row = holder(c, sheet, "Targa stazione")
    made = []
    fields = {"Numero": [], "Nome": [], "Valore": [], "Dettaglio": []}
    for state in ("Normale", "Attiva", "Cancello"):
        frame = c.frame(row, f"Stato={state}", layout="v", gap=4, w=118, sh="fixed", sv="hug", pad=[8, 8, 9, 8], radius=4,
                        fill="piastra", stroke={"Normale": "bordo-forte", "Attiva": "flusso", "Cancello": "cancello"}[state], weight=1.5 if state != "Normale" else 1)
        head = c.row(frame, "Testa", gap=6)
        disc = c.frame(head, "Disco", w=18, h=18, sh="fixed", sv="fixed", radius=9, fill={"Normale": "binario", "Attiva": "flusso", "Cancello": "cancello"}[state], layout="h", main="center")
        fields["Numero"].append(c.text(disc, "Numero", "1", font="targa", size=10.5, lh=12, color="cancello-testo" if state == "Cancello" else "flusso-testo"))
        fields["Nome"].append(c.text(head, "Nome", "STAZIONE", font="targa", size=10.5, lh=13, tracking="5%", upper=True, color="testo"))
        fields["Valore"].append(c.text(frame, "Valore", "0", font="ui", style="SemiBold", size=15, lh=19, tnum=True))
        fields["Dettaglio"].append(c.text(frame, "Dettaglio", "dettaglio", font="ui", size=11, lh=14, color="testo-2", fill_width=True))
        made.append(c.component(frame, f"Stato={state}"))
    c.variants("Targa stazione", made, [(name, layers, name) for name, layers in fields.items()])


def lamp(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Spia")
    made = []
    for name, color in LAMPS.items():
        frame = c.frame(row, f"Colore={name}", w=12, h=12, sh="fixed", sv="fixed", radius=6, fill=color, stroke="binario", weight=1)
        made.append(c.component(frame, f"Colore={name}"))
    c.variants("Spia", made)


def gate(c: Canvas, sheet: int) -> None:
    """Yellow gate: a barrier waiting for the manager. Two posts and a striped arm."""
    row = holder(c, sheet, "Cancello")
    frame = c.frame(row, "Cancello", w=26, h=22, sh="fixed", sv="fixed")
    c.rect(frame, "Palo sinistro", 3, 22, "binario", x=0, y=0, radius=1)
    c.rect(frame, "Palo destro", 3, 22, "binario", x=23, y=0, radius=1)
    arm = c.frame(frame, "Braccio", w=26, h=8, x=0, y=7, fill="cancello", radius=2, clip=True)
    for index in range(3):
        c.vector(arm, f"Striscia {index}", f"M{index * 8 + 4} 8 L{index * 8 + 9} 0", stroke="cancello-testo", weight=2.2, x=0, y=0, cap="none")
    c.component(frame, "Cancello")


def ceiling_bar(c: Canvas, sheet: int) -> None:
    """The price ceiling across a track: red and white blocks, like a level-crossing bar."""
    row = holder(c, sheet, "Sbarra del tetto")
    frame = c.frame(row, "Sbarra del tetto", w=8, h=168, sh="fixed", sv="fixed", radius=2, stroke="sbarra", weight=1)
    for index in range(14):
        c.rect(frame, f"Blocco {index}", 8, 12, "sbarra" if index % 2 == 0 else "piastra", x=0, y=index * 12)
    c.component(frame, "Sbarra del tetto")


def token(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Collo")
    made = []
    for state, color in (("In lavorazione", "flusso"), ("Al cancello", "cancello"), ("Ripiego", "attenzione"), ("Fermo", "critico")):
        frame = c.frame(row, f"Stato={state}", w=12, h=12, sh="fixed", sv="fixed", radius=3, fill=color, stroke="piastra", weight=2)
        made.append(c.component(frame, f"Stato={state}"))
    c.variants("Collo", made)


def button(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Pulsante")
    specs = {"Primario": ("flusso", None, "flusso-testo"), "Contorno": ("piastra", "bordo-forte", "testo"), "Cancello": ("cancello", None, "cancello-testo")}
    made, labels = [], []
    for kind, (fill, stroke, ink) in specs.items():
        frame = c.frame(row, f"Tipo={kind}", layout="h", h=28, sv="fixed", sh="hug", pad=[0, 12, 0, 12], radius=3, fill=fill, stroke=stroke, main="center")
        labels.append(c.text(frame, "Etichetta", "APPROVA", font="targa", size=12, lh=16, color=ink, tracking="5%", upper=True))
        made.append(c.component(frame, f"Tipo={kind}"))
    c.variants("Pulsante", made, [("Etichetta", labels, "Approva")])


def status(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Etichetta stato")
    made, labels = [], []
    for tone, (ink, back) in TONES.items():
        frame = c.frame(row, f"Tono={tone}", layout="h", gap=6, h=20, sv="fixed", sh="hug", pad=[0, 8, 0, 7], radius=3, fill=back)
        c.ellipse(frame, "Spia", 7, ink)
        labels.append(c.text(frame, "Etichetta", tone.upper(), font="targa", size=11, lh=14, color=ink, tracking="4%", upper=True))
        made.append(c.component(frame, f"Tono={tone}"))
    c.variants("Etichetta stato", made, [("Etichetta", labels, "stato")])


def tier_chip(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Livello")
    made = []
    for tier in ("Punta", "Medio", "Base"):
        frame = c.frame(row, f"Livello={tier}", layout="h", h=18, sv="fixed", sh="hug", pad=[0, 6, 0, 6], radius=2, fill=f"livello-{tier.lower()}", main="center")
        c.text(frame, "Etichetta", tier.upper(), font="targa", size=10.5, lh=13, color=TIER_TEXT[tier], tracking="5%", upper=True)
        made.append(c.component(frame, f"Livello={tier}"))
    c.variants("Livello", made)


def panel_tab(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Scheda pannello")
    made, labels = [], []
    for state in ("Attiva", "Normale"):
        on = state == "Attiva"
        frame = c.frame(row, f"Stato={state}", layout="h", h=34, sv="fixed", sh="fill", pad=[0, 8, 0, 8], main="center", fill="piastra" if on else "piastra-3",
                        stroke="flusso" if on else "bordo", sides=(0, 0, 2, 0) if on else (0, 0, 1, 0), weight=2 if on else 1)
        labels.append(c.text(frame, "Etichetta", "SPESA", font="targa", size=11, lh=14, color="testo" if on else "testo-2", tracking="3%", upper=True))
        made.append(c.component(frame, f"Stato={state}"))
    c.variants("Scheda pannello", made, [("Etichetta", labels, "Spesa")])


def alert_row(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Riga avviso")
    made, titles, texts = [], [], []
    for tone, lamp_color in (("Attenzione", "Gialla"), ("Critico", "Rossa"), ("Info", "Blu")):
        frame = c.frame(row, f"Tono={tone}", layout="h", gap=8, w=320, sh="fixed", sv="hug", pad=[6, 0, 6, 0], cross="min", stroke="bordo", sides=(0, 0, 1, 0))
        c.instance("Spia", frame, name="Spia", props={"Colore": lamp_color})
        body = c.col(frame, "Corpo", gap=1)
        titles.append(c.text(body, "Titolo", "TITOLO", font="targa", size=11.5, lh=15, tracking="4%", upper=True))
        texts.append(c.text(body, "Testo", "Testo", size=11.5, lh=15, color="testo-2", fill_width=True))
        made.append(c.component(frame, f"Tono={tone}"))
    c.variants("Riga avviso", made, [("Titolo", titles, "Titolo"), ("Testo", texts, "Testo")])


def make_components(c: Canvas, x: float, y: float) -> int:
    sheet = c.frame(None, "Componenti C", x=x, y=y, layout="v", gap=28, pad=40, fill="pagina", sh="hug", sv="hug")
    c.text(sheet, "Titolo", "COMPONENTI · CATENA DI MONTAGGIO", font="targa", size=20, lh=26, tracking="6%")
    for build in (department_tab, station_sign, lamp, gate, ceiling_bar, token, button, status, tier_chip, panel_tab, alert_row):
        build(c, sheet)
    return sheet
