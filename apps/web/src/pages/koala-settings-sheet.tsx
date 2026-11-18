/**
 * Koala: the settings on a phone as the second look draws them (17/11/2026, sheet 48): a sheet
 * that rises from the bottom, with a round X at the top left and «Settings» in the middle, and
 * one list of the product's own sections in groups. A row opens its section; a back key returns
 * to the list. On a wide screen the window stays as it is. The sections are the original's
 * (settings-nav.ts): the list only presents them, and a section the original adds later lands
 * in the last group.
 */

import { useLingui } from "@lingui/react/macro";
import { accountDisplay } from "@rakazo/core";
import { Button, DialogClose } from "@rakazo/ui-web";
import { ChevronLeft, ChevronRight, XIcon } from "lucide-react";
import type { ComponentType } from "react";
import { useState } from "react";
import { useUsageHint } from "../components/billing/PlanUsage";
import { useOrganizations } from "../lib/spaces/organizations";
import { KOALA_ORIGINAL_SPACE_NAME, useKoalaListPage } from "./shell/koala-look";

type NavItem = {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number; "aria-hidden"?: boolean }>;
};

/**
 * Whether the settings are drawn as the sheet (phone), and whether the list or a section shows.
 * Opened on «General» (the account menu's «Settings») the sheet starts on the list; opened on a
 * named section (a link to the models, the billing, a space) it starts on that section.
 */
export function useKoalaSettingsSheet(requested: string) {
  const phone = useKoalaListPage();
  const [list, setList] = useState(() => requested === "general");
  return {
    mark: phone ? (list ? ("list" as const) : ("section" as const)) : ("window" as const),
    list: phone && list,
    phone,
    enter: () => setList(false),
    back: () => setList(true),
  };
}

const GROUPS: Array<{ title: "preferences" | "agents" | "company" | null; ids: string[] }> = [
  { title: null, ids: ["general", "usage"] },
  { title: "preferences", ids: ["voice", "memory", "messaging"] },
  { title: "agents", ids: ["models", "confirmations", "vault", "wallet", "computer", "labs"] },
  { title: "company", ids: ["organization", "billing", "updates"] },
];

/** The list of the sections, in groups; «General» is the person's own row, as on sheet 48. */
export function KoalaSettingsList({
  items,
  name,
  email,
  disabled,
  closeLabel,
  onOpen,
}: {
  items: NavItem[];
  name: string;
  email?: string | null;
  disabled: boolean;
  closeLabel: string;
  onOpen: (id: string) => void;
}) {
  const { t } = useLingui();
  const usage = useUsageHint();
  const { organizations, activeOrganizationId } = useOrganizations();
  const company = organizations.find((item) => item.id === activeOrganizationId)?.name;
  const person = accountDisplay({ name, email: email ?? null }, t`You`);
  const known = new Set(GROUPS.flatMap((group) => group.ids));
  const titles = { preferences: t`Preferences`, agents: t`Agents`, company: t`Company` };
  const groups = GROUPS.map((group, index) => ({
    title: group.title ? titles[group.title] : null,
    items: [
      ...group.ids.flatMap((id) => items.filter((item) => item.id === id)),
      // A section the original adds later is never lost: it closes the last group.
      ...(index === GROUPS.length - 1 ? items.filter((item) => !known.has(item.id)) : []),
    ],
  })).filter((group) => group.items.length);
  const value = (id: string) =>
    id === "usage"
      ? usage
      : id === "organization" && company && company !== KOALA_ORIGINAL_SPACE_NAME
        ? company
        : null;
  return (
    <div data-koala-settings-list="">
      <div data-koala-settings-head="">
        <DialogClose
          aria-label={closeLabel}
          disabled={disabled}
          render={<Button variant="ghost" size="icon-sm" data-koala-glass="round" />}
        >
          <XIcon aria-hidden="true" />
        </DialogClose>
        <p data-koala-settings-title="">{t`Settings`}</p>
      </div>
      {groups.map((group) => (
        <section key={group.items[0]?.id} data-koala-settings-group="">
          {group.title ? <h3 data-koala-card-label="">{group.title}</h3> : null}
          <div data-koala-card-group="">
            {group.items.map((item) => {
              const Icon = item.icon;
              const shown = value(item.id);
              if (item.id === "general")
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-koala-card-row="general"
                    data-koala-row="card"
                    data-koala-settings-person=""
                    disabled={disabled}
                    aria-label={`${item.label}: ${person.label}`}
                    onClick={() => onOpen(item.id)}
                  >
                    <span data-koala-settings-initial="" aria-hidden="true">
                      {person.initial ?? "?"}
                    </span>
                    <span data-koala-card-row-label="">
                      <b>{person.label}</b>
                      {email && email !== person.label ? <small>{email}</small> : null}
                    </span>
                    <ChevronRight aria-hidden="true" data-koala-card-row-arrow="" />
                  </button>
                );
              return (
                <button
                  key={item.id}
                  type="button"
                  data-koala-card-row={item.id}
                  data-koala-row="card"
                  disabled={disabled}
                  onClick={() => onOpen(item.id)}
                >
                  <Icon aria-hidden={true} strokeWidth={1.75} />
                  <span data-koala-card-row-label="">{item.label}</span>
                  {shown ? <span data-koala-card-row-value="">{shown}</span> : null}
                  <ChevronRight aria-hidden="true" data-koala-card-row-arrow="" />
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

/** Back from a section to the list of the sections. */
export function KoalaSettingsBack({ disabled, onBack }: { disabled: boolean; onBack: () => void }) {
  const { t } = useLingui();
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      data-koala-glass="round"
      data-koala-settings-back=""
      aria-label={t`Back`}
      disabled={disabled}
      onClick={onBack}
    >
      <ChevronLeft aria-hidden="true" className="rtl:rotate-180" />
    </Button>
  );
}
