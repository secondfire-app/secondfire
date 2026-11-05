#!/usr/bin/env python3
"""V2 «Agenti come app»: top navigation, the general chat on top of the home, agents as installed apps by area,
shared threads and colleagues present on the side. 01 Home, 02 Solleciti, 03 Agenti, 04 Cervello e dati."""
from __future__ import annotations

from typing import Any, Optional, Sequence, Tuple

import app_data as ad
import fixtures as fx
from comps_v2 import AREA_CODE
from kit import BOARD_H, BOARD_W, Canvas, find

SIDE_W = 392
STATUS_TONE = {"attivo": "Ok", "in addestramento": "Attenzione", "proposto": "Neutro"}
NAV = ("Home", "Agenti", "Thread condivisi", "Cervello e dati")


def board(c: Canvas, name: str, x: float, y: float) -> int:
    return c.frame(None, name, w=BOARD_W, h=BOARD_H, x=x, y=y, fill="pagina", layout="v", gap=0, sh="fixed", sv="fixed", clip=True)


def button(c: Canvas, parent: int, label: str, kind: str = "Contorno", **layer: Any) -> int:
    return c.instance("Pulsante", parent, name=f"Pulsante {label}", props={"Tipo": kind, "Etichetta": label}, **layer)


def tag(c: Canvas, parent: int, tone: str, label: str, name: str = "Stato") -> int:
    return c.instance("Etichetta stato", parent, name=name, props={"Tono": tone, "Etichetta": label})


def avatar(c: Canvas, parent: int, initials: str) -> int:
    person = ad.USER_BY_INITIALS[initials]
    return c.instance("Avatar", parent, name=f"Avatar {initials}", props={"Stato": "Presente" if person.online else "Assente", "Sigla": initials})


def icon(c: Canvas, parent: int, area: str) -> int:
    return c.instance("Icona area", parent, name=f"Icona {area}", props={"Area": area})


def topbar(c: Canvas, frame: int, active: str) -> None:
    bar = c.row(frame, "Barra", h=60, sv="fixed", pad=[0, 24, 0, 24], gap=16, stroke="bordo", sides=(0, 0, 1, 0))
    c.text(bar, "Wordmark", ad.WORDMARK, size=19, lh=24, style="SemiBold", tracking="1%")
    nav = c.row(bar, "Navigazione", gap=2, sh="hug")
    for item in NAV:
        c.instance("Voce di navigazione", nav, name=f"Voce {item}", props={"Stato": "Attiva" if item == active else "Normale", "Etichetta": item})
    c.spacer(bar)
    search = c.row(bar, "Cerca", gap=8, h=36, sv="fixed", sh="fixed", w=300, pad=[0, 14, 0, 14], radius=18, fill="pagina-2")
    c.text(search, "Segnaposto", "Cerca agenti, thread, documenti", size=13, lh=17, color="testo-3")
    online = [u for u in ad.USERS if u.online]
    stack = c.row(bar, "Presenti", gap=-6, sh="hug")
    for person in online:
        avatar(c, stack, person.initials)
    c.text(bar, "Online", f"{len(online)} online", size=12.5, lh=16, color="testo-2")
    button(c, bar, "Nuovo thread", "Primario")


def ai_block(c: Canvas, parent: int, who: str, icon_area: Optional[str], paragraphs: Sequence[str], signature: str, sources: str = "", time: str = ad.NOW) -> int:
    box = c.row(parent, f"Risposta {who}", gap=12, cross="min")
    if icon_area:
        icon(c, box, icon_area)
    else:
        mark = c.frame(box, "AI", w=40, h=40, sh="fixed", sv="fixed", radius=11, fill="azione", layout="h", main="center")
        c.text(mark, "Sigla", "AI", font="dati", size=13, lh=16, color="azione-testo")
    body = c.col(box, "Corpo", gap=8)
    head = c.row(body, "Testa", gap=8)
    c.text(head, "Chi", who, size=13.5, lh=18, style="SemiBold")
    c.text(head, "Ora", time, size=12, lh=16, color="testo-3")
    for paragraph in paragraphs:
        c.text(body, "Paragrafo", paragraph, size=14.5, lh=22, fill_width=True)
    return body


