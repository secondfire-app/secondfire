#!/usr/bin/env python3
"""V1 «Chat con team a lato»: sidebar with chats and team, the chat in a reading column, a right panel with what
the agent produces and the company data it used. 01 Home, 02 Solleciti, 03 Il team, 04 Cervello e dati."""
from __future__ import annotations

from typing import Any, Optional, Sequence, Tuple

import app_data as ad
import fixtures as fx
from kit import BOARD_H, BOARD_W, Canvas

SIDEBAR_W, PANEL_W = 272, 420
STATUS_TONE = {"attivo": "Ok", "in addestramento": "Attenzione", "proposto": "Neutro"}


def board(c: Canvas, name: str, x: float, y: float) -> int:
    return c.frame(None, name, w=BOARD_W, h=BOARD_H, x=x, y=y, fill="pagina", layout="h", gap=0, sh="fixed", sv="fixed", clip=True, cross="min")


def button(c: Canvas, parent: int, label: str, kind: str = "Contorno", **layer: Any) -> int:
    return c.instance("Pulsante", parent, name=f"Pulsante {label}", props={"Tipo": kind, "Etichetta": label}, **layer)


def tag(c: Canvas, parent: int, tone: str, label: str, name: str = "Stato") -> int:
    return c.instance("Etichetta stato", parent, name=name, props={"Tono": tone, "Etichetta": label})


def avatar(c: Canvas, parent: int, sigla: str, kind: str = "Persona") -> int:
    return c.instance("Avatar", parent, name=f"Avatar {sigla}", props={"Tipo": kind, "Sigla": sigla})


def label(c: Canvas, parent: int, text: str) -> int:
    return c.text(parent, f"Sezione {text}", text.upper(), size=11, lh=14, style="Bold", color="testo-3", tracking="8%")


def sidebar(c: Canvas, frame: int, *, active_chat: Optional[str] = None, active_agent: Optional[str] = None, page: Optional[str] = None) -> None:
    bar = c.col(frame, "Barra laterale", w=SIDEBAR_W, sh="fixed", sv="fill", fill="barra", stroke="bordo", sides=(0, 1, 0, 0), pad=[18, 16, 14, 16], gap=12)
    brand = c.col(bar, "Marchio", gap=0)
    c.text(brand, "Wordmark", ad.WORDMARK, font="voce", style="Bold", size=20, lh=26)
    c.text(brand, "Azienda", ad.COMPANY, size=12, lh=16, color="testo-3")
    new = c.row(bar, "Nuova chat", gap=8, h=36, sv="fixed", pad=[0, 12, 0, 12], radius=10, fill="carta", stroke="bordo-forte")
    c.icon(new, "plus", "testo", size=12, weight=1.6)
    c.text(new, "Etichetta", "Nuova chat", size=13.5, lh=18, style="Bold")
    search = c.row(bar, "Cerca", gap=8, h=32, sv="fixed", pad=[0, 12, 0, 12], radius=10, fill="carta-2")
    c.text(search, "Segnaposto", "Cerca nelle conversazioni", size=13, lh=17, color="testo-3")
    head = c.row(bar, "Testa recenti", gap=8)
    label(c, head, "Recenti")
    c.spacer(head)
    c.ellipse(head, "Condivisa", 6, "condiviso")
    c.text(head, "Condivise", "condivise", size=11.5, lh=14, color="testo-3")
    c.icon(head, "lock", "testo-3", size=11, weight=1.2)
    c.text(head, "Private", "private", size=11.5, lh=14, color="testo-3")
    recent = c.col(bar, "Recenti", gap=1)
    for title, agent, shared, when, private in ad.CONVERSATIONS:
        detail = f"{agent or 'AI manager'} · {when}"
        state = "Attiva" if title == active_chat else "Normale"
        c.instance("Voce conversazione", recent, name=f"Conversazione {title}", props={"Stato": state, "Tipo": "Privata" if private else "Condivisa", "Titolo": title, "Dettaglio": detail}, sizingH="fill")
    head = c.row(bar, "Testa team", gap=8)
    label(c, head, "Team")
    c.spacer(head)
    c.text(head, "Conteggio", f"{len(ad.AGENTS)} agenti", size=11.5, lh=14, color="testo-3")
    team = c.col(bar, "Team", gap=0, sv="fill")
    for area in ad.AREAS:
        open_area = area.name == "Legale"
        row = c.row(team, f"Area {area.name}", gap=6, h=24, sv="fixed", pad=[0, 8, 0, 8], radius=6, fill="carta-3" if page == "team" and area.name == "Legale" else None)
        c.icon(row, "chevron-down" if open_area else "chevron", "testo-3", size=11, weight=1.4)
        c.text(row, "Area", area.name, size=13, lh=17, style="Bold")
        c.spacer(row)
        c.text(row, "Numero", str(len(area.agents)), size=11.5, lh=15, color="testo-3")
        if open_area:
            for agent in area.agents:
                item = c.instance("Voce agente", team, name=f"Agente {agent.name}", props={"Stato": agent.status, "Nome": agent.name}, sizingH="fill")
                if agent.name == active_agent:
                    c.bind([item], "fill", "carta-3")
    foot = c.col(bar, "Piede", gap=6, pad=[10, 0, 0, 0], stroke="bordo", sides=(1, 0, 0, 0))
    for text, key in (("Cervello e dati", "brain"), ("Impostazioni", "settings")):
        link = c.row(foot, f"Collegamento {text}", gap=8, h=28, sv="fixed", pad=[0, 8, 0, 8], radius=6, fill="carta-3" if page == key else None)
        c.icon(link, "spark" if key == "brain" else "edit", "testo-2", size=12, weight=1.3)
        c.text(link, "Testo", text, size=13, lh=17, style="Bold" if page == key else None)
    me = c.row(foot, "Utente", gap=8)
    avatar(c, me, ad.ME.initials)
    who = c.col(me, "Chi", gap=0)
    c.text(who, "Nome", ad.ME.name, size=13, lh=17, style="Bold")
    c.text(who, "Ruolo", ad.ME.permission, size=11.5, lh=15, color="testo-3")


