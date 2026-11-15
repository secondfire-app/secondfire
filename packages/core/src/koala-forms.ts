import type { KoalaAppearance } from "@rakazo/contracts";
import { KOALA_LOGO_PARTS } from "./koala-logo.js";

// Designer geometry, copied point for point from koala-forme.json (15 November 2026).
const forms = {
  ears: {
    classiche: {
      nome: "Classiche",
      "orecchio-sinistro": [
        {
          tone: "t4",
          points: "15,20.5 10.5,29.5 14.5,30 18.5,22",
        },
        {
          tone: "t3",
          points: "9.5,18.5 1.5,17 9,8.5",
        },
        {
          tone: "t4",
          points: "9.5,18.5 9,8.5 19,10.5",
        },
        {
          tone: "t3",
          points: "9.5,18.5 19,10.5 15,20.5",
        },
        {
          tone: "t4",
          points: "9.5,18.5 15,20.5 10.5,29.5",
        },
        {
          tone: "t5",
          points: "9.5,18.5 10.5,29.5 3.5,26",
        },
        {
          tone: "t4",
          points: "9.5,18.5 3.5,26 1.5,17",
        },
      ],
      "orecchio-destro": [
        {
          tone: "t5",
          points: "41,20.5 45.5,29.5 41.5,30 37.5,22",
        },
        {
          tone: "t4",
          points: "46.5,18.5 54.5,17 47,8.5",
        },
        {
          tone: "t5",
          points: "46.5,18.5 47,8.5 37,10.5",
        },
        {
          tone: "t4",
          points: "46.5,18.5 37,10.5 41,20.5",
        },
        {
          tone: "t5",
          points: "46.5,18.5 41,20.5 45.5,29.5",
        },
        {
          tone: "t4",
          points: "46.5,18.5 45.5,29.5 52.5,26",
        },
        {
          tone: "t3",
          points: "46.5,18.5 52.5,26 54.5,17",
        },
      ],
    },
    punta: {
      nome: "A punta",
      "orecchio-sinistro": [
        {
          tone: "t4",
          points: "15,20.5 10.5,29.5 14.5,30 18.5,22",
        },
        {
          tone: "t3",
          points: "9.5,16.5 4.5,20.5 6.5,2.5",
        },
        {
          tone: "t4",
          points: "9.5,16.5 6.5,2.5 17.5,11.5",
        },
        {
          tone: "t3",
          points: "9.5,16.5 17.5,11.5 15,20.5",
        },
        {
          tone: "t4",
          points: "9.5,16.5 15,20.5 10.5,29.5",
        },
        {
          tone: "t5",
          points: "9.5,16.5 10.5,29.5 5,27",
        },
        {
          tone: "t4",
          points: "9.5,16.5 5,27 4.5,20.5",
        },
      ],
      "orecchio-destro": [
        {
          tone: "t5",
          points: "41,20.5 45.5,29.5 41.5,30 37.5,22",
        },
        {
          tone: "t4",
          points: "46.5,16.5 51.5,20.5 49.5,2.5",
        },
        {
          tone: "t5",
          points: "46.5,16.5 49.5,2.5 38.5,11.5",
        },
        {
          tone: "t4",
          points: "46.5,16.5 38.5,11.5 41,20.5",
        },
        {
          tone: "t5",
          points: "46.5,16.5 41,20.5 45.5,29.5",
        },
        {
          tone: "t4",
          points: "46.5,16.5 45.5,29.5 51,27",
        },
        {
          tone: "t3",
          points: "46.5,16.5 51,27 51.5,20.5",
        },
      ],
    },
    piccole: {
      nome: "Piccole",
      "orecchio-sinistro": [
        {
          tone: "t4",
          points: "15,20.5 10.5,29.5 14.5,30 18.5,22",
        },
        {
          tone: "t3",
          points: "12,21.5 7.5,21 11.5,15.5",
        },
        {
          tone: "t4",
          points: "12,21.5 11.5,15.5 17.5,16",
        },
        {
          tone: "t3",
          points: "12,21.5 17.5,16 15,20.5",
        },
        {
          tone: "t4",
          points: "12,21.5 15,20.5 10.5,29.5",
        },
        {
          tone: "t5",
          points: "12,21.5 10.5,29.5 7.5,27",
        },
        {
          tone: "t4",
          points: "12,21.5 7.5,27 7.5,21",
        },
      ],
      "orecchio-destro": [
        {
          tone: "t5",
          points: "41,20.5 45.5,29.5 41.5,30 37.5,22",
        },
        {
          tone: "t4",
          points: "44,21.5 48.5,21 44.5,15.5",
        },
        {
          tone: "t5",
          points: "44,21.5 44.5,15.5 38.5,16",
        },
        {
          tone: "t4",
          points: "44,21.5 38.5,16 41,20.5",
        },
        {
          tone: "t5",
          points: "44,21.5 41,20.5 45.5,29.5",
        },
        {
          tone: "t4",
          points: "44,21.5 45.5,29.5 48.5,27",
        },
        {
          tone: "t3",
          points: "44,21.5 48.5,27 48.5,21",
        },
      ],
    },
    grandi: {
      nome: "Grandi",
      "orecchio-sinistro": [
        {
          tone: "t4",
          points: "15,20.5 10.5,29.5 14.5,30 18.5,22",
        },
        {
          tone: "t3",
          points: "8.5,16.5 1.5,14.5 8.5,4",
        },
        {
          tone: "t4",
          points: "8.5,16.5 8.5,4 21.5,7.5",
        },
        {
          tone: "t3",
          points: "8.5,16.5 21.5,7.5 15,20.5",
        },
        {
          tone: "t4",
          points: "8.5,16.5 15,20.5 10.5,29.5",
        },
        {
          tone: "t5",
          points: "8.5,16.5 10.5,29.5 2,27.5",
        },
        {
          tone: "t4",
          points: "8.5,16.5 2,27.5 1.5,14.5",
        },
      ],
      "orecchio-destro": [
        {
          tone: "t5",
          points: "41,20.5 45.5,29.5 41.5,30 37.5,22",
        },
        {
          tone: "t4",
          points: "47.5,16.5 54.5,14.5 47.5,4",
        },
        {
          tone: "t5",
          points: "47.5,16.5 47.5,4 34.5,7.5",
        },
        {
          tone: "t4",
          points: "47.5,16.5 34.5,7.5 41,20.5",
        },
        {
          tone: "t5",
          points: "47.5,16.5 41,20.5 45.5,29.5",
        },
        {
          tone: "t4",
          points: "47.5,16.5 45.5,29.5 54,27.5",
        },
        {
          tone: "t3",
          points: "47.5,16.5 54,27.5 54.5,14.5",
        },
      ],
    },
    basse: {
      nome: "Basse",
      "orecchio-sinistro": [
        {
          tone: "t4",
          points: "15,20.5 10.5,29.5 14.5,30 18.5,22",
        },
        {
          tone: "t3",
          points: "7.5,27.5 0.5,29.5 3.5,19",
        },
        {
          tone: "t4",
          points: "7.5,27.5 3.5,19 14.5,17",
        },
        {
          tone: "t3",
          points: "7.5,27.5 14.5,17 15,20.5",
        },
        {
          tone: "t4",
          points: "7.5,27.5 15,20.5 10.5,29.5",
        },
        {
          tone: "t5",
          points: "7.5,27.5 10.5,29.5 4,38",
        },
        {
          tone: "t4",
          points: "7.5,27.5 4,38 0.5,29.5",
        },
      ],
      "orecchio-destro": [
        {
          tone: "t5",
          points: "41,20.5 45.5,29.5 41.5,30 37.5,22",
        },
        {
          tone: "t4",
          points: "48.5,27.5 55.5,29.5 52.5,19",
        },
        {
          tone: "t5",
          points: "48.5,27.5 52.5,19 41.5,17",
        },
        {
          tone: "t4",
          points: "48.5,27.5 41.5,17 41,20.5",
        },
        {
          tone: "t5",
          points: "48.5,27.5 41,20.5 45.5,29.5",
        },
        {
          tone: "t4",
          points: "48.5,27.5 45.5,29.5 52,38",
        },
        {
          tone: "t3",
          points: "48.5,27.5 52,38 55.5,29.5",
        },
      ],
    },
  },
  noses: {
    classico: {
      nome: "Classico",
      naso: [
        {
          tone: "fondo",
          points: "28,25.5 33,31.5 32,40.5 24,40.5 23,31.5",
        },
      ],
    },
    rombo: {
      nome: "Rombo",
      naso: [
        {
          tone: "fondo",
          points: "28,24.5 33.5,33 28,41.5 22.5,33",
        },
      ],
    },
    largo: {
      nome: "Largo",
      naso: [
        {
          tone: "fondo",
          points: "28,27.5 34.5,32.5 33,39.5 23,39.5 21.5,32.5",
        },
      ],
    },
    lungo: {
      nome: "Lungo",
      naso: [
        {
          tone: "fondo",
          points: "28,23.5 31.5,29 31,42 25,42 24.5,29",
        },
      ],
    },
    triangolo: {
      nome: "Triangolo",
      naso: [
        {
          tone: "fondo",
          points: "22.5,28.5 33.5,28.5 28,41.5",
        },
      ],
    },
    esagono: {
      nome: "Esagono",
      naso: [
        {
          tone: "fondo",
          points: "25,26.5 31,26.5 34,33.5 31,40.5 25,40.5 22,33.5",
        },
      ],
    },
    scudo: {
      nome: "Scudo",
      naso: [
        {
          tone: "fondo",
          points: "23.5,27.5 32.5,27.5 32.5,36.5 28,41.5 23.5,36.5",
        },
      ],
    },
    piccolo: {
      nome: "Piccolo",
      naso: [
        {
          tone: "fondo",
          points: "28,28.5 31.5,32.5 30.8,38.5 25.2,38.5 24.5,32.5",
        },
      ],
    },
  },
} as const;

/** Replace whole parts while preserving the supplied draw order, head and eyes. */
export function koalaLogoParts(
  appearance: KoalaAppearance = { ears: "classiche", nose: "classico" },
): typeof KOALA_LOGO_PARTS {
  return KOALA_LOGO_PARTS.map((part) => {
    if (part.name === "orecchio-sinistro" || part.name === "orecchio-destro")
      return { ...part, polygons: forms.ears[appearance.ears][part.name] };
    if (part.name === "naso") return { ...part, polygons: forms.noses[appearance.nose].naso };
    return part;
  });
}
