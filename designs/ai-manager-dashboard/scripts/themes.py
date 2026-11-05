#!/usr/bin/env python3
"""Palettes and font roles of the three directions. Each colour is (Chiaro, Scuro).

A «Torre di controllo»: instrument-panel greys, cyan for what you can act on, magenta only for the price ceiling
(the OpenRouter list), amber and red only for states. B «Manager conversazionale»: cool porcelain paper, petrol
as the manager's colour, the AI's voice in a serif. C «Catena di montaggio»: the light grey of factory control
cabinets, slate tracks, signal blue for the flow, yellow for gates, a red-white bar for the ceiling.
"""
from __future__ import annotations

from typing import Any, Dict, List, Tuple

from kit import contrast

MODES = ("Chiaro", "Scuro")

THEME_A: Dict[str, Any] = {
    "modes": MODES,
    "fonts": {"ui": ("Geist", "Regular"), "dati": ("Geist Mono", "Bold")},
    "colors": {
        "pagina": ("#E7EBEF", "#080D13"),
        "pannello": ("#FFFFFF", "#0F161F"),
        "pannello-2": ("#F4F6F8", "#141D28"),
        "pannello-3": ("#E8ECF1", "#1A2531"),
        "bordo": ("#D3D9E0", "#223042"),
        "bordo-forte": ("#B3BDC9", "#33455B"),
        "testo": ("#0D1520", "#E4EAF1"),
        "testo-2": ("#3D4957", "#AAB6C4"),
        "testo-3": ("#58646F", "#8794A4"),
        "accento": ("#0A6A85", "#47C2E0"),
        "accento-tenue": ("#DCEFF5", "#0E2E39"),
        "accento-testo": ("#FFFFFF", "#04202A"),
        "tetto": ("#B0236C", "#EC6BB2"),
        "tetto-tenue": ("#F7E2ED", "#3A1529"),
        "ok": ("#1D7641", "#4FC27E"),
        "ok-tenue": ("#E0F1E6", "#102E1E"),
        "attenzione": ("#8A5300", "#F1B54D"),
        "attenzione-segno": ("#E39B2D", "#F1B54D"),
        "attenzione-tenue": ("#FAEEDA", "#38290D"),
        "critico": ("#B82F2F", "#F37272"),
        "critico-tenue": ("#FAE3E3", "#3C1616"),
        "livello-punta": ("#23408C", "#A3B9F8"),
        "livello-medio": ("#4C71C8", "#6187DD"),
        "livello-base": ("#8FA8E2", "#33508F"),
        "livello-testo": ("#FFFFFF", "#0A1222"),
        "traccia": ("#E2E7ED", "#1D2835"),
        "ombra": ("#0D152014", "#00000066"),
    },
}

THEME_B: Dict[str, Any] = {
    "modes": MODES,
    "fonts": {"voce": ("Merriweather", "Regular"), "ui": ("Geist", "Regular")},
    "colors": {
        "pagina": ("#EDF1F1", "#0A1214"),
        "carta": ("#FFFFFF", "#111C1F"),
        "carta-2": ("#F5F8F8", "#162327"),
        "carta-3": ("#E7EDEE", "#1C2B30"),
        "bordo": ("#D5DEDF", "#24353A"),
        "bordo-forte": ("#B2C1C3", "#36494F"),
        "testo": ("#111F26", "#E5EEF0"),
        "testo-2": ("#41525A", "#A7B8BD"),
        "testo-3": ("#5A6B72", "#8A9BA1"),
        "petrolio": ("#0B5867", "#5BC0CF"),
        "petrolio-forte": ("#073F4A", "#8CD7E1"),
        "petrolio-tenue": ("#DAEBED", "#13353B"),
        "petrolio-testo": ("#FFFFFF", "#04252B"),
        "citazione": ("#E0EEF0", "#15383F"),
        "citazione-testo": ("#094B58", "#93DAE4"),
        "utente": ("#E3E9EB", "#1A292D"),
        "ok": ("#1C7143", "#4DBF80"),
        "ok-tenue": ("#DFEFE5", "#0F2D1E"),
        "attenzione": ("#875100", "#EFB352"),
        "attenzione-segno": ("#E09A2E", "#EFB352"),
        "attenzione-tenue": ("#F9EED9", "#37290E"),
        "critico": ("#B22E2E", "#F07373"),
        "critico-tenue": ("#F8E1E0", "#3A1717"),
        "livello-punta": ("#0B5867", "#8CD7E1"),
        "livello-medio": ("#327B89", "#3F9CAB"),
        "livello-base": ("#7DB8C2", "#246570"),
        "livello-testo": ("#FFFFFF", "#04252B"),
        "traccia": ("#E1E9EA", "#1D2E33"),
        "ombra": ("#11202614", "#00000066"),
    },
}