def footer(c: Canvas, body: int, signature: str, sources: str) -> None:
    meta = c.row(body, "Firma", gap=10)
    c.instance("Firma del motore", meta, name="Firma del motore", props={"Testo": signature})
    if sources:
        c.text(meta, "Fonti", sources, size=12, lh=16, color="testo-3")


def user(c: Canvas, parent: int, text: str, author: Optional[str] = None) -> int:
    row = c.col(parent, "Riga messaggio", gap=3, cross="max")
    if author:
        c.text(row, "Autore", author, size=12, lh=16, color="testo-3")
    return c.instance("Messaggio utente", row, name="Messaggio", props={"Testo": text})


def composer(c: Canvas, parent: int, placeholder: str, agent: str) -> int:
    field = c.row(parent, "Composizione", gap=10, h=52, sv="fixed", pad=[0, 8, 0, 18], radius=26, fill="carta", stroke="bordo-forte")
    c.icon(field, "plus", "testo-2", size=12, weight=1.6)
    c.text(field, "Segnaposto", placeholder, size=14, lh=18, color="testo-3")
    c.spacer(field)
    pick = c.row(field, "Agente", gap=6, h=32, sv="fixed", sh="hug", pad=[0, 12, 0, 12], radius=16, fill="pagina-2")
    c.text(pick, "Valore", agent, size=12.5, lh=16, style="SemiBold")
    c.icon(pick, "chevron-down", "testo-3", size=11)
    send = c.frame(field, "Invia", w=36, h=36, sh="fixed", sv="fixed", radius=18, fill="azione", layout="h", main="center")
    c.icon(send, "up", "azione-testo", size=12, weight=1.8)
    return field


def agent_card(c: Canvas, parent: int, agent: ad.Agent, *, selected: bool = False, w: float = 210) -> int:
    inst = c.instance("Scheda agente", parent, name=f"Agente {agent.name}", props={
        "Nome": agent.name, "Area": agent.area, "Descrizione": agent.does,
        "Uso": f"{agent.month} a novembre" if agent.month else "nessun uso",
        "Collega 2": len(agent.users) > 1, "Collega 3": len(agent.users) > 2})
    tree = c.tree(inst, 8)
    c.m.cmd("instance.setProperties", {"ids": [find(tree, "Icona")["id"]], "properties": {"Area": agent.area}})
    c.m.cmd("instance.setProperties", {"ids": [find(tree, "Stato")["id"]], "properties": {"Tono": STATUS_TONE[agent.status], "Etichetta": agent.status}})
    for index, initials in enumerate(agent.users[:3]):
        node = find(tree, f"Collega {index + 1}")["id"]
        person = ad.USER_BY_INITIALS[initials]
        c.m.cmd("instance.setProperties", {"ids": [node], "properties": {"Stato": "Presente" if person.online else "Assente", "Sigla": initials}})
    if not agent.users:
        c.set(find(tree, "Collega 1")["id"], visible=False)
    if selected:
        c.bind([inst], "stroke", "azione")
        c.set(inst, strokeWeight=1.5)
    if w != 210:
        c.set(inst, width=w)
    return inst


def app_tile(c: Canvas, parent: int, agent: ad.Agent) -> int:
    inst = c.instance("App agente", parent, name=f"App {agent.name}", props={"Nome": agent.name, "Uso": f"{agent.month} a novembre"})
    c.m.cmd("instance.setProperties", {"ids": [find(c.tree(inst, 4), "Icona")["id"]], "properties": {"Area": agent.area}})
    return inst


def side(c: Canvas, body: int) -> int:
    return c.col(body, "Laterale", w=SIDE_W, sh="fixed", sv="fill", fill="pagina-2", stroke="bordo", sides=(0, 0, 0, 1), pad=[22, 22, 22, 22], gap=18)


def section(c: Canvas, parent: int, title: str, meta: str = "") -> int:
    row = c.row(parent, f"Sezione {title}", gap=8)
    c.text(row, "Titolo", title, size=15, lh=20, style="SemiBold")
    if meta:
        c.spacer(row)
        c.text(row, "Dettaglio", meta, size=12.5, lh=16, color="testo-3")
    return row


# ------------------------------------------------------------------ V2-01 Home

