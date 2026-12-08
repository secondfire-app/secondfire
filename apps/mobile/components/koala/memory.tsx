import { useLingui } from "@lingui/react/macro";
import { ChatMarkdown } from "@rakazo/chat-ui/native";
import { useState } from "react";
import {
  SettingsGroup,
  SettingsInputRow,
  SettingsRow,
  SettingsSwitch,
} from "../settings/settings-group";
import type { PilotProps } from "./access";
import { pilotRequest, usePilotRead } from "./api";
import { PilotDisclosure, PilotStatus, PilotTextAction, usePilotAction } from "./controls";

type Entry = {
  id: string;
  revision: number;
  title: string;
  body: string;
  kind: "sheet" | "rule";
  exceptionOf: string | null;
  state: "active" | "review" | "archived";
  canEdit: boolean;
};
type Memory = {
  entries: Entry[];
  settings: { writer: boolean; keeper: boolean };
  canManage: boolean;
};
type Source = { id: string; title: string; body: string; canWrite?: boolean };

export function KoalaMemory({ space, refresh }: PilotProps) {
  const { t } = useLingui();
  const read = usePilotRead<Memory>(space, "memory");
  const [results, setResults] = useState<Source[]>();
  const action = usePilotAction();
  if (!read.data) return <PilotStatus pending={read.isPending} error={read.error} />;
  const memory = read.data;
  const { entries, settings } = memory;
  const exceptions = new Set(
    entries
      .filter(({ state, exceptionOf }) => state === "active" && exceptionOf)
      .map(({ exceptionOf }) => exceptionOf),
  );
  return (
    <>
      <PilotTextAction
        label={t`Cerca`}
        field={t`Chiedi alla memoria`}
        maxLength={500}
        action={async (query) => {
          setResults(
            (await pilotRequest<{ sources: Source[] }>(space, "memory/ask", "POST", { query }))
              .sources,
          );
        }}
      />
      {results?.map((source) => (
        <PilotDisclosure key={source.id} title={source.title}>
          <ChatMarkdown>{source.body}</ChatMarkdown>
          {source.canWrite && settings.writer && (
            <PilotDisclosure title={t`Condividi un estratto`}>
              <PilotTextAction
                label={t`Condividi estratto`}
                field={t`Testo dell’estratto`}
                multiline
                maxLength={8000}
                action={async (body) => {
                  await pilotRequest(space, "memory/writer", "POST", {
                    messageId: source.id,
                    approved: true,
                    title: source.title,
                    body,
                  });
                  setResults((current) =>
                    current?.map((item) =>
                      item.id === source.id ? { ...item, canWrite: false } : item,
                    ),
                  );
                  await refresh();
                }}
              />
            </PilotDisclosure>
          )}
        </PilotDisclosure>
      ))}
      {results?.length === 0 && (
        <SettingsGroup>
          <SettingsRow title={t`Nessuna fonte trovata.`} />
        </SettingsGroup>
      )}
      {(["sheet", "rule"] as const).map((kind) => (
        <PilotDisclosure key={kind} title={kind === "sheet" ? t`Fogli` : t`Regole condivise`}>
          {entries
            .filter((entry) => entry.kind === kind && entry.state === "active")
            .map((entry) => (
              <MemoryEntry
                key={entry.id}
                entry={entry}
                space={space}
                refresh={refresh}
                keeper={settings.keeper}
                hasException={exceptions.has(entry.id)}
              />
            ))}
          <PilotDisclosure title={kind === "sheet" ? t`Nuovo foglio` : t`Nuova regola`}>
            <EntryEditor space={space} kind={kind} refresh={refresh} />
          </PilotDisclosure>
        </PilotDisclosure>
      ))}
      {(["review", "archived"] as const).map((state) => {
        const matches = entries.filter((entry) => entry.state === state);
        return (
          matches.length > 0 && (
            <PilotDisclosure key={state} title={state === "review" ? t`Da rivedere` : t`Archivio`}>
              {matches.map((entry) => (
                <MemoryEntry
                  key={entry.id}
                  entry={entry}
                  space={space}
                  refresh={refresh}
                  keeper={settings.keeper}
                  hasException={exceptions.has(entry.id)}
                />
              ))}
            </PilotDisclosure>
          )
        );
      })}
      {memory.canManage && (
        <PilotDisclosure title={t`Impostazioni memoria`}>
          <SettingsGroup>
            {(["writer", "keeper"] as const).map((key) => (
              <SettingsSwitch
                key={key}
                label={key === "writer" ? t`Scrittore` : t`Custode`}
                disabled={action.pending}
                value={settings[key]}
                onChange={(value) =>
                  void action.run(async () => {
                    await pilotRequest(space, "memory/settings", "PUT", {
                      ...settings,
                      [key]: value,
                    });
                    await refresh();
                  })
                }
              />
            ))}
            {settings.keeper && (
              <SettingsRow
                title={t`Verifica doppioni`}
                disabled={action.pending}
                onPress={() =>
                  void action.run(async () => {
                    await pilotRequest(space, "memory/review", "POST");
                    await refresh();
                  })
                }
              />
            )}
          </SettingsGroup>
        </PilotDisclosure>
      )}
    </>
  );
}

