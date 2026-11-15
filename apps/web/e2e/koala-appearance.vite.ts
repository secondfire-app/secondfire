import path from "node:path";
import { lingui } from "@lingui/vite-plugin";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Standalone fixture server: no API proxy or desktop-stack probe.
export default defineConfig({
  root: path.resolve(import.meta.dirname, ".."),
  plugins: [
    react(),
    babel({ presets: [], plugins: ["@lingui/babel-plugin-lingui-macro"] }),
    lingui({ configPath: path.resolve(import.meta.dirname, "../../../lingui.config.ts") }),
    tailwindcss(),
  ],
  server: { host: "127.0.0.1", port: 55832, strictPort: true },
});