def compact_table(c: Canvas, parent: int) -> None:
    table = c.col(parent, "Tabella", gap=0, radius=12, stroke="bordo", fill="carta-2", pad=[4, 14, 4, 14])
    for number, client, amount, days, sent in sorted(ad.LATE, key=lambda item: -item[3]):
        row = c.row(table, f"Fattura {number}", gap=12, h=30, sv="fixed")
        c.text(row, "Fattura", f"{number} · {client}", size=13, lh=17, w=150, tnum=True)
        c.text(row, "Importo", fx.eur(amount), size=13, lh=17, w=90, tnum=True, align="right", style="SemiBold")
        c.text(row, "Ritardo", f"{days} giorni", size=13, lh=17, w=70, tnum=True, color="critico" if days >= 30 else "testo-2")
        c.text(row, "Solleciti", "1 sollecito" if sent else "nessun sollecito", size=12.5, lh=16, color="testo-3")
    total = c.row(table, "Totale", gap=12, h=30, sv="fixed", stroke="bordo", sides=(1, 0, 0, 0))
    c.text(total, "Voce", "Totale", size=13, lh=17, style="SemiBold", w=150)
    c.text(total, "Importo", fx.eur(ad.LATE_TOTAL), size=13, lh=17, w=90, tnum=True, align="right", style="SemiBold")


HOME_AGENTS = ("Solleciti di pagamento", "Contratti", "Fatture", "Scadenze", "Preventivi", "Ordini", "Ferie e permessi", "Email")
THREADS = (("Solleciti di novembre", "Legale", ("MF", "DG", "LB"), "Davide: va bene il testo, citiamo il contratto?", "10:41"),
           ("Scadenze di novembre", "Amministrazione", ("LB", "MF", "DG"), "Scadenze: scadenzario aggiornato alle 08:00", "09:12"),
           ("Preventivo stampi C-0211", "Vendite", ("SC", "MF"), "Sara: manca il prezzo dei ricambi", "ieri"),
           ("Confronto fornitori F-0042", "Acquisti", ("PR", "MF"), "Fornitori: tre offerte a confronto", "2 nov"))


def v2_home(c: Canvas, x: float, y: float, name: str = "V2-01 Home — Chiaro") -> int:
    frame = board(c, name, x, y)
    topbar(c, frame, "Home")
    body = c.row(frame, "Corpo", gap=0, sv="fill", cross="min")
    main = c.col(body, "Principale", gap=16, pad=[24, 32, 24, 32], sv="fill")
    hello = c.row(main, "Saluto", gap=12, cross="baseline")
    c.text(hello, "Saluto", "Buongiorno, Marta", size=26, lh=32, style="SemiBold")
    c.text(hello, "Sotto", "Chiedi all'AI manager o apri uno degli agenti dell'azienda.", size=14, lh=19, color="testo-2")
    chat = c.col(main, "Chat", gap=14, pad=18, radius=22, fill="carta", stroke="bordo")
    user(c, chat, ad.HOME_QUESTION)
    reply = ai_block(c, chat, "AI manager", None, [
        f"Quattro fatture sono oltre la scadenza, per {fx.eur(ad.LATE_TOTAL)}. Per la regola dei solleciti, C-0187 è al secondo sollecito e C-0203 al primo.",
    ], ad.HOME_SIGNATURE)
    compact_table(c, reply)
    actions = c.row(reply, "Azioni", gap=8)
    button(c, actions, "Apri Solleciti di pagamento", "Primario")
    button(c, actions, "Solo C-0187")
    footer(c, reply, ad.HOME_SIGNATURE, "da Scadenzario, aggiornato oggi alle 08:00")
    composer(c, chat, "Chiedi all'AI manager…", "AI manager")
    head = c.row(main, "Testa agenti", gap=8)
    c.text(head, "Titolo", "Agenti dell'azienda", size=16, lh=21, style="SemiBold")
    c.text(head, "Conteggio", f"{len(ad.AGENTS)} agenti · {ad.COUNTS['attivo']} attivi", size=12.5, lh=16, color="testo-3")
    c.spacer(head)
    button(c, head, "Vedi tutti", "Fantasma")
    grid = c.frame(main, "Bacheca", layout="h", wrap=True, gap=14, crossGap=12, sh="fill", sv="hug")
    for agent_name in HOME_AGENTS:
        app_tile(c, grid, ad.AGENT_BY_NAME[agent_name])
    rail = side(c, body)
    approve = c.col(rail, "Da approvare", gap=8, pad=14, radius=16, fill="carta", stroke="bordo")
    section(c, approve, "Aspetta la tua approvazione", "1")
    item = c.row(approve, "Approvazione", gap=10, cross="min")
    icon(c, item, "Risorse umane")
    info = c.col(item, "Testo", gap=1)
    c.text(info, "Titolo", "Piano ferie di dicembre", size=13.5, lh=18, style="SemiBold")
    c.text(info, "Dettaglio", "Ferie e permessi · per Elena Martini", size=12, lh=16, color="testo-3")
    acts = c.row(approve, "Azioni", gap=8)
    button(c, acts, "Approva", "Primario")
    button(c, acts, "Apri")
    section(c, rail, "Thread condivisi", "4 attivi")
    threads = c.col(rail, "Thread", gap=8)
    for title, area, people, last, when in THREADS:
        row = c.row(threads, f"Thread {title}", gap=10, pad=12, radius=14, fill="carta", stroke="bordo", cross="min")
        icon(c, row, area)
        info = c.col(row, "Testo", gap=2)
        top = c.row(info, "Testa", gap=6)
        c.text(top, "Titolo", title, size=13, lh=17, style="SemiBold")
        c.spacer(top)
        c.text(top, "Quando", when, size=11.5, lh=15, color="testo-3")
        c.text(info, "Ultimo", last, size=12, lh=16, color="testo-2", fill_width=True)
        stack = c.row(info, "Partecipanti", gap=-6, sh="hug")
        for initials in people:
            avatar(c, stack, initials)
    return frame


