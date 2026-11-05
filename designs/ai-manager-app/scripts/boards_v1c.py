#!/usr/bin/env python3
"""Boards of V1C, V1 redone in the frame of the Claude desktop app: 01 Home, 02 Solleciti di pagamento, 03 Agenti,
04 Cervello aziendale, all in the dark mode of the reference; build_app.py makes 05 as 01 in the light mode.

Frame: macOS window, 340 px sidebar, reading column, composer with controls below, artifact panel on the right.
Content: the same synthetic company, people, codes and engine numbers as the earlier versions.
"""
from __future__ import annotations

from typing import Tuple

import app_data as ad
import content_v1c as cv
import fixtures as fx
from kit import BOARD_H, BOARD_W, Canvas

SIDEBAR_W = 340
MAIN_W = BOARD_W - SIDEBAR_W
PANEL_W = 590
# FigCraft binds no colour variable to a text range: link colour is fixed, and links only appear on dark boards.
DARK_LINK = "#6BA3E8"


def board(c: Canvas, name: str, x: float, y: float) -> int:
    return c.frame(None, name, w=BOARD_W, h=BOARD_H, x=x, y=y, fill="pagina", layout="h", gap=0, sh="fixed", sv="fixed", clip=True, cross="min")


def vgap(c: Canvas, parent: int, size: float) -> int:
    return c.frame(parent, "Distanza", h=size, sh="fill", sv="fixed")


def hgap(c: Canvas, parent: int, size: float) -> int:
    return c.frame(parent, "Distanza", w=size, h=1, sh="fixed", sv="fixed")


def prose(c: Canvas, parent: int, name: str, text: str) -> int:
    return c.text(parent, name, text, font="voce", size=16, lh=26, fill_width=True)


def style_range(c: Canvas, node: int, text: str, part: str, **style: object) -> None:
    start = text.index(part)
    c.m.cmd("text.style", {"id": node, "start": start, "end": start + len(part), **style})


# ------------------------------------------------------------------ the frame


def sidebar(c: Canvas, parent: int, *, page: str = "", chat: str = "") -> int:
    bar = c.col(parent, "Barra laterale", w=SIDEBAR_W, sh="fixed", sv="fill", fill="barra", pad=[0, 10, 10, 10], gap=0)
    head = c.row(bar, "Controlli finestra", gap=4, h=48, sv="fixed", pad=[0, 0, 0, 10])
    c.instance("Semafori", head)
    hgap(c, head, 14)
    for value in ("Barra", "Indietro", "Avanti"):
        c.instance("Pulsante icona", head, name=value, props={"Icona": value})
    brand = c.col(bar, "Marchio", gap=0, pad=[2, 10, 12, 10])
    c.text(brand, "Wordmark", ad.WORDMARK, font="voce", style="SemiBold", size=22, lh=28)
    c.text(brand, "Azienda", ad.COMPANY, size=12.5, lh=16, color="testo-3")
    nav = c.col(bar, "Navigazione", gap=0)
    for value in cv.NAV_TOP:
        c.instance("Voce di navigazione", nav, name=value, props={"Voce": value, "Stato": "Normale"}, sizingH="fill")
    vgap(c, nav, 6)
    for value in cv.NAV_PAGES:
        c.instance("Voce di navigazione", nav, name=value, props={"Voce": value, "Stato": "Selezionata" if value == page else "Normale"}, sizingH="fill")
    vgap(c, bar, 12)
    pinned_list(c, bar, chat)
    vgap(c, bar, 12)
    c.instance("Intestazione sezione", bar, name="Recenti", props={"Titolo": "Recenti"}, sizingH="fill")
    recents = c.col(bar, "Recenti", gap=0)
    for title, detail, private in cv.RECENTS:
        props = {"Tipo": "Privata" if private else "Condivisa", "Stato": "Selezionata" if title == chat else "Normale", "Titolo": title, "Agente": detail}
        c.instance("Riga chat", recents, name=f"Chat {title}", props=props, sizingH="fill")
    c.frame(bar, "Spazio", sh="fill", sv="fill")
    user_pill(c, bar)
    return bar