THEME_C: Dict[str, Any] = {
    "modes": MODES,
    "fonts": {"targa": ("Roboto", "Condensed SemiBold"), "ui": ("Roboto", "Regular")},
    "colors": {
        "pagina": ("#CDD2CE", "#101416"),
        "testata": ("#28323A", "#0A0D0F"),
        "testata-attiva": ("#3C4852", "#1D252B"),
        "testata-testo": ("#F1F3F1", "#E7EBE9"),
        "testata-testo-2": ("#B8C2C6", "#9DA9AE"),
        "piastra": ("#F4F5F3", "#1A2024"),
        "piastra-2": ("#E8EBE8", "#20282D"),
        "piastra-3": ("#DCE0DC", "#283138"),
        "bordo": ("#A7AFAA", "#3A454C"),
        "bordo-forte": ("#7C8681", "#56636B"),
        "testo": ("#192024", "#E7EBE9"),
        "testo-2": ("#3A444A", "#B2BCC0"),
        "testo-3": ("#4C575D", "#95A2A8"),
        "binario": ("#323E47", "#76858C"),
        "binario-tenue": ("#9AA4A8", "#3A464D"),
        "flusso": ("#1B58A3", "#5D9DE8"),
        "flusso-tenue": ("#D2DFEF", "#182B42"),
        "flusso-testo": ("#FFFFFF", "#071A30"),
        "cancello": ("#F0B400", "#F0B400"),
        "cancello-testo": ("#192024", "#192024"),
        "cancello-tenue": ("#F8E6A6", "#3A3010"),
        "sbarra": ("#C4122F", "#F25A72"),
        "sbarra-tenue": ("#F5D8DD", "#3E1820"),
        "ok": ("#287430", "#5CC266"),
        "ok-tenue": ("#DAEDDA", "#142D17"),
        "attenzione": ("#825100", "#F0B44E"),
        "attenzione-tenue": ("#F7E9CF", "#382A0F"),
        "critico": ("#AE251D", "#F2736B"),
        "critico-tenue": ("#F4DCDA", "#3D1715"),
        "lampada-spenta": ("#B5BCB8", "#46525A"),
        "livello-punta": ("#153C70", "#A4C4F0"),
        "livello-medio": ("#2D69B1", "#5389CE"),
        "livello-base": ("#7EA4D6", "#2C5489"),
        "livello-testo": ("#FFFFFF", "#071A30"),
        "ombra": ("#19202422", "#00000077"),
    },
}

THEMES = {"A": THEME_A, "B": THEME_B, "C": THEME_C}

# Text pairs that must reach 4.5:1 in both modes (body and label text on the surfaces it sits on).
TEXT_PAIRS = {
    "A": [(f, b) for f in ("testo", "testo-2", "testo-3") for b in ("pannello", "pannello-2", "pannello-3", "pagina")]
    + [("accento", "pannello"), ("accento", "accento-tenue"), ("accento-testo", "accento"), ("tetto", "pannello"), ("ok", "pannello"), ("ok", "ok-tenue"),
       ("attenzione", "pannello"), ("attenzione", "attenzione-tenue"), ("critico", "pannello"), ("critico", "critico-tenue"), ("livello-testo", "livello-punta"), ("livello-testo", "livello-medio")],
    "B": [(f, b) for f in ("testo", "testo-2", "testo-3") for b in ("carta", "carta-2", "carta-3", "pagina", "utente")]
    + [("petrolio", "carta"), ("petrolio", "petrolio-tenue"), ("petrolio-testo", "petrolio"), ("citazione-testo", "citazione"), ("ok", "carta"), ("ok", "ok-tenue"),
       ("attenzione", "carta"), ("attenzione", "attenzione-tenue"), ("critico", "carta"), ("critico", "critico-tenue"), ("livello-testo", "livello-punta"), ("livello-testo", "livello-medio")],
    "C": [(f, b) for f in ("testo", "testo-2", "testo-3") for b in ("piastra", "piastra-2", "piastra-3", "pagina")]
    + [("flusso", "piastra"), ("flusso-testo", "flusso"), ("cancello-testo", "cancello"), ("ok", "piastra"), ("ok", "ok-tenue"), ("attenzione", "piastra"),
       ("attenzione", "attenzione-tenue"), ("critico", "piastra"), ("critico", "critico-tenue"), ("sbarra", "piastra"), ("livello-testo", "livello-punta"), ("livello-testo", "livello-medio"),
       ("testata-testo", "testata"), ("testata-testo-2", "testata"), ("testata-testo", "testata-attiva"), ("testo", "cancello-tenue"), ("testo", "flusso-tenue")],
}


def contrast_report(key: str) -> List[Tuple[str, str, float]]:
    colors = THEMES[key]["colors"]
    return [(f"{fore} su {back}", mode, contrast(colors[fore][index], colors[back][index]))
            for fore, back in TEXT_PAIRS[key] for index, mode in enumerate(MODES)]


if __name__ == "__main__":
    for direction in THEMES:
        low = [item for item in contrast_report(direction) if item[2] < 4.5]
        print(direction, "minimo", min(item[2] for item in contrast_report(direction)), "sotto 4,5:", low)