def chat_header(c: Canvas, center: int, title: str, meta: str, people: Sequence[str], *, agent: Optional[Tuple[str, str]] = None) -> int:
    head = c.row(center, "Testata chat", gap=12, h=60, sv="fixed", pad=[0, 28, 0, 28], stroke="bordo", sides=(0, 0, 1, 0))
    if agent:
        avatar(c, head, agent[0], "Agente")
    names = c.col(head, "Titolo", gap=0)
    c.text(names, "Titolo", title, font="voce", style="Bold", size=17, lh=22)
    c.text(names, "Dettaglio", meta, size=12, lh=16, color="testo-3")
    stack = c.row(head, "Partecipanti", gap=-6, sh="hug")
    for initials in people:
        avatar(c, stack, initials)
    button(c, head, "Condividi")
    return head


def thread(c: Canvas, center: int) -> int:
    outer = c.col(center, "Conversazione", gap=0, sv="fill", pad=[22, 48, 10, 48])
    return c.col(outer, "Messaggi", gap=18)


def user(c: Canvas, parent: int, text: str, author: Optional[str] = None) -> int:
    row = c.row(parent, "Riga messaggio", gap=0, main="max")
    return c.instance("Messaggio utente", row, name="Messaggio", props={"Testo": text, "Autore": author or ad.ME.name, "Con autore": bool(author)})


def answer(c: Canvas, parent: int, who: str, sigla: str, kind: str, paragraphs: Sequence[str], signature: str,
           sources: Sequence[str] = (), actions: Sequence[Tuple[str, str]] = (), time: str = ad.NOW) -> int:
    box = c.col(parent, f"Risposta {who}", gap=8)
    head = c.row(box, "Testa", gap=8)
    avatar(c, head, sigla, kind)
    c.text(head, "Chi", who, size=13, lh=17, style="Bold")
    c.text(head, "Ora", time, size=12, lh=16, color="testo-3")
    body = c.col(box, "Corpo", gap=8, pad=[0, 0, 0, 36])
    for paragraph in paragraphs:
        c.text(body, "Paragrafo", paragraph, font="voce", size=15.5, lh=25, fill_width=True)
    if actions:
        row = c.row(body, "Azioni", gap=8)
        for text, style in actions:
            button(c, row, text, style)
    meta = c.row(body, "Firma e fonti", gap=8, wrap=True, crossGap=6)
    c.instance("Firma del motore", meta, name="Firma del motore", props={"Testo": signature})
    for text in sources:
        c.instance("Fonte", meta, name=f"Fonte {text}", props={"Testo": text})
    return box