def pinned_list(c: Canvas, bar: int, chat: str) -> None:
    c.instance("Intestazione sezione", bar, name="Fissati", props={"Titolo": "Fissati"}, sizingH="fill")
    pinned = c.col(bar, "Fissati", gap=0)
    for area in cv.PINNED:
        opened = area == cv.OPEN_AREA
        c.instance("Riga area", pinned, name=f"Area {area}", props={"Stato": "Aperta" if opened else "Chiusa", "Area": area, "Numero": "2 agenti"}, sizingH="fill")
        if not opened:
            continue
        inside = c.col(pinned, f"Dentro {area}", gap=0, pad=[0, 0, 0, 22])
        for kind, title, detail in cv.OPEN_AREA_ITEMS:
            if kind == "agente":
                c.instance("Riga agente", inside, name=f"Agente {title}", props={"Nome": title}, sizingH="fill")
                continue
            props = {"Tipo": "Condivisa" if kind == "condivisa" else "Privata", "Stato": "Selezionata" if title == chat else "Normale", "Titolo": title, "Agente": detail}
            c.instance("Riga chat", inside, name=f"Chat {title}", props=props, sizingH="fill")
    more = c.row(pinned, "Visualizza tutto", h=28, sv="fixed", pad=[0, 10, 0, 38])
    c.text(more, "Etichetta", "Visualizza tutto", size=13, lh=17, color="testo-3")


def user_pill(c: Canvas, bar: int) -> None:
    pill = c.row(bar, "Utente", gap=10, h=52, sv="fixed", pad=[0, 10, 0, 8], radius=10)
    c.instance("Avatar", pill, name=f"Avatar {ad.ME.name}", props={"Tipo": "Utente", "Sigla": ad.ME.initials})
    who = c.col(pill, "Chi", gap=0, sh="hug")
    c.text(who, "Nome", ad.ME.name, size=13.5, lh=18, style="SemiBold")
    c.text(who, "Ruolo", ad.ME.permission, size=12, lh=16, color="testo-3")
    c.icon(pill, "chevron-down", "testo-3", size=10, weight=1.4)
    c.spacer(pill)
    stack = c.row(pill, "Colleghi", gap=-6, sh="hug")
    for initials in cv.ONLINE:
        c.instance("Avatar", stack, name=f"Avatar {initials}", props={"Tipo": "Barra", "Sigla": initials})
    c.ellipse(pill, "Presenza", 6, "online")
    c.text(pill, "Online", f"{len(cv.ONLINE)} online", size=12, lh=16, color="testo-3")


def title_bar(c: Canvas, parent: int) -> int:
    return c.row(parent, "Barra del titolo", h=48, sv="fixed")


def composer(c: Canvas, parent: int, *, placeholder: str, selectors: Tuple[str, ...], height: float, inline_privacy: bool) -> int:
    wrap = c.col(parent, "Compositore", gap=8)
    box = c.col(wrap, "Casella", h=height, sv="fixed", pad=[16, 12, 12, 18], radius=20, fill="pannello", stroke="bordo", gap=0)
    c.text(box, "Segnaposto", placeholder, size=15, lh=22, color="testo-3", fill_width=True)
    c.frame(box, "Spazio", sh="fill", sv="fill")
    foot = c.row(box, "Invio", main="max")
    send = c.frame(foot, "Invia", w=32, h=32, sh="fixed", sv="fixed", radius=9, fill="arancio", layout="h", main="center")
    c.icon(send, "up", "su-arancio", size=14, weight=1.8)
    tools = c.row(wrap, "Strumenti", gap=4, h=28, sv="fixed")
    c.instance("Pulsante icona", tools, name="Allega", props={"Icona": "Allega"})
    c.instance("Pulsante icona", tools, name="Microfono", props={"Icona": "Microfono"})
    c.spacer(tools)
    if inline_privacy:
        c.text(tools, "Riga privacy", cv.PRIVACY_LINE, size=12, lh=16, color="testo-3")
        c.spacer(tools)
    for label in selectors:
        c.instance("Selettore", tools, name=f"Selettore {label}", props={"Etichetta": label})
    if not inline_privacy:
        c.text(wrap, "Riga privacy", cv.PRIVACY_LINE, size=12, lh=16, color="testo-3", align="center", fill_width=True)
    return wrap


