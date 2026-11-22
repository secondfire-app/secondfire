import { readFileSync } from "node:fs";
import path from "node:path";
import { lingui } from "@lingui/vite-plugin";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Koala fork: the whole app of this checkout, served locally, over the data of a Koala that is
// already running (the test server). For looking at a change on real screens before it is
// installed, with no local database: the pages and the scripts are this checkout's, every
// request to the API goes to the other Koala with the session of a test person.
//
//   KOALA_REMOTE_ORIGIN       the other Koala, for example https://test.koalamanager.com
//   KOALA_REMOTE_COOKIE_FILE  a file with the session cookie of a TEST person (never the
//                             owner's); keep it out of the repository and delete it afterwards
//
// It only reads unless the person driving the browser writes: use test spaces only.
const origin = process.env.KOALA_REMOTE_ORIGIN;
const cookieFile = process.env.KOALA_REMOTE_COOKIE_FILE;
if (!origin || !cookieFile) {
  throw new Error("KOALA_REMOTE_ORIGIN and KOALA_REMOTE_COOKIE_FILE are required");
}
const cookie = readFileSync(cookieFile, "utf8").trim();
const remote = {
  target: origin,
  changeOrigin: true,
  secure: true,
  ws: true,
  // The other Koala sees its own site asking, with the test person's session.
  headers: { cookie, origin },
};

export default defineConfig({
  root: path.resolve(import.meta.dirname, ".."),
  define: { "import.meta.env.RAKAZO_BUILD": JSON.stringify("") },
  plugins: [
    react(),
    babel({ presets: [], plugins: ["@lingui/babel-plugin-lingui-macro"] }),
    lingui({ configPath: path.resolve(import.meta.dirname, "../../../lingui.config.ts") }),
    tailwindcss(),
  ],
  server: {
    host: "127.0.0.1",
    port: Number(process.env.WEB_PORT ?? 55986),
    strictPort: true,
    proxy: { "/rpc": remote, "/api": remote },
  },
});
