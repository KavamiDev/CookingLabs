import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/app/_service/auth/session";
import { fetchLesson } from "@/app/_service/lessons/service";
import { fetchQuizToTake } from "@/app/_service/quizzes/queries";
import { CourseAccessDenied } from "@/components/course-access-denied";
import { Button } from "@/components/ui/button";
import { TakeQuizForm } from "./take-quiz-form";

type QuizParams = Promise<{ id: string; lessonId: string }>;

export default function QuizPage({ params }: { params: QuizParams }) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-4 py-12 sm:px-6 sm:py-16">
      <Suspense fallback={<p className="text-muted-foreground">Chargement du QCM...</p>}>
        <QuizDetails params={params} />
      </Suspense>
    </main>
  );
}

async function QuizDetails({ params }: { params: QuizParams }) {
  const user = await requireUser();
  const { id, lessonId } = await params;
  // Same access rule as the lesson: null when the course is not open to the student's groups
  const lesson = await fetchLesson(id, lessonId);
  if (!lesson) {
    return <CourseAccessDenied />;
  }

  const lessonUrl = `/cours/${lesson.course.id}/lecons/${lesson.id}`;
  const quiz = await fetchQuizToTake(lesson.course.id, lesson.id);
  if (!quiz || user.role !== "student") {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-muted-foreground">
          {quiz ? "Le QCM est réservé aux élèves." : "Cette leçon n'a pas de QCM."}
        </p>
        <div>
          <Button asChild>
            <Link href={lessonUrl}>Revenir à la leçon</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-col gap-2">
        <Link href={lessonUrl} className="text-sm text-muted-foreground">
          ← {lesson.title}
        </Link>
        <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">
          {quiz.title ?? `QCM : ${lesson.title}`}
        </h1>
        <p className="text-muted-foreground">
          {quiz.questions.length} question{quiz.questions.length > 1 ? "s" : ""} · seuil de réussite
          : {quiz.passThreshold} %{quiz.passed && " · déjà réussi"}
        </p>
      </div>
      <TakeQuizForm
        courseId={lesson.course.id}
        lessonId={lesson.id}
        quiz={quiz}
        nextLesson={lesson.nextLesson}
      />
    </>
  );
}
