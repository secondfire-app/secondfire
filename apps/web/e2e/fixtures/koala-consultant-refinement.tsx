import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { activateUiLocale } from "../../src/lib/locale/i18n";
import { QueryUserProvider } from "../../src/lib/query/query";
import { SpaceRpcProvider } from "../../src/lib/query/space-rpc";
import { useConsultantPage } from "../../src/pages/consultant/ConsultantCompany";
import "../../src/styles.css";
import "../../src/pages/consultant/consultant.css";

await activateUiLocale("it");
function Fixture() {
  const { share } = useConsultantPage("invented-page", true);
  return (
    <main className="p-3">
      <h1 className="mb-4 text-lg font-semibold">Documento di prova</h1>
      {share}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <I18nProvider i18n={i18n}>
    <QueryClientProvider client={new QueryClient()}>
      <QueryUserProvider value="invented-owner">
        <SpaceRpcProvider spaceId="invented-space">
          <Fixture />
        </SpaceRpcProvider>
      </QueryUserProvider>
    </QueryClientProvider>
  </I18nProvider>,
);
