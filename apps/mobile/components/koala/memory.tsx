import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { Alert } from "react-native";
import { SettingsGroup, SettingsInputRow, SettingsRow } from "../settings/settings-group";
import { pilotRequest, usePilotRead } from "./api";
import { PilotDisclosure, PilotStatus, usePilotAction } from "./controls";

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

export function KoalaMemoryDocuments({ space }: { space: string | null }) {
  const { t } = useLingui();
  const read = usePilotRead<{ entries: Entry[]; canManage: boolean }>(space, "memory");
  const [picked, setPicked] = useState<Entry>();
  const [draftKind, setDraftKind] = useState<Entry["kind"]>();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [history, setHistory] = useState<Entry[]>();
  const [editing, setEditing] = useState(false);
  const action = usePilotAction();

  const selected =
    picked &&
    read.data?.entries.find(
      (entry) =>
        entry.id === picked.id &&
        entry.revision === picked.revision &&
        entry.state === picked.state,
    );
  function open(entry?: Entry, kind?: Entry["kind"]) {
    setPicked(entry);
    setTitle(entry?.title ?? "");
    setBody(entry?.body ?? "");
    setDraftKind(kind);
    setHistory(undefined);
    setEditing(Boolean(kind));
  }

  function save(path: string, method: "POST" | "PUT", data: unknown) {
    void action.run(async () => {
      try {
        const result = await pilotRequest<{ readable?: boolean; masked?: boolean }>(
          space,
          path,
          method,
          data,
        );
        if (result?.readable === false) Alert.alert(t`Saved, but unavailable to read.`);
        else if (result?.masked) Alert.alert(t`Some information was masked before saving.`);
        open();
        await read.refetch();
      } catch (error) {
        const code = error instanceof Error && "code" in error ? error.code : undefined;
        if (code === "MEMORY_SENSITIVITY_RAISED")
          throw new Error(t`Memory was not saved because it contains more sensitive information.`);
        if (code === "MEMORY_DOCUMENT_TOO_LARGE")
          throw new Error(t`This memory document exceeds the 64 KB limit.`);
        throw error;
      }
    });
  }

  if (!read.data) return <PilotStatus pending={read.isPending} error={read.error} />;
  const lists = [
    {
      title: t`Sheets`,
      entries: read.data.entries.filter(
        ({ kind, state }) => kind === "sheet" && state === "active",
      ),
    },
    {
      title: t`Shared rules`,
      entries: read.data.entries.filter(({ kind, state }) => kind === "rule" && state === "active"),
    },
    { title: t`To review`, entries: read.data.entries.filter(({ state }) => state === "review") },
    { title: t`Archive`, entries: read.data.entries.filter(({ state }) => state === "archived") },
  ];
  const path = selected ? `memory/entries/${selected.id}` : "memory/entries";
  return (
    <>
      {!selected && !draftKind && (
        <>
          <SettingsGroup>
            <SettingsRow title={t`New sheet`} onPress={() => open(undefined, "sheet")} />
            <SettingsRow title={t`New rule`} onPress={() => open(undefined, "rule")} />
          </SettingsGroup>
          {lists
            .filter(({ entries }) => entries.length)
            .map(({ title: heading, entries }) => (
              <PilotDisclosure key={heading} title={heading}>
                <SettingsGroup>
                  {entries.map((entry) => (
                    <SettingsRow
                      key={`${entry.id}:${entry.revision}`}
                      title={entry.title}
                      chevron="right"
                      onPress={() => open(entry)}
                    />
                  ))}
                </SettingsGroup>
              </PilotDisclosure>
            ))}
        </>
      )}
      {(selected || draftKind) && (
        <SettingsGroup>
          <SettingsRow title={t`Back`} disabled={action.pending} onPress={() => open()} />
          {selected && !editing && <SettingsRow title={selected.title} detail={selected.body} />}
          {selected?.canEdit && selected.state === "active" && !editing && (
            <SettingsRow title={t`Edit`} onPress={() => setEditing(true)} />
          )}
          {selected?.state === "review" && read.data.canManage && (
            <>
              <SettingsRow
                title={t`Approve`}
                disabled={action.pending}
                onPress={() =>
                  save(`${path}/review`, "POST", {
                    revision: selected.revision,
                    decision: "approve",
                  })
                }
              />
              <SettingsRow
                title={t`Reject`}
                disabled={action.pending}
                onPress={() =>
                  save(`${path}/review`, "POST", {
                    revision: selected.revision,
                    decision: "reject",
                  })
                }
              />
            </>
          )}
          {selected && !editing && selected.state !== "review" && (
            <SettingsRow
              title={t`History`}
              disabled={action.pending}
              onPress={() =>
                void action.run(async () => {
                  const result = await pilotRequest<{ entries: Entry[] }>(space, `${path}/history`);
                  setHistory(result.entries);
                })
              }
            />
          )}
          {editing && (
            <>
              <SettingsInputRow
                accessibilityLabel={t`Title`}
                placeholder={t`Title`}
                value={title}
                onChangeText={setTitle}
              />
              <SettingsInputRow
                accessibilityLabel={t`Text`}
                placeholder={t`Text`}
                multiline
                value={body}
                onChangeText={setBody}
              />
              <SettingsRow
                title={t`Save`}
                disabled={action.pending || !title.trim() || !body.trim()}
                onPress={() =>
                  selected
                    ? save(path, "PUT", { title, body, revision: selected.revision })
                    : save(path, "POST", { title, body, kind: draftKind })
                }
              />
            </>
          )}
        </SettingsGroup>
      )}
      {selected &&
        history?.map((version) => (
          <SettingsGroup key={version.revision}>
            <SettingsRow title={version.title} detail={version.body} />
            {selected.canEdit && selected.revision !== version.revision && (
              <SettingsRow
                title={t`Restore`}
                disabled={action.pending}
                onPress={() =>
                  save(`${path}/restore`, "POST", {
                    revision: selected.revision,
                    restore: version.revision,
                  })
                }
              />
            )}
          </SettingsGroup>
        ))}
    </>
  );
}
