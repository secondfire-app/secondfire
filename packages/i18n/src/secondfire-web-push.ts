const en = {
  closed: "Request closed",
  question: "{bot} asked you a question",
  approval: "{bot} needs your confirmation",
  completion: "{bot} finished a task",
  test: "Test notification",
  heading: "Web notifications",
  label: "On this device",
  active: "Active on this device",
  enable: "Enable",
  disable: "Turn off",
  send: "Send a test notification",
  home: "To receive notifications in Safari, tap Share, then Add to Home Screen. Open the site from its new icon.",
  denied:
    "Allow notifications for this site in your browser or device settings, then reopen the site.",
  error: "Could not update notifications. Try again.",
  sent: "Test sent",
};

const it: typeof en = {
  closed: "Richiesta chiusa",
  question: "{bot} ti ha fatto una domanda",
  approval: "{bot} ti chiede conferma",
  completion: "{bot} ha finito un lavoro",
  test: "Avviso di prova",
  heading: "Avvisi web",
  label: "Su questo dispositivo",
  active: "Attivi su questo dispositivo",
  enable: "Attiva",
  disable: "Disattiva",
  send: "Manda un avviso di prova",
  home: "Per ricevere gli avvisi, in Safari tocca Condividi, poi Aggiungi alla schermata Home. Apri la nuova icona.",
  denied:
    "Consenti gli avvisi per questo sito nelle impostazioni del browser o del dispositivo, poi riapri il sito.",
  error: "Impossibile aggiornare gli avvisi. Riprova.",
  sent: "Prova inviata",
};

const notices: Record<
  string,
  Pick<typeof en, "question" | "approval" | "completion" | "test" | "closed">
> = {
  de: {
    closed: "Anfrage geschlossen",
    question: "{bot} hat dir eine Frage gestellt",
    approval: "{bot} bittet um Bestätigung",
    completion: "{bot} hat eine Aufgabe erledigt",
    test: "Testbenachrichtigung",
  },
  ko: {
    closed: "요청이 종료되었습니다",
    question: "{bot}이 질문을 보냈습니다",
    approval: "{bot}이 확인을 요청합니다",
    completion: "{bot}이 작업을 완료했습니다",
    test: "테스트 알림",
  },
  tr: {
    closed: "İstek kapandı",
    question: "{bot} sana bir soru sordu",
    approval: "{bot} onayını bekliyor",
    completion: "{bot} bir işi tamamladı",
    test: "Test bildirimi",
  },
  hi: {
    closed: "अनुरोध बंद हो गया",
    question: "{bot} ने आपसे एक सवाल पूछा है",
    approval: "{bot} को आपकी पुष्टि चाहिए",
    completion: "{bot} ने एक काम पूरा किया",
    test: "परीक्षण सूचना",
  },
  "pt-BR": {
    closed: "Solicitação encerrada",
    question: "{bot} fez uma pergunta a você",
    approval: "{bot} pede sua confirmação",
    completion: "{bot} concluiu uma tarefa",
    test: "Notificação de teste",
  },
  "zh-CN": {
    closed: "请求已关闭",
    question: "{bot} 向你提了一个问题",
    approval: "{bot} 需要你确认",
    completion: "{bot} 已完成一项任务",
    test: "测试通知",
  },
  "zh-TW": {
    closed: "請求已關閉",
    question: "{bot} 向你提了一個問題",
    approval: "{bot} 需要你確認",
    completion: "{bot} 已完成一項工作",
    test: "測試通知",
  },
  es: {
    closed: "Solicitud cerrada",
    question: "{bot} te ha hecho una pregunta",
    approval: "{bot} pide tu confirmación",
    completion: "{bot} ha terminado una tarea",
    test: "Notificación de prueba",
  },
  ru: {
    closed: "Запрос закрыт",
    question: "{bot} задаёт вам вопрос",
    approval: "{bot} ждёт подтверждения",
    completion: "{bot} завершил задачу",
    test: "Тестовое уведомление",
  },
  fr: {
    closed: "Demande clôturée",
    question: "{bot} vous a posé une question",
    approval: "{bot} attend votre confirmation",
    completion: "{bot} a terminé une tâche",
    test: "Notification de test",
  },
  ar: {
    closed: "تم إغلاق الطلب",
    question: "طرح {bot} سؤالًا عليك",
    approval: "يطلب {bot} تأكيدك",
    completion: "أنهى {bot} مهمة",
    test: "إشعار تجريبي",
  },
  he: {
    closed: "הבקשה נסגרה",
    question: "יש לך שאלה מאת {bot}",
    approval: "{bot} ממתין לאישור שלך",
    completion: "{bot} סיים משימה",
    test: "התראת בדיקה",
  },
  id: {
    closed: "Permintaan ditutup",
    question: "{bot} mengajukan pertanyaan kepadamu",
    approval: "{bot} meminta konfirmasi",
    completion: "{bot} menyelesaikan tugas",
    test: "Notifikasi uji",
  },
  nl: {
    closed: "Verzoek gesloten",
    question: "{bot} heeft je een vraag gesteld",
    approval: "{bot} vraagt om bevestiging",
    completion: "{bot} heeft een taak voltooid",
    test: "Testmelding",
  },
  ja: {
    closed: "リクエストは終了しました",
    question: "{bot} から質問があります",
    approval: "{bot} が確認を求めています",
    completion: "{bot} が作業を完了しました",
    test: "テスト通知",
  },
  pl: {
    closed: "Prośba zamknięta",
    question: "{bot} ma do Ciebie pytanie",
    approval: "{bot} prosi o potwierdzenie",
    completion: "{bot} kończy zadanie",
    test: "Powiadomienie testowe",
  },
  th: {
    closed: "ปิดคำขอแล้ว",
    question: "{bot} ถามคำถามคุณ",
    approval: "{bot} ขอให้คุณยืนยัน",
    completion: "{bot} ทำงานเสร็จแล้ว",
    test: "การแจ้งเตือนทดสอบ",
  },
  uk: {
    closed: "Запит закрито",
    question: "{bot} має до вас запитання",
    approval: "{bot} очікує підтвердження",
    completion: "{bot} завершив завдання",
    test: "Тестове сповіщення",
  },
  vi: {
    closed: "Yêu cầu đã đóng",
    question: "{bot} đã đặt câu hỏi cho bạn",
    approval: "{bot} cần bạn xác nhận",
    completion: "{bot} đã hoàn thành một công việc",
    test: "Thông báo thử nghiệm",
  },
};

export function webPushCopy(locale?: string | null) {
  if (locale?.split("-")[0] === "it") return it;
  return { ...en, ...notices[locale ?? "en"] };
}