def composer(c: Canvas, center: int, placeholder: str, agent: str, suggestions: Sequence[str] = ()) -> int:
    box = c.col(center, "Composizione", gap=10, pad=[8, 48, 18, 48])
    if suggestions:
        chips = c.row(box, "Suggerimenti", gap=8)
        for text in suggestions:
            c.instance("Suggerimento", chips, name=f"Suggerimento {text}", props={"Testo": text})
    field = c.col(box, "Campo", gap=10, pad=[12, 14, 10, 16], radius=16, fill="carta", stroke="bordo-forte")
    c.text(field, "Segnaposto", placeholder, font="voce", size=15, lh=22, color="testo-3")
    tools = c.row(field, "Strumenti", gap=8)
    pick = c.row(tools, "Agente", gap=6, h=28, sv="fixed", sh="hug", pad=[0, 10, 0, 10], radius=14, fill="carta-2")
    c.text(pick, "Valore", agent, size=12.5, lh=16, style="Bold")
    c.icon(pick, "chevron-down", "testo-3", size=11)
    c.text(tools, "Allega", "Allega un documento", size=12.5, lh=16, color="testo-3")
    c.spacer(tools)
    send = c.frame(tools, "Invia", w=32, h=32, sh="fixed", sv="fixed", radius=10, fill="accento", layout="h", main="center")
    c.icon(send, "up", "accento-testo", size=12, weight=1.8)
    return box


def panel(c: Canvas, frame: int, title: str, meta: str) -> int:
    box = c.col(frame, "Pannello", w=PANEL_W, sh="fixed", sv="fill", fill="carta", stroke="bordo", sides=(0, 0, 0, 1), pad=[0, 0, 0, 0], gap=0)
    head = c.col(box, "Testata pannello", gap=2, pad=[16, 22, 14, 22], stroke="bordo", sides=(0, 0, 1, 0))
    c.text(head, "Titolo", title, font="voce", style="Bold", size=16, lh=22)
    c.text(head, "Dettaglio", meta, size=12, lh=16, color="testo-3")
    return c.col(box, "Contenuto pannello", gap=14, pad=[16, 22, 16, 22], sv="fill")


def used_data(c: Canvas, parent: int, items: Sequence[Tuple[str, str]], title: str = "Dati aziendali usati") -> int:
    box = c.col(parent, "Dati usati", gap=6)
    label(c, box, title)
    for what, where in items:
        row = c.row(box, f"Dato {what}", gap=10, pad=[8, 10, 8, 10], radius=10, fill="carta-2", cross="min")
        c.icon(row, "bookmark", "accento", size=12, weight=1.3)
        info = c.col(row, "Testo", gap=0)
        c.text(info, "Cosa", what, size=13, lh=17, style="Bold")
        c.text(info, "Dove", where, size=12, lh=16, color="testo-3")
    return box


# ------------------------------------------------------------------ V1-01 Home

def late_table(c: Canvas, parent: int) -> None:
    table = c.col(parent, "Tabella", gap=0, radius=10, stroke="bordo", fill="carta")
    head = c.row(table, "Intestazione", gap=6, h=30, sv="fixed", pad=[0, 12, 0, 12], fill="carta-2", radius=[10, 10, 0, 0])
    for text, width in (("Fattura", 70), ("Cliente", 54), ("Importo", 86), ("Ritardo", 60), ("Solleciti", 0)):
        c.text(head, f"Colonna {text}", text, size=11.5, lh=15, style="Bold", color="testo-3", w=width or None)
    for number, client, amount, days, sent in sorted(ad.LATE, key=lambda item: -item[3]):
        row = c.row(table, f"Fattura {number}", gap=6, h=34, sv="fixed", pad=[0, 12, 0, 12], stroke="bordo", sides=(1, 0, 0, 0))
        c.text(row, "Fattura", number, size=12.5, lh=17, w=70, tnum=True)
        c.text(row, "Cliente", client, size=12.5, lh=17, w=54)
        c.text(row, "Importo", fx.eur(amount), size=12.5, lh=17, w=86, tnum=True, align="right")
        c.text(row, "Ritardo", f"{days} giorni", size=12.5, lh=17, w=60, tnum=True, color="critico" if days >= 30 else "testo")
        c.text(row, "Solleciti", "1 inviato" if sent else "nessuno", size=12, lh=16, color="testo-2")
    total = c.row(table, "Totale", gap=6, h=34, sv="fixed", pad=[0, 12, 0, 12], stroke="bordo", sides=(1, 0, 0, 0))
    c.text(total, "Voce", "Totale", size=12.5, lh=17, style="Bold", w=130)
    c.text(total, "Importo", fx.eur(ad.LATE_TOTAL), size=12.5, lh=17, style="Bold", w=86, tnum=True, align="right")


