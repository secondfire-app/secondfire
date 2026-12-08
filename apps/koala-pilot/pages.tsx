import { ChatMarkdown } from "@rakazo/chat-ui/web";
import type { KoalaAppearance } from "@rakazo/koala-brand/appearance";
import { KOALA_EARS, KOALA_FURS, KOALA_NOSES } from "@rakazo/koala-brand/appearance";
import { KOALA_COLORLESS_FUR } from "@rakazo/koala-brand/drawing";
import { guide } from "@rakazo/koala-brand/guide";
import { KoalaPreferencesContext } from "@rakazo/koala-brand/preferences";
import { KoalaCompanyFace, KoalaFace, useKoalaAppearance } from "@rakazo/koala-brand/web";
import { Button, Input, Switch } from "@rakazo/ui-web";
import { useContext, useEffect, useId, useState } from "react";
import { ActionForm, optionsOf, Picker, Result } from "./page-controls.js";
import type { Agent, Named, NewsEntry, PilotPage } from "./page-data.js";
import { usePilotPage, usePilotRead } from "./page-data.js";
import { Levels } from "./pages/levels.js";
import { Chats, Projects, Teams } from "./pages/rooms.js";

export function Guide() {
  const [query, setQuery] = useState("");
  const term = query.trim().toLocaleLowerCase("it");
  const chapters = guide.filter(([, title, body]) =>
    `${title} ${body}`.toLocaleLowerCase("it").includes(term),
  );
  return (
    <section className="space-y-5">
      <Input
        aria-label="Cerca nella Guida"
        placeholder="Cerca nella Guida"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {chapters.length === 0 && <p>Nessun capitolo trovato.</p>}
      {chapters.map(([id, title, body]) => (
        <details
          className="border-b pb-3"
          key={id}
          open={!term && id === "primi-passi" ? true : undefined}
        >
          <summary className="cursor-pointer font-medium">{title}</summary>
          <div className="mt-4">
            <ChatMarkdown>{body}</ChatMarkdown>
          </div>
        </details>
      ))}
    </section>
  );
}

function News({ page }: { page: PilotPage }) {
  const read = usePilotRead<{ entries: NewsEntry[] }>(page, "news");
  return (
    <section className="space-y-6">
      <Result pending={read.isPending} error={read.error} />
      {read.data?.entries.length === 0 && (
        <p className="text-muted-foreground">Nessuna novità pubblicata.</p>
      )}
      {read.data?.entries.map((entry) => (
        <article key={entry.key} className="space-y-2 border-b pb-5">
          <time dateTime={entry.publishedAt} className="text-sm text-muted-foreground">
            {new Date(entry.publishedAt).toLocaleDateString("it-IT", { dateStyle: "long" })}
          </time>
          <h2 className="text-lg font-semibold">{entry.title}</h2>
          <p>{entry.summary}</p>
          <details>
            <summary className="cursor-pointer">Leggi la novità</summary>
            <p className="mt-3 whitespace-pre-wrap">{entry.text}</p>
            {entry.howTo && <p className="mt-3 whitespace-pre-wrap">{entry.howTo}</p>}
          </details>
        </article>
      ))}
    </section>
  );
}

