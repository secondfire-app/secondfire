#!/usr/bin/env python3
"""Canvas helpers over FigCraft's MCP tools, shared by the three directions.

Every colour is bound to a variable of the direction's «Tema» collection (modes Chiaro and Scuro), every font
family to a string variable of its «Caratteri» collection. Nothing here carries a visual system: palettes, fonts
and components live in theme_*.py and comps_*.py of each direction.
"""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

from figcraft_mcp import FigcraftMcp

HERE = Path(__file__).resolve().parent
DESIGN = HERE.parent
EXPORTS = DESIGN / "exports"
FONT_DIR = Path.home() / ".local/share/weft-figcraft/fonts"
FONT_FILES = ("Geist-Regular.ttf", "Geist-SemiBold.ttf", "GeistMono-Bold.ttf")
BOARD_W, BOARD_H = 1440, 900
BOARD_GAP = 160
LOG = os.environ.get("MIP_FIGCRAFT_LOG")

# 12 x 12 glyphs drawn as strokes: Geist has no check or cross mark.
ICON_PATHS = {
    "check": "M2.5 6.5 L5 9 L9.5 3.5",
    "cross": "M3.5 3.5 L8.5 8.5 M8.5 3.5 L3.5 8.5",
    "dash": "M3 6 L9 6",
    "arrow": "M2 6 L10 6 M7 3 L10 6 L7 9",
    "up": "M6 10 L6 2.5 M3 5.5 L6 2.5 L9 5.5",
    "down": "M6 2 L6 9.5 M3 6.5 L6 9.5 L9 6.5",
    "alert": "M6 1.8 L10.8 10 L1.2 10 Z M6 5 L6 7.2",
    "external": "M5 2.5 L9.5 2.5 L9.5 7 M9.5 2.5 L4 8 M2.5 4 L2.5 9.5 L8 9.5",
    "chevron": "M4.5 2.5 L8 6 L4.5 9.5",
    "chevron-down": "M2.5 4.5 L6 8 L9.5 4.5",
    "send": "M2 6 L10 2 L7.5 10 L6 6.8 Z",
}


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def luminance(color: str) -> float:
    channels = [int(color[index:index + 2], 16) / 255 for index in (1, 3, 5)]
    linear = [value / 12.92 if value <= 0.03928 else ((value + 0.055) / 1.055) ** 2.4 for value in channels]
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]


def contrast(first: str, second: str) -> float:
    light, dark = sorted((luminance(first[:7]), luminance(second[:7])), reverse=True)
    return round((light + 0.05) / (dark + 0.05), 2)


def open_session(write_roots: Sequence[Path], read_roots: Sequence[Path] = (), no_system_fonts: bool = False) -> FigcraftMcp:
    for root in write_roots:
        root.mkdir(parents=True, exist_ok=True)
    m = FigcraftMcp(read_roots=[str(HERE), str(FONT_DIR), *map(str, read_roots)], write_roots=[str(r) for r in write_roots], log_path=LOG, no_system_fonts=no_system_fonts)
    m.initialize()
    for font in FONT_FILES:
        m.cmd("text.loadFont", {"path": str(FONT_DIR / font)})
    return m