# ------------------------------------------------------------------ V2-02 Solleciti di pagamento

def draft_card(c: Canvas, parent: int) -> None:
    card = c.col(parent, "Bozza", gap=10, pad=16, radius=16, fill="carta", stroke="bordo-forte")
    head = c.row(card, "Testa", gap=8)
    c.text(head, "Titolo", "Bozza · secondo sollecito", size=14, lh=18, style="SemiBold")
    c.spacer(head)
    tag(c, head, "Attenzione", f"da approvare · {ad.REMINDER_APPROVER}")
    c.text(card, "Oggetto", f"Oggetto: {ad.REMINDER_SUBJECT}", size=13, lh=19, style="SemiBold", fill_width=True)
    for index, line in enumerate(ad.REMINDER_BODY[:4]):
        c.text(card, f"Riga {index}", line, size=13, lh=19, fill_width=True)
    c.text(card, "Firma lettera", "Cordiali saluti · Ufficio amministrazione, Valmora Componenti S.r.l.", size=12.5, lh=18, color="testo-2", fill_width=True)
    c.text(card, "Nota", ad.REMINDER_NOTE, size=12, lh=16, color="testo-3", fill_width=True)
    actions = c.row(card, "Azioni", gap=8)
    button(c, actions, "Approva e invia via PEC", "Primario")
    button(c, actions, "Modifica")
    button(c, actions, "Chiedi a Davide", "Fantasma")


