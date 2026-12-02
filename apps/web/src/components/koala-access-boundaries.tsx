import { Trans, useLingui } from "@lingui/react/macro";
import type { KoalaAccessBoundaries, KoalaAccessBoundary } from "@rakazo/contracts";
import { Button, Input } from "@rakazo/ui-web";
import { useRef, useState } from "react";
import type { KoalaAccessClient } from "./koala-access-data";
import {
  KoalaAccessCheck,
  KoalaAccessChoice,
  KoalaAccessDialog,
  KoalaAccessFooter,
  useKoalaAccessMutation,
} from "./koala-access-ui";

export type KoalaBoundarySelection =
  | { boundaryId: string }
  | { ownBoundaries: KoalaAccessBoundaries };
export const KOALA_DEFAULT_BOUNDARIES: KoalaAccessBoundaries = {
  mode: "respond",
  email: false,
  files: false,
  computer: false,
  instructions: false,
  memory: false,
  activity: false,
};

/**
 * What saved boundaries really allow. The one-line summary beside a preset and the member's own
 * access card both read this, so the two can never describe the same boundaries differently.
 */
export function koalaBoundaryFacts(boundaries: KoalaAccessBoundaries) {
  const acts = boundaries.mode === "act";
  return {
    acts,
    email: acts && boundaries.email,
    files: acts && boundaries.files,
    computer: acts && boundaries.computer,
    instructions: boundaries.instructions,
    memory: boundaries.memory,
    activity: boundaries.activity,
  };
}

export function KoalaBoundarySummary({ boundaries }: { boundaries: KoalaAccessBoundaries }) {
  const { t } = useLingui();
  const facts = koalaBoundaryFacts(boundaries);
  const actions = facts.acts
    ? [
        { allowed: facts.email, text: facts.email ? t`Sends email` : t`Does not send email` },
        {
          allowed: facts.files,
          text: facts.files ? t`Modifies files` : t`Does not modify files`,
        },
        {
          allowed: facts.computer,
          text: facts.computer ? t`Uses the computer` : t`Does not use the computer`,
        },
      ]
    : [{ allowed: true, text: t`Only answers and prepares drafts` }];
  // One sentence: what it does first, then what it does not; lower case after the first part.
  const sentence = [
    ...actions.filter((row) => row.allowed),
    ...actions.filter((row) => !row.allowed),
  ]
    .map(({ text }, i) => (i ? text.charAt(0).toLocaleLowerCase() + text.slice(1) : text))
    .join(", ");
  const views = [
    facts.instructions ? t`instructions` : null,
    facts.memory ? t`memory` : null,
    facts.activity ? t`activity` : null,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <>
      {sentence}. {views ? t`Shows ${views}.` : t`Does not show instructions, memory or activity.`}
    </>
  );
}

