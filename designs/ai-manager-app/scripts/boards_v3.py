#!/usr/bin/env python3
"""V3 «Il manager che delega»: one conversation with the AI manager, the delegation drawn as a thread inside it,
the shared memory as a dark slab and the team room on the side. 01 Home, 02 Solleciti, 03 Stanza del team, 04 Cervello."""
from __future__ import annotations

from typing import Any, Optional, Sequence, Tuple

import app_data as ad
import fixtures as fx
from kit import BOARD_H, BOARD_W, Canvas, find

LEFT_W = 780
NAV = ("Conversazione", "Stanza del team", "Cervello e dati", "Impostazioni")
AREA_CODE = {area.name: area.code for area in ad.AREAS}
STATE_TONE = {"al lavoro": "Al lavoro", "riportato": "Riportato", "in attesa di approvazione": "Attenzione", "attivo": "Riportato", "in addestramento": "Attenzione", "proposto": "Neutro", "libero": "Neutro"}


def board(c: Canvas, name: str, x: float, y: float) -> int:
    return c.frame(None, name, w=BOARD_W, h=BOARD_H, x=x, y=y, fill="pagina", layout="v", gap=0, sh="fixed", sv="fixed", clip=True)


def button(c: Canvas, parent: int, label: str, kind: str = "Contorno", **layer: Any) -> int:
    return c.instance("Pulsante", parent, name=f"Pulsante {label}", props={"Tipo": kind, "Etichetta": label}, **layer)


def tag(c: Canvas, parent: int, tone: str, label: str, name: str = "Stato") -> int:
    return c.instance("Etichetta stato", parent, name=name, props={"Tono": tone, "Etichetta": label})


def avatar(c: Canvas, parent: int, sigla: str, kind: str = "Persona") -> int:
    return c.instance("Avatar", parent, name=f"Avatar {sigla}", props={"Tipo": kind, "Sigla": sigla})


def header(c: Canvas, frame: int, active: str) -> None:
    bar = c.row(frame, "Testata", h=58, sv="fixed", pad=[0, 28, 0, 28], gap=24, fill="carta", stroke="bordo", sides=(0, 0, 1, 0))
    brand = c.row(bar, "Marchio", gap=10, sh="hug", cross="baseline")
    c.text(brand, "Wordmark", ad.WORDMARK, font="voce", style="SemiBold", size=22, lh=28)
    c.text(brand, "Ruolo", f"AI manager di {ad.COMPANY}", size=12.5, lh=16, color="testo-3")
    nav = c.row(bar, "Navigazione", gap=20, sh="hug", sv="fill")
    for item in NAV:
        on = item == active
        link = c.frame(nav, f"Voce {item}", layout="h", sh="hug", sv="fill", stroke="manager" if on else None, sides=(0, 0, 2, 0) if on else None, weight=2)
        c.text(link, "Etichetta", item, size=13.5, lh=18, style="SemiBold" if on else None, color="testo" if on else "testo-2")
    c.spacer(bar)
    stack = c.row(bar, "Presenti", gap=-6, sh="hug")
    for person in ad.USERS:
        if person.online:
            avatar(c, stack, person.initials)
    c.text(bar, "Online", "4 colleghi online", size=12.5, lh=16, color="testo-2")


def body(c: Canvas, frame: int) -> Tuple[int, int]:
    row = c.row(frame, "Corpo", gap=0, sv="fill", cross="min")
    left = c.col(row, "Conversazione", w=LEFT_W, sh="fixed", sv="fill", fill="carta", stroke="bordo", sides=(0, 1, 0, 0), gap=0)
    right = c.col(row, "Squadra", sv="fill", pad=[22, 24, 22, 24], gap=16)
    return left, right


def thread(c: Canvas, left: int) -> int:
    return c.col(left, "Messaggi", gap=16, pad=[26, 44, 10, 44], sv="fill")