# ------------------------------------------------------------------ 01 Home


def v1c_home(c: Canvas, x: float, y: float) -> int:
    frame = board(c, "V1C-01 Home", x, y)
    sidebar(c, frame)
    main = c.col(frame, "Principale", sh="fill", sv="fill", gap=0)
    title_bar(c, main)
    stage = c.col(main, "Centro", sh="fill", sv="fill", main="center", cross="center", pad=[0, 0, 56, 0])
    column = c.col(stage, "Colonna", w=860, sh="fixed", gap=0, cross="center")
    c.text(column, "Saluto", cv.GREETING, font="voce", size=40, lh=48)
    vgap(c, column, 28)
    composer(c, column, placeholder=cv.COMPOSER, selectors=cv.SELECTORS, height=104, inline_privacy=True)
    vgap(c, column, 22)
    chips = c.row(column, "Aree", gap=8, sh="hug")
    for area in cv.CHIPS:
        c.instance("Chip", chips, name=f"Chip {area}", props={"Stato": "Selezionato" if area == cv.OPEN_CHIP else "Normale", "Etichetta": area})
    vgap(c, column, 12)
    panel = c.col(column, "Suggerimenti", gap=0, radius=14, fill="pannello", stroke="bordo", pad=[0, 0, 4, 0], clip=True)
    head = c.row(panel, "Testa", gap=8, h=44, sv="fixed", pad=[0, 8, 0, 16])
    c.icon(head, "folder", "testo-2", size=14, weight=1.3)
    c.text(head, "Area", cv.OPEN_CHIP, size=13.5, lh=18, style="SemiBold")
    c.text(head, "Nota", cv.CHIP_NOTE, size=12.5, lh=16, color="testo-3", sizingH="fill", textAutoResize="truncate")
    c.instance("Pulsante icona", head, name="Chiudi", props={"Icona": "Chiudi"})
    for text in cv.SUGGESTIONS:
        c.instance("Suggerimento", panel, name=f"Suggerimento {text}", props={"Testo": text}, sizingH="fill")
    return frame


# ------------------------------------------------------------------ 02 Chat with the reminder agent


def chat_top_bar(c: Canvas, parent: int) -> None:
    bar = c.row(parent, "Barra del titolo", gap=8, h=48, sv="fixed", pad=[0, 12, 0, 28])
    c.text(bar, "Progetto", cv.OPEN_AREA, size=13.5, lh=18, color="testo-3")
    c.text(bar, "Separatore", "/", size=13.5, lh=18, color="testo-3")
    c.text(bar, "Chat", cv.CHAT_TITLE, size=13.5, lh=18)
    c.icon(bar, "chevron-down", "testo-3", size=9, weight=1.4)
    c.spacer(bar)
    stack = c.row(bar, "Partecipanti", gap=-6, sh="hug")
    for initials in cv.PARTICIPANTS:
        c.instance("Avatar", stack, name=f"Avatar {initials}", props={"Tipo": "Pagina", "Sigla": initials})
    hgap(c, bar, 4)
    c.instance("Pulsante", bar, name="Condividi", props={"Tipo": "Contorno", "Etichetta": "Condividi"})


def bubble(c: Canvas, parent: int, text: str, width: float = 330) -> int:
    """Fixed text width, chosen per message so that no code such as C-0187 breaks at its hyphen."""
    box = c.col(parent, "Bolla", sh="hug", pad=[10, 16, 10, 16], radius=16, fill="bolla")
    c.text(box, "Testo", text, size=15, lh=22, w=width)
    return box