export function KoalaAccessBoundariesEditor({
  initial,
  preset,
  agentName,
  recipientName,
  api,
  onApply,
  onClose,
  onChanged,
}: {
  initial: KoalaAccessBoundaries;
  preset?: KoalaAccessBoundary;
  agentName: string;
  recipientName: string;
  api: KoalaAccessClient;
  onApply: (selection: KoalaBoundarySelection) => void;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
}) {
  const { t } = useLingui();
  const [boundaries, setBoundaries] = useState(initial);
  const [named, setNamed] = useState(Boolean(preset));
  const [name, setName] = useState(preset?.name ?? "");
  const [confirming, setConfirming] = useState(false);
  const [copy, setCopy] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const mutation = useKoalaAccessMutation();
  const changed =
    JSON.stringify(initial) !== JSON.stringify(boundaries) || name.trim() !== preset?.name;
  const update = (key: Exclude<keyof KoalaAccessBoundaries, "mode">, checked: boolean) =>
    setBoundaries((current) => ({
      ...current,
      [key]: checked,
      ...(key === "computer" && checked ? { email: true, files: true } : {}),
      ...((key === "email" || key === "files") && !checked ? { computer: false } : {}),
    }));
  const save = (change?: "everywhere" | "copy") =>
    void mutation.run(async () => {
      if (!named) {
        onApply({ ownBoundaries: boundaries });
        return;
      }
      if (!name.trim()) return;
      if (preset && !changed && !copy) {
        onApply({ boundaryId: preset.id });
        return;
      }
      const result = await api.boundarySave({
        ...(preset ? { id: preset.id } : {}),
        name: name.trim(),
        boundaries,
        ...(change ? { change } : {}),
      });
      await onChanged();
      onApply({ boundaryId: result.id });
    });
  const apply = () => {
    if (named && preset && preset.uses > 1 && changed && !copy) setConfirming(true);
    else save(copy ? "copy" : undefined);
  };
  if (confirming && preset)
    return (
      <KoalaAccessDialog
        title={t`Change “${preset.name}” everywhere?`}
        onClose={() => setConfirming(false)}
        {...mutation}
      >
        <p className="text-body leading-relaxed">
          <Trans>
            These boundaries are used in {preset.uses} access entries. Changing them here changes
            every entry that uses them.
          </Trans>
        </p>
        <div className="flex flex-col gap-2">
          <Button
            className="rounded-full"
            disabled={mutation.busy}
            onClick={() => save("everywhere")}
          >
            <Trans>Change everywhere</Trans>
          </Button>
          <Button
            variant="outline"
            className="rounded-full"
            disabled={mutation.busy}
            onClick={() => {
              setCopy(true);
              setName("");
              setConfirming(false);
            }}
          >
            <Trans>Save with another name</Trans>
          </Button>
          <Button
            variant="ghost"
            className="rounded-full"
            disabled={mutation.busy}
            onClick={() => setConfirming(false)}
          >
            <Trans>Cancel</Trans>
          </Button>
        </div>
      </KoalaAccessDialog>
    );
  return (
    <KoalaAccessDialog
      title={t`Boundaries for ${recipientName}`}
      onClose={onClose}
      fullOnPhone
      {...mutation}
      footer={
        <KoalaAccessFooter
          onCancel={onClose}
          onSave={apply}
          busy={mutation.busy}
          disabled={named && !name.trim()}
          label={<Trans>Apply</Trans>}
        />
      }
    >
      <section className="space-y-3">
        <h3 className="text-body font-semibold">
          <Trans>What {agentName} can do</Trans>
        </h3>
        <KoalaAccessChoice
          name="agent-action-mode"
          value="respond"
          checked={boundaries.mode === "respond"}
          onChange={() =>
            setBoundaries((current) => ({
              ...current,
              mode: "respond",
              email: false,
              files: false,
              computer: false,
            }))
          }
          title={<Trans>Only respond</Trans>}
          description={<Trans>Answers and prepares drafts, without changing anything.</Trans>}
        />
        <KoalaAccessChoice
          name="agent-action-mode"
          value="act"
          checked={boundaries.mode === "act"}
          onChange={() => setBoundaries((current) => ({ ...current, mode: "act" }))}
          title={<Trans>Also act</Trans>}
          description={<Trans>It can do only the checked things.</Trans>}
        />
        {boundaries.mode === "act" ? (
          <div className="pl-5">
            <KoalaAccessCheck
              checked={boundaries.email}
              onChange={(checked) => update("email", checked)}
            >
              <Trans>Send email</Trans>
            </KoalaAccessCheck>
            <KoalaAccessCheck
              checked={boundaries.files}
              onChange={(checked) => update("files", checked)}
            >
              <Trans>Modify files</Trans>
            </KoalaAccessCheck>
            <KoalaAccessCheck
              checked={boundaries.computer}
              onChange={(checked) => update("computer", checked)}
              description={
                <>
                  <Trans>Through the computer it can also send email and modify files.</Trans>
                  <span className="mt-1 block">
                    Il computer usa un disco riservato ai destinatari della chat, anche quando
                    l’agente apre un programma o esegue un comando.
                  </span>
                </>
              }
            >
              <Trans>Use the computer</Trans>
            </KoalaAccessCheck>
          </div>
        ) : null}
      </section>
      <section className="border-t border-border pt-4">
        <h3 className="flex flex-wrap items-center gap-2 text-body font-semibold">
          <Trans>What it can use</Trans>
          <span className="rounded-full bg-muted px-2 py-0.5 text-label font-normal text-muted-foreground">
            <Trans>Coming soon</Trans>
          </span>
        </h3>
        <p className="mt-2 text-body-sm leading-relaxed text-muted-foreground">
          <Trans>
            Folders, memory and connected apps: for now {agentName} uses everything it has.
          </Trans>
        </p>
      </section>
      <section className="border-t border-border pt-4">
        <h3 className="mb-2 text-body font-semibold">
          <Trans>What {recipientName} can see</Trans>
        </h3>
        <KoalaAccessCheck
          checked={boundaries.instructions}
          onChange={(checked) => update("instructions", checked)}
        >
          <Trans>Instructions</Trans>
        </KoalaAccessCheck>
        <KoalaAccessCheck
          checked={boundaries.memory}
          onChange={(checked) => update("memory", checked)}
        >
          <Trans>Memory</Trans>
        </KoalaAccessCheck>
        <KoalaAccessCheck
          checked={boundaries.activity}
          onChange={(checked) => update("activity", checked)}
        >
          <Trans>Activity</Trans>
        </KoalaAccessCheck>
      </section>
      <section className="border-t border-border pt-4">
        <KoalaAccessCheck checked={named} onChange={setNamed}>
          <Trans>Save these boundaries with a name</Trans>
        </KoalaAccessCheck>
        {named ? (
          <>
            <Input
              ref={nameInput}
              aria-label={t`Boundary name`}
              placeholder={t`For example: Drafts without sending`}
              value={name}
              maxLength={100}
              onChange={(event) => setName(event.target.value)}
              autoFocus={copy}
            />
            <p className="mt-2 text-body-sm text-muted-foreground">
              <Trans>You can reuse them for other agents, teams and people.</Trans>
            </p>
          </>
        ) : (
          <p className="text-body-sm text-muted-foreground">
            <Trans>Own boundaries: these apply only to this entry.</Trans>
          </p>
        )}
      </section>
    </KoalaAccessDialog>
  );
}
