#!/usr/bin/env python3
"""Measure the acceptance checks on the three saved .figcraft files, in fresh MCP sessions.

Run:  PYTHONDONTWRITEBYTECODE=1 /usr/bin/python3 verify_app.py <scratch-dir> [V1C | V1 V2 V3]   (default V1C)
Headless only. Nothing is saved back: each file's SHA-256 is compared before and after. Re-renders go to the
scratch dir, results to ../evidence.json.
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
from pathlib import Path
from typing import Any, Dict, List

from PIL import Image, ImageChops

import app_data
import content_v1c
from captions_app import CAPTIONS
from kit import BOARD_H, BOARD_W, DESIGN, EXPORTS, FONT_PATHS, open_session
from themes_app import contrast_exceptions, contrast_report

FOLDERS = {"V1": "V1-chat", "V2": "V2-agenti", "V3": "V3-delega", "V1C": "V1-claude"}
VERSIONS = {"V1C": "V1-claude"}
# The brief of V1C: boards 01-04 in the dark mode of the reference, 05 in the light one; no name of the reference
# product on the boards (it may appear in captions, outside the frames).
BRIEFED_MODES = {"V1C": {"V1C-01": "Scuro", "V1C-02": "Scuro", "V1C-03": "Scuro", "V1C-04": "Scuro", "V1C-05": "Chiaro"}}
REFERENCE_NAMES = re.compile(r"\bClaude\b|Anthropic|Fable|\bOpus\b|\bSonnet\b|\bHaiku\b")
OVERLAP_OK = ("Partecipanti", "Colleghi", "Presenti", "Filo della delega")  # avatar stacks with negative gap; the thread line sits under the knots
BANNED = re.compile(r"anonimizz|AI Credits|AICreditMart|Credex|CheapCredits|Neokens", re.IGNORECASE)
PLACEHOLDER = re.compile(r"\[(?!NOME\])[A-Z]+_\d+\]")
REQUIRED_FAMILIES = {"V1": {"PT Serif", "PT Sans"}, "V2": {"Geist", "Geist Mono"}, "V3": {"STIX Two Text", "Geist", "Geist Mono"},
                     "V1C": {"STIX Two Text", "Geist", "Menlo"}}


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def walk(node: Dict[str, Any]) -> List[Dict[str, Any]]:
    return [node, *(item for child in node.get("children", []) for item in walk(child))]


def visible(node: Dict[str, Any]) -> List[Dict[str, Any]]:
    if node.get("visible") is False:
        return []
    return [node, *(item for child in node.get("children", []) for item in visible(child))]


def bounds(node: Dict[str, Any]) -> Dict[str, float]:
    return node.get("absoluteBounds") or {}


def containment_faults(tree: Dict[str, Any]) -> List[str]:
    """Every visible layer stays inside its parent, and auto-layout siblings do not overlap."""
    faults: List[str] = []

    def visit(node: Dict[str, Any]) -> None:
        if node.get("visible") is False:
            return
        parent = bounds(node)
        children = [child for child in node.get("children", []) if child.get("visible") is not False]
        for child in children:
            box = bounds(child)
            if not box or not parent:
                continue
            if child.get("type") == "VECTOR":
                continue
            if (box["x"] < parent["x"] - 0.5 or box["y"] < parent["y"] - 0.5 or box["x"] + box["width"] > parent["x"] + parent["width"] + 0.5
                    or box["y"] + box["height"] > parent["y"] + parent["height"] + 0.5):
                faults.append(f"outside {child['id']}:{child.get('name')} in {node['id']}:{node.get('name')}")
        layout = node.get("layout")
        mode = layout.get("mode") if isinstance(layout, dict) else layout
        if mode in ("horizontal", "vertical") and node.get("name") not in OVERLAP_OK and not (isinstance(layout, dict) and layout.get("wrap")):
            flow = [child for child in children if bounds(child) and not child.get("absolute")]
            for left, right in zip(flow, flow[1:]):
                a, b = bounds(left), bounds(right)
                if mode == "horizontal" and a["x"] + a["width"] > b["x"] + 0.5:
                    faults.append(f"overlap {left['id']}:{left.get('name')} {right['id']}:{right.get('name')}")
                if mode == "vertical" and a["y"] + a["height"] > b["y"] + 0.5:
                    faults.append(f"overlap {left['id']}:{left.get('name')} {right['id']}:{right.get('name')}")
        for child in children:
            visit(child)

    visit(tree)
    return faults


def differing_pixels(left: Path, right: Path) -> int:
    with Image.open(left) as a, Image.open(right) as b:
        if a.size != b.size:
            return -1
        diff = ImageChops.difference(a.convert("RGB"), b.convert("RGB")).convert("L")
        return sum(1 for value in diff.getdata() if value)


def flatness(path: Path) -> Dict[str, Any]:
    with Image.open(path) as image:
        small = image.convert("RGB").resize((360, 225))
        colors = len(set(small.getdata()))
        extrema = small.convert("L").getextrema()
    return {"distinctColours": colors, "lumaRange": list(extrema), "flat": colors < 50 or extrema[1] - extrema[0] < 60}


def check_version(key: str, scratch: Path) -> Dict[str, Any]:
    folder = DESIGN / VERSIONS[key]
    doc = folder / f"{VERSIONS[key]}.figcraft"
    ids = json.loads((folder / "build-ids.json").read_text())
    before = sha256(doc)
    m = open_session(write_roots=[scratch], read_roots=[folder, EXPORTS])
    m.call("open_file", {"path": str(doc)})
    missing = m.cmd("text.missingFonts")
    page = m.call("inspect_document", {"depth": 1})["pages"][0]["children"]
    tops = {node["id"]: node for node in page}
    boards: Dict[str, Any] = {}
    for code, node_id in sorted(ids["boards"].items()):
        tree = m.call("get_node", {"id": node_id, "depth": 40})
        nodes = walk(tree)
        texts = [n.get("characters", "") for n in visible(tree) if n.get("type") == "TEXT"]
        families = sorted({n.get("fontFamily") for n in nodes if n.get("type") == "TEXT"})
        render = scratch / f"reopen-{code}.png"
        m.call("export", {"ids": [node_id], "format": "png", "scale": 2, "path": str(render)})
        exported = EXPORTS / ids["exports"][code]
        with Image.open(exported) as image:
            size = image.size
        boards[code] = {
            "id": node_id, "name": tree["name"], "width": tree["width"], "height": tree["height"],
            "export": {"file": f"exports/{exported.name}", "width": size[0], "height": size[1], "sha256": sha256(exported)},
            "reopenDifferingPixels": differing_pixels(exported, render),
            "image": flatness(exported),
            "nodes": len(nodes), "instances": sum(1 for n in nodes if n.get("type") == "INSTANCE"),
            "imageFills": sum(1 for n in nodes for f in n.get("fills", []) if isinstance(f, dict) and f.get("type") == "image"),
            "faults": containment_faults(tree), "families": families,
            "banned": [t for t in texts if BANNED.search(t)],
            "placeholders": sorted({p for t in texts for p in PLACEHOLDER.findall(t)}),
            "texts": texts,
        }
    meta = ids["meta"]
    captions = {}
    for code, item in meta.items():
        caption, label = tops.get(item["caption"]), tops.get(item["label"])
        board = tops.get(ids["boards"][code])
        def apart(text: Dict[str, Any]) -> bool:
            a, b = bounds(text), bounds(board)
            return a["y"] >= b["y"] + b["height"] or a["y"] + a["height"] <= b["y"]
        captions[code] = {"caption": bool(caption) and apart(caption), "label": bool(label) and apart(label), "matches": caption is not None and caption.get("characters") == CAPTIONS[code]}
    components = m.cmd("component.list")
    variables = m.cmd("variable.list")
    library = {
        "components": len(components), "componentSets": sum(1 for c in components if c["type"] == "COMPONENT_SET"),
        "totalInstances": sum(c["instances"] for c in components), "variables": len(variables["variables"]),
        "collections": [{"name": col["name"], "modes": [mode["name"] for mode in col["modes"]]} for col in variables["collections"]],
    }
    m.close()
    # A session limited to the fonts built into FigCraft plus the files loaded here: the same pixels prove no system fallback.
    strict = open_session(write_roots=[scratch], read_roots=[folder, EXPORTS], no_system_fonts=True)
    strict.call("open_file", {"path": str(doc)})
    strict_missing = strict.cmd("text.missingFonts")
    strict_pixels = {}
    for code, node_id in sorted(ids["boards"].items()):
        render = scratch / f"strict-{code}.png"
        strict.call("export", {"ids": [node_id], "format": "png", "scale": 2, "path": str(render)})
        strict_pixels[code] = differing_pixels(EXPORTS / ids["exports"][code], render)
    strict.close()
    bare = open_session(write_roots=[scratch], read_roots=[folder, EXPORTS], no_system_fonts=True, load_fonts=False)
    bare.call("open_file", {"path": str(doc)})
    bare_missing = bare.cmd("text.missingFonts")
    bare.close()
    after = sha256(doc)
    used = {f for item in boards.values() for f in item["families"]}
    checks = {
        "fiveBoards": sorted(boards) == sorted(f"{key}-0{i}" for i in range(1, 6)),
        "size1440x900": all(b["width"] == BOARD_W and b["height"] == BOARD_H for b in boards.values()),
        "exports2x": all(b["export"]["width"] == 2 * BOARD_W and b["export"]["height"] == 2 * BOARD_H for b in boards.values()),
        "reopenPixelIdentical": all(b["reopenDifferingPixels"] == 0 for b in boards.values()),
        "noSystemFontsPixelIdentical": all(v == 0 for v in strict_pixels.values()),
        "fontsResolved": missing == {"families": []} and strict_missing == {"families": []},
        "fontsAreFiles": used <= REQUIRED_FAMILIES[key] | {"Geist", "Geist Mono"} and REQUIRED_FAMILIES[key] <= used | {"Geist Mono"},
        "imagesNotFlat": all(not b["image"]["flat"] for b in boards.values()),
        "noRasterImages": all(b["imageFills"] == 0 for b in boards.values()),
        "noLayoutFaults": all(not b["faults"] for b in boards.values()),
        "noBannedWords": all(not b["banned"] for b in boards.values()),
        "placeholdersOnlyInBrainBoard": all((code.endswith("04") or not b["placeholders"]) for code, b in boards.items()),
        "captionsOutsideFrames": all(v["caption"] and v["label"] and v["matches"] for v in captions.values()),
        "variablesTwoModes": any(col["modes"] == ["Chiaro", "Scuro"] for col in library["collections"]),
        "fontVariables": any(col["name"] == "Caratteri" for col in library["collections"]),
        "instancesPresent": library["totalInstances"] > 100 and all(b["instances"] >= 10 for b in boards.values()),
        "docUnchanged": after == before,
    }
    if key in BRIEFED_MODES:
        checks["modesAsBriefed"] = {code: item["mode"] for code, item in meta.items()} == BRIEFED_MODES[key]
        checks["noReferenceNameOnBoards"] = all(not REFERENCE_NAMES.search(t) for b in boards.values() for t in b["texts"])
    return {"file": {"path": f"{VERSIONS[key]}/{doc.name}", "bytes": doc.stat().st_size, "sha256": after}, "checks": checks,
            "boards": {k: {n: v for n, v in b.items() if n != "texts"} for k, b in boards.items()}, "library": library, "captions": captions,
            "missingFonts": {"withLoad": missing, "builtInOnlyWithLoad": strict_missing, "builtInOnlyWithoutLoad": bare_missing},
            "texts": {k: b["texts"] for k, b in boards.items()}}


def main() -> None:
    scratch = Path(sys.argv[1]).resolve()
    scratch.mkdir(parents=True, exist_ok=True)
    data_errors = app_data.consistency_errors() + content_v1c.consistency_errors()
    keys = [k.upper() for k in sys.argv[2:]] or list(VERSIONS)
    VERSIONS.clear()
    VERSIONS.update({k: FOLDERS[k] for k in keys})
    results = {key: check_version(key, scratch) for key in VERSIONS}
    contrast = {key: min(item[2] for item in contrast_report(key)) for key in VERSIONS}
    limits = {key: contrast_exceptions(key) for key in VERSIONS}
    all_texts = [t for r in results.values() for texts in r["texts"].values() for t in texts]
    evidence = {
        "environment": "Headless figcraft-cli 0.12.1 over MCP, CPU renderer. Native GUI not opened: nothing here is a GUI claim.",
        "fonts": [str(path) for path in FONT_PATHS],
        "dataConsistent": not data_errors, "dataErrors": data_errors,
        "minimumTextContrast": contrast,
        "knownContrastLimits": {k: [{"pair": p, "mode": m, "ratio": r} for p, m, r in v] for k, v in limits.items()},
        "knownContrastLimitsNote": "Light text on the orange primary buttons, as in the reference app: declared in design-decisions.txt, excluded from the 4.5:1 minimum.",
        "versions": {k: {n: v for n, v in r.items() if n != "texts"} for k, r in results.items()},
        "allPassed": (not data_errors and all(all(r["checks"].values()) for r in results.values()) and min(contrast.values()) >= 4.5
                      and all(("esempio, non consulenza legale" if k == "V1C" else "non consulenza legale") in CAPTIONS[f"{k}-02"] for k in VERSIONS)),
        "copy": {"banned": [t for t in all_texts if BANNED.search(t)], "legalExampleCaptioned": all(("esempio, non consulenza legale" if k == "V1C" else "non consulenza legale") in CAPTIONS[f"{k}-02"] for k in VERSIONS)},
    }
    (DESIGN / "evidence.json").write_text(json.dumps(evidence, ensure_ascii=False, indent=1) + "\n")
    (scratch / "all-texts.txt").write_text("\n".join(all_texts) + "\n")
    print(json.dumps({"allPassed": evidence["allPassed"], "contrast": contrast, "data": data_errors,
                      "failed": {k: [c for c, ok in r["checks"].items() if not ok] for k, r in results.items()},
                      "faults": {k: {code: b["faults"][:6] for code, b in r["boards"].items() if b["faults"]} for k, r in results.items()},
                      "pixels": {k: {code: b["reopenDifferingPixels"] for code, b in r["boards"].items()} for k, r in results.items()},
                      "library": {k: r["library"] for k, r in results.items()}, "missing": {k: r["missingFonts"] for k, r in results.items()}}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
