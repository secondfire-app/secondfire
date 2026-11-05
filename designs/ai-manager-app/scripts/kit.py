#!/usr/bin/env python3
"""Canvas helpers over FigCraft's MCP tools, shared by the three versions (copied from the dashboard exploration, fonts from files).

Every colour is bound to a variable of the direction's «Tema» collection (modes Chiaro and Scuro), every font
family to a string variable of its «Caratteri» collection. Nothing here carries a visual system: palettes, fonts
and components live in theme_*.py and comps_*.py of each direction.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

from figcraft_mcp import FigcraftMcp

HERE = Path(__file__).resolve().parent
DESIGN = HERE.parent
EXPORTS = DESIGN / "exports"
FONT_DIR = Path.home() / ".local/share/weft-figcraft/fonts"
SYSTEM_FONT_DIR = Path("/System/Library/Fonts/Supplemental")
FONT_FILES = ("Geist-Regular.ttf", "Geist-SemiBold.ttf", "GeistMono-Bold.ttf")
# Every family the app uses is a real file, loaded explicitly in each session: Geist from FigCraft's font folder,
# PT Sans and PT Serif (ParaType free licence) and STIX Two Text (SIL OFL 1.1) from macOS.
MAC_FONT_DIR = Path("/System/Library/Fonts")
# Menlo (macOS system file) only for inline code in V1C.
FONT_PATHS = tuple(FONT_DIR / name for name in FONT_FILES) + tuple(SYSTEM_FONT_DIR / name for name in ("PTSans.ttc", "PTSerif.ttc", "STIXTwoText.ttf", "STIXTwoText-Italic.ttf")) + (MAC_FONT_DIR / "Menlo.ttc",)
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
    "plus": "M6 2 L6 10 M2 6 L10 6",
    "lock": "M3 5.8 L9 5.8 L9 10.5 L3 10.5 Z M4.4 5.8 L4.4 3.6 L7.6 3.6 L7.6 5.8",
    "bookmark": "M3.5 1.8 L8.5 1.8 L8.5 10.2 L6 8.2 L3.5 10.2 Z",
    "people": "M2 10 L2 8.6 L5.6 7.4 L9.2 8.6 L9.2 10 M4.2 3.4 L7 3.4 L7 6.2 L4.2 6.2 Z",
    "spark": "M6 1.5 L6 4 M6 8 L6 10.5 M1.5 6 L4 6 M8 6 L10.5 6 M3 3 L4.4 4.4 M7.6 7.6 L9 9 M9 3 L7.6 4.4 M4.4 7.6 L3 9",
    "edit": "M2.5 9.5 L3 7.5 L8 2.5 L9.5 4 L4.5 9 Z",
    "send": "M2 6 L10 2 L7.5 10 L6 6.8 Z",
}


def circle_path(cx: float, cy: float, r: float) -> str:
    """A circle as four cubic curves, so every icon is plain M/L/C/Z data that scales cleanly."""
    k = 0.5523 * r
    p = lambda v: f"{v:g}"  # noqa: E731
    return (f"M {p(cx + r)} {p(cy)} C {p(cx + r)} {p(cy + k)} {p(cx + k)} {p(cy + r)} {p(cx)} {p(cy + r)} "
            f"C {p(cx - k)} {p(cy + r)} {p(cx - r)} {p(cy + k)} {p(cx - r)} {p(cy)} "
            f"C {p(cx - r)} {p(cy - k)} {p(cx - k)} {p(cy - r)} {p(cx)} {p(cy - r)} "
            f"C {p(cx + k)} {p(cy - r)} {p(cx + r)} {p(cy - k)} {p(cx + r)} {p(cy)} Z")


# Icons of V1C, drawn for this exploration on the same 12-unit grid (no Claude glyph, no asterisk).
ICON_PATHS.update({
    "search": circle_path(5.2, 5.2, 3.7) + " M 8 8 L 10.6 10.6",
    "clock": circle_path(6, 6, 4.6) + " M 6 3.4 L 6 6 L 7.9 7.2",
    "check-circle": circle_path(6, 6, 4.6) + " M 4 6.1 L 5.4 7.5 L 8.1 4.6",
    "agents": circle_path(4.4, 4.1, 1.9) + " M 1.2 10.3 C 1.2 8.4 2.6 7.3 4.4 7.3 C 6.2 7.3 7.6 8.4 7.6 10.3"
              " M 8 2.3 C 9 2.3 9.7 3.1 9.7 4.1 C 9.7 5 9 5.8 8 5.8 M 8.9 7.4 C 10.1 7.7 10.9 8.7 10.9 10.3",
    "layers": "M 6 1.4 L 10.6 3.8 L 6 6.2 L 1.4 3.8 Z M 1.4 6.2 L 6 8.6 L 10.6 6.2 M 1.4 8.4 L 6 10.8 L 10.6 8.4",
    "sliders": "M 1.4 3.6 L 3.4 3.6 M 6.2 3.6 L 10.6 3.6 M 1.4 8.4 L 5.8 8.4 M 8.6 8.4 L 10.6 8.4 "
               + circle_path(4.8, 3.6, 1.4) + " " + circle_path(7.2, 8.4, 1.4),
    "panel": "M 1.6 2.4 L 10.4 2.4 L 10.4 9.6 L 1.6 9.6 Z M 4.6 2.4 L 4.6 9.6",
    "back": "M 7.6 2.4 L 4 6 L 7.6 9.6",
    "forward": "M 4.4 2.4 L 8 6 L 4.4 9.6",
    "mic": "M 6 1.4 C 7.1 1.4 7.7 2.2 7.7 3.2 L 7.7 5.8 C 7.7 6.8 7.1 7.6 6 7.6 C 4.9 7.6 4.3 6.8 4.3 5.8 L 4.3 3.2 C 4.3 2.2 4.9 1.4 6 1.4 Z"
           " M 2.7 5.6 C 2.7 7.6 4.1 9.1 6 9.1 C 7.9 9.1 9.3 7.6 9.3 5.6 M 6 9.1 L 6 10.7",
    "copy": "M 4.2 4.2 L 10.2 4.2 L 10.2 10.2 L 4.2 10.2 Z M 1.8 7.8 L 1.8 1.8 L 7.8 1.8",
    "retry": "M 10.2 6 C 10.2 8.4 8.3 10.2 6 10.2 C 3.7 10.2 1.8 8.4 1.8 6 C 1.8 3.6 3.7 1.8 6 1.8 C 7.4 1.8 8.6 2.5 9.4 3.5 M 9.6 1.2 L 9.6 3.7 L 7.1 3.7",
    "folder": "M 1.4 2.8 L 4.6 2.8 L 5.8 4.2 L 10.6 4.2 L 10.6 9.8 L 1.4 9.8 Z",
    "doc": "M 2.8 1.4 L 7.2 1.4 L 9.6 3.8 L 9.6 10.6 L 2.8 10.6 Z M 7.2 1.4 L 7.2 3.8 L 9.6 3.8 M 4.4 6.2 L 8 6.2 M 4.4 8.3 L 8 8.3",
    "expand": "M 7.2 1.8 L 10.2 1.8 L 10.2 4.8 M 10.2 1.8 L 6.8 5.2 M 4.8 10.2 L 1.8 10.2 L 1.8 7.2 M 1.8 10.2 L 5.2 6.8",
    "agent": "M 6 1.2 L 10.2 3.6 L 10.2 8.4 L 6 10.8 L 1.8 8.4 L 1.8 3.6 Z " + circle_path(6, 6, 1.3),
    "share": "M 6 1.6 L 6 7.6 M 3.6 4 L 6 1.6 L 8.4 4 M 2.4 6.6 L 2.4 10.4 L 9.6 10.4 L 9.6 6.6",
    "more": "M 2.6 6 L 2.65 6 M 6 6 L 6.05 6 M 9.4 6 L 9.45 6",
    "download": "M 6 1.6 L 6 7.8 M 3.5 5.3 L 6 7.8 L 8.5 5.3 M 2 10.4 L 10 10.4",
})


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def luminance(color: str) -> float:
    channels = [int(color[index:index + 2], 16) / 255 for index in (1, 3, 5)]
    linear = [value / 12.92 if value <= 0.03928 else ((value + 0.055) / 1.055) ** 2.4 for value in channels]
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]


def contrast(first: str, second: str) -> float:
    light, dark = sorted((luminance(first[:7]), luminance(second[:7])), reverse=True)
    return round((light + 0.05) / (dark + 0.05), 2)


def open_session(write_roots: Sequence[Path], read_roots: Sequence[Path] = (), no_system_fonts: bool = False, load_fonts: bool = True) -> FigcraftMcp:
    for root in write_roots:
        root.mkdir(parents=True, exist_ok=True)
    m = FigcraftMcp(read_roots=[str(HERE), str(FONT_DIR), str(SYSTEM_FONT_DIR), str(MAC_FONT_DIR), *map(str, read_roots)], write_roots=[str(r) for r in write_roots], log_path=LOG, no_system_fonts=no_system_fonts)
    m.initialize()
    if load_fonts:
        for path in FONT_PATHS:
            m.cmd("text.loadFont", {"path": str(path)})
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
            props["crossAlign"] = cross or ("min" if wrap else ("center" if layout == "h" else "min"))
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
    """Scale every number, also those glued to a command letter («M2.5»): the old version skipped them."""
    return re.sub(r"-?\d*\.?\d+", lambda match: f"{float(match.group()) * scale:g}", path)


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