def manager(c: Canvas, parent: int, paragraphs: Sequence[str], *, signature: Optional[str] = None, actions: Sequence[Tuple[str, str]] = (), time: str = ad.NOW, size: float = 16.5) -> int:
    box = c.row(parent, "Messaggio del manager", gap=12, cross="min")
    avatar(c, box, "AI", "Manager")
    content = c.col(box, "Corpo", gap=8)
    head = c.row(content, "Testa", gap=8)
    c.text(head, "Chi", "AI manager", size=13, lh=17, style="SemiBold")
    c.text(head, "Ora", time, size=12, lh=16, color="testo-3")
    for paragraph in paragraphs:
        c.text(content, "Paragrafo", paragraph, font="voce", size=size, lh=round(size * 1.55), fill_width=True)
    if actions:
        row = c.row(content, "Azioni", gap=8)
        for text, kind in actions:
            button(c, row, text, kind)
    if signature:
        c.instance("Firma del motore", content, name="Firma del motore", props={"Testo": signature})
    return content


def user(c: Canvas, parent: int, text: str) -> int:
    row = c.row(parent, "Riga messaggio", gap=0, main="max")
    return c.instance("Messaggio utente", row, name="Messaggio", props={"Testo": text})


def delegation(c: Canvas, parent: int, steps: Sequence[Tuple[str, str, str]]) -> Tuple[int, int]:
    """The thread: a vertical line from the manager's avatar column, a knot per step, back to the manager."""
    box = c.frame(parent, "Filo della delega", layout="v", gap=14, sh="fill", sv="hug", pad=[2, 0, 2, 40])
    line = c.rect(box, "Filo", 2, 10, "filo", x=12, y=0)
    c.set(line, absolute=True)
    for step, who, what in steps:
        c.instance("Passaggio", box, name=f"Passaggio {step}", props={"Fase": step, "Chi": who, "Cosa": what}, sizingH="fill")
    return box, line


def fit_line(c: Canvas, box: int, line: int) -> None:
    height = c.m.call("get_node", {"id": box, "depth": 0})["height"]
    c.set(line, height=max(10.0, height - 18), y=10, x=52)


def composer(c: Canvas, left: int, hint: str) -> int:
    box = c.col(left, "Composizione", gap=6, pad=[8, 44, 18, 44])
    field = c.row(box, "Campo", gap=10, h=50, sv="fixed", pad=[0, 8, 0, 16], radius=10, fill="carta-2", stroke="bordo-forte")
    c.text(field, "Segnaposto", "Scrivi al manager…", font="voce", size=15.5, lh=22, color="testo-3")
    c.spacer(field)
    send = c.frame(field, "Invia", w=34, h=34, sh="fixed", sv="fixed", radius=8, fill="manager", layout="h", main="center")
    c.icon(send, "up", "manager-testo", size=12, weight=1.8)
    c.text(box, "Nota", hint, size=12, lh=16, color="testo-3")
    return box


def slab(c: Canvas, parent: int, used: Sequence[str], *, items: Sequence[Tuple[str, str, str, str]] = ad.MEMORY[:4], title_meta: str = "126 ricordi", sv: str = "hug") -> int:
    box = c.col(parent, "Memoria condivisa", gap=10, pad=20, radius=18, fill="lastra", sv=sv)
    head = c.row(box, "Testa", gap=8, cross="baseline")
    c.text(head, "Titolo", "Memoria condivisa", font="voce", style="SemiBold", size=19, lh=24, color="lastra-testo")
    c.spacer(head)
    c.text(head, "Conteggio", f"{title_meta} · usati qui: {len(used)}" if used else title_meta, size=12, lh=16, color="lastra-testo-2")
    for fact, src, who, scope in items:
        c.instance("Ricordo", box, name=f"Ricordo {fact}", props={"Stato": "Usato qui" if fact in used else "Normale", "Fatto": fact, "Origine": f"{src} · {who} · {scope}"}, sizingH="fill")
    c.text(box, "Piede", "Colleghi e agenti attingono da qui, ciascuno con i permessi della sua area.", size=12, lh=16, color="lastra-testo-2", fill_width=True)
    if not used:
        proposed = c.row(box, "Proposti", gap=10, pad=[10, 12, 10, 12], radius=8, fill="lastra-2")
        c.text(proposed, "Testo", "3 ricordi proposti dagli agenti aspettano la conferma di un collega.", size=12.5, lh=17, color="lastra-testo", fill_width=True)
        c.text(proposed, "Azione", "Rivedi", size=12.5, lh=17, style="SemiBold", color="lastra-accento")
    return box


