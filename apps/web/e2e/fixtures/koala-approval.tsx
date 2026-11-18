import { I18nProvider } from "@lingui/react";
import { createRoot } from "react-dom/client";
import { buildApprovalAskBlock } from "../../../../packages/adapters/src/approvals/approval-ask";
import { AskCard } from "../../src/components/messages/AskCard";
import { bootstrapI18n, i18n } from "../../src/lib/locale/i18n";
import "../../src/styles.css";

const params = new URLSearchParams(location.search);
document.documentElement.dataset.theme = params.get("theme") === "dark" ? "dark" : "light";
const block =
  params.get("action") === "delete"
    ? buildApprovalAskBlock(
        "fixture-delete",
        "delete_email",
        { ids: ["email-riunione-1", "email-riunione-2"] },
        [],
      )
    : buildApprovalAskBlock(
        "fixture-email",
        "send_email",
        {
          to: ["anna@example.test", "luca@example.test"],
          cc: ["sara@example.test"],
          subject: "Riunione di domani",
          text: "Ciao Anna e Luca, confermo la riunione di domani alle 10. Parleremo del progetto e dei prossimi passi. A domani!",
        },
        [],
      );
if (block.kind !== "ask") throw new Error("Expected approval card");
void bootstrapI18n("it").then(() => {
  createRoot(document.getElementById("root")!).render(
    <I18nProvider i18n={i18n}>
      <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-8">
        <div className="mx-auto max-w-xl">
          <AskCard
            block={block}
            canAnswer
            canDismiss={false}
            onDismiss={async () => undefined}
            onAnswer={async () => undefined}
          />
        </div>
      </main>
    </I18nProvider>,
  );
});