def v2_agent(c: Canvas, x: float, y: float, name: str = "V2-02 Solleciti di pagamento — Chiaro") -> int:
    frame = board(c, name, x, y)
    topbar(c, frame, "Agenti")
    body = c.row(frame, "Corpo", gap=0, sv="fill", cross="min")
    main = c.col(body, "Principale", gap=14, pad=[20, 32, 20, 32], sv="fill")
    agent = ad.AGENT_BY_NAME["Solleciti di pagamento"]
    head = c.row(main, "Testata agente", gap=14, pad=16, radius=20, fill="carta", stroke="bordo", cross="min")
    icon(c, head, agent.area)
    info = c.col(head, "Agente", gap=6)
    names = c.row(info, "Nome", gap=10)
    c.text(names, "Nome", agent.name, size=19, lh=24, style="SemiBold")
    tag(c, names, "Ok", agent.status)
    c.text(info, "Dettaglio", f"{agent.area} · {agent.does} · usato da {len(agent.users)} colleghi", size=13, lh=17, color="testo-2")
    tools = c.row(info, "Strumenti", gap=6)
    for tool in agent.data:
        c.instance("Strumento", tools, name=f"Strumento {tool}", props={"Testo": tool if tool != "PEC in uscita" else "PEC, invio con approvazione"})
    thread_box = c.col(main, "Conversazione", gap=14, sv="fill")
    user(c, thread_box, ad.REMINDER_ASK)
    user(c, thread_box, "Citiamo anche l'articolo sui pagamenti del contratto.", author="Davide Greco")
    reply = ai_block(c, thread_box, agent.name, agent.area, [
        "Ecco il secondo sollecito: fattura, termini e articolo «Pagamenti» del contratto C-0187, primo sollecito del 15 ottobre senza risposta. L'invio esterno va approvato da Davide Greco.",
    ], ad.REMINDER_SIGNATURE, time="10:41")
    draft_card(c, reply)
    footer(c, reply, ad.REMINDER_SIGNATURE, "da Fatture 2026, Contratti clienti, PEC in uscita")
    composer(c, main, "Scrivi a Solleciti di pagamento…", "Solleciti di pagamento")
    rail = side(c, body)
    section(c, rail, "Pagina dell'agente")
    c.text(rail, "Cosa sa fare", "Prepara solleciti scalati per le fatture scadute: primo avviso, secondo sollecito, proposta di diffida, nel tono aziendale.", size=13.5, lh=20, fill_width=True)
    section(c, rail, "Chi lo usa", f"{agent.month} richieste a novembre")
    people = c.col(rail, "Persone", gap=8)
    for initials in agent.users:
        person = ad.USER_BY_INITIALS[initials]
        row = c.row(people, f"Persona {person.name}", gap=10)
        avatar(c, row, initials)
        who = c.col(row, "Chi", gap=0)
        c.text(who, "Nome", person.name, size=13, lh=17, style="SemiBold")
        c.text(who, "Ruolo", f"{person.role} · {'approva gli invii' if initials == 'DG' else 'usa'}", size=12, lh=16, color="testo-3")
    section(c, rail, "Esempi")
    for text in ("Sollecita le fatture scadute da più di 30 giorni", "Prepara una diffida per C-0154", "Riassumi lo stato dei solleciti di ottobre"):
        chip = c.row(rail, f"Esempio {text}", gap=8, pad=[9, 12, 9, 12], radius=12, fill="carta", stroke="bordo")
        c.text(chip, "Testo", text, size=13, lh=17, color="testo-2", fill_width=True)
    return frame


# ------------------------------------------------------------------ V2-03 Agenti

def v2_team(c: Canvas, x: float, y: float, name: str = "V2-03 Il team — Chiaro") -> int:
    frame = board(c, name, x, y)
    topbar(c, frame, "Agenti")
    main = c.col(frame, "Principale", gap=16, pad=[22, 32, 22, 32], sv="fill")
    head = c.row(main, "Testa", gap=12)
    names = c.col(head, "Titolo", gap=2)
    c.text(names, "Titolo", "Agenti dell'azienda", size=26, lh=32, style="SemiBold")
    counts = ad.COUNTS
    c.text(names, "Conteggio", f"{len(ad.AGENTS)} agenti in {len(ad.AREAS)} aree · {counts['attivo']} attivi, {counts['in addestramento']} in addestramento, {counts['proposto']} proposto", size=13.5, lh=18, color="testo-2")
    c.spacer(head)
    button(c, head, "Proponi un agente", "Primario")
    filters = c.row(main, "Filtri", gap=6)
    for item in ("Tutte le aree",) + tuple(area.name for area in ad.AREAS):
        c.instance("Voce di navigazione", filters, name=f"Filtro {item}", props={"Stato": "Attiva" if item == "Tutte le aree" else "Normale", "Etichetta": item})
    grid = c.frame(main, "Aree", layout="h", wrap=True, gap=20, crossGap=18, sh="fill", sv="hug")
    for area in ad.AREAS:
        block = c.col(grid, f"Area {area.name}", gap=10, w=445, sh="fixed")
        top = c.row(block, "Testa", gap=10)
        icon(c, top, area.name)
        info = c.col(top, "Nomi", gap=0)
        c.text(info, "Area", area.name, size=15, lh=20, style="SemiBold")
        users = {u for a in area.agents for u in a.users}
        access = "aperta anche all'Amministrazione" if area.name == "Legale" else "solo l'area"
        c.text(info, "Accesso", f"usata da {len(users)} {'collega' if len(users) == 1 else 'colleghi'} · {access}", size=12, lh=16, color="testo-3")
        cards = c.row(block, "Schede", gap=14, cross="min")
        for agent in area.agents:
            agent_card(c, cards, agent, selected=agent.name == "Solleciti di pagamento", w=215)
    banner = c.row(main, "Crea", gap=12, pad=16, radius=16, fill="pagina-2", stroke="bordo")
    c.icon(banner, "plus", "testo", size=14, weight=1.6)
    text = c.col(banner, "Testo", gap=1)
    c.text(text, "Titolo", "Proponi un agente per la tua area", size=14, lh=18, style="SemiBold")
    c.text(text, "Dettaglio", "Descrivi il compito e le fonti: l'agente parte in addestramento sui dati condivisi, il responsabile d'area lo attiva.", size=12.5, lh=17, color="testo-2")
    return frame


