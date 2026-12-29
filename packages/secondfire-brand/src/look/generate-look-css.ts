import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderLookCss } from "./look-css.js";

writeFileSync(fileURLToPath(new URL("./look.css", import.meta.url)), renderLookCss());
