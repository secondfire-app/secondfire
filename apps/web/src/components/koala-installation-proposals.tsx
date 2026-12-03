import { Button, OptionSelect } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { connectMcpOauth } from "../lib/integrations/mcp-connect";
import { useSpaceQueries } from "../lib/query/query";
import { useSpaceRpc } from "../lib/query/space-rpc";
import { useKoalaAccessMutation } from "./koala-access-ui";

export function KoalaOfficeRequests({ manager }: { manager: boolean }) {
  const fields = useId();
  const queries = useSpaceQueries(),
    rpc = useSpaceRpc();
  const requests = useQuery(queries.capabilities.proposals.queryOptions({ staleTime: 0 }));
  const profiles = useQuery(queries.koalaAccess.myPostizProfiles.queryOptions({ staleTime: 0 }));
  const change = useKoalaAccessMutation();
  const [name, setName] = useState(""),
    [source, setSource] = useState("");
  const [kind, setKind] = useState<"plugin" | "mcp" | "api" | "graphql" | "skill">("plugin");
  const [preview, setPreview] = useState<{ id: string; digest: string; detail: string } | null>(
    null,
  );
  return (
    <section className="space-y-3">
      {profiles.data?.map((profile) => (
        <Button
          variant="outline"
          key={profile.serverId}
          disabled={change.busy}
          onClick={() =>
            void change.run(async () => {
              const result = await connectMcpOauth(profile.serverId);
              if (result === "cancelled") throw new Error("Collegamento annullato.");
            })
          }
        >
          Collega {profile.name}
        </Button>
      ))}
      <h3 className="font-semibold">Proposte di installazione</h3>
      <label className="block" htmlFor={`${fields}-kind`}>
        Tipo
        <OptionSelect
          id={`${fields}-kind`}
          aria-label="Tipo"
          value={kind}
          onValueChange={setKind}
          options={
            [
              { value: "plugin", label: "Raccolta" },
              { value: "mcp", label: "Servizio MCP" },
              { value: "api", label: "API" },
              { value: "graphql", label: "GraphQL" },
              { value: "skill", label: "Competenza" },
            ] as const
          }
        />
      </label>
      <label className="block">
        Nome
        <input value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />
      </label>
      <label className="block">
        Indirizzo HTTPS
        <input type="url" value={source} onChange={(event) => setSource(event.target.value)} />
      </label>
      <Button
        disabled={change.busy || !source || !name.trim()}
        onClick={() =>
          void change.run(async () => {
            await rpc.capabilities.propose({ name, source, kind });
            setName("");
            setSource("");
            await requests.refetch();
          })
        }
      >
        Invia la proposta
      </Button>
      {change.error && <p role="alert">{change.error}</p>}
      {requests.data?.map((row) => (
        <article key={row.id} className="border-t py-2">
          <strong>{row.name}</strong>
          <p>{row.source}</p>
          <p>
            {row.status === "installed"
              ? "Installata"
              : row.status === "refused"
                ? "Rifiutata"
                : "In attesa"}
          </p>
          {manager && row.status === "pending" && (
            <div>
              {row.kind === "plugin" && preview?.id !== row.id ? (
                <Button
                  variant="outline"
                  disabled={change.busy}
                  onClick={() =>
                    void change.run(async () => {
                      const item = await rpc.capabilities.pluginPreview({ source: row.source });
                      setPreview({ id: row.id, digest: item.digest, detail: item.name });
                    })
                  }
                >
                  Controlla la raccolta
                </Button>
              ) : (
                <>
                  {preview?.id === row.id && (
                    <div>
                      <p>{preview.detail}</p>
                      <code>{preview.digest}</code>
                    </div>
                  )}
                  <Button
                    disabled={change.busy}
                    onClick={() =>
                      void change.run(async () => {
                        await rpc.capabilities.install({
                          proposalId: row.id,
                          kind: row.kind,
                          name: row.name,
                          source: row.source,
                          config: {},
                          ...(row.kind === "plugin" && preview?.id === row.id
                            ? { organization: true, pluginDigest: preview.digest }
                            : {}),
                        });
                        setPreview(null);
                        await requests.refetch();
                      })
                    }
                  >
                    Approva e installa
                  </Button>
                </>
              )}
              <Button
                variant="outline"
                disabled={change.busy}
                onClick={() =>
                  void change.run(async () => {
                    await rpc.capabilities.refuseProposal({ id: row.id });
                    await requests.refetch();
                  })
                }
              >
                Rifiuta
              </Button>
            </div>
          )}
        </article>
      ))}
    </section>
  );
}
