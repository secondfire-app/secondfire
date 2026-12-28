import { useNow } from "@secondfire/chat-ui/hooks";
import type { LoginSummary } from "@secondfire/i18n/secondfire-freefall-actions";
import { remainingTime } from "@secondfire/i18n/secondfire-freefall-actions";
import { LockKeyhole } from "lucide-react";

export function SecondfireLoginSummary({ login }: { login: LoginSummary }) {
  const now = useNow(1000);
  return (
    <div className="flex min-w-0 flex-col gap-2 text-body text-foreground">
      <div className="flex items-center gap-1.5 text-label font-medium text-muted-foreground">
        <LockKeyhole size={14} aria-hidden />
        {login.heading} <bdi className="ms-auto break-all">{login.company}</bdi>
      </div>
      <div className="text-body-lg font-semibold">{login.title}</div>
      <dl className="divide-y divide-border rounded-lg border border-border px-3">
        {login.rows.map(([label, value]) => (
          <div
            key={label}
            className="flex min-w-0 flex-wrap justify-between gap-x-3 gap-y-0.5 py-2"
          >
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-all font-medium" dir="ltr">
              <bdi>{value}</bdi>
            </dd>
          </div>
        ))}
      </dl>
      <div className="text-label text-muted-foreground tabular-nums">
        {login.once} {remainingTime(login.expiresAt, now)}
      </div>
    </div>
  );
}
