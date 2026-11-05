#!/usr/bin/env python3
"""Write ../gallery.html: V1C, V1 in the frame of the Claude desktop app, with captions under each board and a viewer
with keyboard; the three earlier versions and the dashboard overviews below, as history. Static, relative links, no network."""
from __future__ import annotations

import json
from html import escape
from pathlib import Path

from captions_app import CAPTIONS

HERE = Path(__file__).resolve().parent
DESIGN = HERE.parent
FOLDERS = {"V1": "V1-chat", "V2": "V2-agenti", "V3": "V3-delega", "V1C": "V1-claude"}
MAIN = ("V1C", "V1 nella cornice di Claude Desktop",
        "Una sola versione, come chiesto dall'owner: la cornice dell'app desktop di Claude (barra laterale, colonna di lettura, compositore, "
        "pannello degli artefatti) con i contenuti di [NOME]: agenti verticali per area, cervello aziendale condiviso, più utenti.")
VERSIONS = (
    ("V1", "Chat con team a lato", "La chat al centro, il team per aree nella barra, ciò che l'agente produce nel pannello destro con le fonti usate."),
    ("V2", "Agenti come app", "La chat generalista in alto, gli agenti per area come app installate, thread condivisi e colleghi presenti in evidenza."),
    ("V3", "Il manager che delega", "Si parla solo con l'AI manager: la delega si vede nella conversazione, la memoria condivisa è un oggetto."),
)
TITLES = {"01": "Home", "02": "Solleciti di pagamento", "03": "Il team", "04": "Cervello e dati", "05": "Home"}
TITLES_V1C = {"01": "Home", "02": "Solleciti di pagamento", "03": "Agenti", "04": "Cervello aziendale", "05": "Home"}
HISTORY = (
    ("a01-panoramica-chiaro.png", "A01 Torre di controllo · panoramica"), ("b01-panoramica-chiaro.png", "B01 Manager conversazionale · panoramica"),
    ("c01-panoramica-chiaro.png", "C01 Catena di montaggio · panoramica"), ("a05-panoramica-scuro.png", "A05 Torre di controllo · scuro"),
    ("b05-panoramica-scuro.png", "B05 Manager conversazionale · scuro"), ("c05-panoramica-scuro.png", "C05 Catena di montaggio · scuro"),
)

STYLE = """
:root { color-scheme: light dark; --ink: #1d1d1f; --soft: #5f6168; --line: #dcdde1; --page: #f4f4f6; --card: #ffffff; --focus: #2f6fd6; }
@media (prefers-color-scheme: dark) { :root { --ink: #f2f2f4; --soft: #a7a9b0; --line: #3a3c42; --page: #17181b; --card: #222327; } }
* { box-sizing: border-box; }
body { margin: 0; padding: 28px clamp(14px, 3vw, 40px) 64px; background: var(--page); color: var(--ink); font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
h1 { margin: 0 0 6px; font-size: 24px; line-height: 1.3; }
p.lead { margin: 0 0 6px; max-width: 92ch; color: var(--soft); }
.main-grid { list-style: none; margin: 18px 0 0; padding: 0; display: grid; gap: 26px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 560px), 1fr)); }
.columns { display: grid; gap: 22px; margin-top: 16px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
@media (max-width: 1100px) { .columns { grid-template-columns: minmax(0, 1fr); } }
section.version h2 { margin: 0; font-size: 18px; }
section.version p.idea { margin: 2px 0 14px; color: var(--soft); font-size: 14px; }
ul.boards { list-style: none; margin: 0; padding: 0; display: grid; gap: 16px; }
li.board { margin: 0; }
button.thumb { display: block; width: 100%; padding: 0; border: 1px solid var(--line); border-radius: 8px; background: var(--card); cursor: zoom-in; overflow: hidden; }
button.thumb img { display: block; width: 100%; height: auto; aspect-ratio: 16 / 10; }
li.board strong { display: block; margin: 8px 2px 2px; font-size: 14px; }
li.board p { margin: 0 2px; font-size: 13px; line-height: 1.45; color: var(--soft); overflow-wrap: anywhere; }
details.history { margin-top: 40px; border-top: 1px solid var(--line); padding-top: 14px; }
details.history summary { cursor: pointer; font-weight: 600; }
.history-grid { display: grid; gap: 14px; margin-top: 12px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr)); }
.history-grid strong { display: block; margin-top: 6px; font-size: 13px; }
:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
dialog { width: 100vw; height: 100dvh; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; background: var(--page); color: var(--ink); }
dialog[open] { display: grid; grid-template-rows: auto auto minmax(0, 1fr); }
dialog header { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 8px 12px; border-bottom: 1px solid var(--line); }
dialog header strong { flex: 1 1 240px; }
dialog button.tool { font: inherit; min-height: 32px; padding: 4px 12px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: inherit; cursor: pointer; }
#note { margin: 0; padding: 8px 12px; font-size: 13px; color: var(--soft); border-bottom: 1px solid var(--line); max-height: 22dvh; overflow: auto; }
.view { overflow: auto; padding: 12px; }
.view img { display: block; max-width: 100%; height: auto; margin: 0 auto; }
.view.zoomed img { max-width: none; margin: 0; }
@media (prefers-reduced-motion: no-preference) { button.thumb { transition: border-color .15s; } button.thumb:hover { border-color: var(--soft); } }
"""

