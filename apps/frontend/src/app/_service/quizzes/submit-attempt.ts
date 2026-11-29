// Client Component call: the browser sends the answers to /api/... (same origin, cookie included).
// Not in queries.ts, which is for Server Components only.
import type { AttemptResult } from "./service";

export type SubmittedAnswer = { questionId: number; choiceIds: number[] };

export type SubmitAttemptResult =
  | { ok: true; result: AttemptResult }
  | { ok: false; errors: string[] };

// Sends the checked choices: the API computes the score (the browser does not know the answers)
export async function submitAttempt(
  courseId: number,
  lessonId: number,
  answers: SubmittedAnswer[],
): Promise<SubmitAttemptResult> {
  try {
    const response = await fetch(`/api/courses/${courseId}/lessons/${lessonId}/quiz/attempts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers }),
    });
    if (response.ok) {
      return { ok: true, result: await response.json() };
    }
    if (response.status === 400) {
      // The API explains what is missing, question by question
      const { message } = await response.json();
      return { ok: false, errors: Array.isArray(message) ? message : [message] };
    }
    return { ok: false, errors: ["Impossible d'enregistrer vos réponses, réessayez."] };
  } catch {
    return { ok: false, errors: ["Impossible de joindre le serveur."] };
  }
}
