import { botAvatarPhoto, parseBotAvatarValue } from "@secondfire/contracts";
import type { ExistingBotLook, NewBotLook } from "../../bots/bot-look.js";
import type { LogoAvatarActivity } from "../logo-avatar-activity.js";
import { flames } from "./art.js";
import { flameLook, flameShapes, flameValue, newFlameInput } from "./index.js";
import { fold, jobTerms } from "./objects.js";

/** Additional job names, drawing and optional swatch in the shared catalog. */
const profiles: readonly [terms: string, drawing: number, swatch?: number][] = [
  ["magazzino, magazzini, scorte, warehouse, warehouses, stockroom", 3],
  ["bandi, gare, tender, tenders, bids", 4],
  ["rilievi, misure, measurements, surveyor", 2],
  ["listino, listini, prezzi, pricing, price list", 6],
  ["garanzie, garanzia, warranties, warranty", 1],
  ["trasporti, corrieri, consegne, shipping, logistics, deliveries", 11],
  ["sicurezza, safety, security", 9],
  ["recensioni, reviews, customer reviews, feedback", 10],
  ["traduzioni, traduttore, traduce, translation, translations, translator", 8],
  ["sito, fotografie, website, photos, photography", 0],
  ["detrazioni, deductions", 7],
  ["novità, notizie, news", 5],
  ["formazione, corsi, training", 2, 1],
  ["turni, shifts", 1, 3],
  ["qualità, quality", 4, 2],
  ["fiere, eventi, exhibitions, events", 3, 10],
  ["spese, expenses", 0, 6],
  ["customer service, customer support, client support", 23],
  ["clienti esteri, estero, international clients, foreign customers", 9, 11],
];

const roles = new Map(
  jobTerms.map(([term, shape]) => [term, flameValue(shape, flameShapes[shape]!.hex)]),
);
for (const [terms, shape, swatch = shape] of profiles) {
  const value = flameValue(shape, flameShapes[swatch]!.hex);
  for (const word of fold(terms).split(", ")) roles.set(word, value);
}

function roleIn(text: string) {
  const words = fold(text).split(/[^\p{L}]+/u);
  for (const [i, word] of words.entries()) {
    const next = words[i + 1];
    const value = (next && roles.get(`${word} ${next}`)) || roles.get(word);
    if (value) return value;
  }
}

export type PortraitBot = {
  id: string;
  color: string;
  name?: string;
  title?: string;
  description?: string;
};

/** A display choice only. A picture or an explicit Secondfire drawing belongs to the person. */
export function portraitValue({ id, name, title, description, color }: PortraitBot): string {
  if (botAvatarPhoto(color)) return color;
  if (parseBotAvatarValue(color).kind === "shape") {
    const saved = flameLook(color, id);
    if (color === flameValue(saved.shape, saved.color)) return color;
  }
  for (const field of [title, name, description]) {
    const match = field && roleIn(field);
    if (match) return match;
  }
  const { shape } = flameLook("", id);
  return flameValue(shape, flames[shape]!.hex);
}

/** Keep the manual picker and the existing least-used choice for unrelated jobs. */
export function newPortraitInput(
  look: NewBotLook,
  existing: readonly ExistingBotLook[],
  name: string,
) {
  const match = roleIn(name);
  if (!match || parseBotAvatarValue(look.color).kind === "shape")
    return newFlameInput(look, existing, name);
  return { id: look.id, color: match };
}

export type Gaze = "watching" | "working" | "finished" | "paused";

export function portraitGaze(activity: LogoAvatarActivity, status?: string, paused = false): Gaze {
  if (paused || status === "paused" || activity === "error") return "paused";
  if (status === "completed") return "finished";
  if (activity === "waiting" || activity === "idle") return "watching";
  return "working";
}

/** The badge and the puzzle have their own eye positions. */
export function eyeArcs(shape: number, gaze: "finished" | "paused") {
  const rise = gaze === "finished" ? 1 : -0.6;
  return flameShapes[shape]!.eyeCenters.map(([x, y]) => {
    const end = (y + rise).toFixed(2);
    return `M${(x - 2).toFixed(2)} ${end}Q${x.toFixed(2)} ${(y - rise * 2.4).toFixed(2)} ${(x + 2).toFixed(2)} ${end}`;
  });
}
