import { I18nProvider } from "@lingui/react";
import type { MessageBlock, ThreadMessage } from "@rakazo/contracts";
import { QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { bootstrapI18n, i18n } from "../../src/lib/locale/i18n";
import { queryClient } from "../../src/lib/query/query";
import "../../src/styles.css";
import { BOT, FixtureTranscript } from "./thread-fixture";

// Files attached to chat messages, with invented names, over the real transcript. The spec
// serves the bytes by intercepting `artifacts/get`.

let seq = 0;
function message(role: ThreadMessage["role"], blocks: MessageBlock[]): ThreadMessage {
  seq += 1;
  return {
    id: `message-${seq}`,
    threadId: "thread-1",
    seq,
    role,
    blocks,
    ...(role === "bot" ? { botId: BOT.botId } : {}),
    createdAt: new Date(Date.UTC(2026, 10, 20, 9, seq)).toISOString(),
  };
}

const messages: ThreadMessage[] = [
  message("user", [
    { kind: "text", text: "Ecco la relazione del trimestre, la puoi leggere?" },
    {
      kind: "file",
      artifactId: "pdf-1",
      mimeType: "application/pdf",
      name: "relazione-trimestrale-ferramenta-lucciola-terzo-trimestre-2026.pdf",
      size: 48_213,
    },
  ]),
  message("bot", [{ kind: "text", text: "Certo. Ti mando anche la foto e l'archivio." }]),
  message("bot", [
    { kind: "file", artifactId: "png-1", mimeType: "image/png", name: "ricevuta.png", size: 912 },
  ]),
  message("bot", [
    {
      kind: "file",
      artifactId: "zip-1",
      mimeType: "application/zip",
      name: "fatture-terzo-trimestre.zip",
      size: 20_480,
    },
  ]),
];

void bootstrapI18n("it").then(() => {
  createRoot(document.getElementById("root")!).render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider i18n={i18n}>
        <FixtureTranscript messages={messages} running={false} showToolActivity={false} />
      </I18nProvider>
    </QueryClientProvider>,
  );
});
