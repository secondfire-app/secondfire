import { useLingui } from "@lingui/react/macro";
import type { ConsultantPageRecipient } from "@rakazo/contracts";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@rakazo/ui-web";
import { Check, ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";

type Recipient = Pick<ConsultantPageRecipient, "consultantId" | "name" | "unread">;

export function useConversationSelection(people: Recipient[], initialId?: string | null) {
  const first = people.find((person) => person.unread) ?? people[0];
  const [chosen, choose] = useState(
    () =>
      people.find((person) => person.unread)?.consultantId ??
      people.find((person) => person.consultantId === initialId)?.consultantId ??
      first?.consultantId,
  );
  const selected = people.find((person) => person.consultantId === chosen) ?? first;
  // Keep the chosen conversation when polling clears its unread marker.
  useEffect(() => {
    if (selected?.consultantId !== chosen) choose(selected?.consultantId);
  }, [selected?.consultantId, chosen]);
  return [selected, choose] as const;
}

function RecipientName({ person }: { person: Recipient }) {
  const { t } = useLingui();
  return (
    <>
      <span className="consultant-recipient-name">{person.name}</span>
      {person.unread ? (
        <span className="consultant-recipient-unread" role="img" aria-label={t`Unread questions`} />
      ) : null}
    </>
  );
}

export function ConsultantConversationChoice({
  people,
  selected,
  onSelect,
}: {
  people: Recipient[];
  selected: Recipient;
  onSelect: (id: string) => void;
}) {
  const { t } = useLingui();
  if (people.length < 2) return null;
  if (people.length <= 3)
    return (
      <fieldset className="consultant-conversation-picker" aria-label={t`Consultant conversation`}>
        {people.map((person) => (
          <button
            key={person.consultantId}
            type="button"
            aria-pressed={selected.consultantId === person.consultantId}
            title={person.name}
            onClick={() => onSelect(person.consultantId)}
          >
            <RecipientName person={person} />
          </button>
        ))}
      </fieldset>
    );
  return (
    <div className="consultant-conversation-dropdown">
      <DropdownMenu>
        <DropdownMenuTrigger
          className="consultant-conversation-trigger"
          aria-label={t`Consultant conversation`}
        >
          <RecipientName person={selected} />
          <ChevronDown size={14} aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {people.map((person) => (
            <DropdownMenuItem
              key={person.consultantId}
              onClick={() => onSelect(person.consultantId)}
            >
              <RecipientName person={person} />
              {selected.consultantId === person.consultantId ? (
                <Check size={14} aria-hidden="true" />
              ) : null}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
