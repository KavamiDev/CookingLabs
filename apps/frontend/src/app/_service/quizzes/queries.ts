// Reads the quizzes. Server Components only: it reads the session cookie with cookies()
// from next/headers, so it must never be imported in a "use client" file.
import { throwApiError } from "@/app/_service/courses/service";
import { fetchWithSession } from "@/app/_service/fetch-with-session";
import type { LastAttempt, QuizToTake, QuizWithAnswers } from "./service";

// The quiz of a lesson with its right answers (admins only). null: the lesson has no quiz yet.
export async function fetchQuizWithAnswers(
  courseId: number,
  lessonId: number,
): Promise<QuizWithAnswers | null> {
  const response = await fetchWithSession(`/api/courses/${courseId}/lessons/${lessonId}/quiz`);
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    await throwApiError(response, "fetch quiz");
  }
  return response.json();
}

// The quiz of a lesson to answer it, without the right answers. null: the lesson has no quiz.
export async function fetchQuizToTake(
  courseId: number,
  lessonId: number,
): Promise<QuizToTake | null> {
  const response = await fetchWithSession(`/api/courses/${courseId}/lessons/${lessonId}/quiz/take`);
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    await throwApiError(response, "fetch quiz to take");
  }
  return response.json();
}

// The last attempt of the logged-in student, with its wrong questions (students only).
// null: no attempt yet.
export async function fetchLastAttempt(
  courseId: number,
  lessonId: number,
): Promise<LastAttempt | null> {
  const response = await fetchWithSession(
    `/api/courses/${courseId}/lessons/${lessonId}/quiz/attempts/last`,
  );
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    await throwApiError(response, "fetch last attempt");
  }
  return response.json();
}
