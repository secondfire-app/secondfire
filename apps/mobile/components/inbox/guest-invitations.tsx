import type { KoalaGuestAppointmentNotice, KoalaGuestNotice } from "@rakazo/contracts";
import { guestAppointmentNoticeText } from "@rakazo/contracts";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { chatRpc } from "../../lib/inbox/chat-rpc";

function Invitation({
  spaceId,
  notice,
  onSaved,
}: {
  spaceId: string;
  notice: KoalaGuestNotice;
  onSaved: () => void;
}) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState<{ token: string; message: string } | null>(null);
  const [error, setError] = useState("");
  const title =
    notice.title || `Chat del ${new Date(notice.createdAt).toLocaleDateString("it-IT")}`;
  async function reinvite() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await chatRpc(spaceId, "koalaChats/reinviteGuest", {
        threadId: notice.threadId,
        userId: notice.userId,
        warningToken: warning?.token,
      });
      if (response.saved) onSaved();
      else if (response.warningToken)
        setWarning({
          token: response.warningToken,
          message:
            response.provenance === "unrecorded"
              ? "Per i messaggi più vecchi manca il registro degli strumenti usati. Conferma se vuoi condividere tutta la cronologia."
              : "La cronologia contiene risposte create con strumenti a cui l’ospite non ha accesso. Conferma per condividerle.",
        });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Invito non riuscito. Riprova.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <View style={{ padding: 12, gap: 6 }}>
      <Text>
        L’accesso di {notice.name} a «{title}» è sospeso. Puoi reinvitare l’ospite per nome. Potrà
        leggere anche la cronologia della chat.
      </Text>
      {warning && <Text>{warning.message}</Text>}
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => void reinvite()}>
        <Text>{warning ? "Conferma l’invito" : "Reinvita per nome"}</Text>
      </Pressable>
    </View>
  );
}

export function GuestInvitations({ spaceId }: { spaceId: string }) {
  const [notices, setNotices] = useState<KoalaGuestNotice[]>([]);
  useFocusEffect(
    useCallback(() => {
      let current = true;
      void chatRpc(spaceId, "koalaChats/guestNotices", {})
        .then((rows) => {
          if (current) setNotices(rows);
        })
        .catch(() => {
          if (current) setNotices([]);
        });
      return () => {
        current = false;
      };
    }, [spaceId]),
  );
  const notice = notices[0];
  return notice ? (
    <Invitation
      key={JSON.stringify([notice.threadId, notice.userId])}
      spaceId={spaceId}
      notice={notice}
      onSaved={() =>
        setNotices((rows) =>
          rows.filter((row) => row.threadId !== notice.threadId || row.userId !== notice.userId),
        )
      }
    />
  ) : null;
}

export function GuestAppointmentNotices({ spaceId }: { spaceId: string }) {
  const [notices, setNotices] = useState<KoalaGuestAppointmentNotice[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useFocusEffect(
    useCallback(() => {
      let current = true;
      void chatRpc(spaceId, "koalaAccess/guestAppointmentNotices", {})
        .then((rows) => {
          if (current) setNotices(rows);
        })
        .catch(() => {
          if (current) setNotices([]);
        });
      return () => {
        current = false;
      };
    }, [spaceId]),
  );
  const notice = notices[0];
  if (!notice) return null;
  async function dismiss(id: string) {
    setBusy(true);
    setError("");
    try {
      await chatRpc(spaceId, "koalaAccess/guestAppointmentNoticeRead", { noticeId: id });
      setNotices((rows) => rows.filter((row) => row.id !== id));
    } catch {
      setError("L’avviso è ancora aperto. Riprova.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ padding: 12, gap: 6 }}>
      <Text>{guestAppointmentNoticeText(notice)}</Text>
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => void dismiss(notice.id)}>
        <Text>Ho letto</Text>
      </Pressable>
    </View>
  );
}
