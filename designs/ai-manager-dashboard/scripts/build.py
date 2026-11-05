#!/usr/bin/env python3
"""Build one direction's .figcraft through FigCraft's MCP tools: variables, components, boards, labels, PNG at 2x.

Run:  PYTHONDONTWRITEBYTECODE=1 /usr/bin/python3 build.py A            whole direction
      PYTHONDONTWRITEBYTECODE=1 /usr/bin/python3 build.py A A01        only those boards (a quick look)

One FigCraft MCP session at a time. Write roots: the direction's folder and exports/. Every run starts from a new
document and overwrites only that direction's file, its PNG and its ids.
"""
from __future__ import annotations

import importlib
import json
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Tuple

import fixtures
from captions import CAPTIONS, board_label
from kit import BOARD_GAP, BOARD_H, BOARD_W, DESIGN, EXPORTS, Canvas, dump, open_session
from themes import THEMES

DIRECTIONS = {
    "A": ("A-torre", "torre-di-controllo", "comps_a", ("boards_a", "boards_a2")),
    "B": ("B-manager", "manager-conversazionale", "comps_b", ("boards_b", "boards_b2")),
    "C": ("C-catena", "catena-di-montaggio", "comps_c", ("boards_c", "boards_c2")),
}
DARK_OF = {"A": ("A05", "A01"), "B": ("B05", "B01"), "C": ("C05", "C01")}


def slug(text: str) -> str:
    table = str.maketrans({"à": "a", "è": "e", "é": "e", "ì": "i", "ò": "o", "ù": "u", "—": " ", "·": " "})
    return "-".join(part for part in text.lower().translate(table).replace("'", " ").split() if part)


def export_name(code: str, title: str, mode: str) -> str:
    return f"{code.lower()}-{slug(title)}-{mode.lower()}.png"


def load_boards(modules: Tuple[str, ...]) -> List[Tuple[str, str, str, Any]]:
    boards: List[Tuple[str, str, str, Any]] = []
    for name in modules:
        try:
            boards += list(importlib.import_module(name).BOARDS)
        except ModuleNotFoundError as exc:
            if exc.name != name:
                raise
    return boards


def labels(c: Canvas, code: str, title: str, mode: str, x: float) -> Dict[str, int]:
    label = c.text_free(f"Etichetta {code}", board_label(code, title, mode), x=x, y=-64, size=22, lh=30, style="SemiBold", w=BOARD_W)
    caption = c.text_free(f"Didascalia {code}", CAPTIONS[code], x=x, y=BOARD_H + 28, size=15, lh=22, w=BOARD_W)
    return {"label": label, "caption": caption}


def main() -> None:
    errors = fixtures.consistency_errors()
    if errors:
        sys.exit(f"inconsistent fixtures: {errors}")
    key, only = sys.argv[1].upper(), set(sys.argv[2:])
    folder_name, file_slug, comps_name, board_modules = DIRECTIONS[key]
    folder = DESIGN / folder_name
    started = time.time()
    m = open_session(write_roots=[folder, EXPORTS])
    m.cmd("file.new", {"name": file_slug})
    c = Canvas(m, THEMES[key])
    c.make_variables()
    step = BOARD_W + BOARD_GAP
    sheet = importlib.import_module(comps_name).make_components(c, 0, BOARD_H + 360)
    boards = load_boards(board_modules)
    ids: Dict[str, int] = {}
    meta: Dict[str, Dict[str, Any]] = {}
    for index, (code, title, mode, fn) in enumerate(boards):
        if only and code not in only:
            continue
        ids[code] = fn(c, index * step, 0)
        c.set_mode([ids[code]], mode)
        meta[code] = {"title": title, "mode": mode, "x": index * step, **labels(c, code, title, mode, index * step)}
    dark, light = DARK_OF[key]
    if light in ids and (not only or dark in only or light in only):
        x = len(boards) * step
        copy = m.cmd("edit.duplicate", {"ids": [ids[light]], "dx": x - meta[light]["x"], "dy": 0})
        dark_id = copy["ids"][0] if isinstance(copy, dict) and "ids" in copy else copy[0]["id"] if isinstance(copy, list) else copy["id"]
        title = meta[light]["title"]
        c.set(dark_id, name=f"{dark} {title} — Scuro")
        c.set_mode([dark_id], "Scuro")
        ids[dark] = dark_id
        meta[dark] = {"title": title, "mode": "Scuro", "x": x, **labels(c, dark, title, "Scuro", x)}
    m.call("select", {"ids": []})
    doc = folder / f"{folder_name}.figcraft"
    saved = c.save(doc)
    exports = {}
    for code, node in ids.items():
        path = EXPORTS / export_name(code, meta[code]["title"], meta[code]["mode"])
        c.export_png(node, path)
        exports[code] = path.name
    dump(folder / "build-ids.json", {"boards": ids, "meta": meta, "exports": exports, "parts": c.parts, "tokens": c.tokens, "fonts": c.font_vars, "sheet": sheet, "collection": c.collection})
    print(json.dumps({"doc": str(doc), "bytes": saved.get("bytes"), "calls": m.calls, "seconds": round(time.time() - started, 1), "exports": exports}, ensure_ascii=False, indent=1))
    m.close()


if __name__ == "__main__":
    main()
