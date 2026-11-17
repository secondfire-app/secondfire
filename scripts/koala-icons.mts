// Koala fork: draws the product logo, the web icons and the app icons from the one koala
// drawing in packages/core/src/koala-forms.ts (specification: chapter 11 of koala-definitivo.txt).
// Repeatable; nothing is downloaded.
//   pnpm exec tsx scripts/koala-icons.mts          writes every file
//   pnpm exec tsx scripts/koala-icons.mts --check  fails if a committed file is not up to date
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import {
  KOALA_EYES,
  KOALA_LOGO_BACKGROUND,
  KOALA_VIEWBOX,
  koalaDrawing,
  koalaSvg,
} from "../packages/core/src/koala-forms.ts";

// sharp is a dependency of the adapters package, which rasterizes notification portraits.
const sharp = createRequire(new URL("../packages/adapters/package.json", import.meta.url))(
  "sharp",
) as typeof import("sharp");
const root = fileURLToPath(new URL("..", import.meta.url));
const check = process.argv.includes("--check");
const stale: string[] = [];

/** The logo: round ears, classic nose, light fur, «bianco e nero». */
const LOGO = { ears: "classiche", nose: "classico", fur: "chiaro" } as const;
const LOGO_COLOR = "#FFFFFF";
/** The koala fills 86% of its tile; a maskable icon keeps it inside the central 70%. */
const MASKABLE = 0.7 / (56 / 65.333);
/** Android crops an adaptive icon to its central two thirds. */
const ADAPTIVE = 0.56 / (56 / 65.333);

const logo = (size: number, options: Parameters<typeof koalaSvg>[0] = {}) =>
  koalaSvg({ appearance: LOGO, color: LOGO_COLOR, size, ...options });
/** What is inside a drawing's <svg>, to place it in a larger picture. */
const inside = (svg: string) => svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
const placed = (svg: string, x: number, y: number, side: number) =>
  svg.replace(
    /^<svg xmlns="[^"]*" width="\d+" height="\d+"/,
    `<svg x="${x}" y="${y}" width="${side}" height="${side}"`,
  );
const canvas = (side: number, content: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}" viewBox="0 0 ${side} ${side}">${content}</svg>`;