def v1_home(c: Canvas, x: float, y: float, name: str = "V1-01 Home — Chiaro") -> int:
    frame = board(c, name, x, y)
    sidebar(c, frame, active_chat="Incassi in ritardo")
    center = c.col(frame, "Centro", sv="fill", gap=0)
    chat_header(c, center, "Incassi in ritardo", "AI manager · condivisa con tutta l'azienda", ("MF", "LB", "DG"))
    messages = thread(c, center)
    hello = c.col(messages, "Saluto", gap=2)
    c.text(hello, "Saluto", "Buongiorno, Marta.", font="voce", style="Bold", size=28, lh=36)
    c.text(hello, "Data", f"Oggi è {ad.TODAY}. Il cervello aziendale è aggiornato alle 08:00.", size=13.5, lh=18, color="testo-3")
    user(c, messages, ad.HOME_QUESTION)
    answer(c, messages, "AI manager", "AI", "Manager", [
        f"Questo mese quattro fatture sono oltre la scadenza, per {fx.eur(ad.LATE_TOTAL)} in tutto. La più vecchia è la 2026/0418 di C-0187: "
        "12.480,00 €, 32 giorni di ritardo, un sollecito già inviato.",
        "Per la regola dei solleciti dell'area Legale, C-0187 è al secondo sollecito e C-0203 al primo. Ho messo il dettaglio nel pannello.",
    ], ad.HOME_SIGNATURE, ad.HOME_SOURCES, actions=(("Passa a Solleciti di pagamento", "Primario"), ("Solo C-0187", "Contorno")))
    composer(c, center, "Scrivi all'AI manager…", "AI manager", ad.SUGGESTIONS)
    content = panel(c, frame, "Incassi in ritardo", "tabella creata dall'AI manager alle 10:42 · condivisa")
    late_table(c, content)
    actions = c.row(content, "Azioni", gap=8)
    button(c, actions, "Prepara i solleciti", "Primario")
    button(c, actions, "Esporta")
    used_data(c, content, (("Scadenzario", "gestionale · Amministrazione · oggi 08:00"), ("Fatture 2026", "1.284 documenti · Amministrazione"),
                           ("Regola dei solleciti", "memoria aziendale · Legale")))
    return frame


# ------------------------------------------------------------------ V1-02 Solleciti di pagamento

def draft(c: Canvas, parent: int) -> None:
    head = c.row(parent, "Stato bozza", gap=8)
    tag(c, head, "Attenzione", f"da approvare · {ad.REMINDER_APPROVER}")
    c.spacer(head)
    c.text(head, "Versione", "versione 2", size=12, lh=16, color="testo-3")
    letter = c.col(parent, "Lettera", gap=8, pad=[14, 16, 14, 16], radius=10, stroke="bordo", fill="pagina")
    c.text(letter, "Oggetto", f"Oggetto: {ad.REMINDER_SUBJECT}", font="voce", style="Bold", size=13.5, lh=20, fill_width=True)
    for index, line in enumerate(ad.REMINDER_BODY):
        c.text(letter, f"Riga {index}", line, font="voce", size=13, lh=19.5, fill_width=True, color="testo" if index < 4 else "testo-2")
    note = c.row(parent, "Nota interessi", gap=8, cross="min", pad=[8, 10, 8, 10], radius=10, fill="carta-2")
    c.icon(note, "dash", "testo-3", size=12)
    c.text(note, "Testo", ad.REMINDER_NOTE, size=12, lh=16, color="testo-2", fill_width=True)
    actions = c.row(parent, "Azioni", gap=8)
    button(c, actions, "Approva e invia via PEC", "Primario")
    button(c, actions, "Modifica")
    button(c, actions, "Chiedi a Davide", "Fantasma")


