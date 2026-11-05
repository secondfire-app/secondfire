#!/usr/bin/env python3
"""Components of V1C, V1 in the frame of the Claude desktop app.

Window controls, sidebar rows (navigation, section header, area as project, agent, chat), avatars, buttons,
composer selector, suggestion chip and row, source chip, response actions with the engine signature, artifact
card, status tag, memory row and source row. Colours from themes_app.V1C; no Claude logo or glyph anywhere.
"""
from __future__ import annotations

from kit import Canvas

ICON_BUTTONS = {
    "Barra": "panel", "Indietro": "back", "Avanti": "forward", "Allega": "plus", "Microfono": "mic", "Copia": "copy",
    "Riprova": "retry", "Chiudi": "cross", "Espandi": "expand", "Altro": "more", "Condividi": "share", "Esporta": "download",
}
NAV = (  # variant, icon (None: the orange new-chat disc)
    ("Nuova chat", None), ("Cerca", "search"), ("Agenti", "agents"), ("Cervello aziendale", "layers"),
    ("Pianificate", "clock"), ("Approvazioni", "check-circle"), ("Impostazioni", "sliders"),
)
STATES = {"Attivo": ("ok", "ok-tenue"), "In addestramento": ("info", "info-tenue"), "Proposto": ("testo-2", "pannello-2"),
          "Da approvare": ("attenzione", "attenzione-tenue")}
AVATARS = {"Utente": (28, None, 11), "Barra": (22, "barra", 9), "Pagina": (24, "pagina", 9.5), "Pannello": (24, "pannello", 9.5)}
BUTTONS = {"Primario": ("arancio", None, "su-arancio"), "Contorno": ("pannello", "bordo", "testo"), "Fantasma": (None, None, "testo-2"),
           "Pericolo": ("pannello", "bordo", "critico")}
ROW_W = 320  # inner width of the 340 px sidebar
APPROVALS_COUNT = "3"


def holder(c: Canvas, parent: int, name: str) -> int:
    box = c.col(parent, f"Gruppo {name}", gap=8, sh="hug")
    c.text(box, "Titolo gruppo", name, size=12, lh=16, style="SemiBold", color="testo-3")
    return c.row(box, name, gap=16, sh="hug", cross="min", wrap=False)


def icon_box(c: Canvas, parent: int, glyph: str, color: str, *, box: float = 20, size: float = 15, weight: float = 1.3) -> int:
    frame = c.frame(parent, "Icona", w=box, h=box, sh="fixed", sv="fixed", layout="h", main="center")
    c.icon(frame, glyph, color, size=size, weight=weight)
    return frame


