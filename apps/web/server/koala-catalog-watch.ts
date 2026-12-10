import type { Plugin } from "vite";

export function watchKoalaCatalog(catalogPath: string): Plugin {
  return {
    name: "koala-catalog-watch",
    transform: {
      filter: { id: /\.po$/ },
      handler() {
        this.addWatchFile(catalogPath);
      },
    },
  };
}