def answer(c: Canvas, parent: int) -> None:
    box = c.col(parent, "Risposta", gap=10)
    who = c.row(box, "Agente", gap=8)
    c.icon(who, "agent", "testo-3", size=12, weight=1.2)
    c.text(who, "Nome", f"{cv.AGENT} · {cv.OPEN_AREA}", size=12.5, lh=16, color="testo-3")
    intro = prose(c, box, "Introduzione", cv.INTRO)
    style_range(c, intro, cv.INTRO, cv.INTRO_BOLD, fontStyle="SemiBold")
    items = c.col(box, "Elenco", gap=4, pad=[0, 0, 0, 2])
    for code, text in cv.BULLETS:
        item = c.row(items, "Punto", gap=10, cross="min")
        c.text(item, "Segno", "•", font="voce", size=16, lh=26, color="testo-2")
        if code:
            line = c.row(item, "Riga", gap=6, h=26, sv="fixed")
            chip = c.frame(line, "Codice in linea", layout="h", sh="hug", sv="hug", pad=[1, 5, 1, 5], radius=5, fill="pannello", stroke="bordo")
            c.text(chip, "Testo", code, font="codice", size=13, lh=18)
            c.text(line, "Testo", text, font="voce", size=16, lh=26)
            continue
        node = c.text(item, "Testo", text, font="voce", size=16, lh=26, fill_width=True)
        if cv.LINK in text:
            style_range(c, node, text, cv.LINK, textFills=[DARK_LINK], textDecoration="underline")
    prose(c, box, "Chiusura", cv.CLOSE)
    c.instance("Scheda artefatto", box, name="Scheda artefatto", props={"Titolo": cv.ARTIFACT_CARD[0], "Tipo": cv.ARTIFACT_CARD[1]})
    sources = c.row(box, "Fonti", gap=6, sh="hug")
    for label in cv.SOURCES:
        c.instance("Fonte", sources, name=f"Fonte {label}", props={"Testo": label})
    c.instance("Azioni e firma", box, name="Azioni e firma", props={"Firma": cv.SIGNATURE})


def colleague(c: Canvas, parent: int) -> None:
    initials, name, area, time, text = cv.COLLEAGUE
    row = c.row(parent, "Collega", gap=10, cross="min")
    c.instance("Avatar", row, name=f"Avatar {initials}", props={"Tipo": "Pagina", "Sigla": initials})
    body = c.col(row, "Messaggio", gap=4, sh="hug")
    head = c.row(body, "Chi", gap=6, sh="hug")
    c.text(head, "Nome", name, size=12.5, lh=16, style="SemiBold", color="testo-2")
    c.text(head, "Dettaglio", f"{area} · {time}", size=12, lh=16, color="testo-3")
    bubble(c, body, text)