def desk(c: Canvas, parent: int, agent: str, doing: str, whom: str, state: str) -> int:
    area = ad.AGENT_BY_NAME[agent].area
    inst = c.instance("Scrivania", parent, name=f"Scrivania {agent}", props={"Nome": agent, "Lavoro": f"{doing} · per {whom}"}, sizingH="fill")
    tree = c.tree(inst, 6)
    c.m.cmd("instance.setProperties", {"ids": [find(tree, "Agente")["id"]], "properties": {"Sigla": AREA_CODE[area]}})
    c.m.cmd("instance.setProperties", {"ids": [find(tree, "Stato")["id"]], "properties": {"Tono": STATE_TONE[state], "Etichetta": state}})
    return inst


def room(c: Canvas, parent: int, rows: Sequence[Tuple[str, str, str, str]] = ad.TEAM_ROOM, sv: str = "hug") -> int:
    box = c.col(parent, "Stanza del team", gap=8, sv=sv)
    head = c.row(box, "Testa", gap=8, cross="baseline")
    c.text(head, "Titolo", "Stanza del team", font="voce", style="SemiBold", size=19, lh=24)
    c.spacer(head)
    c.text(head, "Conteggio", f"{len(rows)} lavori aperti · chi fa cosa per chi", size=12, lh=16, color="testo-3")
    for agent, doing, whom, state in rows:
        desk(c, box, agent, doing, whom, state)
    return box


def mini_table(c: Canvas, parent: int) -> None:
    table = c.col(parent, "Tabella", gap=0, radius=8, stroke="bordo", fill="carta-2", pad=[2, 12, 2, 12])
    for number, client, amount, days, sent in sorted(ad.LATE, key=lambda item: -item[3]):
        row = c.row(table, f"Fattura {number}", gap=12, h=26, sv="fixed")
        c.text(row, "Fattura", f"{number} · {client}", size=12.5, lh=16, w=140, tnum=True)
        c.text(row, "Importo", fx.eur(amount), size=12.5, lh=16, w=84, tnum=True, align="right", style="SemiBold")
        c.text(row, "Ritardo", f"{days} giorni", size=12.5, lh=16, tnum=True, color="critico" if days >= 30 else "testo-2")


# ------------------------------------------------------------------ V3-01 Home

def v3_home(c: Canvas, x: float, y: float, name: str = "V3-01 Home — Chiaro") -> int:
    frame = board(c, name, x, y)
    header(c, frame, "Conversazione")
    left, right = body(c, frame)
    messages = thread(c, left)
    c.text(messages, "Saluto", "Buongiorno, Marta. La squadra ha cinque lavori aperti; uno aspetta te.", font="voce", size=23, lh=31, fill_width=True)
    user(c, messages, ad.HOME_QUESTION)
    manager(c, messages, ["Lo chiedo a Scadenze, che tiene lo scadenzario dell'Amministrazione."], time="10:41", size=16)
    box, line = delegation(c, messages, (
        ("Affidato", "Scadenze · Amministrazione", "dal manager alle 10:41, per Marta Ferri"),
        ("Al lavoro", "Scadenze", "legge lo scadenzario condiviso, aggiornato oggi alle 08:00"),
        ("Riportato", "Scadenze", f"quattro fatture oltre la scadenza, {fx.eur(ad.LATE_TOTAL)} in tutto"),
    ))
    report = c.col(messages, "Riporto", gap=0, pad=[0, 0, 0, 40])
    mini_table(c, report)
    fit_line(c, box, line)
    manager(c, messages, [
        "Per la regola del Legale, C-0187 va al secondo sollecito e C-0203 al primo. Affido i due solleciti a Solleciti di pagamento?",
    ], signature=ad.HOME_SIGNATURE, actions=(("Affida i solleciti", "Primario"), ("Solo C-0187", "Contorno"), ("Non ora", "Fantasma")))
    composer(c, left, "Parli solo con il manager: sceglie lui l'agente e ti chiede conferma prima di agire.")
    slab(c, right, (ad.MEMORY[0][0], ad.MEMORY[1][0]))
    room(c, right, sv="fill")
    return frame


# ------------------------------------------------------------------ V3-02 Solleciti di pagamento