def traffic_lights(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Semafori")
    frame = c.frame(row, "Semafori", layout="h", gap=8, sh="hug", sv="hug")
    for token, label in (("semaforo-rosso", "Chiudi"), ("semaforo-giallo", "Riduci"), ("semaforo-verde", "Schermo intero")):
        c.ellipse(frame, label, 12, token)
    c.component(frame, "Semafori")


def icon_buttons(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Pulsante icona")
    made = []
    for value, glyph in ICON_BUTTONS.items():
        frame = c.frame(row, f"Icona={value}", w=28, h=28, sh="fixed", sv="fixed", radius=7, layout="h", main="center")
        c.icon(frame, glyph, "testo-3", size=14, weight=2.2 if glyph == "more" else 1.4)
        made.append(c.component(frame, f"Icona={value}"))
    c.variants("Pulsante icona", made)


def nav_items(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Voce di navigazione")
    made = []
    for value, glyph in NAV:
        for state in ("Normale", "Selezionata"):
            selected = state == "Selezionata"
            frame = c.frame(row, f"Voce={value}, Stato={state}", layout="h", gap=10, w=ROW_W, h=30, sh="fixed", sv="fixed",
                            pad=[0, 10, 0, 8], radius=8, fill="selezione" if selected else None)
            if glyph is None:
                disc = c.frame(frame, "Icona nuova chat", w=20, h=20, sh="fixed", sv="fixed", radius=10, fill="arancio", layout="h", main="center")
                c.icon(disc, "plus", "su-arancio", size=11, weight=1.8)
            else:
                icon_box(c, frame, glyph, "testo" if selected else "testo-2")
            c.text(frame, "Etichetta", value, size=14, lh=18, color="testo" if selected or glyph is None else "testo-2")
            if value == "Approvazioni":
                c.spacer(frame)
                badge = c.frame(frame, "Numero", layout="h", h=18, sv="fixed", sh="hug", pad=[0, 6, 0, 6], radius=9, fill="attenzione-tenue", main="center")
                c.text(badge, "Cifra", APPROVALS_COUNT, size=11.5, lh=14, style="SemiBold", color="attenzione")
            made.append(c.component(frame, f"Voce={value}, Stato={state}"))
    c.variants("Voce di navigazione", made)


def section_header(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Intestazione sezione")
    frame = c.frame(row, "Intestazione sezione", layout="h", gap=5, w=ROW_W, h=24, sh="fixed", sv="fixed", pad=[0, 10, 0, 10])
    title = c.text(frame, "Titolo", "Recenti", size=12.5, lh=16, color="testo-3")
    c.icon(frame, "chevron-down", "testo-3", size=9, weight=1.4)
    c.component(frame, "Intestazione sezione", texts=[("Titolo", title, "Recenti")])


def area_rows(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Riga area")
    made, names, counts = [], [], []
    for state in ("Aperta", "Chiusa"):
        frame = c.frame(row, f"Stato={state}", layout="h", gap=10, w=ROW_W, h=28, sh="fixed", sv="fixed", pad=[0, 10, 0, 8], radius=8)
        icon_box(c, frame, "folder", "testo-2", size=14)
        names.append(c.text(frame, "Area", "Area", size=13.5, lh=18, color="testo" if state == "Aperta" else "testo-2", sizingH="fill", textAutoResize="truncate"))
        counts.append(c.text(frame, "Numero", "2 agenti", size=12, lh=16, color="testo-3"))
        c.icon(frame, "chevron-down" if state == "Aperta" else "chevron", "testo-3", size=10, weight=1.4)
        made.append(c.component(frame, f"Stato={state}"))
    c.variants("Riga area", made, [("Area", names, "Area"), ("Numero", counts, "2 agenti")])


def agent_row(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Riga agente")
    frame = c.frame(row, "Riga agente", layout="h", gap=10, w=ROW_W - 22, h=28, sh="fixed", sv="fixed", pad=[0, 10, 0, 10], radius=8)
    mark = c.frame(frame, "Segno", w=12, h=12, sh="fixed", sv="fixed", layout="h", main="center")
    c.icon(mark, "agent", "testo-3", size=12, weight=1.2)
    name = c.text(frame, "Nome", "Agente", size=13.5, lh=18, color="testo-2", sizingH="fill", textAutoResize="truncate")
    c.text(frame, "Tipo", "agente", size=12, lh=16, color="testo-3")
    c.component(frame, "Riga agente", texts=[("Nome", name, "Agente")])


def chat_rows(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Riga chat")
    made, titles, details = [], [], []
    for kind in ("Condivisa", "Privata"):
        for state in ("Normale", "Selezionata"):
            selected = state == "Selezionata"
            frame = c.frame(row, f"Tipo={kind}, Stato={state}", layout="h", gap=10, w=ROW_W, h=28, sh="fixed", sv="fixed",
                            pad=[0, 10, 0, 10], radius=8, fill="selezione" if selected else None)
            mark = c.frame(frame, "Segno", w=12, h=12, sh="fixed", sv="fixed", layout="h", main="center")
            if kind == "Condivisa":
                c.ellipse(mark, "Puntino condivisa", 6, "condiviso")
            else:
                c.icon(mark, "lock", "testo-3", size=11, weight=1.2)
            titles.append(c.text(frame, "Titolo", "Titolo della chat", size=13.5, lh=18, color="testo" if selected else "testo-2",
                                 sizingH="fill", textAutoResize="truncate"))
            details.append(c.text(frame, "Agente", "agente", size=12, lh=16, color="testo-3"))
            made.append(c.component(frame, f"Tipo={kind}, Stato={state}"))
    c.variants("Riga chat", made, [("Titolo", titles, "Titolo della chat"), ("Agente", details, "agente")])


def avatar(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Avatar")
    made, labels = [], []
    for kind, (size, ring, font) in AVATARS.items():
        frame = c.frame(row, f"Tipo={kind}", w=size, h=size, sh="fixed", sv="fixed", radius=size / 2, fill="avatar", stroke=ring,
                        weight=2 if ring else 1, layout="h", main="center")
        labels.append(c.text(frame, "Sigla", "MF", size=font, lh=round(font * 1.3), style="SemiBold", color="avatar-testo"))
        made.append(c.component(frame, f"Tipo={kind}"))
    c.variants("Avatar", made, [("Sigla", labels, "MF")])


def button(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Pulsante")
    made, labels = [], []
    for kind, (fill, stroke, ink) in BUTTONS.items():
        frame = c.frame(row, f"Tipo={kind}", layout="h", gap=6, h=32, sv="fixed", sh="hug", pad=[0, 14, 0, 14], radius=8, fill=fill, stroke=stroke, main="center")
        labels.append(c.text(frame, "Etichetta", "Approva e invia", size=13.5, lh=18, style="SemiBold", color=ink))
        made.append(c.component(frame, f"Tipo={kind}"))
    c.variants("Pulsante", made, [("Etichetta", labels, "Approva e invia")])


def selector(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Selettore")
    frame = c.frame(row, "Selettore", layout="h", gap=5, h=28, sv="fixed", sh="hug", pad=[0, 8, 0, 8], radius=7)
    label = c.text(frame, "Etichetta", "AI manager", size=12.5, lh=16, color="testo-2")
    c.icon(frame, "chevron-down", "testo-3", size=9, weight=1.4)
    c.component(frame, "Selettore", texts=[("Etichetta", label, "AI manager")])


def chip(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Chip")
    made, labels = [], []
    for state in ("Normale", "Selezionato"):
        selected = state == "Selezionato"
        frame = c.frame(row, f"Stato={state}", layout="h", gap=8, h=34, sv="fixed", sh="hug", pad=[0, 13, 0, 11], radius=10,
                        fill="pannello" if selected else None, stroke="bordo")
        c.icon(frame, "folder", "testo" if selected else "testo-3", size=14, weight=1.3)
        labels.append(c.text(frame, "Etichetta", "Area", size=13.5, lh=18, color="testo" if selected else "testo-2"))
        made.append(c.component(frame, f"Stato={state}"))
    c.variants("Chip", made, [("Etichetta", labels, "Area")])


def suggestion(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Suggerimento")
    frame = c.frame(row, "Suggerimento", layout="h", gap=10, w=600, h=44, sh="fixed", sv="fixed", pad=[0, 16, 0, 16], stroke="bordo-tenue", sides=(1, 0, 0, 0))
    text = c.text(frame, "Testo", "Suggerimento", size=14, lh=20, color="testo-2", sizingH="fill", textAutoResize="truncate")
    c.component(frame, "Suggerimento", texts=[("Testo", text, "Suggerimento")])


def source_chip(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Fonte")
    frame = c.frame(row, "Fonte", layout="h", gap=6, h=26, sv="fixed", sh="hug", pad=[0, 10, 0, 8], radius=7, fill="pannello", stroke="bordo")
    c.icon(frame, "doc", "testo-3", size=12, weight=1.2)
    text = c.text(frame, "Testo", "Scadenzario · Amministrazione", size=12, lh=16, color="testo-2")
    c.component(frame, "Fonte", texts=[("Testo", text, "Scadenzario · Amministrazione")])


def actions(c: Canvas, sheet: int) -> None:
    """Under every answer: copy, retry, and the engine's discreet signature."""
    row = holder(c, sheet, "Azioni e firma")
    frame = c.frame(row, "Azioni e firma", layout="h", gap=4, h=28, sv="fixed", sh="hug")
    c.instance("Pulsante icona", frame, name="Copia", props={"Icona": "Copia"})
    c.instance("Pulsante icona", frame, name="Riprova", props={"Icona": "Riprova"})
    sign = c.frame(frame, "Firma del motore", layout="h", gap=6, sh="hug", sv="hug", pad=[0, 0, 0, 8])
    c.icon(sign, "lock", "testo-3", size=11, weight=1.2)
    text = c.text(sign, "Firma", "6 dati coperti · Surplus · 0,003 $ · sotto il tetto", size=12, lh=16, color="testo-3")
    c.component(frame, "Azioni e firma", texts=[("Firma", text, "6 dati coperti · Surplus · 0,003 $ · sotto il tetto")])


def artifact_card(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Scheda artefatto")
    frame = c.frame(row, "Scheda artefatto", layout="h", gap=12, w=400, sh="fixed", sv="hug", pad=[10, 14, 10, 10], radius=12, fill="pannello", stroke="bordo")
    box = c.frame(frame, "Icona", w=40, h=40, sh="fixed", sv="fixed", radius=8, fill="pannello-2", stroke="bordo", layout="h", main="center")
    c.icon(box, "doc", "testo-2", size=16, weight=1.3)
    body = c.col(frame, "Testi", gap=2)
    title = c.text(body, "Titolo", "Bozza", size=14, lh=18, style="SemiBold", fill_width=True)
    kind = c.text(body, "Tipo", "Documento", size=12.5, lh=16, color="testo-3", fill_width=True)
    c.component(frame, "Scheda artefatto", texts=[("Titolo", title, "Bozza"), ("Tipo", kind, "Documento")])


def status(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Etichetta stato")
    made = []
    for state, (ink, back) in STATES.items():
        frame = c.frame(row, f"Stato={state}", layout="h", gap=6, h=22, sv="fixed", sh="hug", pad=[0, 8, 0, 7], radius=6, fill=back,
                        stroke="bordo" if state == "Proposto" else None)
        c.ellipse(frame, "Punto", 6, ink)
        c.text(frame, "Etichetta", state.lower(), size=12, lh=16, style="SemiBold", color=ink)
        made.append(c.component(frame, f"Stato={state}"))
    c.variants("Etichetta stato", made)


def memory_row(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Riga ricordo")
    made, facts, origins, scopes = [], [], [], []
    for kind in ("Condivisa", "Privata"):
        frame = c.frame(row, f"Visibilità={kind}", layout="h", gap=12, w=600, sh="fixed", sv="hug", pad=[11, 4, 11, 4], stroke="bordo-tenue",
                        sides=(0, 0, 1, 0), cross="min")
        mark = c.frame(frame, "Segno", w=14, h=20, sh="fixed", sv="fixed", layout="h", main="center")
        if kind == "Condivisa":
            c.ellipse(mark, "Puntino condivisa", 6, "condiviso")
        else:
            c.icon(mark, "lock", "testo-3", size=11, weight=1.2)
        body = c.col(frame, "Testi", gap=2)
        facts.append(c.text(body, "Fatto", "Fatto", size=14, lh=20, fill_width=True))
        origins.append(c.text(body, "Origine", "origine", size=12.5, lh=16, color="testo-3", fill_width=True))
        scopes.append(c.text(frame, "Ambito", "tutta l'azienda", size=12.5, lh=20, color="testo-2"))
        made.append(c.component(frame, f"Visibilità={kind}"))
    c.variants("Riga ricordo", made, [("Fatto", facts, "Fatto"), ("Origine", origins, "origine"), ("Ambito", scopes, "tutta l'azienda")])


def source_row(c: Canvas, sheet: int) -> None:
    row = holder(c, sheet, "Riga fonte")
    frame = c.frame(row, "Riga fonte", layout="h", gap=10, w=340, sh="fixed", sv="hug", pad=[7, 0, 7, 0], cross="center")
    box = c.frame(frame, "Icona", w=30, h=30, sh="fixed", sv="fixed", radius=7, fill="pannello-2", stroke="bordo", layout="h", main="center")
    c.icon(box, "doc", "testo-2", size=14, weight=1.2)
    body = c.col(frame, "Testi", gap=1)
    name = c.text(body, "Nome", "Scadenzario", size=13.5, lh=18, style="SemiBold", fill_width=True)
    meta = c.text(body, "Dettagli", "gestionale · 1 tabella", size=12, lh=16, color="testo-3", fill_width=True)
    c.component(frame, "Riga fonte", texts=[("Nome", name, "Scadenzario"), ("Dettagli", meta, "gestionale · 1 tabella")])


def make_components(c: Canvas, x: float, y: float) -> int:
    sheet = c.frame(None, "Componenti V1C", x=x, y=y, layout="v", gap=28, pad=40, fill="pagina", sh="hug", sv="hug")
    c.text(sheet, "Titolo", "Componenti · V1 nella cornice di Claude", font="voce", style="SemiBold", size=24, lh=30)
    for build in (traffic_lights, icon_buttons, nav_items, section_header, area_rows, agent_row, chat_rows, avatar, button, selector,
                  chip, suggestion, source_chip, actions, artifact_card, status, memory_row, source_row):
        build(c, sheet)
    c.set_mode([sheet], "Scuro")
    return sheet
