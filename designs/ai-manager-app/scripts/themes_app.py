#!/usr/bin/env python3
"""Palettes and font roles of the three app versions. Each colour is (Chiaro, Scuro).

V1 «Chat con team a lato»: warm paper and brown ink, olive for what you act on, slate blue for what is shared.
V2 «Agenti come app»: plain white, near-black actions, one colour per area only inside the app icons.
V3 «Il manager che delega»: cool white, deep emerald for the manager, the shared memory as a dark slab.
"""
from __future__ import annotations

from typing import Any, Dict, List, Tuple

from kit import contrast

MODES = ("Chiaro", "Scuro")

V1: Dict[str, Any] = {
    "modes": MODES,
    "fonts": {"voce": ("PT Serif", "Regular"), "ui": ("PT Sans", "Regular"), "dati": ("PT Sans", "Regular")},
    "colors": {
        "pagina": ("#F7F4EE", "#1A1815"),
        "barra": ("#EFEAE1", "#141210"),
        "carta": ("#FDFBF7", "#23201C"),
        "carta-2": ("#F3EFE7", "#2B2722"),
        "carta-3": ("#E9E3D8", "#34302A"),
        "bordo": ("#E0D8CA", "#3A352E"),
        "bordo-forte": ("#C7BCAA", "#4F483E"),
        "testo": ("#221E19", "#EFE9DF"),
        "testo-2": ("#57504A", "#C6BCAE"),
        "testo-3": ("#6B6359", "#A69B8B"),
        "accento": ("#4D5A23", "#B8C67C"),
        "accento-tenue": ("#E5E8D3", "#30351F"),
        "accento-testo": ("#FFFFFF", "#1A1815"),
        "condiviso": ("#3B5878", "#A3BCDA"),
        "condiviso-tenue": ("#E1E7EE", "#253141"),
        "ok": ("#2E6A39", "#7FC58D"),
        "ok-tenue": ("#E1EEDF", "#1E3322"),
        "attenzione": ("#835000", "#E9B867"),
        "attenzione-tenue": ("#F4E8D2", "#3A2D14"),
        "critico": ("#A3302A", "#EE8B83"),
        "critico-tenue": ("#F5DFDB", "#3D1D1A"),
        "ombra": ("#221E1914", "#00000066"),
    },
}

V2: Dict[str, Any] = {
    "modes": MODES,
    "fonts": {"ui": ("Geist", "Regular"), "dati": ("Geist Mono", "Bold"), "voce": ("Geist", "Regular")},
    "colors": {
        "pagina": ("#FFFFFF", "#0E0F12"),
        "pagina-2": ("#F5F6F8", "#15171B"),
        "carta": ("#FFFFFF", "#17191E"),
        "carta-2": ("#F7F8FA", "#1D2026"),
        "carta-3": ("#EEF0F3", "#252932"),
        "bordo": ("#E3E5E9", "#2A2E36"),
        "bordo-forte": ("#C8CCD3", "#3C424D"),
        "testo": ("#0F1115", "#F1F2F4"),
        "testo-2": ("#454A54", "#B9BEC7"),
        "testo-3": ("#626873", "#959BA6"),
        "azione": ("#111318", "#F1F2F4"),
        "azione-testo": ("#FFFFFF", "#0E0F12"),
        "selezione": ("#EDEFF3", "#262A33"),
        "presenza": ("#13853F", "#4CC97A"),
        "area-legale": ("#2368C4", "#2A6FCC"),
        "area-amministrazione": ("#EB6834", "#D95926"),
        "area-vendite": ("#1BAF7A", "#199E70"),
        "area-acquisti": ("#EDA100", "#C98500"),
        "area-risorse-umane": ("#E87BA4", "#D55181"),
        "area-marketing": ("#008300", "#008300"),
        "su-area-scura": ("#FFFFFF", "#FFFFFF"),
        "su-area-chiara": ("#0B0B0B", "#0B0B0B"),
        "ok": ("#1C7A40", "#5BCB86"),
        "ok-tenue": ("#E2F2E8", "#132C1C"),
        "attenzione": ("#875200", "#EDB45A"),
        "attenzione-tenue": ("#FBEFD9", "#382A10"),
        "critico": ("#B02E2E", "#F07A7A"),
        "critico-tenue": ("#FBE3E3", "#3D1818"),
        "ombra": ("#0F111512", "#00000080"),
    },
}

