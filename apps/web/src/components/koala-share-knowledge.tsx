import type { ThreadMessage } from "@rakazo/contracts";
import { selectableMessageText } from "@rakazo/core";
import { Button, OptionSelect } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useSpaceQueries } from "../lib/query/query";
import { useSpaceRpc } from "../lib/query/space-rpc";
import { KoalaAccessDialog, useKoalaAccessMutation } from "./koala-access-ui";

export function KoalaShareKnowledge({
  message,
  onClose,
}: {
  message: ThreadMessage;
  onClose: () => void;
}) {
  const fields = useId();
  const rpc = useSpaceRpc();
  const teams = useQuery(useSpaceQueries().koalaTeams.list.queryOptions());
  const skills = useQuery(useSpaceQueries().agentSkills.list.queryOptions());
  const [skill, setSkill] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const original = selectableMessageText(message);
  const selected = window.getSelection()?.toString() ?? "";
  const [text, setText] = useState(selected && original.includes(selected) ? selected : "");
  const [topic, setTopic] = useState("");
  const [team, setTeam] = useState("");
  const [teaching, setTeaching] = useState(false);
  const [files, setFiles] = useState<string[]>([]);
  const mutation = useKoalaAccessMutation();
  const valid =
    text.trim() && text.length <= 12000 && original.includes(text) && topic.trim() && team;
  if (submitted)
    return (
      <KoalaAccessDialog
        title="Proposta registrata"
        onClose={onClose}
        footer={<Button onClick={onClose}>Chiudi</Button>}
      >
        Il titolare o un amministratore può ora approvare testo e allegati insieme.
      </KoalaAccessDialog>
    );
  return (
    <KoalaAccessDialog
      title="Porta nella conoscenza"
      onClose={onClose}
      busy={mutation.busy}
      error={mutation.error}
      footer={
        <Button
          disabled={!valid || mutation.busy}
          onClick={() =>
            void mutation.run(async () => {
              const result = await rpc.koalaAccess.knowledgeShare({
                messageId: message.id,
                text,
                topic,
                kind: teaching ? "teaching" : "extract",
                ...(teaching && skill ? { skillId: skill } : {}),
                attachmentIds: files,
                teamId: team === "office" ? null : team,
                confirmed: true,
              });
              if (result.proposed) setSubmitted(true);
              else onClose();
            })
          }
        >
          Conferma la condivisione
        </Button>
      }
    >
      <label className="block">
        Seleziona la parte da condividere
        <textarea
          className="block w-full"
          readOnly
          value={original}
          onSelect={(event) => {
            const el = event.currentTarget;
            if (el.selectionStart !== el.selectionEnd)
              setText(el.value.slice(el.selectionStart, el.selectionEnd));
          }}
        />
      </label>
      <label className="block">
        Testo che riceveranno
        <textarea
          className="block w-full"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={12000}
        />
      </label>
      <label className="block">
        Titolo
        <input value={topic} maxLength={120} onChange={(event) => setTopic(event.target.value)} />
      </label>
      <label className="block" htmlFor={`${fields}-team`}>
        Destinatari
        <OptionSelect
          id={`${fields}-team`}
          aria-label="Destinatari"
          value={team}
          onValueChange={setTeam}
          options={[
            { value: "", label: "Scegli chi può leggere" },
            { value: "office", label: "Tutte le persone interne all’ufficio" },
            ...(teams.data?.teams ?? []).map((row) => ({ value: row.id, label: row.name })),
          ]}
        />
      </label>
      {message.blocks.map((block) =>
        (block.kind === "image" || block.kind === "file") && block.artifactId ? (
          <label className="block" key={block.artifactId}>
            <input
              type="checkbox"
              checked={files.includes(block.artifactId)}
              onChange={(event) =>
                setFiles(
                  event.target.checked
                    ? [...files, block.artifactId]
                    : files.filter((id) => id !== block.artifactId),
                )
              }
            />{" "}
            {block.name}
          </label>
        ) : null,
      )}
      <label className="block">
        <input
          type="checkbox"
          checked={teaching}
          onChange={(event) => setTeaching(event.target.checked)}
        />{" "}
        Usa come insegnamento sul tema indicato nel titolo
      </label>
      {teaching && (
        <label className="block" htmlFor={`${fields}-skill`}>
          Competenza aziendale da modificare
          <OptionSelect
            id={`${fields}-skill`}
            aria-label="Competenza aziendale da modificare"
            value={skill}
            onValueChange={setSkill}
            options={[
              { value: "", label: "Insegnamento sul tema indicato" },
              ...(skills.data ?? [])
                .filter((item) => item.organization && item.source === "user")
                .map((item) => ({ value: item.id, label: item.name })),
            ]}
          />
        </label>
      )}
    </KoalaAccessDialog>
  );
}