def letter(c: Canvas, parent: int) -> None:
    card = c.col(parent, "Bozza", gap=8, pad=[14, 16, 14, 16], radius=10, fill="carta", stroke="bordo-forte")
    head = c.row(card, "Testa", gap=8)
    c.text(head, "Titolo", "Bozza · secondo sollecito", size=13.5, lh=18, style="SemiBold")
    c.spacer(head)
    c.text(card, "Oggetto", f"Oggetto: {ad.REMINDER_SUBJECT}", font="voce", style="SemiBold", size=14, lh=20, fill_width=True)
    for index, line in enumerate(ad.REMINDER_BODY[:3]):
        c.text(card, f"Riga {index}", line, font="voce", size=14, lh=20.5, fill_width=True)
    c.text(card, "Chiusa", "Cordiali saluti · Ufficio amministrazione, Valmora Componenti S.r.l.", font="voce", size=13.5, lh=19, color="testo-2", fill_width=True)
    c.text(card, "Nota", ad.REMINDER_NOTE, size=12, lh=16, color="testo-3", fill_width=True)


def v3_agent(c: Canvas, x: float, y: float, name: str = "V3-02 Solleciti di pagamento — Chiaro") -> int:
    frame = board(c, name, x, y)
    header(c, frame, "Conversazione")
    left, right = body(c, frame)
    messages = thread(c, left)
    c.set(messages, gap=14)
    user(c, messages, ad.REMINDER_ASK)
    manager(c, messages, ["Passo la richiesta a Solleciti di pagamento, del Legale."], time="10:37", size=16)
    box, line = delegation(c, messages, (
        ("Affidato", "Solleciti di pagamento · Legale", "dal manager alle 10:37, per Marta Ferri"),
        ("Al lavoro", "Solleciti di pagamento", "legge fattura 2026/0418, contratto C-0187 e la PEC del 15 ottobre"),
        ("Riportato", "Solleciti di pagamento", "bozza del secondo sollecito, che cita l'articolo «Pagamenti» del contratto"),
        ("Approvazione", "Davide Greco · Legale", "l'invio esterno del Legale va approvato dal responsabile d'area"),
    ))
    fit_line(c, box, line)
    draft = c.col(messages, "Bozza riportata", gap=10, pad=[0, 0, 0, 40])
    letter(c, draft)
    actions = c.row(draft, "Azioni", gap=8)
    button(c, actions, "Approva e invia via PEC", "Primario")
    button(c, actions, "Modifica")
    button(c, actions, "Chiedi a Davide", "Fantasma")
    c.instance("Firma del motore", draft, name="Firma del motore", props={"Testo": ad.REMINDER_SIGNATURE})
    composer(c, left, "Il manager ha affidato il lavoro; la bozza resta in questa conversazione, condivisa con il Legale.")
    work = c.col(right, "Il lavoro", gap=10, pad=18, radius=14, fill="carta", stroke="bordo")
    head = c.row(work, "Testa", gap=10)
    avatar(c, head, "LE", "Agente")
    names = c.col(head, "Nomi", gap=0)
    c.text(names, "Nome", "Solleciti di pagamento", font="voce", style="SemiBold", size=17, lh=22)
    c.text(names, "Area", "agente del Legale · attivo · 46 richieste a novembre", size=12, lh=16, color="testo-3")
    for what, where in ad.REMINDER_USED:
        row = c.row(work, f"Dato {what}", gap=8, cross="min")
        c.icon(row, "bookmark", "manager", size=12, weight=1.3)
        info = c.col(row, "Testo", gap=0)
        c.text(info, "Cosa", what, size=13, lh=17, style="SemiBold")
        c.text(info, "Dove", where, size=12, lh=16, color="testo-3")
    approver = c.row(work, "Approvazione", gap=10, pad=[10, 12, 10, 12], radius=10, fill="attenzione-tenue")
    avatar(c, approver, "DG")
    c.text(approver, "Testo", "Davide Greco, responsabile del Legale, è online: l'approvazione gli arriva nella stanza del team.", size=12.5, lh=17, color="testo", fill_width=True)
    slab(c, right, (ad.MEMORY[1][0],), items=ad.MEMORY[:2])
    room(c, right, rows=ad.TEAM_ROOM[:2], sv="fill")
    return frame


