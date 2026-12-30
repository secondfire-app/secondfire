import { useLingui } from "@lingui/react/macro";
import type { BlockChange } from "@secondfire/i18n/blocked-numbers";
import { blockCopy, blockRows, changesFor, visibleBlocks } from "@secondfire/i18n/blocked-numbers";
import { Button, Input, SectionHeading } from "@secondfire/ui-web";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, Plus } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { Notice } from "../../../components/Notice";
import {
  SettingsGroup,
  SettingsListRow,
  SettingsRow,
} from "../../../components/settings/SettingsRows";
import { useSave, useSpaceQueries } from "../../../lib/query/query";
import { NumberPurchase } from "./SecondfireNumberPurchase";

export function BlockLink({ open }: { open: () => void }) {
  const { i18n } = useLingui();
  const access = useQuery(useSpaceQueries().spaceSettings.blockAccess.queryOptions());
  return (
    <>
      <NumberPurchase />
      {access.data ? (
        <SettingsGroup>
          <SettingsListRow label={blockCopy(i18n.locale).title} onClick={open} />
        </SettingsGroup>
      ) : null}
    </>
  );
}
export function BlockPage({ back }: { back: () => void }) {
  const { i18n } = useLingui();
  const c = blockCopy(i18n.locale);
  const read = useSpaceQueries().spaceSettings.blockedNumbers.queryOptions();
  const { data, error, refetch } = useQuery({ ...read, gcTime: 0 });
  const [query, search] = useState("");
  const [adding, add] = useState(false);
  const [number, setNumber] = useState("");
  const [name, setName] = useState("");
  const [confirmation, confirm] = useState<BlockChange>();
  const [notice, setNotice] = useState("");
  function clear() {
    add(false);
    setName("");
    setNumber("");
    confirm(undefined);
  }
  const change = useSave({
    sensitive: true,
    stale: [read.queryKey],
    failed: c.failed,
    save: (input: BlockChange, rpc) => rpc.spaceSettings.changeBlock(input),
    onSaved: (result) => {
      confirm(undefined);
      setNotice(result === "changed" ? "" : c[result]);
      if (result !== "invalid" && result !== "prefix") {
        clear();
        search("");
      }
    },
  });
  const rows = data ? blockRows(data) : [];
  const { items, searchable } = visibleBlocks(rows, query);
  const button = confirmation && c.actionLabel(confirmation);
  const shown =
    confirmation &&
    "version" in confirmation &&
    rows.find((row) => row.version === confirmation.version)?.display;
  return (
    <div className="space-y-4">
      <Button size="sm" variant="ghost" onClick={back}>
        <ChevronLeft />
        {c.back}
      </Button>
      <div className="flex items-center justify-between gap-2">
        <SectionHeading variant="heading">{c.title}</SectionHeading>
        {data?.manage && !adding && (
          <Button size="sm" variant="secondary" onClick={() => add(true)}>
            <Plus />
            {c.add}
          </Button>
        )}
      </div>
      {error ? (
        <Button variant="secondary" onClick={() => void refetch()}>
          {c.retry}
        </Button>
      ) : data === undefined ? (
        c.loading
      ) : (
        data && (
          <>
            <p className="text-body text-muted-foreground">{c.scope(data.spaceName)}</p>
            {notice && <Notice tone="error">{notice}</Notice>}
            {data.manage && adding && (
              <form
                className="space-y-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  confirm({ action: "add", number: number.trim(), name: name.trim() || null });
                }}
              >
                <Input
                  type="tel"
                  required
                  maxLength={48}
                  aria-label={c.number}
                  placeholder={c.number}
                  value={number}
                  onChange={(event) => setNumber(event.target.value)}
                />
                <Input
                  maxLength={120}
                  aria-label={c.name}
                  placeholder={c.name}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="ghost" onClick={clear}>
                    {c.cancel}
                  </Button>
                  <Button type="submit" disabled={!number.trim()}>
                    {c.block}
                  </Button>
                </div>
              </form>
            )}
            {searchable && (
              <Input
                type="search"
                aria-label={c.search}
                placeholder={c.search}
                value={query}
                onChange={(event) => search(event.target.value)}
              />
            )}
            <SettingsGroup>
              {items.length ? (
                items.map((row) => (
                  <SettingsRow
                    key={row.version}
                    label={<span className="break-words">{row.name || row.display}</span>}
                    description={
                      <>
                        {row.name && (
                          <>
                            {row.display}
                            <br />
                          </>
                        )}
                        {c.detail(row)}
                      </>
                    }
                    control={
                      data.manage ? (
                        <div className="flex gap-1">
                          {changesFor(row).map((choice) => (
                            <Button
                              key={choice.action}
                              size="sm"
                              variant="ghost"
                              aria-label={`${c.actionLabel(choice)} ${row.display}`}
                              onClick={() => confirm(choice)}
                            >
                              {c.actionLabel(choice)}
                            </Button>
                          ))}
                        </div>
                      ) : null
                    }
                  />
                ))
              ) : (
                <SettingsRow label={rows.length ? c.none : c.empty} />
              )}
            </SettingsGroup>
            {data.manage && confirmation && button && (
              <ConfirmDialog
                title={`${button} ${shown || confirmation.number}?`}
                description={c.confirmation(confirmation)}
                confirmLabel={button}
                busy={change.pending}
                onConfirm={() => change.run(confirmation)}
                onCancel={() => confirm(undefined)}
              />
            )}
          </>
        )
      )}
    </div>
  );
}
