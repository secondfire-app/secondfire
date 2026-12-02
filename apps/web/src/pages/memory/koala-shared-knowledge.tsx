import { Button } from "@rakazo/ui-web";
import { useEffect, useState } from "react";
import { useKoalaAccessMutation } from "../../components/koala-access-ui";
import type { RpcClient } from "../../lib/query/rpc";

export function KoalaSharedKnowledgeView({ rpc }: { rpc: RpcClient }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Awaited<ReturnType<RpcClient["koalaAccess"]["knowledge"]>>>([]);
  const [revision, setRevision] = useState(0);
  const [failed, setFailed] = useState(false);
  const [edit, setEdit] = useState<{ id: string; text: string } | null>(null);
  const mutation = useKoalaAccessMutation();
  useEffect(() => {
    let active = true;
    setRows([]);
    setFailed(false);
    if (open)
      void rpc.koalaAccess.knowledge().then(
        (data) => {
          if (active) setRows(data);
        },
        () => {
          if (active) setFailed(true);
        },
      );
    return () => {
      active = false;
    };
  }, [rpc, revision, open]);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Conoscenza condivisa</summary>
      {failed && (
        <p role="alert">Impossibile leggere la conoscenza. Riapri la sezione per riprovare.</p>
      )}
      {mutation.error && <p role="alert">{mutation.error}</p>}
      {open &&
        rows.map((entry) => (
          <article key={entry.id} className="space-y-2 border-b py-3">
            <h3>{entry.topic}</h3>
            {entry.conflict && (
              <p role="status">
                {entry.current
                  ? "Esiste un insegnamento precedente sullo stesso tema. Vale questa conferma."
                  : "Un insegnamento più recente ha sostituito questa conferma."}
              </p>
            )}
            {entry.withdrawn ? (
              <p>Estratto ritirato.</p>
            ) : (
              <p className="whitespace-pre-wrap">{entry.body}</p>
            )}
            {entry.files.map((file) => (
              <Button
                variant="outline"
                key={file.id}
                disabled={mutation.busy}
                onClick={() =>
                  void mutation.run(async () => {
                    const result = await rpc.koalaAccess.knowledgeAttachment({
                      entryId: entry.id,
                      id: file.id,
                    });
                    const data = Uint8Array.from(atob(result.base64), (c) => c.charCodeAt(0));
                    const url = URL.createObjectURL(
                      new Blob([data], { type: "application/octet-stream" }),
                    );
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = result.name;
                    link.click();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                  })
                }
              >
                {file.name}
              </Button>
            ))}
            <details>
              <summary>Cronologia</summary>
              {entry.history.map((v) => (
                <p key={v.revision}>
                  Versione {v.revision} · {new Date(v.createdAt).toLocaleString("it-IT")}
                  <br />
                  {v.body}
                </p>
              ))}
            </details>
            {entry.canEdit &&
              (edit?.id === entry.id ? (
                <label>
                  Testo corretto
                  <textarea
                    value={edit.text}
                    onChange={(event) => setEdit({ id: entry.id, text: event.target.value })}
                  />
                  <Button
                    disabled={!edit.text.trim() || mutation.busy}
                    onClick={() =>
                      void mutation.run(async () => {
                        await rpc.koalaAccess.knowledgeChange({
                          id: entry.id,
                          revision: entry.revision,
                          text: edit.text,
                          withdraw: false,
                        });
                        setEdit(null);
                        setRevision((n) => n + 1);
                      })
                    }
                  >
                    Salva correzione
                  </Button>
                </label>
              ) : (
                <Button
                  variant="outline"
                  onClick={() => setEdit({ id: entry.id, text: entry.body })}
                >
                  Correggi
                </Button>
              ))}
            {entry.canWithdraw && (
              <Button
                variant="outline"
                disabled={mutation.busy}
                onClick={() =>
                  void mutation.run(async () => {
                    await rpc.koalaAccess.knowledgeChange({
                      id: entry.id,
                      revision: entry.revision,
                      withdraw: true,
                    });
                    setRevision((n) => n + 1);
                  })
                }
              >
                Ritira dalla conoscenza
              </Button>
            )}
          </article>
        ))}
    </details>
  );
}
