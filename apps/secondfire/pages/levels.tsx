import { Button, FieldLabel, Input, Switch } from "@secondfire/ui-web";
import { useId, useState } from "react";
import { ActionForm, optionsOf, Picker, Result } from "../page-controls.js";
import type { Level, Named, PilotPage } from "../page-data.js";
import { usePilotRead } from "../page-data.js";

const levels: { value: Level; label: string }[] = [
  { value: "pubblico", label: "Pubblico" },
  { value: "privato", label: "Privato" },
  { value: "riservato", label: "Riservato" },
];
const statuses = {
  pending: "Da approvare",
  sending: "In invio",
  sent: "Inviato",
  uncertain: "Esito incerto",
};
type Data = {
  documents: (Named & { level: Level; canChangeLevel: boolean; canRequestDelivery: boolean })[];
  deliveries: (Named & {
    destination: string;
    level: Level;
    status: keyof typeof statuses;
    canApprove: boolean;
  })[];
  blocked: { level: Level }[];
  erasureReceipts?: {
    id: string;
    deletedPersonal: number;
    anonymizedShared: number;
    createdAt: string;
    spaceName?: string;
  }[];
};
export function Levels({ page, manage }: { page: PilotPage; manage: boolean }) {
  const read = usePilotRead<Data>(page, "levels-and-approvals");
  const [documentId, setDocument] = useState<string | null>(null);
  const [destination, setDestination] = useState("");
  const [attempt, setAttempt] = useState<{
    artifactId: string;
    destination: string;
    requestId: string;
  }>();
  const labelId = useId();
  if (!read.data) return <Result pending={read.isPending} error={read.error} />;
  const { documents, deliveries, blocked, erasureReceipts = [] } = read.data;
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="font-semibold">Approvazioni di invio</h2>
        {deliveries.length === 0 && (
          <p className="text-sm text-muted-foreground">Nessun invio richiesto.</p>
        )}
        <ul className="space-y-3">
          {deliveries.map((delivery) => (
            <li key={delivery.id} className="space-y-2 border-b pb-3">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="font-medium">{delivery.name}</span>
                <span className="text-sm text-muted-foreground">{statuses[delivery.status]}</span>
              </div>
              <p className="break-all text-sm">{delivery.destination}</p>
              {delivery.canApprove && (
                <Button
                  variant="secondary"
                  disabled={page.write.isPending}
                  onClick={() =>
                    page.write.mutate({
                      path: `deliveries/${delivery.id}/approve`,
                      method: "POST",
                      data: { choice: "once" },
                    })
                  }
                >
                  Approva questo invio
                </Button>
              )}
            </li>
          ))}
        </ul>
        {documents.some(({ canRequestDelivery }) => canRequestDelivery) && (
          <details>
            <summary className="cursor-pointer font-medium">Richiedi invio</summary>
            <div className="mt-3">
              <ActionForm
                page={page}
                label="Richiedi invio"
                disabled={!documentId || !destination.trim()}
                submit={async (_, save) => {
                  if (!documentId) return;
                  const target = destination.trim();
                  const data =
                    attempt?.artifactId === documentId && attempt.destination === target
                      ? attempt
                      : {
                          requestId: crypto.randomUUID(),
                          artifactId: documentId,
                          destination: target,
                        };
                  setAttempt(data);
                  await save({ path: "deliveries", method: "POST", data });
                  setDestination("");
                }}
              >
                <Picker
                  label="Documento"
                  value={documentId}
                  options={optionsOf(
                    documents.filter(({ canRequestDelivery }) => canRequestDelivery),
                  )}
                  onChange={setDocument}
                />
                <FieldLabel className="grid gap-1 text-sm font-medium">
                  Indirizzo di destinazione
                  <Input
                    type="url"
                    required
                    maxLength={512}
                    value={destination}
                    onChange={(event) => setDestination(event.target.value)}
                  />
                </FieldLabel>
              </ActionForm>
            </div>
          </details>
        )}
      </section>
      <section className="space-y-3">
        <h2 className="font-semibold">Livelli dei documenti</h2>
        {documents.length === 0 && (
          <p className="text-sm text-muted-foreground">Nessun documento nello spazio.</p>
        )}
        <ul className="space-y-3">
          {documents.map((doc) => (
            <li key={doc.id} className="border-b pb-3">
              {doc.canChangeLevel ? (
                <Picker
                  label={doc.name}
                  value={doc.level}
                  options={levels}
                  onChange={(level) =>
                    page.write.mutate({
                      path: `documents/${encodeURIComponent(doc.id)}`,
                      method: "PUT",
                      data: { level },
                    })
                  }
                />
              ) : (
                <div className="flex flex-wrap justify-between gap-2 text-sm">
                  <span className="font-medium">{doc.name}</span>
                  <span className="text-muted-foreground">
                    {levels.find(({ value }) => value === doc.level)?.label}
                  </span>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
      {manage && (
        <section className="space-y-3">
          <h2 className="font-semibold">Blocca l’uso nei modelli</h2>
          {levels
            .filter(({ value }) => value !== "pubblico")
            .map(({ value, label }) => (
              <FieldLabel
                key={value}
                htmlFor={`${labelId}-${value}`}
                className="flex items-center justify-between border-b pb-2"
              >
                {label}
                <Switch
                  id={`${labelId}-${value}`}
                  checked={value === "riservato" || blocked.some(({ level }) => level === value)}
                  disabled={page.write.isPending || value === "riservato"}
                  onCheckedChange={(checked) =>
                    page.write.mutate({
                      path: `model-levels/${value}`,
                      method: "PUT",
                      data: { blocked: checked },
                    })
                  }
                />
              </FieldLabel>
            ))}
        </section>
      )}
      {manage && erasureReceipts.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium">
            Ricevute di cancellazione ({erasureReceipts.length})
          </summary>
          <ul className="mt-3 space-y-2 text-sm">
            {erasureReceipts.map((receipt) => (
              <li key={receipt.id} className="flex flex-wrap justify-between gap-2 border-b pb-2">
                <span>
                  {receipt.spaceName ? `${receipt.spaceName} · ` : ""}
                  {receipt.deletedPersonal} dati personali rimossi · {receipt.anonymizedShared}{" "}
                  contenuti condivisi anonimizzati
                </span>
                <span className="text-muted-foreground">
                  {new Date(receipt.createdAt).toLocaleString("it-IT", {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