def artifact_panel(c: Canvas, parent: int) -> None:
    side = c.col(parent, "Lato artefatto", w=PANEL_W, sh="fixed", sv="fill", pad=[8, 8, 8, 0])
    panel = c.col(side, "Pannello artefatto", sh="fill", sv="fill", radius=12, fill="pannello", stroke="bordo", clip=True, gap=0)
    head = c.row(panel, "Testata", gap=6, h=60, sv="fixed", pad=[0, 10, 0, 18], stroke="bordo", sides=(0, 0, 1, 0))
    titles = c.col(head, "Titoli", gap=1, sh="fill")
    c.text(titles, "Titolo", cv.ARTIFACT_TITLE, size=14.5, lh=19, style="SemiBold")
    c.text(titles, "Tipo", cv.ARTIFACT_KIND, size=12, lh=16, color="testo-3")
    c.instance("Pulsante", head, name="Esporta", props={"Tipo": "Contorno", "Etichetta": "Esporta"})
    c.instance("Pulsante", head, name="Apri a tutta pagina", props={"Tipo": "Fantasma", "Etichetta": "Apri a tutta pagina"})
    c.instance("Pulsante icona", head, name="Chiudi", props={"Icona": "Chiudi"})
    strip = c.row(panel, "Stato", gap=10, h=44, sv="fixed", pad=[0, 18, 0, 18], fill="pannello-2", stroke="bordo-tenue", sides=(0, 0, 1, 0))
    c.instance("Etichetta stato", strip, name="Da approvare", props={"Stato": "Da approvare"})
    c.text(strip, "Nota", cv.ARTIFACT_STATUS, size=12.5, lh=16, color="testo-2", sizingH="fill", textAutoResize="truncate")
    doc = c.col(panel, "Documento", sh="fill", sv="fill", gap=12, pad=[22, 28, 16, 28])
    c.text(doc, "Oggetto", f"Oggetto: {ad.REMINDER_SUBJECT}", font="voce", style="SemiBold", size=16, lh=24, fill_width=True)
    for index, paragraph in enumerate(ad.REMINDER_BODY):
        c.text(doc, f"Paragrafo {index + 1}", paragraph, font="voce", size=15, lh=24, color="testo" if index < 4 else "testo-2", fill_width=True)
    note = c.row(doc, "Nota legale", gap=8, pad=[9, 12, 9, 12], radius=8, fill="pannello-2", cross="min")
    c.icon(note, "dash", "testo-3", size=12, weight=1.4)
    c.text(note, "Testo", ad.REMINDER_NOTE, size=12.5, lh=17, color="testo-2", fill_width=True)
    foot = c.row(panel, "Azioni", gap=8, h=60, sv="fixed", pad=[0, 18, 0, 18], stroke="bordo", sides=(1, 0, 0, 0))
    c.instance("Pulsante", foot, name="Approva e invia", props={"Tipo": "Primario", "Etichetta": "Approva e invia"})
    c.instance("Pulsante", foot, name="Modifica", props={"Tipo": "Contorno", "Etichetta": "Modifica"})
    c.instance("Pulsante", foot, name="Rifiuta", props={"Tipo": "Pericolo", "Etichetta": "Rifiuta"})
    c.spacer(foot)
    c.text(foot, "Canale", cv.ARTIFACT_FOOT, size=12, lh=16, color="testo-3")


def v1c_chat(c: Canvas, x: float, y: float) -> int:
    frame = board(c, "V1C-02 Solleciti di pagamento", x, y)
    sidebar(c, frame, chat=cv.CHAT_TITLE)
    main = c.row(frame, "Principale", sh="fill", sv="fill", gap=0, cross="min")
    chat = c.col(main, "Chat", sh="fill", sv="fill", gap=0)
    chat_top_bar(c, chat)
    thread = c.col(chat, "Conversazione", sh="fill", sv="fill", gap=20, pad=[10, 28, 0, 28], clip=True)
    ask = c.row(thread, "Richiesta", main="max")
    bubble(c, ask, cv.ASK, width=380)
    answer(c, thread)
    colleague(c, thread)
    foot = c.col(chat, "Piede", gap=0, pad=[0, 28, 12, 28])
    composer(c, foot, placeholder=cv.CHAT_COMPOSER, selectors=cv.CHAT_SELECTORS, height=84, inline_privacy=False)
    artifact_panel(c, main)
    return frame


# ------------------------------------------------------------------ 03 Agenti, like the Projects page