def v1_agent(c: Canvas, x: float, y: float, name: str = "V1-02 Solleciti di pagamento — Chiaro") -> int:
    frame = board(c, name, x, y)
    sidebar(c, frame, active_chat="Solleciti di novembre", active_agent="Solleciti di pagamento")
    center = c.col(frame, "Centro", sv="fill", gap=0)
    chat_header(c, center, "Solleciti di novembre", "agente Solleciti di pagamento · Legale · condivisa con Legale e Amministrazione", ("MF", "DG", "LB"), agent=("LE", ""))
    messages = thread(c, center)
    user(c, messages, ad.REMINDER_ASK)
    answer(c, messages, "Solleciti di pagamento", "LE", "Agente", [
        "Ho preparato il secondo sollecito: è nel pannello. Ho usato la fattura, i termini del contratto C-0187 e il primo sollecito del 15 ottobre, rimasto senza risposta.",
        "Per la regola dell'area Legale l'invio esterno va approvato da Davide Greco.",
    ], ad.REMINDER_SIGNATURE, ("Fattura 2026/0418", "Contratto C-0187", "PEC del 15 ottobre"), time="10:38")
    user(c, messages, "Va bene il testo. Citiamo anche l'articolo sui pagamenti del contratto?", author="Davide Greco")
    answer(c, messages, "Solleciti di pagamento", "LE", "Agente", [
        "Fatto: nella versione 2 il sollecito richiama l'articolo «Pagamenti» del contratto C-0187. Il resto non cambia.",
    ], "2 dati coperti · Surplus · 0,001 $ · sotto il tetto", ("Contratto C-0187",), time="10:41")
    composer(c, center, "Scrivi a Solleciti di pagamento…", "Solleciti di pagamento")
    content = panel(c, frame, "Bozza · secondo sollecito", "prodotta da Solleciti di pagamento · fattura 2026/0418")
    draft(c, content)
    used_data(c, content, ad.REMINDER_USED[:3])
    return frame


# ------------------------------------------------------------------ V1-03 Il team

def v1_team(c: Canvas, x: float, y: float, name: str = "V1-03 Il team — Chiaro") -> int:
    frame = board(c, name, x, y)
    sidebar(c, frame, active_agent="Solleciti di pagamento", page="team")
    center = c.col(frame, "Centro", sv="fill", gap=0)
    head = c.row(center, "Testata", gap=12, h=76, sv="fixed", pad=[0, 32, 0, 32], stroke="bordo", sides=(0, 0, 1, 0))
    names = c.col(head, "Titolo", gap=2)
    c.text(names, "Titolo", "Il team", font="voce", style="Bold", size=24, lh=30)
    counts = ad.COUNTS
    c.text(names, "Dettaglio", f"{len(ad.AGENTS)} agenti in {len(ad.AREAS)} aree · {counts['attivo']} attivi, {counts['in addestramento']} in addestramento, {counts['proposto']} proposto", size=13, lh=17, color="testo-3")
    button(c, head, "Aggiungi un agente", "Primario")
    body = c.col(center, "Aree", gap=14, pad=[18, 32, 18, 32], sv="fill")
    grid = c.frame(body, "Griglia aree", layout="h", wrap=True, gap=14, crossGap=14, sh="fill", sv="hug")
    for area in ad.AREAS:
        card = c.col(grid, f"Area {area.name}", gap=8, w=326, sh="fixed", pad=[12, 14, 12, 14], radius=12, fill="carta", stroke="bordo" if area.name != "Legale" else "accento", weight=1 if area.name != "Legale" else 1.5)
        top = c.row(card, "Testa", gap=8)
        c.text(top, "Area", area.name, font="voce", style="Bold", size=15, lh=20)
        c.spacer(top)
        users = len({u for a in area.agents for u in a.users})
        c.text(top, "Accesso", f"usato da {users} {'collega' if users == 1 else 'colleghi'}", size=12, lh=16, color="testo-3")
        for agent in area.agents:
            row = c.row(card, f"Agente {agent.name}", gap=8, pad=[6, 8, 6, 8], radius=8, fill="carta-3" if agent.name == "Solleciti di pagamento" else "carta-2")
            info = c.col(row, "Testo", gap=0)
            c.text(info, "Nome", agent.name, size=13.5, lh=18, style="Bold")
            c.text(info, "Cosa", agent.does, size=12, lh=16, color="testo-3", fill_width=True)
            tag(c, row, STATUS_TONE[agent.status], agent.status)
    note = c.row(body, "Nota", gap=8, pad=[10, 12, 10, 12], radius=10, fill="carta-2")
    c.icon(note, "spark", "accento", size=12, weight=1.3)
    c.text(note, "Testo", "Gli agenti lavorano sul cervello condiviso dell'azienda: ognuno legge solo le fonti della sua area, e gli invii esterni passano dal responsabile d'area.", size=12.5, lh=17, color="testo-2", fill_width=True)
    agent = ad.AGENT_BY_NAME["Solleciti di pagamento"]
    content = panel(c, frame, "Solleciti di pagamento", "agente dell'area Legale · attivo")
    c.text(content, "Cosa sa fare", "Prepara solleciti scalati per le fatture scadute: primo avviso, secondo sollecito, proposta di diffida. Scrive nel tono aziendale e cita fattura e contratto.", font="voce", size=14, lh=22, fill_width=True)
    used_data(c, content, tuple((source, "lettura" if source != "PEC in uscita" else "invio solo con approvazione") for source in agent.data), title="Dati a cui accede")
    who = c.col(content, "Chi lo usa", gap=6)
    label(c, who, "Chi lo usa")
    for initials in agent.users:
        person = ad.USER_BY_INITIALS[initials]
        row = c.row(who, f"Persona {person.name}", gap=8)
        avatar(c, row, person.initials)
        c.text(row, "Nome", f"{person.name} · {person.role}", size=13, lh=17)
        c.spacer(row)
        c.text(row, "Permesso", "approva" if person.initials == "DG" else "usa", size=12, lh=16, color="testo-3")
    c.text(content, "Permessi", "Chi può usarlo: Legale e Amministrazione. Approva gli invii esterni: Davide Greco, responsabile d'area.", size=12.5, lh=17, color="testo-2", fill_width=True)
    stats = c.row(content, "Numeri", gap=8)
    tag(c, stats, "Ok", "attivo")
    c.text(stats, "Mese", f"{agent.month} richieste a novembre", size=12.5, lh=16, color="testo-2")
    return frame


