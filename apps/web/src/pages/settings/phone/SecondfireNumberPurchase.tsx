import { useLingui } from "@lingui/react/macro";
import { blockCopy } from "@secondfire/i18n/blocked-numbers";
import { Button } from "@secondfire/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { Notice } from "../../../components/Notice";
import { SettingsGroup, SettingsRow } from "../../../components/settings/SettingsRows";
import { useSave, useSpaceQueries } from "../../../lib/query/query";

/** Shown only to whoever tried to buy a number, once nobody could tell whether it was bought. */
export function NumberPurchase() {
  const { i18n } = useLingui();
  const c = blockCopy(i18n.locale);
  const read = useSpaceQueries().spaceSettings.numberPurchase.queryOptions();
  const { data } = useQuery(read);
  const [asking, ask] = useState(false);
  const [notice, setNotice] = useState<{ tone: "error" | "success"; text: string }>();
  const declare = useSave({
    sensitive: true,
    stale: [read.queryKey],
    failed: c.failed,
    save: (id: string, rpc) => rpc.spaceSettings.declareNumberAbsent({ id }),
    onSaved: (result) => {
      ask(false);
      setNotice(
        result === "closed"
          ? undefined
          : { tone: result === "found" ? "success" : "error", text: c[result] },
      );
    },
  });
  return (
    <>
      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      {data && (
        <SettingsGroup>
          <SettingsRow
            label={c.purchase}
            description={<span className="break-words">{c.look(data)}</span>}
          >
            <Button size="sm" variant="secondary" className="mt-2" onClick={() => ask(true)}>
              {c.absent}
            </Button>
          </SettingsRow>
        </SettingsGroup>
      )}
      {data && asking && (
        <ConfirmDialog
          title={`${c.absent}?`}
          description={c.twice}
          confirmLabel={c.absent}
          busy={declare.pending}
          onConfirm={() => declare.run(data.id)}
          onCancel={() => ask(false)}
        />
      )}
    </>
  );
}
