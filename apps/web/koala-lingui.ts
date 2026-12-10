import { createCompilationErrorMessage } from "@lingui/cli/api";
import { compileKoalaCatalog } from "@rakazo/i18n/koala-compile-catalog";
import type { Plugin } from "vite";

export function koalaLingui(): Plugin {
  const catalogImport = /(?:\.po|\?lingui)$/;
  return {
    name: "koala-lingui",
    transform: {
      filter: { id: catalogImport },
      async handler(_source, id) {
        if (!catalogImport.test(id)) return;
        const { source, errors, locale } = await compileKoalaCatalog(id.replace(/\?.*$/, ""), {
          watchFile: (file) => this.addWatchFile(file),
        });
        if (errors.length) this.warn(createCompilationErrorMessage(locale, errors));
        return { code: source, map: null, moduleType: "js" };
      },
    },
  };
}
