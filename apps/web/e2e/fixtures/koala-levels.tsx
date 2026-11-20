import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { KoalaDataLevel, KoalaDocumentLevelDto } from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ArrowUp, Download, FileText, Paperclip } from "lucide-react";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { activateUiLocale } from "../../src/lib/locale/i18n";
import type { PendingAttachment } from "../../src/pages/shell/chat/chat-shared";
import { PendingAttachmentChips } from "../../src/pages/shell/composer/composer-parts";
import { KoalaDocumentLevelView } from "../../src/pages/space/koala-document-level";
import "../../src/styles.css";

// Koala fork, livelli di riservatezza: the upload (each file's level menu, from Privato) and a
// document with its level, for the captures at 393 and 1280 pixels, light and dark. Drawn by the
// product's own components with invented files and people.
const params = new URLSearchParams(location.search);
const theme = params.get("theme") === "dark" ? "dark" : "light";
const screen = params.get("screen") === "document" ? "document" : "upload";
document.documentElement.dataset.theme = theme;
document.documentElement.classList.toggle("dark", theme === "dark");
document.body.style.background = "var(--background)";
document.body.style.color = "var(--foreground)";
await activateUiLocale("it");

const file = (name: string, type: string) => new File(["contenuto inventato"], name, { type });
const initial: PendingAttachment[] = [
  {
    id: "a1",
    threadKey: "chat-1",
    file: file("bilancio-2026-cliente-rossi.pdf", "application/pdf"),
    level: "riservato",
  },
  { id: "a2", threadKey: "chat-1", file: file("listino-pubblico.pdf", "application/pdf") },
];

function Upload() {
  const [attachments, setAttachments] = useState(initial);
  const setLevel = (attachment: PendingAttachment, level: KoalaDataLevel) =>
    setAttachments((current) =>
      current.map((item) => (item.id === attachment.id ? { ...item, level } : item)),
    );
  return (
    <div className="flex min-h-dvh flex-col justify-end px-4 pb-6">
      <div className="mx-auto w-full max-w-3xl rounded-3xl border border-border bg-card p-3 shadow-sm">
        <PendingAttachmentChips
          attachments={attachments}
          onRemove={(attachment) =>
            setAttachments((current) => current.filter((item) => item.id !== attachment.id))
          }
          onLevelChange={setLevel}
        />
        <div className="min-h-12 px-1 text-body text-muted-foreground">
          Controlla il bilancio e prepara due righe per il cliente.
        </div>
        <div className="flex items-center justify-between">
          <Button variant="ghost" size="icon" aria-label="Allega">
            <Paperclip size={16} />
          </Button>
          <Button size="icon" aria-label="Invia">
            <ArrowUp size={16} />
          </Button>
        </div>
      </div>
    </div>
  );
}

const level: KoalaDocumentLevelDto = {
  artifactId: "file-1",
  level: "riservato",
  chosen: true,
  canChange: params.get("canChange") !== "false",
  events: [
    {
      fromLevel: "privato",
      toLevel: "riservato",
      actorName: "Marta Bianchi",
      createdAt: new Date(Date.UTC(2026, 10, 20, 9, 32)).toISOString(),
    },
    {
      fromLevel: null,
      toLevel: "privato",
      actorName: "Paolo Verdi",
      createdAt: new Date(Date.UTC(2026, 10, 20, 8, 5)).toISOString(),
    },
  ],
};

function Document() {
  return (
    <section
      className="flex min-h-dvh min-w-0 flex-col"
      aria-label="bilancio-2026-cliente-rossi.pdf"
    >
      <header className="flex items-center gap-3 border-b border-border px-6 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-body-lg font-semibold">bilancio-2026-cliente-rossi.pdf</h2>
        </div>
        <Button variant="outline" size="sm">
          <Download className="me-1.5" size={15} strokeWidth={1.9} />
          Scarica
        </Button>
      </header>
      <KoalaDocumentLevelView level={level} />
      <div className="min-h-0 flex-1 p-5">
        <div className="grid h-64 place-items-center rounded-2xl border border-border text-muted-foreground">
          <FileText size={28} strokeWidth={1.5} />
        </div>
      </div>
    </section>
  );
}

createRoot(document.getElementById("root")!).render(
  <I18nProvider i18n={i18n}>
    <QueryClientProvider client={new QueryClient()}>
      <main data-testid="koala-levels">{screen === "upload" ? <Upload /> : <Document />}</main>
    </QueryClientProvider>
  </I18nProvider>,
);
