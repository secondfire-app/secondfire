import type { Plugin } from "vite";

export function koalaLingui(): Plugin {
  const catalogImport = /(?:\.po|\?lingui)$/;
  return {
    name: "koala-lingui",
    transform: {
      filter: { id: catalogImport },
      async handler(_source, id) {
        if (!catalogImport.test(id)) return;
        const { compileKoalaCatalog } = await import("@rakazo/i18n/koala-compile-catalog");
        const { source, warning } = await compileKoalaCatalog(id.replace(/\?.*$/, ""), {
          watchFile: (file) => this.addWatchFile(file),
        });
        if (warning) this.warn(warning);
        return { code: source, map: null, moduleType: "js" };
      },
    },
  };
}
