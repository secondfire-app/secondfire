/**
 * Koala fork, nome dalla scheda (22/11/2026), asked by the owner: an agent's name is changed from
 * its card, in a sheet like the role's, with person's names to choose from.
 * - `KoalaNameDialog`: the name field, six proposed names and «Altri nomi».
 * - `KoalaNameHint`: under the name of an agent that has no person's name yet («Coordinatore
 *   sito web»), a quiet line with three names; one touch opens the sheet with that name written,
 *   to confirm. Nothing is renamed by itself.
 * - `KoalaNameChoices`: the names as keys, also beside a role that changes.
 * The proposals are free in the whole space and take turns between women's and men's names.
 */
import { useLingui } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import {
  BOT_NAME_MAX_LENGTH,
  KOALA_NAME_IDEAS,
  koalaAgentLacksPersonName,
} from "@rakazo/contracts";
import { Button, Input } from "@rakazo/ui-web";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { KoalaAccessDialog, useKoalaAccessMutation } from "../../components/koala-access-ui";
import "./koala-agent-role.css";
import { useKoalaNameIdeas, useKoalaTakenNamesRefresh } from "./koala-name-ideas";

/** How many names stand under the name of an agent without a person's name. */
const HINT_NAMES = 3;

type NamedBot = Pick<Bot, "id" | "name" | "koalaRole">;

/** Names as keys; the chosen one is pressed. */
export function KoalaNameChoices({
  names,
  value,
  onPick,
  label,
  size,
  disabled,
}: {
  names: readonly string[];
  /** The name now written or chosen, shown pressed. */
  value?: string;
  onPick: (name: string) => void;
  label: string;
  size?: "small";
  disabled?: boolean;
}) {
  const current = value?.trim().toLocaleLowerCase("it");
  return (
    // biome-ignore lint/a11y/useSemanticElements: a row of quick choices, not a form's fieldset.
    <div role="group" aria-label={label} data-koala-choices="" data-koala-name-choices="">
      {names.map((name) => (
        <button
          key={name}
          type="button"
          disabled={disabled}
          aria-pressed={current === name.toLocaleLowerCase("it")}
          onClick={() => onPick(name)}
          data-koala-choice={size ?? ""}
          data-koala-name-choice=""
        >
          {name}
        </button>
      ))}
    </div>
  );
}

/** The sheet «Nome»: the field, the proposed names, «Altri nomi». */
export function KoalaNameDialog({
  bot,
  initial,
  onSave,
  onClose,
}: {
  bot: NamedBot;
  /** A proposed name already written in the field, to confirm. */
  initial?: string;
  onSave: (name: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const [value, setValue] = useState(initial ?? bot.name);
  const mutation = useKoalaAccessMutation();
  const refresh = useKoalaTakenNamesRefresh();
  const ideas = useKoalaNameIdeas({
    seed: bot.id,
    role: bot.koalaRole,
    count: KOALA_NAME_IDEAS,
  });
  const name = value.trim();
  return (
    <KoalaAccessDialog
      touchRows
      title={t`Name`}
      onClose={onClose}
      busy={mutation.busy}
      error={mutation.error}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t`Cancel`}
          </Button>
          <Button
            data-koala-name-save=""
            disabled={mutation.busy || !name}
            onClick={() =>
              void mutation.run(async () => {
                if (name !== bot.name.trim()) {
                  await onSave(name);
                  void refresh();
                }
                onClose();
              })
            }
          >
            {t`Save`}
          </Button>
        </>
      }
    >
      <div data-koala-name-field="" className="flex flex-col gap-2">
        <Input
          aria-label={t`Name`}
          placeholder={t`Bot name`}
          value={value}
          maxLength={BOT_NAME_MAX_LENGTH}
          disabled={mutation.busy}
          onChange={(event) => setValue(event.target.value.replace(/[\r\n]+/g, " "))}
          data-koala-name-input=""
          className="text-center"
        />
        {ideas.names.length ? (
          <>
            <p data-koala-choices-label="">{t`Suggested names`}</p>
            <KoalaNameChoices
              names={ideas.names}
              value={value}
              onPick={setValue}
              label={t`Suggested names`}
              disabled={mutation.busy}
            />
            <button
              type="button"
              data-koala-more-names=""
              disabled={mutation.busy}
              onClick={ideas.more}
            >
              <RefreshCw aria-hidden="true" />
              {t`Other names`}
            </button>
          </>
        ) : null}
      </div>
    </KoalaAccessDialog>
  );
}

/**
 * Under the name on the card, for who may change the agent: «Dagli un nome» and three names,
 * only while the agent's name says a job and not a person. An agent with a person's name asks
 * the server nothing.
 */
export function KoalaNameHint({
  bot,
  onName,
}: {
  bot: NamedBot;
  onName: (name: string) => Promise<unknown>;
}) {
  return koalaAgentLacksPersonName(bot.name) ? <NameHint bot={bot} onName={onName} /> : null;
}

function NameHint({ bot, onName }: { bot: NamedBot; onName: (name: string) => Promise<unknown> }) {
  const { t } = useLingui();
  const [picked, setPicked] = useState<string | null>(null);
  const ideas = useKoalaNameIdeas({
    // Its own seed: the three names here are not the first three of the sheet.
    seed: `${bot.id}:hint`,
    role: bot.koalaRole,
    count: HINT_NAMES,
  });
  if (!ideas.names.length) return null;
  return (
    <div data-koala-name-hint="">
      <span data-koala-name-hint-label="">{t`Give it a name`}</span>
      <KoalaNameChoices
        names={ideas.names}
        onPick={setPicked}
        label={t`Give it a name`}
        size="small"
      />
      {picked ? (
        <KoalaNameDialog
          bot={bot}
          initial={picked}
          onSave={onName}
          onClose={() => setPicked(null)}
        />
      ) : null}
    </div>
  );
}