/** One flat color with real holes for the nose and the eyes: Android's themed and status icons. */
function silhouette(size: number, scale: number): string {
  const drawing = koalaDrawing(LOGO, LOGO_COLOR, size);
  const half = KOALA_EYES.side / 2;
  const holes = `<path d="${drawing.nose.path}" fill="#000"/>${KOALA_EYES.centers
    .map(
      ([cx, cy]) =>
        `<rect x="${cx - half}" y="${cy - half}" width="${KOALA_EYES.side}" height="${KOALA_EYES.side}" rx="${KOALA_EYES.radius}" fill="#000"/>`,
    )
    .join("")}`;
  const fur = [...drawing.leftEar, ...drawing.rightEar, ...drawing.head]
    .map(
      (facet) =>
        `<polygon points="${facet.points}" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="0.3" stroke-linejoin="round"/>`,
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${KOALA_VIEWBOX}"><defs><mask id="fori" maskUnits="userSpaceOnUse" x="-5" y="-5" width="66" height="66"><rect x="-5" y="-5" width="66" height="66" fill="#fff"/>${holes}</mask></defs><g transform="translate(28 28) scale(${scale}) translate(-28 -28)" mask="url(#fori)">${fur}</g></svg>`;
}

async function emit(path: string, content: string | Buffer) {
  const file = `${root}${path}`;
  const bytes = typeof content === "string" ? Buffer.from(content) : content;
  if (check) {
    const current = await readFile(file).catch(() => null);
    if (!current?.equals(bytes)) stale.push(path);
    return;
  }
  await writeFile(file, bytes);
}
const png = (svg: string, flatten = false) => {
  const image = sharp(Buffer.from(svg));
  return (flatten ? image.flatten({ background: KOALA_LOGO_BACKGROUND }) : image)
    .png({ compressionLevel: 9 })
    .toBuffer();
};

/** A .ico that holds PNG images, as browsers and Windows read it. */
function ico(images: { side: number; data: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ side, data }, index) => {
    const entry = 6 + 16 * index;
    header.writeUInt8(side % 256, entry);
    header.writeUInt8(side % 256, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(data.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map((image) => image.data)]);
}

// 1. The logo and the sign on its own.
await emit("assets-koala/logo/segno/koala-logo.svg", `${logo(256)}\n`);
for (const [theme, tile] of [
  ["chiaro", true],
  ["scuro", false],
] as const) {
  await emit(`assets-koala/logo/segno/koala-segno-su-${theme}.svg`, `${logo(256, { tile })}\n`);
  for (const side of [16, 32, 64, 256])
    await emit(
      `assets-koala/logo/segno/koala-segno-su-${theme}-${side}.png`,
      await png(logo(side, { tile })),
    );
}

// 2. The wordmark: the letters stay as the designer drew them, the sign is the new koala.
for (const theme of ["chiaro", "scuro"] as const) {
  const path = `assets-koala/logo/scritta/koala-manager-scritta-su-${theme}.svg`;
  const current = await readFile(`${root}${path}`, "utf8");
  const letters = current.slice(current.lastIndexOf('<g fill="'), current.lastIndexOf("</svg>"));
  // On a light page the koala keeps its tile; on a dark page it stands alone, a little larger.
  const sign =
    theme === "chiaro"
      ? placed(logo(40), 0, 0, 40)
      : `<g transform="translate(1.4 1) scale(0.68)">${inside(logo(40, { tile: false }))}</g>`;
  const wordmark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 226 40" width="452" height="80">${sign}${letters}</svg>\n`;
  await emit(path, wordmark);
  await emit(`apps/web/public/koala-manager-scritta-su-${theme}.svg`, wordmark);
}

// 3. The web app.
await emit("apps/web/public/favicon.svg", `${logo(64)}\n`);
const small = { 16: await png(logo(16)), 32: await png(logo(32)) };
await emit("apps/web/public/favicon-16x16.png", small[16]);
await emit("apps/web/public/favicon-32x32.png", small[32]);
await emit(
  "apps/web/public/favicon.ico",
  ico([
    { side: 16, data: small[16] },
    { side: 32, data: small[32] },
  ]),
);
await emit("apps/web/public/favicon.png", await png(logo(128)));
await emit("apps/web/public/apple-touch-icon.png", await png(logo(180, { fill: true }), true));
for (const side of [192, 512]) {
  await emit(`apps/web/public/icon-${side}.png`, await png(logo(side)));
  await emit(
    `apps/web/public/icon-${side}-maskable.png`,
    await png(logo(side, { fill: true, scale: MASKABLE }), true),
  );
}

// 4. The Mac app: Apple's grid, an 824 tile with 185 corners on a transparent 1024 canvas.
await emit(
  "apps/desktop/assets/koala-icon-macos.png",
  await png(
    canvas(
      1024,
      `<rect x="100" y="100" width="824" height="824" rx="185" fill="${KOALA_LOGO_BACKGROUND}"/>${placed(logo(824, { tile: false }), 100, 100, 824)}`,
    ),
  ),
);

// 4b. Windows and Linux: the rounded tile on a transparent square, and the development window.
await emit(
  "apps/desktop/assets/koala-icon.ico",
  ico(
    await Promise.all(
      [16, 24, 32, 48, 64, 128, 256].map(async (side) => ({ side, data: await png(logo(side)) })),
    ),
  ),
);
await emit("apps/desktop/assets/koala-icon.png", await png(logo(512)));

// 5. The phone app. iPhone and iPad crop a full square themselves (app.json: ios.icon).
await emit("apps/mobile/assets/icon.png", await png(logo(1024, { fill: true }), true));
await emit(
  "apps/mobile/assets/icon-background.png",
  await png(
    canvas(1024, `<rect width="1024" height="1024" fill="${KOALA_LOGO_BACKGROUND}"/>`),
    true,
  ),
);
await emit(
  "apps/mobile/assets/adaptive-icon.png",
  await png(logo(1024, { tile: false, scale: ADAPTIVE })),
);
await emit("apps/mobile/assets/monochrome-icon.png", await png(silhouette(1024, ADAPTIVE)));
await emit("apps/mobile/assets/notification-icon.png", await png(silhouette(72, 1)));
await emit(
  "apps/mobile/assets/splash-icon.png",
  await png(canvas(1024, placed(logo(512), 256, 256, 512))),
);
await emit("apps/mobile/assets/favicon.png", await png(logo(128)));

if (check && stale.length) {
  console.error(`Not up to date, run scripts/koala-icons.mts:\n${stale.join("\n")}`);
  process.exit(1);
}