V3: Dict[str, Any] = {
    "modes": MODES,
    "fonts": {"voce": ("STIX Two Text", "Regular"), "ui": ("Geist", "Regular"), "dati": ("Geist Mono", "Bold")},
    "colors": {
        "pagina": ("#F1F3F2", "#0C100F"),
        "carta": ("#FFFFFF", "#141A18"),
        "carta-2": ("#F6F8F7", "#19201E"),
        "carta-3": ("#E9EDEB", "#212A27"),
        "bordo": ("#DAE0DD", "#27312E"),
        "bordo-forte": ("#B9C3BF", "#3A4642"),
        "testo": ("#111614", "#E8EFEC"),
        "testo-2": ("#454F4B", "#AAB8B3"),
        "testo-3": ("#5C6763", "#8D9B96"),
        "manager": ("#135F48", "#4FC79D"),
        "manager-tenue": ("#DCEDE6", "#123128"),
        "manager-testo": ("#FFFFFF", "#06231A"),
        "filo": ("#135F48", "#4FC79D"),
        "agente": ("#384B73", "#9FB4E0"),
        "agente-tenue": ("#E2E7F1", "#1D2638"),
        "lastra": ("#17211E", "#070A09"),
        "lastra-2": ("#202C28", "#111816"),
        "lastra-bordo": ("#2E3D38", "#22302B"),
        "lastra-testo": ("#E8F0EC", "#E8F0EC"),
        "lastra-testo-2": ("#A9BAB3", "#A2B3AC"),
        "lastra-accento": ("#7FD6B3", "#7FD6B3"),
        "ok": ("#1D7343", "#5AC888"),
        "ok-tenue": ("#E0F0E6", "#12301E"),
        "attenzione": ("#845100", "#ECB45B"),
        "attenzione-tenue": ("#F8EDD8", "#372A10"),
        "critico": ("#AD2F2F", "#F07B7B"),
        "critico-tenue": ("#F8E1E1", "#3B1818"),
        "ombra": ("#11161412", "#00000080"),
    },
}

# V1C «V1 nella cornice di Claude»: the dark palette the owner read off Claude Desktop (#262624, #30302E, #3E3E3A,
# #E8E6DC, #9A9A94, orange #D97757, links #6BA3E8) and its light counterpart (#F4F1EA, #FFFFFF, #1F1F1E). The other
# values are steps derived from those for states this product needs; they are not read from Claude.
V1C: Dict[str, Any] = {
    "modes": MODES,
    "fonts": {"voce": ("STIX Two Text", "Regular"), "ui": ("Geist", "Regular"), "codice": ("Menlo", "Regular")},
    "colors": {
        "pagina": ("#F4F1EA", "#262624"),
        "barra": ("#ECE8DF", "#1F1E1D"),
        "pannello": ("#FFFFFF", "#30302E"),
        "pannello-2": ("#F8F6F1", "#2B2B29"),
        "bolla": ("#E7E2D7", "#141413"),
        "selezione": ("#E2DDD1", "#2E2D2A"),
        "bordo": ("#DAD5C9", "#3E3E3A"),
        "bordo-tenue": ("#E6E2D8", "#33332F"),
        "testo": ("#1F1F1E", "#E8E6DC"),
        "testo-2": ("#3D3C38", "#C2C0B6"),
        "testo-3": ("#5F5E58", "#9A9A94"),
        "arancio": ("#D97757", "#D97757"),
        "su-arancio": ("#FFFFFF", "#FFFFFF"),
        "link": ("#2462B5", "#6BA3E8"),
        "condiviso": ("#2F6FB8", "#7FAEE0"),
        "avatar": ("#D9D3C6", "#45443F"),
        "avatar-testo": ("#1F1F1E", "#E8E6DC"),
        "online": ("#2E9E4F", "#4CC274"),
        "ok": ("#2E6A39", "#8CC797"),
        "ok-tenue": ("#E1EDDD", "#25332A"),
        "info": ("#2B5C9E", "#93B8EA"),
        "info-tenue": ("#E1E9F4", "#263142"),
        "attenzione": ("#875200", "#E5B465"),
        "attenzione-tenue": ("#F3E6CF", "#3A3021"),
        "critico": ("#A3302A", "#EE8B83"),
        "critico-tenue": ("#F5DFDB", "#3D2422"),
        "semaforo-rosso": ("#FF5F57", "#FF5F57"),
        "semaforo-giallo": ("#FEBC2E", "#FEBC2E"),
        "semaforo-verde": ("#28C840", "#28C840"),
    },
}