# ------------------------------------------------------------------ V1-04 Cervello e dati

def v1_brain(c: Canvas, x: float, y: float, name: str = "V1-04 Cervello e dati — Chiaro") -> int:
    frame = board(c, name, x, y)
    sidebar(c, frame, page="brain")
    center = c.col(frame, "Centro", sv="fill", gap=0)
    head = c.row(center, "Testata", gap=12, h=76, sv="fixed", pad=[0, 32, 0, 32], stroke="bordo", sides=(0, 0, 1, 0))
    names = c.col(head, "Titolo", gap=2)
    c.text(names, "Titolo", "Cervello e dati condivisi", font="voce", style="Bold", size=24, lh=30)
    c.text(names, "Dettaglio", "quello che l'azienda sa, da dove lo sa, chi lo vede", size=13, lh=17, color="testo-3")
    button(c, head, "Collega una fonte")
    body = c.col(center, "Sezioni", gap=16, pad=[16, 32, 16, 32], sv="fill")
    memory = c.col(body, "Memoria", gap=6)
    label(c, memory, "Memoria aziendale")
    for fact, src, who, scope in ad.MEMORY:
        row = c.row(memory, f"Ricordo {fact}", gap=10, pad=[8, 12, 8, 12], radius=10, fill="carta", stroke="bordo", cross="min")
        info = c.col(row, "Testo", gap=1)
        c.text(info, "Fatto", fact, font="voce", size=14, lh=20, fill_width=True)
        c.text(info, "Origine", f"{src} · aggiunto da {who}", size=12, lh=16, color="testo-3")
        tag(c, row, "Condiviso" if scope == "tutta l'azienda" else "Neutro", scope)
    docs = c.col(body, "Documenti", gap=6)
    label(c, docs, "Documenti e fonti")
    grid = c.frame(docs, "Fonti", layout="h", wrap=True, gap=8, crossGap=8, sh="fill", sv="hug")
    for doc, kind, count, sync, scope in ad.DOCUMENTS:
        card = c.col(grid, f"Fonte {doc}", gap=1, w=216, sh="fixed", pad=[8, 12, 8, 12], radius=10, fill="carta", stroke="bordo")
        c.text(card, "Nome", doc, size=13, lh=17, style="Bold", fill_width=True)
        c.text(card, "Tipo", f"{kind} · {count}", size=12, lh=16, color="testo-2")
        c.text(card, "Ambito", f"{scope} · {sync}", size=11.5, lh=15, color="testo-3", fill_width=True)
    people = c.col(body, "Persone", gap=6)
    label(c, people, "Persone e ruoli")
    chips = c.frame(people, "Persone", layout="h", wrap=True, gap=8, crossGap=8, sh="fill", sv="hug")
    for person in ad.USERS:
        chip = c.row(chips, f"Persona {person.name}", gap=6, sh="hug", pad=[4, 10, 4, 4], radius=16, fill="carta", stroke="bordo")
        avatar(c, chip, person.initials)
        c.text(chip, "Nome", f"{person.name} · {person.permission}", size=12.5, lh=16)
    shared = c.col(body, "Condiviso e privato", gap=6)
    label(c, shared, "Condiviso e privato")
    tiles = c.row(shared, "Numeri", gap=8)
    for text, value in ad.SHARING:
        tile = c.col(tiles, f"Numero {text}", gap=0, pad=[8, 12, 8, 12], radius=10, fill="carta-2")
        c.text(tile, "Valore", value, font="voce", style="Bold", size=18, lh=23)
        c.text(tile, "Testo", text, size=12, lh=16, color="testo-2")
    c.text(shared, "Regola", "Le conversazioni private restano tue; quelle condivise, la memoria e le fonti sono dell'azienda e seguono i permessi d'area.", size=12.5, lh=17, color="testo-2", fill_width=True)
    content = panel(c, frame, "Privacy e costi", f"il motore sotto la chat · {fx.PERIOD.lower()}")
    privacy_panel(c, content)
    return frame