function AgentAppearance({ agent }: { agent: Agent }) {
  const saved = useKoalaAppearance(agent.id);
  const preferences = useContext(KoalaPreferencesContext);
  const [draft, setDraft] = useState<KoalaAppearance>();
  const appearance = draft ?? saved;
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("");
  function change<K extends keyof KoalaAppearance>(field: K, value: KoalaAppearance[K]) {
    setStatus("");
    setDraft({ ...appearance, [field]: value });
  }
  async function save() {
    if (!preferences || pending) return;
    setPending(true);
    try {
      await preferences.save({ agentId: agent.id, appearance });
      setDraft(undefined);
      setStatus("Aspetto salvato.");
    } catch {
      setStatus("Impossibile salvare l’aspetto.");
    } finally {
      setPending(false);
    }
  }
  const options = <T extends string>(choices: readonly T[]) =>
    choices.map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1) }));
  return (
    <section className="space-y-4">
      <KoalaFace
        appearance={appearance}
        color={agent.color?.split("::")[0] ?? KOALA_COLORLESS_FUR}
        size={96}
        label={agent.name}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <Picker
          label="Orecchie"
          value={appearance.ears}
          options={options(KOALA_EARS)}
          onChange={(value) => change("ears", value)}
        />
        <Picker
          label="Naso"
          value={appearance.nose}
          options={options(KOALA_NOSES)}
          onChange={(value) => change("nose", value)}
        />
        <Picker
          label="Pelo"
          value={appearance.fur}
          options={options(KOALA_FURS)}
          onChange={(value) => change("fur", value)}
        />
      </div>
      <Button
        onClick={save}
        disabled={pending || !draft || JSON.stringify(saved) === JSON.stringify(draft)}
      >
        Salva aspetto
      </Button>
      {status && (
        <p role="status" className="text-sm text-muted-foreground">
          {status}
        </p>
      )}
    </section>
  );
}

function Appearance({ agents }: { agents: Agent[] }) {
  const preferences = useContext(KoalaPreferencesContext);
  const [themeError, setThemeError] = useState<Error | null>(null);
  const [selected, select] = useState<string | null>(null);
  const agent = agents.find(({ id }) => id === selected) ?? agents[0];
  if (!preferences?.data) {
    return <Result pending={!preferences?.error} error={preferences?.error ?? null} />;
  }
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <KoalaCompanyFace size={48} />
        <span className="font-semibold">Koala Team</span>
      </div>
      <Picker
        label="Tema"
        value={preferences.data.theme}
        options={[
          { value: "system", label: "Sistema" },
          { value: "light", label: "Chiaro" },
          { value: "dark", label: "Scuro" },
        ]}
        onChange={(theme: "system" | "light" | "dark") => {
          setThemeError(null);
          void preferences.save({ theme }).catch((error: Error) => setThemeError(error));
        }}
      />
      <Result pending={false} error={themeError} />
      {agent ? (
        <>
          <Picker label="Agente" value={agent.id} options={optionsOf(agents)} onChange={select} />
          <AgentAppearance key={agent.id} agent={agent} />
        </>
      ) : (
        <p className="text-muted-foreground">Crea un agente per sceglierne l’aspetto.</p>
      )}
    </div>
  );
}