def agent_card(c: Canvas, parent: int, agent: ad.Agent, width: float) -> None:
    card = c.col(parent, f"Agente {agent.name}", w=width, h=152, sh="fixed", sv="fixed", gap=8, pad=[14, 16, 14, 16], radius=12, fill="pannello", stroke="bordo")
    top = c.row(card, "Testa", gap=8, h=22, sv="fixed")
    c.text(top, "Area", agent.area, size=12.5, lh=16, color="testo-3")
    c.spacer(top)
    c.instance("Etichetta stato", top, name="Stato", props={"Stato": cv.AGENT_STATES[agent.status]})
    c.text(card, "Nome", agent.name, size=15.5, lh=20, style="SemiBold", fill_width=True)
    c.text(card, "Cosa fa", agent.does, size=13, lh=18, color="testo-2", fill_width=True, maxLines=2)
    c.frame(card, "Spazio", sh="fill", sv="fill")
    foot = c.row(card, "Piede", gap=8, h=24, sv="fixed")
    if agent.users:
        stack = c.row(foot, "Colleghi", gap=-6, sh="hug")
        for initials in agent.users:
            c.instance("Avatar", stack, name=f"Avatar {initials}", props={"Tipo": "Pannello", "Sigla": initials})
    c.text(foot, "Uso", cv.agent_usage(agent), size=12, lh=16, color="testo-3", sizingH="fill", textAutoResize="truncate")


def v1c_agents(c: Canvas, x: float, y: float) -> int:
    frame = board(c, "V1C-03 Agenti", x, y)
    sidebar(c, frame, page="Agenti")
    main = c.col(frame, "Principale", sh="fill", sv="fill", gap=0)
    title_bar(c, main)
    page = c.col(main, "Pagina", sh="fill", sv="fill", gap=0, pad=[4, 64, 24, 64])
    head = c.row(page, "Testata", gap=16, cross="max")
    titles = c.col(head, "Titoli", gap=4, sh="fill")
    c.text(titles, "Titolo", "Agenti", font="voce", size=30, lh=38)
    counts = ad.COUNTS
    summary = (f"{len(ad.AGENTS)} agenti in {len(ad.AREAS)} aree: {counts['attivo']} attivi, {counts['in addestramento']} in addestramento, "
               f"{counts['proposto']} proposto. Ognuno lavora con i dati e i permessi della sua area.")
    c.text(titles, "Riepilogo", summary, size=13.5, lh=18, color="testo-3", fill_width=True)
    c.instance("Pulsante", head, name="Aggiungi agente", props={"Tipo": "Primario", "Etichetta": "+ Aggiungi agente"})
    vgap(c, page, 20)
    tools = c.row(page, "Strumenti", gap=8, h=38, sv="fixed")
    search = c.row(tools, "Cerca", gap=8, w=340, sh="fixed", h=38, sv="fixed", pad=[0, 12, 0, 12], radius=10, fill="pannello", stroke="bordo")
    c.icon(search, "search", "testo-3", size=14, weight=1.3)
    c.text(search, "Segnaposto", "Cerca agenti…", size=13.5, lh=18, color="testo-3")
    for label in ("Tutte le aree", "Tutti gli stati"):
        c.instance("Selettore", tools, name=f"Filtro {label}", props={"Etichetta": label})
    c.spacer(tools)
    c.instance("Selettore", tools, name="Ordina", props={"Etichetta": "Ordina per attività"})
    vgap(c, page, 18)
    grid = c.frame(page, "Griglia", layout="h", wrap=True, gap=14, crossGap=14, sh="fill", sv="hug")
    width = (MAIN_W - 128 - 2 * 14) // 3
    for agent in ad.AGENTS:
        agent_card(c, grid, agent, width)
    return frame


# ------------------------------------------------------------------ 04 Cervello aziendale


def person_cell(c: Canvas, parent: int, user: ad.User, width: float) -> None:
    cell = c.row(parent, f"Persona {user.name}", gap=10, w=width, sh="fixed", h=46, sv="fixed", pad=[0, 12, 0, 10], radius=10, stroke="bordo-tenue")
    c.instance("Avatar", cell, name=f"Avatar {user.initials}", props={"Tipo": "Pagina", "Sigla": user.initials})
    body = c.col(cell, "Testi", gap=0)
    c.text(body, "Nome", user.name, size=13.5, lh=18, style="SemiBold", fill_width=True)
    c.text(body, "Ruolo", f"{user.area} · {user.permission}", size=12, lh=16, color="testo-3", fill_width=True)
    if user.online:
        c.ellipse(cell, "Presenza", 6, "online")


