#!/usr/bin/env python3
"""Build one app version's .figcraft through FigCraft's MCP tools: variables, components, boards, labels, PNG at 2x.

Run:  PYTHONDONTWRITEBYTECODE=1 /usr/bin/python3 build_app.py V1          whole version
      PYTHONDONTWRITEBYTECODE=1 /usr/bin/python3 build_app.py V1 V1-01    only those boards (a quick look)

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

import app_data
import content_v1c
from captions_app import CAPTIONS, board_label
from kit import BOARD_GAP, BOARD_H, BOARD_W, DESIGN, EXPORTS, Canvas, dump, open_session
from themes_app import THEMES

DIRECTIONS = {
    "V1": ("V1-chat", "chat-con-team-a-lato", "comps_v1", ("boards_v1",)),
    "V2": ("V2-agenti", "agenti-come-app", "comps_v2", ("boards_v2",)),
    "V3": ("V3-delega", "manager-che-delega", "comps_v3", ("boards_v3",)),
    "V1C": ("V1-claude", "v1-cornice-claude", "comps_v1c", ("boards_v1c",)),
}
# Board 05 is board 01 duplicated in the other mode: dark for the first three versions, light for V1C.
MIRROR_OF = {"V1": ("V1-05", "V1-01", "Scuro"), "V2": ("V2-05", "V2-01", "Scuro"), "V3": ("V3-05", "V3-01", "Scuro"), "V1C": ("V1C-05", "V1C-01", "Chiaro")}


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
    errors = app_data.consistency_errors() + content_v1c.consistency_errors()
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
    mirror, source, mirror_mode = MIRROR_OF[key]
    if source in ids and (not only or mirror in only or source in only):
        x = len(boards) * step
        copy = m.cmd("edit.duplicate", {"ids": [ids[source]], "dx": x - meta[source]["x"], "dy": 0})
        mirror_id = copy["ids"][0] if isinstance(copy, dict) and "ids" in copy else copy[0]["id"] if isinstance(copy, list) else copy["id"]
        title = meta[source]["title"]
        c.set(mirror_id, name=f"{mirror} {title} — {mirror_mode}")
        c.set_mode([mirror_id], mirror_mode)
        ids[mirror] = mirror_id
        meta[mirror] = {"title": title, "mode": mirror_mode, "x": x, **labels(c, mirror, title, mirror_mode, x)}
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