THEMES = {"V1": V1, "V2": V2, "V3": V3, "V1C": V1C}

TEXT_PAIRS = {
    "V1": [(f, b) for f in ("testo", "testo-2", "testo-3") for b in ("pagina", "barra", "carta", "carta-2", "carta-3")]
    + [("accento", "carta"), ("accento", "pagina"), ("accento", "accento-tenue"), ("accento-testo", "accento"), ("condiviso", "carta"), ("condiviso", "condiviso-tenue"),
       ("ok", "ok-tenue"), ("attenzione", "attenzione-tenue"), ("critico", "critico-tenue"), ("attenzione", "carta"), ("critico", "carta")],
    "V2": [(f, b) for f in ("testo", "testo-2", "testo-3") for b in ("pagina", "pagina-2", "carta", "carta-2", "carta-3", "selezione")]
    + [("azione-testo", "azione"), ("ok", "ok-tenue"), ("attenzione", "attenzione-tenue"), ("critico", "critico-tenue"), ("su-area-scura", "area-legale"),
       ("su-area-scura", "area-marketing"), ("su-area-chiara", "area-vendite"), ("su-area-chiara", "area-amministrazione"), ("su-area-chiara", "area-acquisti"), ("su-area-chiara", "area-risorse-umane")],
    "V3": [(f, b) for f in ("testo", "testo-2", "testo-3") for b in ("pagina", "carta", "carta-2", "carta-3")]
    + [("manager", "carta"), ("manager", "manager-tenue"), ("manager-testo", "manager"), ("agente", "carta"), ("agente", "agente-tenue"), ("lastra-testo", "lastra"),
       ("lastra-testo-2", "lastra"), ("lastra-testo", "lastra-2"), ("lastra-accento", "lastra"), ("ok", "ok-tenue"), ("attenzione", "attenzione-tenue"), ("critico", "critico-tenue")],
    "V1C": [(f, b) for f in ("testo", "testo-2", "testo-3") for b in ("pagina", "barra", "pannello", "pannello-2", "bolla", "selezione")]
    + [("link", "pagina"), ("link", "pannello"), ("avatar-testo", "avatar"), ("ok", "ok-tenue"), ("info", "info-tenue"), ("attenzione", "attenzione-tenue"),
       ("critico", "critico-tenue"), ("critico", "pannello"), ("ok", "pannello")],
}

# Known limits, measured and declared rather than hidden: light text on the orange primary buttons, as in the
# reference app (coordinator's note of 4 November). To be solved in the design system, not in this exploration.
CONTRAST_EXCEPTIONS = {"V1C": [("su-arancio", "arancio")]}


def contrast_exceptions(key: str) -> List[Tuple[str, str, float]]:
    colors = THEMES[key]["colors"]
    return [(f"{fore} su {back}", mode, contrast(colors[fore][index], colors[back][index]))
            for fore, back in CONTRAST_EXCEPTIONS.get(key, []) for index, mode in enumerate(MODES)]


def contrast_report(key: str) -> List[Tuple[str, str, float]]:
    colors = THEMES[key]["colors"]
    return [(f"{fore} su {back}", mode, contrast(colors[fore][index], colors[back][index]))
            for fore, back in TEXT_PAIRS[key] for index, mode in enumerate(MODES)]


if __name__ == "__main__":
    for version in THEMES:
        report = contrast_report(version)
        print(version, "minimo", min(item[2] for item in report), "sotto 4,5:", [item for item in report if item[2] < 4.5])
