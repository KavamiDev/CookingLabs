"use client";
// The student answers the quiz: one radio button per choice for a "single" question,
// one checkbox per choice for a "multiple" question. The API computes the score.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type SubmitEvent, useEffect, useState } from "react";
import type { LessonLink } from "@/app/_service/lessons/service";
import type { AttemptResult, QuizToTake } from "@/app/_service/quizzes/service";
import { submitAttempt } from "@/app/_service/quizzes/submit-attempt";
import { Button } from "@/components/ui/button";
import { MissedQuestions } from "./missed-questions";

type TakeQuizFormProps = {
  courseId: number;
  lessonId: number;
  quiz: QuizToTake;
  nextLesson: LessonLink | null;
};

export function TakeQuizForm({ courseId, lessonId, quiz, nextLesson }: TakeQuizFormProps) {
  const router = useRouter();
  // For each question id, the ids of the checked choices
  const [checked, setChecked] = useState<Record<number, number[]>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [sending, setSending] = useState(false);

  // Next.js keeps a page the student leaves hidden in memory, with its state (React <Activity>).
  // Its effects are cleaned up when it is hidden: the form is emptied there, so coming back to
  // the quiz shows a new attempt and not the previous result.
  useEffect(() => {
    return () => {
      setChecked({});
      setErrors([]);
      setResult(null);
    };
  }, []);

  // "Réessayer": empties the form for a new attempt, on the same page
  function restart() {
    setChecked({});
    setErrors([]);
    setResult(null);
  }

  // Radio button: the new choice replaces the previous one. Checkbox: added or removed.
  function toggle(questionId: number, choiceId: number, single: boolean) {
    setChecked((previous) => {
      const current = previous[questionId] ?? [];
      if (single) {
        return { ...previous, [questionId]: [choiceId] };
      }
      const next = current.includes(choiceId)
        ? current.filter((id) => id !== choiceId)
        : [...current, choiceId];
      return { ...previous, [questionId]: next };
    });
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors([]);
    setSending(true);
    const answers = quiz.questions.map((question) => ({
      questionId: question.id,
      choiceIds: checked[question.id] ?? [],
    }));
    const response = await submitAttempt(courseId, lessonId, answers);
    setSending(false);
    if (!response.ok) {
      setErrors(response.errors);
      return;
    }
    setResult(response.result);
    // The lesson and course pages show the new progress
    router.refresh();
  }

  if (result) {
    const lessonUrl = `/cours/${courseId}/lecons/${lessonId}`;
    return (
      <section aria-labelledby="result-heading" className="flex flex-col gap-4">
        <h2 id="result-heading" className="font-heading text-2xl font-semibold">
          Votre résultat
        </h2>
        {/* role="status": the screen readers read the result as soon as it appears */}
        <div role="status" className="flex flex-col gap-1 rounded-xl bg-muted p-4">
          <p className="text-3xl font-bold">{result.score} %</p>
          <p>
            {result.correctCount} bonne{result.correctCount > 1 ? "s" : ""} réponse
            {result.correctCount > 1 ? "s" : ""} sur {result.totalQuestions} · seuil de réussite :{" "}
            {result.passThreshold} %
          </p>
          {result.passed ? (
            <p className="font-semibold text-green-700">Réussi : la leçon est terminée.</p>
          ) : (
            <p className="font-semibold text-red-700">
              Échoué : il faut au moins {result.passThreshold} %. Relisez la leçon et réessayez.
            </p>
          )}
          <MissedQuestions questions={result.missedQuestions} />
        </div>
        {result.passed ? (
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button asChild variant="outline">
              <Link href={lessonUrl}>Revenir à la leçon</Link>
            </Button>
            {nextLesson && (
              <Button asChild>
                <Link href={`/cours/${courseId}/lecons/${nextLesson.id}`}>Leçon suivante</Link>
              </Button>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button asChild variant="outline">
              <Link href={lessonUrl}>Revoir la leçon</Link>
            </Button>
            {/* A new attempt on the same page: the form is emptied */}
            <Button type="button" onClick={restart}>
              Réessayer
            </Button>
          </div>
        )}
      </section>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      {quiz.questions.map((question, index) => {
        const single = question.type === "single";
        return (
          // fieldset + legend: the screen readers announce the question with each choice
          <fieldset key={question.id} className="flex flex-col gap-2 rounded-xl border p-4">
            <legend className="px-1 font-medium">
              {index + 1}. {question.text}
            </legend>
            <p className="text-sm text-muted-foreground">
              {single ? "Une seule réponse" : "Plusieurs réponses possibles"}
            </p>
            {question.choices.map((choice) => (
              // The whole line is clickable: easier on a phone
              <label
                key={choice.id}
                className="flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-3 has-[:checked]:border-primary has-[:checked]:bg-muted"
              >
                <input
                  type={single ? "radio" : "checkbox"}
                  name={`question-${question.id}`}
                  className="size-5 shrink-0"
                  checked={(checked[question.id] ?? []).includes(choice.id)}
                  onChange={() => toggle(question.id, choice.id, single)}
                />
                {choice.text}
              </label>
            ))}
          </fieldset>
        );
      })}

      {errors.length > 0 && (
        <div role="alert" className="text-sm text-red-600">
          <ul className="list-disc pl-5">
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      )}

      <Button type="submit" size="lg" disabled={sending}>
        {sending ? "Envoi…" : "Valider mes réponses"}
      </Button>
    </form>
  );
}