# ------------------------------------------------------------------ V3-03 Stanza del team

BUSY = {row[0]: row for row in ad.TEAM_ROOM}


def v3_team(c: Canvas, x: float, y: float, name: str = "V3-03 Il team — Chiaro") -> int:
    frame = board(c, name, x, y)
    header(c, frame, "Stanza del team")
    main = c.col(frame, "Stanza", gap=14, pad=[22, 28, 22, 28], sv="fill")
    head = c.row(main, "Testa", gap=12, cross="baseline")
    c.text(head, "Titolo", "Stanza del team", font="voce", style="SemiBold", size=26, lh=32)
    counts = ad.COUNTS
    c.text(head, "Conteggio", f"{len(ad.AGENTS)} agenti in {len(ad.AREAS)} aree · {counts['attivo']} attivi, {counts['in addestramento']} in addestramento, {counts['proposto']} proposto", size=13, lh=17, color="testo-3")
    c.spacer(head)
    c.text(head, "Regola", "si affida lavoro solo tramite il manager", size=12.5, lh=16, color="testo-2")
    grid = c.frame(main, "Aree", layout="h", wrap=True, gap=14, crossGap=14, sh="fill", sv="hug")
    for area in ad.AREAS:
        room_box = c.col(grid, f"Area {area.name}", gap=8, w=450, sh="fixed", pad=14, radius=14, fill="carta", stroke="bordo")
        top = c.row(room_box, "Testa", gap=8, cross="baseline")
        c.text(top, "Area", area.name, font="voce", style="SemiBold", size=17, lh=22)
        c.spacer(top)
        users = {u for a in area.agents for u in a.users}
        c.text(top, "Chi", f"affidano lavoro: {len(users)} {'collega' if len(users) == 1 else 'colleghi'}", size=12, lh=16, color="testo-3")
        for agent in area.agents:
            if agent.name in BUSY:
                _, doing, whom, state = BUSY[agent.name]
            elif agent.status == "attivo":
                doing, whom, state = "nessun lavoro aperto", "tutti", "libero"
            else:
                doing, whom, state = agent.does, "il responsabile d'area", agent.status
            desk(c, room_box, agent.name, doing, whom, state)
    proposal = c.row(main, "Proposta del manager", gap=14, pad=16, radius=14, fill="manager-tenue", cross="min")
    avatar(c, proposal, "AI", "Manager")
    text = c.col(proposal, "Testo", gap=2)
    c.text(text, "Titolo", "Il manager propone un agente: Contenuti, per il Marketing", font="voce", style="SemiBold", size=16, lh=22)
    c.text(text, "Dettaglio", "In ottobre Giorgio Sala ha chiesto 14 volte testi per le schede prodotto. L'agente partirebbe in addestramento sulle schede e sul manuale di stile.", size=13, lh=18, color="testo-2", fill_width=True)
    acts = c.row(proposal, "Azioni", gap=8, sh="hug")
    button(c, acts, "Approva la proposta", "Primario")
    button(c, acts, "Non ora")
    rules = c.row(main, "Regole", gap=12)
    for text in ("Il manager affida ogni lavoro all'agente dell'area giusta.", "Gli agenti in addestramento lavorano solo in prova, senza invii.", "Gli invii esterni aspettano il responsabile d'area."):
        item = c.row(rules, f"Regola {text}", gap=8, pad=12, radius=10, fill="carta", stroke="bordo", cross="min")
        c.icon(item, "check", "manager", size=12, weight=1.8)
        c.text(item, "Testo", text, size=12.5, lh=17, color="testo-2", fill_width=True)
    return frame


# ------------------------------------------------------------------ V3-04 Cervello e dati