def memory_column(c: Canvas, left: int, width: float) -> None:
    c.text(left, "Titolo", "Cervello aziendale", font="voce", size=30, lh=38)
    c.text(left, "Riepilogo", "Ciò che colleghi e agenti sanno di Valmora, ciascuno con i permessi della sua area.", size=13.5, lh=18, color="testo-3", fill_width=True)
    vgap(c, left, 18)
    stats = c.row(left, "Condivisione", gap=10)
    for label, value in ad.SHARING:
        cell = c.col(stats, f"Dato {label}", gap=2, h=80, sv="fixed", pad=[10, 12, 10, 12], radius=10, fill="pannello", stroke="bordo")
        c.text(cell, "Valore", value, font="voce", size=22, lh=26)
        c.text(cell, "Etichetta", label, size=12, lh=16, color="testo-3", fill_width=True)
    vgap(c, left, 22)
    head = c.row(left, "Testa memoria", gap=6, h=24, sv="fixed")
    c.text(head, "Titolo", "Memoria", size=14.5, lh=20, style="SemiBold")
    c.spacer(head)
    c.ellipse(head, "Puntino condivisa", 6, "condiviso")
    c.text(head, "Condivisa", "condivisa", size=12, lh=16, color="testo-3")
    hgap(c, head, 6)
    c.icon(head, "lock", "testo-3", size=11, weight=1.2)
    c.text(head, "Privata", "privata", size=12, lh=16, color="testo-3")
    memory = c.col(left, "Ricordi", gap=0)
    for fact, origin, scope, private in cv.MEMORY:
        props = {"Visibilità": "Privata" if private else "Condivisa", "Fatto": fact, "Origine": origin, "Ambito": scope}
        c.instance("Riga ricordo", memory, name=f"Ricordo {fact[:24]}", props=props, sizingH="fill")
    vgap(c, left, 22)
    head = c.row(left, "Testa persone", gap=6, h=24, sv="fixed")
    c.text(head, "Titolo", "Persone e ruoli", size=14.5, lh=20, style="SemiBold")
    c.spacer(head)
    c.ellipse(head, "Presenza", 6, "online")
    c.text(head, "Online", f"{sum(1 for u in ad.USERS if u.online)} online ora, tu compresa", size=12, lh=16, color="testo-3")
    vgap(c, left, 6)
    people = c.frame(left, "Persone", layout="h", wrap=True, gap=10, crossGap=8, sh="fill", sv="hug")
    cell_w = (width - 10) / 2
    for user in ad.USERS:
        person_cell(c, people, user, cell_w)
    invite = c.row(people, "Invita un collega", gap=8, w=cell_w, sh="fixed", h=46, sv="fixed", pad=[0, 12, 0, 14], radius=10, stroke="bordo")
    c.icon(invite, "plus", "testo-3", size=12, weight=1.5)
    c.text(invite, "Etichetta", "Invita un collega", size=13.5, lh=18, color="testo-2")