function MemoryEntry({
  entry,
  space,
  refresh,
  keeper,
  hasException,
}: {
  entry: Entry;
  space: string | null;
  refresh: () => Promise<void>;
  keeper: boolean;
  hasException: boolean;
}) {
  const { t } = useLingui();
  const action = usePilotAction();
  const [showHistory, setShowHistory] = useState(false);
  const path = `memory/entries/${entry.id}`;
  const history = usePilotRead<{ entries: Entry[] }>(space, `${path}/history`, showHistory);
  async function revise(operation: string, value: Record<string, unknown> = {}) {
    await pilotRequest(space, `${path}/${operation}`, "POST", {
      ...value,
      revision: entry.revision,
    });
    await refresh();
  }
  return (
    <PilotDisclosure title={entry.title}>
      <ChatMarkdown>{entry.body}</ChatMarkdown>
      {entry.canEdit && (
        <PilotDisclosure title={t`Modifica`}>
          <EntryEditor
            key={entry.revision}
            space={space}
            entry={entry}
            kind={entry.kind}
            refresh={refresh}
          />
          {entry.state !== "archived" && (
            <SettingsGroup>
              {keeper && entry.state === "active" && (
                <SettingsRow
                  title={t`Segna come superata`}
                  disabled={action.pending}
                  onPress={() => void action.run(() => revise("archive", { review: true }))}
                />
              )}
              <SettingsRow
                title={t`Archivia`}
                disabled={action.pending}
                onPress={() => void action.run(() => revise("archive"))}
              />
            </SettingsGroup>
          )}
        </PilotDisclosure>
      )}
      {!entry.canEdit &&
        entry.kind === "rule" &&
        !entry.exceptionOf &&
        !hasException &&
        entry.state === "active" && (
          <PilotDisclosure title={t`Aggiungi eccezione personale`}>
            <EntryEditor space={space} kind="rule" exceptionOf={entry.id} refresh={refresh} />
          </PilotDisclosure>
        )}
      <SettingsGroup>
        <SettingsRow
          title={t`Cronologia`}
          chevron={showHistory ? "down" : "right"}
          onPress={() => setShowHistory(!showHistory)}
        />
      </SettingsGroup>
      {showHistory && <PilotStatus pending={history.isPending} error={history.error} />}
      {showHistory &&
        history.data?.entries.map((version) => (
          <PilotDisclosure key={version.revision} title={t`Revisione ${version.revision}`}>
            <ChatMarkdown>{version.body}</ChatMarkdown>
            {entry.canEdit && version.revision !== entry.revision && (
              <SettingsGroup>
                <SettingsRow
                  title={t`Ripristina`}
                  disabled={action.pending}
                  onPress={() =>
                    void action.run(() => revise("restore", { restore: version.revision }))
                  }
                />
              </SettingsGroup>
            )}
          </PilotDisclosure>
        ))}
    </PilotDisclosure>
  );
}

function EntryEditor({
  entry,
  space,
  kind,
  exceptionOf,
  refresh,
}: {
  entry?: Entry;
  space: string | null;
  kind: Entry["kind"];
  exceptionOf?: string;
  refresh: () => Promise<void>;
}) {
  const { t } = useLingui();
  const [title, setTitle] = useState(entry?.title ?? "");
  const [body, setBody] = useState(entry?.body ?? "");
  const action = usePilotAction();
  return (
    <SettingsGroup>
      <SettingsInputRow
        accessibilityLabel={t`Titolo`}
        placeholder={t`Titolo`}
        value={title}
        onChangeText={setTitle}
        maxLength={160}
      />
      <SettingsInputRow
        accessibilityLabel={t`Testo`}
        placeholder={t`Testo`}
        value={body}
        onChangeText={setBody}
        multiline
        maxLength={8000}
      />
      <SettingsRow
        title={t`Salva`}
        disabled={action.pending || !title.trim() || !body.trim()}
        onPress={() =>
          void action.run(async () => {
            await pilotRequest(
              space,
              entry ? `memory/entries/${entry.id}` : "memory/entries",
              entry ? "PUT" : "POST",
              {
                title: title.trim(),
                body: body.trim(),
                ...(entry ? { revision: entry.revision } : { kind, exceptionOf }),
              },
            );
            if (!entry) {
              setTitle("");
              setBody("");
            }
            await refresh();
          })
        }
      />
    </SettingsGroup>
  );
}