def v3_brain(c: Canvas, x: float, y: float, name: str = "V3-04 Cervello e dati — Chiaro") -> int:
    frame = board(c, name, x, y)
    header(c, frame, "Cervello e dati")
    row = c.row(frame, "Corpo", gap=20, sv="fill", pad=[22, 28, 22, 28], cross="min")
    left = c.col(row, "Sinistra", gap=16, w=640, sh="fixed", sv="fill")
    slab(c, left, (), items=ad.MEMORY, title_meta="126 ricordi", sv="fill")
    sources = c.col(left, "Fonti", gap=6, pad=16, radius=14, fill="carta", stroke="bordo")
    head = c.row(sources, "Testa", gap=8)
    c.text(head, "Titolo", "Fonti collegate", font="voce", style="SemiBold", size=17, lh=22)
    c.spacer(head)
    button(c, head, "Collega una fonte")
    for doc, kind, count, sync, scope in ad.DOCUMENTS:
        line = c.row(sources, f"Fonte {doc}", gap=8, h=22, sv="fixed")
        c.text(line, "Nome", doc, size=13, lh=17, style="SemiBold", w=230)
        c.text(line, "Tipo", f"{kind} · {count}", size=12, lh=16, color="testo-2")
        c.spacer(line)
        c.text(line, "Ambito", scope, size=12, lh=16, color="testo-3")
    right = c.col(row, "Destra", gap=16, sv="fill")
    people = c.col(right, "Persone", gap=6, pad=16, radius=14, fill="carta", stroke="bordo")
    c.text(people, "Titolo", "Persone e ruoli", font="voce", style="SemiBold", size=17, lh=22)
    for person in ad.USERS:
        line = c.row(people, f"Persona {person.name}", gap=10)
        avatar(c, line, person.initials)
        c.text(line, "Nome", person.name, size=13, lh=17, style="SemiBold", w=120)
        c.text(line, "Ruolo", f"{person.area} · {person.permission}", size=12, lh=16, color="testo-2")
    shared = c.row(right, "Condiviso", gap=10)
    for text, value in ad.SHARING[:2]:
        tile = c.col(shared, f"Numero {text}", gap=0, pad=12, radius=12, fill="carta-3")
        c.text(tile, "Valore", value, font="voce", style="SemiBold", size=22, lh=28)
        c.text(tile, "Testo", text, size=12, lh=16, color="testo-2")
    privacy = c.col(right, "Privacy e costi", gap=8, pad=16, radius=14, fill="carta", stroke="bordo", sv="fill")
    top = c.row(privacy, "Testa", gap=8, cross="baseline")
    c.text(top, "Titolo", "Privacy e costi", font="voce", style="SemiBold", size=17, lh=22)
    c.spacer(top)
    c.text(top, "Periodo", fx.PERIOD.lower(), size=12, lh=16, color="testo-3")
    facts = c.row(privacy, "Numeri", gap=18, cross="min")
    for value, text, color in ((fx.num(fx.COVERED_TOTAL), "dati coperti", "testo"), (str(fx.LEFT_IN_CLEAR), "usciti in chiaro", "ok"), (fx.usd(fx.PAID_TOTAL), f"contro {fx.usd(fx.LIST_TOTAL)} di listino", "testo")):
        block = c.col(facts, f"Numero {text}", gap=0, sh="hug")
        c.text(block, "Valore", value, font="voce", style="SemiBold", size=20, lh=26, color=color)
        c.text(block, "Testo", text, size=12, lh=16, color="testo-2")
    c.text(privacy, "Risparmio", f"risparmio {fx.pct(fx.SAVE_LIST, fx.LIST_TOTAL)} sul listino OpenRouter, {fx.pct(fx.SAVE_BEST, fx.BEST_TOTAL)} sul miglior endpoint · fornitori: Surplus trusted 0,85 · 0,70, Surplus non trusted 0,45 · 0,30, OpenRouter 1,00 (riserva e tetto), OpenRouter UE non attivo", size=12, lh=17, color="testo-2", fill_width=True)
    example = c.col(privacy, "Esempio", gap=3, pad=10, radius=8, fill="carta-2")
    c.text(example, "Titolo", "Il fornitore di inferenza vede:", size=11.5, lh=15, color="testo-3")
    c.text(example, "Testo", ad.PRIVACY_EXAMPLE, font="dati", size=10.5, lh=15, fill_width=True)
    return frame


BOARDS = (
    ("V3-01", "Home", "Chiaro", v3_home),
    ("V3-02", "Solleciti di pagamento", "Chiaro", v3_agent),
    ("V3-03", "Il team", "Chiaro", v3_team),
    ("V3-04", "Cervello e dati", "Chiaro", v3_brain),
)