SCRIPT = """
const items = [...document.querySelectorAll('button.thumb')];
const dialog = document.getElementById('viewer');
const image = dialog.querySelector('.view img');
const view = dialog.querySelector('.view');
const title = dialog.querySelector('header strong');
const note = document.getElementById('note');
let current = 0; let opener = null;
function show(index) {
  current = (index + items.length) % items.length;
  const item = items[current];
  image.src = item.dataset.full; image.alt = item.querySelector('img').alt;
  title.textContent = item.dataset.title; note.textContent = item.dataset.note;
  view.classList.remove('zoomed');
}
items.forEach((item, index) => item.addEventListener('click', () => { opener = item; show(index); dialog.showModal(); }));
dialog.querySelector('[data-act=prev]').addEventListener('click', () => show(current - 1));
dialog.querySelector('[data-act=next]').addEventListener('click', () => show(current + 1));
dialog.querySelector('[data-act=zoom]').addEventListener('click', () => view.classList.toggle('zoomed'));
dialog.querySelector('[data-act=close]').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => opener && opener.focus());
dialog.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowRight') show(current + 1);
  if (event.key === 'ArrowLeft') show(current - 1);
  if (event.key === '+') view.classList.add('zoomed');
  if (event.key === '0') view.classList.remove('zoomed');
});
"""


def board_items(key: str) -> list:
    ids = json.loads((DESIGN / FOLDERS[key] / "build-ids.json").read_text())
    titles = TITLES_V1C if key == "V1C" else TITLES
    out = []
    for code in sorted(ids["boards"]):
        number = code.split("-")[1]
        mode = ids["meta"][code]["mode"].lower()
        out.append((code, f"exports/{ids['exports'][code]}", f"{code} · {titles[number]} · {mode}", CAPTIONS[code]))
    return out


def thumb(src: str, label: str, note: str) -> str:
    return (f'<button class="thumb" type="button" data-full="{escape(src)}" data-title="{escape(label)}" data-note="{escape(note)}">'
            f'<img src="{escape(src)}" alt="{escape(label)}" width="2880" height="1800" loading="lazy"></button>')


def main() -> None:
    key, name, idea = MAIN
    main_cards = "".join(f'<li class="board">{thumb(src, label, note)}<strong>{escape(label)}</strong><p>{escape(note)}</p></li>' for _code, src, label, note in board_items(key))
    main_section = (f'<section class="version" aria-labelledby="t-{key}"><h2 id="t-{key}">{escape(name)}</h2><p class="idea">{escape(idea)}</p>'
                    f'<ul class="main-grid">{main_cards}</ul></section>')
    columns = []
    for key, name, idea in VERSIONS:
        cards = "".join(f'<li class="board">{thumb(src, label, note)}<strong>{escape(label)}</strong><p>{escape(note)}</p></li>' for _code, src, label, note in board_items(key))
        columns.append(f'<section class="version" aria-labelledby="t-{key}"><h2 id="t-{key}">{key} · {escape(name)}</h2><p class="idea">{escape(idea)}</p><ul class="boards">{cards}</ul></section>')
    old_note = "Lavoro storico: esplorazione del cruscotto, sostituita dal brief dell'app agentica."
    history = "".join(f'<div>{thumb("../ai-manager-dashboard/exports/" + src, label, old_note)}<strong>{escape(label)}</strong></div>' for src, label in HISTORY)
    page = f"""<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,">
<title>[NOME] · AI manager agentica · V1 nella cornice di Claude</title>
<style>{STYLE}</style>
</head>
<body>
<h1>[NOME] · AI manager agentica, V1 nella cornice di Claude Desktop</h1>
<p class="lead">Esplorazione del 4 novembre 2026, dopo la seconda correzione dell'owner: una sola versione, nello stile dell'app desktop di Claude, senza il suo marchio. Valmora Componenti S.r.l. e tutte le persone sono fittizie; clienti e fornitori solo con codici. Il motore di inferenza privatizzata compare solo come firma sotto le risposte, nella riga sotto il compositore e nel pannello Privacy e costi. Cinque tavole, 1440 × 900, esportate a 2x: quattro in tema scuro come il riferimento, la Home anche in tema chiaro. Le didascalie stanno fuori dalle tavole.</p>
<p class="lead">Clic o Invio su una tavola: si apre a schermo intero. Frecce per cambiare, + per ingrandire, 0 per adattare, Esc per chiudere.</p>
{main_section}
<details class="history"><summary>Storico: le tre versioni del primo giro (V1 calda, V2, V3), fermate dalla seconda correzione</summary><div class="columns">{''.join(columns)}</div></details>
<details class="history"><summary>Storico: le panoramiche del cruscotto (brief precedente)</summary><div class="history-grid">{history}</div></details>
<dialog id="viewer" aria-label="Tavola ingrandita">
<header><strong></strong><button class="tool" type="button" data-act="prev">Precedente</button><button class="tool" type="button" data-act="next">Successiva</button><button class="tool" type="button" data-act="zoom">Ingrandisci</button><button class="tool" type="button" data-act="close">Chiudi</button></header>
<p id="note"></p>
<div class="view"><img alt=""></div>
</dialog>
<script>{SCRIPT}</script>
</body>
</html>
"""
    (DESIGN / "gallery.html").write_text(page)
    print(DESIGN / "gallery.html")


if __name__ == "__main__":
    main()
