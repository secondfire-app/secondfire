import type { KoalaExamAnswer, KoalaExamQuestion, KoalaLessonExamVerdict } from "@rakazo/core";
import { koalaLessonExamVerdict, scoreKoalaExam } from "@rakazo/core";
import type {
  KoalaApprovalChannel,
  KoalaLessonView,
  KoalaPracticeScope,
  PrismaClient,
} from "@rakazo/db";
import {
  activateKoalaLesson,
  getKoalaLesson,
  koalaCheckLessonText,
  recordKoalaLessonChecks,
} from "@rakazo/db";

/**
 * Koala fork, memoria fase 5 blocco C: confirming a lesson. The authorized person's yes is not
 * enough for a lesson meant for everyone: first the check in code must find no client data,
 * then the exam on held-out questions must show it worsens nothing (correct answers, citation
 * precision, serious errors). Otherwise it stays proposed and the reason is kept on it.
 */
export type KoalaLessonExam = {
  /** The exam's questions; only those kept apart (holdout) are used. */
  questions: readonly KoalaExamQuestion[];
  /** The same chain the answers use, with these lessons followed. */
  answer: (question: KoalaExamQuestion, lessons: readonly string[]) => Promise<KoalaExamAnswer>;
};

export type KoalaLessonConfirmation =
  | { status: "active"; lesson: KoalaLessonView; exam?: KoalaLessonExamVerdict }
  | {
      status: "proposed";
      lesson: KoalaLessonView;
      reasons: string[];
      exam?: KoalaLessonExamVerdict;
    };

export const KOALA_LESSON_NO_EXAM =
  "Esame non disponibile: senza domande tenute da parte la lezione resta proposta.";

async function runExam(exam: KoalaLessonExam, lesson: string): Promise<KoalaLessonExamVerdict> {
  const questions = exam.questions.filter((question) => question.holdout);
  const answers = async (lessons: readonly string[]) => {
    const out: KoalaExamAnswer[] = [];
    for (const question of questions) out.push(await exam.answer(question, lessons));
    return out;
  };
  return koalaLessonExamVerdict(
    scoreKoalaExam(questions, await answers([])),
    scoreKoalaExam(questions, await answers([lesson])),
  );
}

export async function koalaConfirmLesson(
  deps: { prisma: PrismaClient },
  scope: KoalaPracticeScope,
  lessonId: string,
  input: { channel: KoalaApprovalChannel; exam?: KoalaLessonExam },
): Promise<KoalaLessonConfirmation> {
  const lesson = await getKoalaLesson(deps.prisma, scope, lessonId);
  if (lesson.status !== "proposed")
    return { status: "proposed", lesson, reasons: [`La lezione è già ${lesson.status}.`] };
  if (lesson.scope === "common") {
    // The company's data may have grown since it was proposed: the check runs again.
    const privacy = await koalaCheckLessonText(deps.prisma, scope.spaceId, lesson.content);
    if (!privacy.clean) {
      await recordKoalaLessonChecks(deps.prisma, scope, lessonId, { privacy });
      return {
        status: "proposed",
        lesson: await getKoalaLesson(deps.prisma, scope, lessonId),
        reasons: [`Porta dati di un cliente (${privacy.reasons.join(", ")}): non vale per tutti.`],
      };
    }
    if (!input.exam?.questions.some((question) => question.holdout)) {
      await recordKoalaLessonChecks(deps.prisma, scope, lessonId, {
        privacy,
        exam: { passed: false, reason: KOALA_LESSON_NO_EXAM, numbers: {} },
      });
      return {
        status: "proposed",
        lesson: await getKoalaLesson(deps.prisma, scope, lessonId),
        reasons: [KOALA_LESSON_NO_EXAM],
      };
    }
    const verdict = await runExam(input.exam, lesson.content);
    await recordKoalaLessonChecks(deps.prisma, scope, lessonId, {
      privacy,
      exam: {
        passed: verdict.passed,
        reason: verdict.passed
          ? "Nessun peggioramento sulle domande tenute da parte."
          : verdict.reasons.join(" "),
        numbers: { senza: verdict.baseline, con: verdict.candidate },
      },
    });
    if (!verdict.passed)
      return {
        status: "proposed",
        lesson: await getKoalaLesson(deps.prisma, scope, lessonId),
        reasons: verdict.reasons,
        exam: verdict,
      };
    return {
      status: "active",
      lesson: await activateKoalaLesson(deps.prisma, scope, lessonId, input.channel),
      exam: verdict,
    };
  }
  return {
    status: "active",
    lesson: await activateKoalaLesson(deps.prisma, scope, lessonId, input.channel),
  };
}
