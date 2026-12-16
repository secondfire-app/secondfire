export const WORDMARK_SVG_PATH = "/secondfire/wordmark.svg";

function artwork(name: string, file: string, format = "SVG") {
  return { name, file, preview: file, format };
}

export const BRAND_LOGOS = [
  artwork("Logo", WORDMARK_SVG_PATH),
  artwork("Logo on graphite", "/secondfire/wordmark-dark.svg"),
  artwork("App icon", "/secondfire/app-1024.png", "PNG · 1024 × 1024"),
  artwork("Symbol", "/secondfire/symbol.svg"),
] as const;

export const BRAND_COLORS = [
  { name: "Blue", hex: "#4F5BD5" },
  { name: "Light blue", hex: "#6571E1" },
  { name: "Graphite", hex: "#18191C" },
  { name: "White", hex: "#FFFFFF" },
] as const;