# ------------------------------------------------------------------ V2-04 Cervello e dati

def privacy_side(c: Canvas, rail: int) -> None:
    section(c, rail, "Privacy e costi", fx.PERIOD.lower())
    pair = c.row(rail, "Copertura", gap=12)
    for value, text, color in ((fx.num(fx.COVERED_TOTAL), "dati coperti", "testo"), (str(fx.LEFT_IN_CLEAR), "usciti in chiaro", "ok")):
        tile = c.col(pair, f"Tile {text}", gap=0, pad=12, radius=14, fill="carta", stroke="bordo")
        c.text(tile, "Valore", value, size=24, lh=30, style="SemiBold", color=color)
        c.text(tile, "Testo", text, size=12, lh=16, color="testo-2")
    example = c.col(rail, "Esempio", gap=4, pad=12, radius=14, fill="carta", stroke="bordo")
    c.text(example, "Titolo", "Ciò che vede il fornitore di inferenza", size=12, lh=16, color="testo-3")
    c.text(example, "Testo", ad.PRIVACY_EXAMPLE, font="dati", size=11, lh=16, fill_width=True)
    spend = c.col(rail, "Spesa", gap=6, pad=12, radius=14, fill="carta", stroke="bordo")
    line = c.row(spend, "Valori", gap=8, cross="baseline")
    c.text(line, "Pagato", fx.usd(fx.PAID_TOTAL), size=20, lh=26, style="SemiBold")
    c.text(line, "Contro", f"di {fx.usd(fx.LIST_TOTAL)} a listino", size=12.5, lh=16, color="testo-2")
    lane = c.frame(spend, "Barra", w=322, h=8, sh="fixed", sv="fixed", fill="carta-3", radius=4)
    c.rect(lane, "Pagato", round(322 * float(fx.PAID_TOTAL / fx.LIST_TOTAL), 1), 8, "azione", radius=4, x=0, y=0)
    c.text(spend, "Risparmio", f"risparmio {fx.pct(fx.SAVE_LIST, fx.LIST_TOTAL)} sul listino OpenRouter · {fx.pct(fx.SAVE_BEST, fx.BEST_TOTAL)} sul miglior endpoint", size=12, lh=16, color="testo-2", fill_width=True)
    venues = c.col(rail, "Fornitori", gap=6, pad=12, radius=14, fill="carta", stroke="bordo")
    c.text(venues, "Titolo", "Fornitori con voto di affidabilità", size=12, lh=16, color="testo-3")
    for venue in fx.VENUES_USED:
        row = c.row(venues, f"Sede {venue.label}", gap=8)
        c.text(row, "Sede", venue.label, size=13, lh=17, style="SemiBold")
        c.spacer(row)
        c.text(row, "Voto", venue.trust, font="dati", size=11, lh=16, color="testo-2")
    row = c.row(venues, "Sede OpenRouter UE", gap=8)
    c.text(row, "Sede", "OpenRouter UE", size=13, lh=17, color="testo-3")
    c.spacer(row)
    c.text(row, "Stato", "non attivo · piano Business", size=12, lh=16, color="testo-3")


