import { Button, Switch } from "@secondfire/ui-web";
import { useEffect, useId, useState } from "react";
import type { JohnnyWatch } from "./johnny-client.js";
import { johnnyRequest, useJohnnyRead } from "./johnny-client.js";

type Phase = "received" | "offline" | "working" | "silent";
export type Lesson = { id: string; createdAt: string };
export type JohnnyState = {
  phase: Phase;
  note?: string | null;
  offlineIn?: number;
  silentIn?: number;
};
type ChatStatus = {
  state: JohnnyState | null;
  canFollow: boolean;
  followed: boolean;
  reviewEnabled: boolean;
  lessons: Lesson[];
};

const labels: Record<Phase, string> = {
  received: "Johnny ha ricevuto il messaggio",
  offline: "Johnny non è collegato ora",
  working: "Johnny sta lavorando…",
  silent: "Johnny non ha ancora risposto",
};

export function ReviewNotice() {
  return (
    <p className="text-sm text-muted-foreground" role="status">
      Johnny può leggere questa chat per la revisione sperimentale.
    </p>
  );
}

export function StatusLine({ state }: { state?: JohnnyState | null }) {
  const [expired, setExpired] = useState<{ state: JohnnyState; phase: Phase }>();
  useEffect(() => {
    if (!state) return;
    const timeout = state.phase === "received" ? state.offlineIn : state.silentIn;
    if (timeout == null) return;
    const phase = state.phase === "received" ? "offline" : "silent";
    const timer = setTimeout(() => setExpired({ state, phase }), timeout);
    return () => clearTimeout(timer);
  }, [state]);
  if (!state) return null;
  const phase = expired && expired.state === state ? expired.phase : state.phase;
  return (
    <p
      role="status"
      className="text-sm text-muted-foreground"
      title={phase === "offline" ? "Il messaggio resta in coda." : undefined}
    >
      {phase === "working" && state.note ? `Johnny: ${state.note}` : labels[phase]}
    </p>
  );
}

export function LessonButtons({
  lessons,
  saving,
  approve,
}: {
  lessons: Lesson[];
  saving: boolean;
  approve: (id: string) => void;
}) {
  return lessons.map(({ id, createdAt }) => (
    <Button
      key={id}
      size="sm"
      variant="text"
      className="self-start"
      disabled={saving}
      onClick={() => approve(id)}
    >
      Conferma insegnamento del{" "}
      {new Date(createdAt).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" })}
    </Button>
  ));
}

export default function JohnnyStatus({
  spaceId,
  threadId,
  watch,
}: {
  spaceId: string;
  threadId: string;
  watch: JohnnyWatch;
}) {
  const target = { kind: "native", id: threadId };
  const followId = useId();
  const read = useJohnnyRead<ChatStatus>(spaceId, "johnny/status", watch, target);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const data = read.data;
  if (
    !data ||
    (!data.state &&
      !data.followed &&
      !data.canFollow &&
      !data.reviewEnabled &&
      !data.lessons.length)
  )
    return null;

  async function save(path: string, method: "PUT" | "POST", value?: unknown) {
    setSaving(true);
    setError(undefined);
    try {
      await johnnyRequest(spaceId, path, method, value);
      await read.refetch();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="pointer-events-auto grid gap-1 bg-background px-4 pb-2">
      {(data.followed || data.canFollow) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            {data.canFollow && (
              <Switch
                id={followId}
                checked={data.followed}
                disabled={saving}
                onCheckedChange={(enabled) =>
                  void save("johnny/follow", "PUT", { ...target, enabled })
                }
              />
            )}
            {data.canFollow ? (
              <label htmlFor={followId}>Johnny segue questa chat</label>
            ) : (
              "Johnny segue questa chat"
            )}
          </div>
        </div>
      )}
      {data.reviewEnabled && <ReviewNotice />}
      <StatusLine state={data.state} />
      <LessonButtons
        lessons={data.lessons}
        saving={saving}
        approve={(id) => void save(`johnny/lessons/${id}/approve`, "POST")}
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
