import type { KoalaGuestAppointmentNotice, KoalaGuestNotice } from "@rakazo/contracts";
import { guestAppointmentNoticeText } from "@rakazo/contracts";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { chatRpc } from "../../lib/inbox/chat-rpc";

import { useSave } from "../../lib/query/query";

function Invitation({
  spaceId,
  notice,
  onSaved,
}: {
  spaceId: string;
  notice: KoalaGuestNotice;
  onSaved: () => void;
}) {
  const [warning, setWarning] = useState<{ token: string; message: string } | null>(null);
  const title =
    notice.title || `Chat del ${new Date(notice.createdAt).toLocaleDateString("it-IT")}`;
  const reinvite = useSave({
    target: { scope: "space", spaceId },
    save: (_, send) =>
      send("koalaChats/reinviteGuest", {
        threadId: notice.threadId,
        userId: notice.userId,
        warningToken: warning?.token,
      }),
    onSaved: (response) => {
      if (response.saved) onSaved();
      else if (response.warningToken)
        setWarning({
          token: response.warningToken,
          message:
            response.provenance === "unrecorded"
              ? "Per i messaggi più vecchi manca il registro degli strumenti usati. Conferma se vuoi condividere tutta la cronologia."
              : "La cronologia contiene risposte create con strumenti a cui l’ospite non ha accesso. Conferma per condividerle.",
        });
    },
  });
  return (
    <View style={{ padding: 12, gap: 6 }}>
      <Text>
        L’accesso di {notice.name} a «{title}» è sospeso. Puoi reinvitare l’ospite per nome. Potrà
        leggere anche la cronologia della chat.
      </Text>
      {warning && <Text>{warning.message}</Text>}
      {reinvite.error && (
        <Text accessibilityRole="alert">
          {reinvite.error.message || "Invito non riuscito. Riprova."}
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        disabled={reinvite.pending}
        onPress={() => reinvite.run()}
      >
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
  const dismiss = useSave({
    target: { scope: "space", spaceId },
    save: (id: string, send) => send("koalaAccess/guestAppointmentNoticeRead", { noticeId: id }),
    onSaved: (_, id) => setNotices((rows) => rows.filter((row) => row.id !== id)),
  });
  const notice = notices[0];
  if (!notice) return null;
  return (
    <View style={{ padding: 12, gap: 6 }}>
      <Text>{guestAppointmentNoticeText(notice)}</Text>
      {dismiss.error && <Text accessibilityRole="alert">L’avviso è ancora aperto. Riprova.</Text>}
      <Pressable
        accessibilityRole="button"
        disabled={dismiss.pending}
        onPress={() => dismiss.run(notice.id)}
      >
        <Text>Ho letto</Text>
      </Pressable>
    </View>
  );
}
