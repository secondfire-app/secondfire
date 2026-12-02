import type { KoalaAccessCompany } from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSpaceQueries } from "../lib/query/query";
import { useSpaceRpc } from "../lib/query/space-rpc";
import { useKoalaAccessActions } from "./koala-access-data";
import { useKoalaAccessMutation } from "./koala-access-ui";

const names = {
  app: "App",
  tool: "Servizio",
  install: "Raccolta",
  skill: "Competenza",
  model: "Modello",
  site: "Accesso al sito",
  folder: "Cartella",
  document: "Documento",
};
export function KoalaResourceAccess({ company }: { company: KoalaAccessCompany }) {
  const queries = useSpaceQueries();
  const rpc = useSpaceRpc();
  const { api, onChanged } = useKoalaAccessActions();
  const access = useQuery(queries.koalaAccess.resources.queryOptions({ staleTime: 0 }));
  const delegations = useQuery(queries.koalaAccess.delegations.queryOptions({ staleTime: 0 }));
  const mutation = useKoalaAccessMutation();
  const [selected, setSelected] = useState("");
  const [person, setPerson] = useState("");
  const [action, setAction] = useState<"practice_model" | "postiz_connect">("practice_model");
  const [server, setServer] = useState("");
  const [expiry, setExpiry] = useState("");
  const [workspace, setWorkspace] = useState("");
  const [profile, setProfile] = useState("");
  const [name, setName] = useState("");
  const reload = (work: () => Promise<unknown>) =>
    mutation.run(async () => {
      await work();
      await onChanged();
    });
  const data = access.data;
  if (!data)
    return (
      <p role="status">
        {access.isError
          ? "Solo un amministratore dell’azienda può cambiare queste concessioni."
          : "Caricamento dei permessi…"}
      </p>
    );
  const key = (entry: { kind: string; resource: string }) =>
    JSON.stringify([entry.kind, entry.resource]);
  const resource = data.resources.find((entry) => key(entry) === selected);
  const choices: Array<{
    recipient: "internal" | "person" | "team" | "agent";
    who: string;
    label: string;
  }> = [
    { recipient: "internal", who: "*", label: "Tutte le persone interne" },
    ...company.people.map((p) => ({ recipient: "person" as const, who: p.userId, label: p.name })),
    ...company.teams.map((t) => ({
      recipient: "team" as const,
      who: t.id,
      label: `Team · ${t.name}`,
    })),
    ...data.bots.map((b) => ({
      recipient: "agent" as const,
      who: b.id,
      label: `Agente · ${b.name}`,
    })),
  ];
  return (
    <section className="space-y-5">
      <h3 className="font-semibold">Accesso a conoscenza e collegamenti</h3>
      <label className="block">
        Risorsa{" "}
        <select value={selected} onChange={(e) => setSelected(e.target.value)}>
          <option value="">Scegli una risorsa</option>
          {data.resources.map((item) => (
            <option key={key(item)} value={key(item)}>
              {names[item.kind]} · {item.label}
            </option>
          ))}
        </select>
      </label>
      {resource && (
        <fieldset className="space-y-1">
          <legend>Chi può usare {resource.label}</legend>
          {choices.map((choice) => {
            const checked = data.grants.some(
              (g) =>
                key(g) === selected && g.recipient === choice.recipient && g.who === choice.who,
            );
            return (
              <label className="block" key={choice.recipient + choice.who}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={mutation.busy}
                  onChange={() =>
                    void reload(() =>
                      api.resourceChange({
                        kind: resource.kind,
                        resource: resource.resource,
                        recipient: choice.recipient,
                        who: choice.who,
                        allow: !checked,
                      }),
                    )
                  }
                />{" "}
                {choice.label}
              </label>
            );
          })}
        </fieldset>
      )}
      <details>
        <summary>Profili Postiz</summary>
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void reload(async () => {
              await rpc.mcp.servers.createPostizProfile({
                name,
                externalWorkspaceId: workspace,
                externalProfileId: profile,
              });
              setName("");
              setWorkspace("");
              setProfile("");
            });
          }}
        >
          <label className="block">
            Nome del profilo{" "}
            <input required value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="block">
            Identificativo dello spazio Postiz{" "}
            <input required value={workspace} onChange={(e) => setWorkspace(e.target.value)} />
          </label>
          <label className="block">
            Identificativo del profilo social{" "}
            <input required value={profile} onChange={(e) => setProfile(e.target.value)} />
          </label>
          <Button type="submit" disabled={mutation.busy}>
            Aggiungi profilo
          </Button>
        </form>
      </details>
      <details>
        <summary>Deleghe operative</summary>
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void reload(() =>
              api.delegationGrant({
                action,
                userId: person,
                ...(action === "postiz_connect" ? { serverId: server } : {}),
                ...(expiry ? { expiresAt: new Date(expiry).toISOString() } : {}),
              }),
            );
          }}
        >
          <label className="block">
            Persona{" "}
            <select required value={person} onChange={(e) => setPerson(e.target.value)}>
              <option value="">Scegli una persona interna</option>
              {company.people.map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Incarico{" "}
            <select
              value={action}
              onChange={(e) =>
                setAction(e.target.value === "postiz_connect" ? "postiz_connect" : "practice_model")
              }
            >
              <option value="practice_model">Scegliere il modello per le pratiche</option>
              <option value="postiz_connect">Collegare un profilo Postiz</option>
            </select>
          </label>
          {action === "postiz_connect" && (
            <label className="block">
              Profilo social{" "}
              <select required value={server} onChange={(e) => setServer(e.target.value)}>
                <option value="">Scegli un profilo</option>
                {data.profiles.map((p) => (
                  <option key={p.serverId} value={p.serverId}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block">
            Scadenza facoltativa{" "}
            <input
              type="datetime-local"
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
            />
          </label>
          <Button type="submit" disabled={mutation.busy}>
            Concedi delega
          </Button>
        </form>
        {delegations.data
          ?.filter((d) => !d.revokedAt)
          .map((d) => (
            <div key={d.id} className="flex items-center justify-between">
              <span>
                {company.people.find((p) => p.userId === d.userId)?.name} ·{" "}
                {d.action === "practice_model"
                  ? "Modello per le pratiche"
                  : data.profiles.find((p) => p.serverId === d.serverId)?.name}
              </span>
              <Button
                type="button"
                disabled={mutation.busy}
                onClick={() => void reload(() => api.delegationRevoke({ id: d.id }))}
              >
                Revoca
              </Button>
            </div>
          ))}
      </details>
      {mutation.error && <p role="alert">{mutation.error}</p>}
    </section>
  );
}