def privacy_panel(c: Canvas, content: int) -> None:
    pair = c.row(content, "Copertura", gap=16, cross="min")
    for value, text, color in ((fx.num(fx.COVERED_TOTAL), "dati coperti prima di uscire", "testo"), (str(fx.LEFT_IN_CLEAR), "usciti in chiaro", "ok")):
        block = c.col(pair, f"Valore {text}", gap=0, sh="hug")
        c.text(block, "Numero", value, font="voce", style="Bold", size=26, lh=32, color=color)
        c.text(block, "Testo", text, size=12, lh=16, color="testo-2")
    example = c.col(content, "Esempio", gap=4, pad=[8, 10, 8, 10], radius=10, fill="carta-2")
    c.text(example, "Titolo", "Il fornitore di inferenza vede solo segnaposto:", size=12, lh=16, color="testo-3")
    c.text(example, "Testo", ad.PRIVACY_EXAMPLE, font="dati", size=12, lh=17, fill_width=True)
    spend = c.col(content, "Spesa", gap=4)
    label(c, spend, "Spesa contro listino")
    line = c.row(spend, "Valori", gap=8, cross="baseline")
    c.text(line, "Pagato", fx.usd(fx.PAID_TOTAL), font="voce", style="Bold", size=22, lh=28)
    c.text(line, "Contro", f"contro {fx.usd(fx.LIST_TOTAL)} di listino OpenRouter", size=12, lh=16, color="testo-2")
    lane = c.frame(spend, "Barra", w=360, h=8, sh="fixed", sv="fixed", fill="carta-3", radius=4)
    c.rect(lane, "Pagato", round(360 * float(fx.PAID_TOTAL / fx.LIST_TOTAL), 1), 8, "accento", radius=4, x=0, y=0)
    c.text(spend, "Risparmio", f"risparmio {fx.pct(fx.SAVE_LIST, fx.LIST_TOTAL)} sul listino, {fx.pct(fx.SAVE_BEST, fx.BEST_TOTAL)} sul miglior endpoint", size=12, lh=16, color="testo-2")
    venues = c.col(content, "Fornitori", gap=4)
    label(c, venues, "Fornitori con voto")
    for venue in fx.VENUES_USED:
        row = c.row(venues, f"Sede {venue.label}", gap=8, h=24, sv="fixed")
        c.text(row, "Sede", venue.label, size=13, lh=17, style="Bold")
        c.spacer(row)
        c.text(row, "Voto", f"voto {venue.trust}", size=12.5, lh=16, color="testo-2", tnum=True)
    row = c.row(venues, "Sede OpenRouter UE", gap=8, h=24, sv="fixed")
    c.text(row, "Sede", "OpenRouter UE", size=13, lh=17, color="testo-3")
    c.spacer(row)
    c.text(row, "Stato", "non attivo · piano Business", size=12.5, lh=16, color="testo-3")


BOARDS = (
    ("V1-01", "Home", "Chiaro", v1_home),
    ("V1-02", "Solleciti di pagamento", "Chiaro", v1_agent),
    ("V1-03", "Il team", "Chiaro", v1_team),
    ("V1-04", "Cervello e dati", "Chiaro", v1_brain),
)