class Canvas:
    """Creation helpers: colours by token name, fonts by role name."""

    def __init__(self, m: FigcraftMcp, theme: Dict[str, Any]) -> None:
        self.m = m
        self.theme = theme
        self.tokens: Dict[str, str] = {}
        self.font_vars: Dict[str, str] = {}
        self.parts: Dict[str, int] = {}
        self.collection = ""

    # ------------------------------------------------------------ variables

    def make_variables(self) -> None:
        modes = list(self.theme["modes"])
        self.collection = self.m.cmd("variable.createCollection", {"name": "Tema", "modes": modes})["id"]
        for name, values in self.theme["colors"].items():
            body = {"collection": self.collection, "name": name, "type": "color", "values": dict(zip(modes, values))}
            self.tokens[name] = self.m.cmd("variable.create", body)["id"]
        fonts = self.m.cmd("variable.createCollection", {"name": "Caratteri", "modes": ["Predefinito"]})["id"]
        for role, (family, _style) in self.theme["fonts"].items():
            self.font_vars[role] = self.m.cmd("variable.create", {"collection": fonts, "name": role, "type": "string", "value": family})["id"]

    def bind(self, ids: Sequence[int], field: str, token: str) -> None:
        self.m.cmd("variable.bind", {"ids": list(ids), "field": field, "variable": self.tokens[token]})

    def set_mode(self, ids: Sequence[int], mode: str) -> None:
        self.m.cmd("variable.setMode", {"ids": list(ids), "collection": self.collection, "mode": mode})

    # ------------------------------------------------------------ layers

    def frame(
        self,
        parent: Optional[int],
        name: str,
        *,
        w: Optional[float] = None,
        h: Optional[float] = None,
        x: Optional[float] = None,
        y: Optional[float] = None,
        fill: Optional[str] = None,
        stroke: Optional[str] = None,
        sides: Optional[Tuple[float, float, float, float]] = None,
        weight: float = 1,
        radius: Any = None,
        layout: Optional[str] = None,
        gap: Optional[float] = None,
        pad: Any = None,
        main: Optional[str] = None,
        cross: Optional[str] = None,
        sh: Optional[str] = None,
        sv: Optional[str] = None,
        wrap: bool = False,
        clip: Optional[bool] = None,
        index: Optional[int] = None,
        kind: str = "frame",
        **extra: Any,
    ) -> int:
        props: Dict[str, Any] = {"fill": "#000000" if fill else "none", **extra}
        if stroke:
            props.update({"stroke": "#000000", "strokeWeight": weight, "strokeAlign": "inside"})
            if sides:
                top, right, bottom, left = sides
                props.update({"strokeTopWeight": top, "strokeRightWeight": right, "strokeBottomWeight": bottom, "strokeLeftWeight": left})
        if radius is not None:
            props["cornerRadius"] = radius
        if layout:
            props["layout"] = {"h": "horizontal", "v": "vertical"}.get(layout, layout)
            props["crossAlign"] = cross or ("center" if layout == "h" else "min")
        if gap is not None:
            props["gap"] = gap
        if pad is not None:
            props["padding"] = pad
        if main:
            props["mainAlign"] = main
        if wrap:
            props["wrap"] = True
        if clip is not None:
            props["clip"] = clip
        if sh:
            props["sizingH"] = sh
        if sv:
            props["sizingV"] = sv
        body: Dict[str, Any] = {"type": kind, "name": name, "props": props}
        for key, value in (("parent", parent), ("width", w), ("height", h), ("x", x), ("y", y), ("index", index)):
            if value is not None:
                body[key] = value
        node = self.m.call("create_node", body)["id"]
        if fill:
            self.bind([node], "fill", fill)
        if stroke:
            self.bind([node], "stroke", stroke)
        return node

    def row(self, parent: int, name: str, *, gap: float = 0, sh: str = "fill", sv: str = "hug", **kw: Any) -> int:
        return self.frame(parent, name, layout="h", gap=gap, sh=sh, sv=sv, **kw)

    def col(self, parent: int, name: str, *, gap: float = 0, sh: str = "fill", sv: str = "hug", **kw: Any) -> int:
        return self.frame(parent, name, layout="v", gap=gap, sh=sh, sv=sv, **kw)

    def spacer(self, parent: int, name: str = "Spazio") -> int:
        return self.frame(parent, name, sh="fill", sv="fixed", h=1)

    def rect(self, parent: int, name: str, w: float, h: float, fill: str, *, radius: Any = None, x: Optional[float] = None, y: Optional[float] = None, **extra: Any) -> int:
        return self.frame(parent, name, w=w, h=h, x=x, y=y, fill=fill, radius=radius, kind="rectangle", **extra)

    def ellipse(self, parent: int, name: str, size: float, fill: str, *, x: Optional[float] = None, y: Optional[float] = None, stroke: Optional[str] = None, weight: float = 1) -> int:
        return self.frame(parent, name, w=size, h=size, x=x, y=y, fill=fill, stroke=stroke, weight=weight, kind="ellipse")

    def vector(self, parent: int, name: str, path: str, w: Optional[float] = None, h: Optional[float] = None, *, stroke: Optional[str] = None, fill: Optional[str] = None, weight: float = 1.5, x: Optional[float] = None, y: Optional[float] = None, cap: str = "round") -> int:
        """Without w and h the path keeps its own coordinates: placed at x + its left edge, y + its top."""
        props: Dict[str, Any] = {"fill": "#000000" if fill else "none"}
        if stroke:
            props.update({"stroke": "#000000", "strokeWeight": weight, "strokeCap": cap, "strokeJoin": "round", "strokeAlign": "center"})
        body: Dict[str, Any] = {"type": "vector", "parent": parent, "name": name, "path": path, "props": props}
        if w is not None and h is not None:
            body.update({"width": w, "height": h})
        if x is not None:
            body["x"] = x
        if y is not None:
            body["y"] = y
        node = self.m.call("create_node", body)["id"]
        if fill:
            self.bind([node], "fill", fill)
        if stroke:
            self.bind([node], "stroke", stroke)
        return node

    def icon(self, parent: int, glyph: str, color: str, *, size: float = 12, weight: float = 1.6, name: Optional[str] = None) -> int:
        """A 12-unit glyph in a fixed box, so it sits in auto layout like a character."""
        box = self.frame(parent, name or f"Icona {glyph}", w=size, h=size, sh="fixed", sv="fixed")
        scale = size / 12
        path = ICON_PATHS[glyph]
        if scale != 1:
            path = scale_path(path, scale)
        self.vector(box, glyph, path, stroke=color, weight=weight, x=0, y=0)
        return box

    def text(
        self,
        parent: int,
        name: str,
        chars: str,
        *,
        font: str = "ui",
        style: Optional[str] = None,
        size: float = 13,
        lh: Optional[float] = None,
        color: str = "testo",
        w: Optional[float] = None,
        fill_width: bool = False,
        align: Optional[str] = None,
        tnum: bool = False,
        upper: bool = False,
        tracking: Optional[str] = None,
        index: Optional[int] = None,
        **extra: Any,
    ) -> int:
        family, default_style = self.theme["fonts"][font]
        props: Dict[str, Any] = {
            "fontFamily": family,
            "fontStyle": style or default_style,
            "fontSize": size,
            "lineHeight": lh or round(size * 1.4),
            "fill": "#000000",
            **extra,
        }
        if tnum:
            props["features"] = {"tnum": True}
        if upper:
            props["textCase"] = "upper"
        if tracking:
            props["letterSpacing"] = tracking
        if align:
            props["textAlign"] = align
        if fill_width:
            props.update({"sizingH": "fill", "textAutoResize": "height"})
        elif w is not None:
            props.update({"textAutoResize": "height"})
        body: Dict[str, Any] = {"type": "text", "parent": parent, "name": name, "text": chars, "props": props}
        if w is not None and not fill_width:
            body["width"] = w
        if index is not None:
            body["index"] = index
        node = self.m.call("create_node", body)["id"]
        self.bind([node], "fill", color)
        self.m.cmd("variable.bind", {"ids": [node], "field": "fontFamily", "variable": self.font_vars[font]})
        return node

    def text_free(self, name: str, chars: str, *, x: float, y: float, size: float = 14, lh: Optional[float] = None, style: Optional[str] = None,
                  w: Optional[float] = None, color: str = "testo", font: str = "ui") -> int:
        """A top-level text on the page, outside every frame: board labels and captions."""
        family, default_style = self.theme["fonts"][font]
        props: Dict[str, Any] = {"fontFamily": family, "fontStyle": style or default_style, "fontSize": size, "lineHeight": lh or round(size * 1.4), "fill": "#000000"}
        body: Dict[str, Any] = {"type": "text", "name": name, "text": chars, "x": x, "y": y, "props": props}
        if w:
            body["width"] = w
            props["textAutoResize"] = "height"
        node = self.m.call("create_node", body)["id"]
        self.bind([node], "fill", color)
        self.m.cmd("variable.bind", {"ids": [node], "field": "fontFamily", "variable": self.font_vars[font]})
        return node

    def set(self, ids: Any, **props: Any) -> None:
        self.m.call("set_properties", {"ids": ids if isinstance(ids, list) else [ids], "props": props})

    # ------------------------------------------------------------ components

    def component(self, frame: int, name: str, texts: Sequence[Tuple[str, int, str]] = (), bools: Sequence[Tuple[str, int, bool]] = ()) -> int:
        comp = self.m.cmd("component.create", {"ids": [frame]})["id"]
        self.set(comp, name=name)
        for prop, layer, default in texts:
            self.m.cmd("component.addProperty", {"id": comp, "name": prop, "type": "text", "layer": layer, "default": default})
        for prop, layer, default in bools:
            self.m.cmd("component.addProperty", {"id": comp, "name": prop, "type": "boolean", "layer": layer, "default": default})
        self.parts[name] = comp
        return comp

    def variants(self, name: str, variants: Sequence[int], texts: Sequence[Tuple[str, Sequence[int], str]] = ()) -> int:
        """Wrap named variants («Prop=Valore») in a set; text properties declared on the first, bound on the others."""
        set_id = self.m.cmd("component.combineVariants", {"ids": list(variants)})["id"]
        self.set(set_id, name=name)
        for prop, layers, default in texts:
            self.m.cmd("component.addProperty", {"id": set_id, "name": prop, "type": "text", "layer": layers[0], "default": default})
            for layer in layers[1:]:
                self.m.cmd("component.bindProperty", {"layer": layer, "property": prop, "field": "characters"})
        self.parts[name] = set_id
        return set_id

    def instance(self, part: str, parent: int, name: Optional[str] = None, props: Optional[Dict[str, Any]] = None, **layer: Any) -> int:
        inst = self.m.cmd("instance.create", {"component": self.parts[part], "parent": parent})["id"]
        if props:
            self.m.cmd("instance.setProperties", {"ids": [inst], "properties": props})
        extra = {**layer, **({"name": name} if name else {})}
        if extra:
            self.set(inst, **extra)
        return inst

    def tree(self, node: int, depth: int = 8) -> Dict[str, Any]:
        return self.m.call("get_node", {"id": node, "depth": depth})

    # ------------------------------------------------------------ files

    def export_png(self, node: int, path: Path, scale: int = 2) -> Path:
        path.parent.mkdir(parents=True, exist_ok=True)
        self.m.call("export", {"ids": [node], "format": "png", "scale": scale, "path": str(path)})
        return path

    def save(self, path: Path) -> Dict[str, Any]:
        return self.m.call("save_file", {"path": str(path)})


def scale_path(path: str, scale: float) -> str:
    out: List[str] = []
    for token in path.replace(",", " ").split():
        try:
            out.append(f"{float(token) * scale:g}")
        except ValueError:
            out.append(token)
    return " ".join(out)


def find(tree: Dict[str, Any], name: str) -> Dict[str, Any]:
    for child in tree.get("children", []):
        if child.get("name") == name:
            return child
        try:
            return find(child, name)
        except KeyError:
            continue
    raise KeyError(name)


def walk(node: Dict[str, Any]) -> List[Dict[str, Any]]:
    return [node, *(item for child in node.get("children", []) for item in walk(child))]


def dump(path: Path, data: Any) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n")
