import type { APIRoute } from "astro";
import { markdownResponse } from "./agent-content";
import { BRAND_COLORS, BRAND_LOGOS } from "./brand";
import { SITE_URL } from "./site";

export const GET: APIRoute = ({ request }) =>
  markdownResponse(
    [
      "# Secondfire brand kit",
      "",
      ...BRAND_LOGOS.map(
        ({ name, file, format }) => `- [${name}](${new URL(file, SITE_URL)}) (${format})`,
      ),
      "",
      "## Colors",
      "",
      ...BRAND_COLORS.map(({ name, hex }) => `- ${name} ${hex}`),
      "",
    ].join("\n"),
    request.method,
  );
