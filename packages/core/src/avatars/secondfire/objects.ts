import type { Contour } from "./art.js";
import { face, flames } from "./art.js";

// Use filled contours throughout so SVG and the polygon-only home widget share one drawing.
function box(x: number, y: number, w: number, h: number, r: number): Contour {
  const a = x + w,
    b = y + h,
    k = r * 0.448;
  return [
    [x + r, y],
    [a - r, y],
    [a - k, y, a, y + k, a, y + r],
    [a, b - r],
    [a, b - k, a - k, b, a - r, b],
    [x + r, b],
    [x + k, b, x, b - k, x, b - r],
    [x, y + r],
    [x, y + k, x + k, y, x + r, y],
  ];
}
function dot(x: number, y: number, r: number) {
  return box(x - r, y - r, 2 * r, 2 * r, r);
}
const lines = [box(10.5, 22, 11, 2.2, 1.1), box(10.5, 25.8, 6, 2.2, 1.1)];

const jobs = [
  {
    id: "calendar",
    message: "Calendar",
    words:
      "agenda, agende, calendario, calendari, appuntamento, appuntamenti, calendar, calendars, appointment, appointments, schedule, schedules",
    art: face(
      [
        [3, 12],
        [3, 10],
        [3, 7, 5, 5, 8, 5],
        [8.6, 5],
        [8.6, 3.3],
        [8.6, 1, 12, 1, 12, 3.3],
        [12, 5],
        [20, 5],
        [20, 3.3],
        [20, 1, 23.4, 1, 23.4, 3.3],
        [23.4, 5],
        [24, 5],
        [27, 5, 29, 7, 29, 10],
        [29, 25],
        [29, 28, 27, 30, 24, 30],
        [8, 30],
        [5, 30, 3, 28, 3, 25],
      ],
      18.4,
      [],
      [
        [
          [3, 12],
          [3, 10],
          [3, 7, 5, 5, 8, 5],
          [8.6, 5],
          [8.6, 7],
          [8.6, 9.3, 12, 9.3, 12, 7],
          [12, 5],
          [20, 5],
          [20, 7],
          [20, 9.3, 23.4, 9.3, 23.4, 7],
          [23.4, 5],
          [24, 5],
          [27, 5, 29, 7, 29, 10],
          [29, 12],
        ],
        ...[10, 16, 22].map((x) => dot(x, 25.6, 1.4)),
      ],
    ),
  },
  {
    id: "calculator",
    message: "Calculator",
    words:
      "contabilità, contabile, contabili, commercialista, commercialisti, fattura, fatture, fatturazione, accounting, accountant, accountants, invoice, invoices, billing, bookkeeping",
    art: face(
      box(5, 1.5, 22, 29, 5),
      10,
      [],
      [19.6, 25.2].flatMap((y) => [10.4, 16, 21.6].map((x) => dot(x, y, 1.8))),
    ),
  },
  {
    id: "person",
    message: "Person",
    words: "cliente, clienti, crm, customer, customers, client, clients",
    art: face(dot(16, 12.6, 11.2), 13, [
      [
        [2.5, 30.5],
        [2.5, 16, 29.5, 16, 29.5, 30.5],
      ],
    ]),
  },
  {
    id: "alarm-clock",
    message: "Alarm clock",
    words:
      "scadenza, scadenze, promemoria, sveglia, sveglie, deadline, deadlines, reminder, reminders, alarm, alarms",
    art: face(
      dot(16, 17.6, 12.6),
      17,
      [
        dot(7, 7, 5.2),
        dot(25, 7, 5.2),
        [
          [5, 29],
          [9, 24],
          [12, 26],
          [7.5, 31],
          [6, 32, 4, 30.5, 5, 29],
        ],
        [
          [27, 29],
          [23, 24],
          [20, 26],
          [24.5, 31],
          [26, 32, 28, 30.5, 27, 29],
        ],
      ],
      [box(15, 6.4, 2, 4.4, 1), box(15, 24.4, 2, 4.4, 1)],
    ),
  },
  {
    id: "shield",
    message: "Shield",
    words:
      "contratto, contratti, legale, legali, avvocato, avvocati, contract, contracts, legal, lawyer, lawyers, attorney, attorneys",
    art: face(
      [
        [16, 1.4],
        [20, 4.2, 24, 5.4, 28, 5.6],
        [29, 5.6, 29.6, 6.3, 29.6, 7.3],
        [29.6, 15],
        [29.6, 22.8, 24.4, 28, 16, 30.8],
        [7.6, 28, 2.4, 22.8, 2.4, 15],
        [2.4, 7.3],
        [2.4, 6.3, 3, 5.6, 4, 5.6],
        [8, 5.4, 12, 4.2, 16, 1.4],
      ],
      13.4,
      [],
      [
        [
          [10.7, 23.2],
          [9.4, 22, 11.2, 20, 12.5, 21.2],
          [14.8, 23.4],
          [19.7, 18.7],
          [21, 17.5, 22.8, 19.4, 21.5, 20.6],
          [15.7, 26.2],
          [15.2, 26.7, 14.4, 26.7, 13.9, 26.2],
        ],
      ],
    ),
  },
  {
    id: "box",
    message: "Box",
    words:
      "archivio, archivi, documento, documenti, magazzino, magazzini, inventario, inventari, archive, archives, document, documents, warehouse, warehouses, inventory, inventories",
    art: face(
      box(3.4, 6, 25.2, 24.5, 4),
      18.6,
      [],
      [box(1.2, 3, 29.6, 8.8, 3.6), box(11.4, 24.4, 9.2, 2.8, 1.4)],
    ),
  },
  {
    id: "envelope",
    message: "Envelope",
    words: "posta, email, emails, mail, inbox, inboxes",
    art: face(
      box(1.5, 10.5, 29, 20, 4.5),
      17.6,
      [
        [
          [2, 14],
          [13.6, 3],
          [15, 1.7, 17, 1.7, 18.4, 3],
          [30, 14],
        ],
      ],
      [
        [
          [2.4, 27.7],
          [11, 22],
          [12, 21.3, 13.2, 23, 12, 23.8],
          [3.8, 29.4],
        ],
        [
          [29.6, 27.7],
          [21, 22],
          [20, 21.3, 18.8, 23, 20, 23.8],
          [28.2, 29.4],
        ],
      ],
    ),
  },
  {
    id: "shopping-bag",
    message: "Shopping bag",
    words:
      "acquisto, acquisti, ordine, ordini, purchasing, purchase, purchases, order, orders, shopping, procurement",
    art: face(
      [
        [7.6, 9.4],
        [24.4, 9.4],
        [26, 9.4, 27.2, 10.5, 27.4, 12.1],
        [28.9, 26.7],
        [29.1, 29, 27.6, 30.6, 25.3, 30.6],
        [6.7, 30.6],
        [4.4, 30.6, 2.9, 29, 3.1, 26.7],
        [4.6, 12.1],
        [4.8, 10.5, 6, 9.4, 7.6, 9.4],
      ],
      18,
      [
        [
          [9, 12],
          [9, 8],
          [9, -0.6, 23, -0.6, 23, 8],
          [23, 12],
          [20, 12],
          [20, 8],
          [20, 3.2, 12, 3.2, 12, 8],
          [12, 12],
        ],
      ],
      [
        [
          [11.4, 25],
          [10.4, 24, 11.8, 22.4, 13, 23.4],
          [15, 25, 17, 25, 19, 23.4],
          [20.2, 22.4, 21.6, 24, 20.6, 25],
          [18, 27.4, 14, 27.4, 11.4, 25],
        ],
      ],
    ),
  },
  {
    id: "price-tag",
    message: "Price tag",
    words:
      "preventivo, preventivi, vendita, vendite, quote, quotes, estimate, estimates, sale, sales",
    art: face(
      [
        [13.4, 2.2],
        [15, 0.9, 17, 0.9, 18.6, 2.2],
        [26.2, 8.8],
        [27.2, 9.6, 27.6, 10.6, 27.6, 11.8],
        [27.6, 26.6],
        [27.6, 29, 26, 30.6, 23.6, 30.6],
        [8.4, 30.6],
        [6, 30.6, 4.4, 29, 4.4, 26.6],
        [4.4, 11.8],
        [4.4, 10.6, 4.8, 9.6, 5.8, 8.8],
      ],
      16,
      [],
      [dot(16, 7.2, 2.1), ...lines],
    ),
  },
  {
    id: "id-badge",
    message: "ID badge",
    words:
      "personale, dipendente, dipendenti, hr, staff, employee, employees, risorsa umana, risorse umane, human resource, human resources",
    art: face(box(6, 6, 20, 25, 4.5), 16.4, [], [box(12, 1, 8, 9.5, 2.6), ...lines], 12.2, 19.8),
  },
  {
    id: "puzzle-piece",
    message: "Puzzle piece",
    words: "progetto, progetti, project, projects",
    art: face(
      [
        [3, 13],
        [3, 11.3, 4.3, 10, 6, 10],
        [11.5, 10],
        [7.8, -0.4, 23.2, -0.4, 19.5, 10],
        [25, 10],
        [26.7, 10, 28, 11.3, 28, 13],
        [28, 16.2],
        [18, 12.5, 18, 27.9, 28, 24.2],
        [28, 27.5],
        [28, 29.2, 26.7, 30.5, 25, 30.5],
        [6, 30.5],
        [4.3, 30.5, 3, 29.2, 3, 27.5],
      ],
      18.4,
      [],
      [box(7, 25.2, 10, 2.4, 1.2)],
      9.6,
      17.2,
    ),
  },
  {
    id: "headset",
    message: "Headset",
    words: "assistenza, supporto, support, helpdesk",
    art: face(
      dot(16, 17, 11.6),
      17,
      [],
      [
        [
          [2.7, 17],
          [2.7, -2.8, 29.3, -2.8, 29.3, 17],
          [26.3, 17],
          [26.3, 1.1, 5.7, 1.1, 5.7, 17],
        ],
        box(1, 14, 6.4, 10.4, 3.2),
        box(24.6, 14, 6.4, 10.4, 3.2),
        [
          [26.6, 23],
          [29, 23],
          [28, 28, 25, 30, 20, 30],
          [18.6, 30, 18.6, 28, 20, 28],
          [24, 28, 26, 26, 26.6, 23],
        ],
      ],
    ),
  },
];

export const objects = jobs.map(({ id, message, art }, i) => ({
  ...flames[i]!,
  ...art,
  shapeLabel: { id: `secondfire.object.${id}`, message },
}));

export function fold(text: string) {
  return text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase();
}

export const jobTerms = jobs.flatMap(({ words }, i) =>
  fold(words)
    .split(", ")
    .map((word) => [word, flames.length + i] as const),
);
const roles = new Map(jobTerms);

/** A first job may use a known trade, never the deterministic fallback drawing. */
export function suggestedTrade(name: string, description = "") {
  const shape = suggestedShape(name, description);
  return shape === undefined ? undefined : jobs[shape - flames.length]?.id;
}

export function suggestedShape(name: string, description: string) {
  for (const text of [name, description]) {
    const words = fold(text).split(/[^\p{L}]+/u);
    for (const [i, word] of words.entries()) {
      const next = words[i + 1];
      const shape = roles.get(word) ?? (next ? roles.get(`${word} ${next}`) : undefined);
      if (shape !== undefined) return shape;
    }
  }
}