type Grant = Named & { modelId: string; type: "person" | "agent" };
type ModelPage = {
  models: (Named & { method: string })[];
  people: Named[];
  grants: Grant[];
};
function Models({
  page,
  workspace,
}: {
  page: PilotPage;
  workspace: NonNullable<PilotPage["workspace"]["data"]>;
}) {
  const read = usePilotRead<ModelPage>(page, "model-grants", workspace.access.manage);
  const available = usePilotRead<{ models: { id: string; label: string }[] }>(
    page,
    "models",
    !workspace.access.manage,
  );
  const [modelId, setModel] = useState<string | null>(null);
  const [personId, setPerson] = useState<string | null>(null);
  const [botId, setBot] = useState<string | null>(null);
  const [edit, setEdit] = useState(false);
  const personalModelsId = useId();
  const personalModels = workspace.personalModels && (
    <label htmlFor={personalModelsId} className="flex items-center justify-between gap-3">
      Abbonamenti e chiavi personali
      <Switch
        id={personalModelsId}
        checked={workspace.personalModels.enabled}
        disabled={page.write.isPending}
        onCheckedChange={(enabled) =>
          page.write.mutate({ path: "personal-models", method: "PUT", data: { enabled } })
        }
      />
    </label>
  );
  if (!workspace.access.manage)
    return (
      <>
        {personalModels}
        <Result pending={available.isPending} error={available.error} />
        {available.data?.models.length === 0 && <p>Nessun modello concesso.</p>}
        <ul className="space-y-2">
          {available.data?.models.map(({ id, label }) => (
            <li key={id}>{label}</li>
          ))}
        </ul>
      </>
    );
  if (!read.data) return <Result pending={read.isPending} error={read.error} />;
  return (
    <div className="space-y-5">
      {personalModels}
      {read.data.models.length === 0 && <p>Nessun collegamento aziendale disponibile.</p>}
      {read.data.models.map((model) => (
        <section key={model.id} className="border-b pb-3">
          <h2 className="font-semibold">{model.name}</h2>
          <p className="text-sm text-muted-foreground">
            {model.method === "subscription" ? "Abbonamento" : "A consumo"}
          </p>
          <ul className="mt-3 space-y-2">
            {read.data.grants
              .filter((grant) => grant.modelId === model.id)
              .map((grant) => (
                <li
                  key={`${grant.type}:${grant.id}`}
                  className="flex items-center justify-between gap-2 text-sm"
                >
                  <span>
                    {grant.name} · {grant.type === "person" ? "Persona" : "Agente"}
                  </span>
                  {edit && (
                    <Button
                      variant="destructive-secondary"
                      size="sm"
                      disabled={page.write.isPending}
                      onClick={() =>
                        page.write.mutate({ path: "model-grants", method: "DELETE", data: grant })
                      }
                    >
                      Revoca
                    </Button>
                  )}
                </li>
              ))}
          </ul>
        </section>
      ))}
      {read.data.grants.length > 0 && (
        <Button variant="secondary" onClick={() => setEdit(!edit)}>
          {edit ? "Fine" : "Gestisci revoche"}
        </Button>
      )}
      {read.data.models.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium">Nuova concessione</summary>
          <div className="mt-3">
            <ActionForm
              label="Concedi modello"
              page={page}
              disabled={!modelId || !personId || !botId}
              submit={() =>
                page.write.mutateAsync({
                  path: "model-grants",
                  method: "POST",
                  data: { modelId, personId, botId },
                })
              }
            >
              <Picker
                label="Modello"
                value={modelId}
                options={optionsOf(read.data.models)}
                onChange={setModel}
              />
              <Picker
                label="Persona"
                value={personId}
                options={optionsOf(read.data.people)}
                onChange={setPerson}
              />
              <Picker
                label="Agente"
                value={botId}
                options={optionsOf(workspace.agents)}
                onChange={setBot}
              />
            </ActionForm>
          </div>
        </details>
      )}
    </div>
  );
}

export default function PilotPageHost({
  id,
  spaceId,
  watch,
}: {
  id: string;
  spaceId: string;
  watch: (spaceId: string, refresh: () => void) => () => void;
}) {
  const practiceSpace =
    id === "koala-chats" ? new URLSearchParams(location.search).get("spazio") : null;
  const page = usePilotPage(practiceSpace && practiceSpace.length <= 160 ? practiceSpace : spaceId);
  const workspace = page.workspace.data;
  const { refresh } = page;
  // An invite can point outside the account’s selected space. These sessions read on focus.
  useEffect(() => {
    if (practiceSpace && practiceSpace !== spaceId) return;
    return watch(spaceId, () => {
      void refresh();
    });
  }, [practiceSpace, refresh, spaceId, watch]);
  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-2xl space-y-4 px-4 py-6 sm:px-8">
        {id === "guida" ? (
          <Guide />
        ) : id === "koala-news" ? (
          <News page={page} />
        ) : workspace ? (
          <>
            {id === "koala-aspetto" && <Appearance agents={workspace.agents} />}
            {id === "koala-models" && <Models page={page} workspace={workspace} />}
            {id === "koala-permissions" && <Levels page={page} manage={workspace.access.manage} />}
            {id === "koala-projects" && <Projects page={page} workspace={workspace} />}
            {id === "koala-teams" && <Teams page={page} workspace={workspace} />}
            {id === "koala-chats" && <Chats page={page} workspace={workspace} />}
            <Result pending={false} error={page.write.error} />
          </>
        ) : (
          <Result pending={page.workspace.isPending} error={page.workspace.error} />
        )}
      </div>
    </main>
  );
}