def privacy_card(c: Canvas, right: int) -> None:
    card = c.col(right, "Privacy e costi", gap=10, pad=[14, 16, 16, 16], radius=12, fill="pannello", stroke="bordo")
    head = c.row(card, "Testa", gap=8, h=22, sv="fixed")
    c.text(head, "Titolo", "Privacy e costi", size=14.5, lh=20, style="SemiBold")
    c.spacer(head)
    c.text(head, "Periodo", "ultimi 30 giorni", size=12, lh=16, color="testo-3")
    nums = c.row(card, "Copertura", gap=28, cross="min")
    for value, text, color in ((fx.num(fx.COVERED_TOTAL), "dati coperti", "testo"), (str(fx.LEFT_IN_CLEAR), "usciti in chiaro", "ok")):
        block = c.col(nums, f"Valore {text}", gap=0, sh="hug")
        c.text(block, "Numero", value, font="voce", size=24, lh=30, color=color)
        c.text(block, "Testo", text, size=12, lh=16, color="testo-3")
    spend = c.col(card, "Spesa", gap=2)
    line = c.row(spend, "Valori", gap=8, cross="baseline")
    c.text(line, "Pagato", fx.usd(fx.PAID_TOTAL), font="voce", size=24, lh=30)
    c.text(line, "Contro", f"contro {fx.usd(fx.LIST_TOTAL)} di listino", size=12.5, lh=16, color="testo-3")
    c.text(spend, "Risparmio", f"risparmio {fx.pct(fx.SAVE_LIST, fx.LIST_TOTAL)} sul listino OpenRouter, {fx.pct(fx.SAVE_BEST, fx.BEST_TOTAL)} sul miglior endpoint",
           size=12.5, lh=17, color="testo-2", fill_width=True)
    venues = c.col(card, "Fornitori", gap=0)
    c.text(venues, "Titolo", "Fornitori con voto", size=12, lh=18, style="SemiBold", color="testo-3")
    for label, value in cv.VENUES:
        row = c.row(venues, f"Sede {label}", gap=8, h=24, sv="fixed")
        muted = value.startswith("non attivo")
        c.text(row, "Sede", label, size=13, lh=17, color="testo-3" if muted else "testo")
        c.spacer(row)
        c.text(row, "Voto", value, size=12.5, lh=16, color="testo-3" if muted else "testo-2")
    c.text(venues, "Preset", cv.PRESET_NOTE, size=12, lh=16, color="testo-3", fill_width=True)
    example = c.col(card, "Esempio", gap=6)
    c.text(example, "Titolo", "Il fornitore di inferenza vede solo segnaposto:", size=12, lh=16, color="testo-3", fill_width=True)
    block = c.col(example, "Codice", pad=[10, 12, 10, 12], radius=8, fill="bolla", stroke="bordo")
    c.text(block, "Testo", ad.PRIVACY_EXAMPLE, font="codice", size=11.5, lh=17, fill_width=True)


def v1c_brain(c: Canvas, x: float, y: float) -> int:
    frame = board(c, "V1C-04 Cervello aziendale", x, y)
    sidebar(c, frame, page="Cervello aziendale")
    main = c.col(frame, "Principale", sh="fill", sv="fill", gap=0)
    title_bar(c, main)
    page = c.row(main, "Pagina", sh="fill", sv="fill", gap=32, pad=[4, 48, 24, 56], cross="min")
    right_w = 372
    left_w = MAIN_W - 56 - 48 - 32 - right_w
    left = c.col(page, "Memoria e persone", sh="fill", gap=0)
    memory_column(c, left, left_w)
    right = c.col(page, "Fonti e privacy", w=right_w, sh="fixed", gap=16)
    sources = c.col(right, "Fonti collegate", gap=0, pad=[14, 16, 8, 16], radius=12, fill="pannello", stroke="bordo")
    head = c.row(sources, "Testa", gap=8, h=32, sv="fixed")
    c.text(head, "Titolo", "Fonti collegate", size=14.5, lh=20, style="SemiBold")
    c.spacer(head)
    c.instance("Pulsante", head, name="Collega una fonte", props={"Tipo": "Contorno", "Etichetta": "Collega una fonte"})
    for name, details in cv.SOURCES_ROWS:
        c.instance("Riga fonte", sources, name=f"Fonte {name}", props={"Nome": name, "Dettagli": details}, sizingH="fill")
    privacy_card(c, right)
    return frame


BOARDS = (
    ("V1C-01", "Home", "Scuro", v1c_home),
    ("V1C-02", "Solleciti di pagamento", "Scuro", v1c_chat),
    ("V1C-03", "Agenti", "Scuro", v1c_agents),
    ("V1C-04", "Cervello aziendale", "Scuro", v1c_brain),
)
