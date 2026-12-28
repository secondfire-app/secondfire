import type { Plugin } from "vite";

export function secondfireLingui(): Plugin {
  const catalogImport = /(?:\.po|\?lingui)$/;
  return {
    name: "koala-lingui",
    transform: {
      filter: { id: catalogImport },
      async handler(_source, id) {
        if (!catalogImport.test(id)) return;
        const { compileSecondfireCatalog } = await import(
          "@secondfire/i18n/secondfire-compile-catalog"
        );
        const { source, warning } = await compileSecondfireCatalog(id.replace(/\?.*$/, ""), {
          watchFile: (file) => this.addWatchFile(file),
        });
        if (warning) this.warn(warning);
        return { code: source, map: null, moduleType: "js" };
      },
    },
  };
}