def v2_brain(c: Canvas, x: float, y: float, name: str = "V2-04 Cervello e dati — Chiaro") -> int:
    frame = board(c, name, x, y)
    topbar(c, frame, "Cervello e dati")
    body = c.row(frame, "Corpo", gap=0, sv="fill", cross="min")
    main = c.col(body, "Principale", gap=16, pad=[22, 32, 22, 32], sv="fill")
    head = c.col(main, "Titolo", gap=2)
    c.text(head, "Titolo", "Cervello e dati condivisi", size=26, lh=32, style="SemiBold")
    c.text(head, "Sotto", "Una sola memoria per tutta l'azienda: agenti e colleghi attingono agli stessi fatti e fonti, ciascuno con i suoi permessi. Le conversazioni private restano tue.", size=13.5, lh=19, color="testo-2", fill_width=True)
    tiles = c.row(main, "Numeri", gap=12)
    for text, value in ad.SHARING:
        tile = c.col(tiles, f"Numero {text}", gap=0, pad=14, radius=16, fill="pagina-2")
        c.text(tile, "Valore", value, size=22, lh=28, style="SemiBold")
        c.text(tile, "Testo", text, size=12.5, lh=16, color="testo-2")
    grid = c.row(main, "Schede", gap=14, cross="min", sv="fill")
    memory = c.col(grid, "Memoria", gap=8, pad=16, radius=18, fill="carta", stroke="bordo", sv="fill")
    section(c, memory, "Memoria aziendale", f"{len(ad.MEMORY)} di 126 ricordi")
    for fact, src, who, scope in ad.MEMORY:
        item = c.col(memory, f"Ricordo {fact}", gap=2, pad=[8, 0, 8, 0], stroke="bordo", sides=(0, 0, 1, 0))
        c.text(item, "Fatto", fact, size=13.5, lh=19, style="SemiBold", fill_width=True)
        c.text(item, "Origine", f"{src} · {who} · visibile a {scope}", size=12, lh=16, color="testo-3", fill_width=True)
    proposed = c.row(memory, "Proposti", gap=10, pad=12, radius=12, fill="pagina-2")
    c.icon(proposed, "spark", "testo-2", size=12, weight=1.3)
    c.text(proposed, "Testo", "3 ricordi proposti dagli agenti aspettano la conferma di un collega.", size=12.5, lh=17, color="testo-2", fill_width=True)
    button(c, proposed, "Rivedi")
    right = c.col(grid, "Fonti e persone", gap=14, sv="fill")
    sources = c.col(right, "Fonti", gap=6, pad=16, radius=18, fill="carta", stroke="bordo")
    section(c, sources, "Documenti e fonti", "6 collegate")
    for doc, kind, count, sync, scope in ad.DOCUMENTS:
        row = c.row(sources, f"Fonte {doc}", gap=8, pad=[3, 0, 3, 0])
        c.text(row, "Nome", doc, size=13, lh=17, style="SemiBold", w=196)
        c.text(row, "Tipo", f"{kind} · {count}", size=12, lh=16, color="testo-2")
        c.spacer(row)
        c.text(row, "Sync", sync, size=12, lh=16, color="testo-3")
    people = c.col(right, "Persone", gap=6, pad=16, radius=18, fill="carta", stroke="bordo", sv="fill")
    section(c, people, "Persone e ruoli", f"{len(ad.USERS)} persone")
    for person in ad.USERS:
        row = c.row(people, f"Persona {person.name}", gap=10)
        avatar(c, row, person.initials)
        c.text(row, "Nome", person.name, size=13, lh=17, style="SemiBold", w=130)
        c.text(row, "Ruolo", f"{person.area} · {person.permission}", size=12, lh=16, color="testo-2")
    rail = side(c, body)
    privacy_side(c, rail)
    return frame


BOARDS = (
    ("V2-01", "Home", "Chiaro", v2_home),
    ("V2-02", "Solleciti di pagamento", "Chiaro", v2_agent),
    ("V2-03", "Il team", "Chiaro", v2_team),
    ("V2-04", "Cervello e dati", "Chiaro", v2_brain),
)
