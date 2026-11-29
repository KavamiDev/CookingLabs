import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/app/_service/auth/session";
import { fetchLesson, type LessonLink } from "@/app/_service/lessons/service";
import { fetchLastAttempt, fetchQuizWithAnswers } from "@/app/_service/quizzes/queries";
import { CourseAccessDenied } from "@/components/course-access-denied";
import { Button } from "@/components/ui/button";
import { CompleteLessonButton } from "./complete-lesson-button";
import { ImportQuizForm } from "./import-quiz-form";
import { MissedQuestions } from "./qcm/missed-questions";
import { QuizPreview } from "./quiz-preview";

type LessonParams = Promise<{ id: string; lessonId: string }>;

export default function LessonPage({ params }: { params: LessonParams }) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-4 py-12 sm:px-6 sm:py-16">
      <Suspense fallback={<p className="text-muted-foreground">Chargement de la leçon...</p>}>
        <LessonDetails params={params} />
      </Suspense>
    </main>
  );
}

async function LessonDetails({ params }: { params: LessonParams }) {
  const user = await requireUser();
  const { id, lessonId } = await params;
  const lesson = await fetchLesson(id, lessonId);
  if (!lesson) {
    return (
      <>
        <CourseAccessDenied />
        <div>
          <Button asChild>
            <Link href="/cours">Retour à la liste des cours</Link>
          </Button>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="flex flex-col gap-2">
        <Link href={`/cours/${lesson.course.id}`} className="text-sm text-muted-foreground">
          ← {lesson.course.title}
        </Link>
        <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">
          {lesson.title}
        </h1>
        {user.role === "admin" && (
          <div>
            <Button asChild variant="outline" size="sm">
              <Link href={`/cours/${lesson.course.id}/lecons/${lesson.id}/modifier`}>
                Modifier la leçon
              </Link>
            </Button>
          </div>
        )}
      </div>

      {/* The API cleans this HTML with sanitize-html (no scripts, no onclick...) before sending it */}
      <article
        className="lesson-content"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: HTML is sanitized by the API
        dangerouslySetInnerHTML={{ __html: lesson.htmlContent }}
      />

      {/* Students mark the lesson as completed themselves (opening it is not enough) */}
      {user.role === "student" && !lesson.hasQuiz && (
        <CompleteLessonButton
          courseId={lesson.course.id}
          lessonId={lesson.id}
          completed={lesson.completed}
        />
      )}

      {/* With a quiz, passing it completes the lesson (the button above is not shown) */}
      {user.role === "student" && lesson.hasQuiz && (
        <StudentQuiz
          courseId={lesson.course.id}
          lessonId={lesson.id}
          completed={lesson.completed}
        />
      )}

      {user.role === "admin" && <AdminQuiz courseId={lesson.course.id} lessonId={lesson.id} />}

      <nav
        aria-label="Navigation entre les leçons"
        className="flex flex-col gap-3 border-t pt-6 sm:flex-row sm:justify-between"
      >
        <LessonButton
          courseId={lesson.course.id}
          lesson={lesson.previousLesson}
          label="Leçon précédente"
        />
        <LessonButton
          courseId={lesson.course.id}
          lesson={lesson.nextLesson}
          label="Leçon suivante"
        />
      </nav>
    </>
  );
}

// Quiz of the lesson for the admin: preview of the current quiz, and the import form
async function AdminQuiz({ courseId, lessonId }: { courseId: number; lessonId: number }) {
  const quiz = await fetchQuizWithAnswers(courseId, lessonId);
  return (
    <section aria-labelledby="quiz-heading" className="flex flex-col gap-4 border-t pt-6">
      <h2 id="quiz-heading" className="font-semibold text-lg">
        QCM de la leçon
      </h2>
      {quiz ? (
        <QuizPreview quiz={quiz} />
      ) : (
        <p className="text-muted-foreground">Cette leçon n'a pas encore de QCM.</p>
      )}
      <ImportQuizForm courseId={courseId} lessonId={lessonId} hasQuiz={quiz !== null} />
    </section>
  );
}

// Quiz of the lesson for a student: a link to take it, the failure of the last attempt with
// its wrong questions, or the success once passed (a success stays acquired)
async function StudentQuiz({
  courseId,
  lessonId,
  completed,
}: {
  courseId: number;
  lessonId: number;
  completed: boolean;
}) {
  // Only useful while the lesson is not completed: after a success, no failure is shown
  const lastAttempt = completed ? null : await fetchLastAttempt(courseId, lessonId);
  const failed = lastAttempt !== null && !lastAttempt.passed;
  const quizUrl = `/cours/${courseId}/lecons/${lessonId}/qcm`;

  return (
    <section aria-labelledby="student-quiz-heading" className="flex flex-col gap-3 border-t pt-6">
      <h2 id="student-quiz-heading" className="font-semibold text-lg">
        QCM de la leçon
      </h2>
      {completed && <p className="font-semibold text-green-700">✓ Leçon terminée : QCM réussi</p>}
      {!completed && !failed && (
        <p className="text-muted-foreground">Réussissez le QCM pour terminer cette leçon.</p>
      )}
      {failed && (
        <div className="flex flex-col gap-2 rounded-xl border border-red-200 bg-red-50 p-4">
          <p className="font-semibold text-red-700">
            <span aria-hidden="true">✗</span> QCM échoué : {lastAttempt.score} % à votre dernière
            tentative (seuil de réussite : {lastAttempt.passThreshold} %)
          </p>
          <MissedQuestions questions={lastAttempt.missedQuestions} />
          <p className="text-sm text-muted-foreground">
            Relisez la leçon ci-dessus, puis réessayez.
          </p>
        </div>
      )}
      <div>
        <Button asChild variant={completed ? "outline" : "default"}>
          <Link href={quizUrl}>
            {completed ? "Repasser le QCM" : failed ? "Réessayer le QCM" : "Passer le QCM"}
          </Link>
        </Button>
      </div>
    </section>
  );
}

// Link to the previous / next lesson, or nothing at the start / end of the course
function LessonButton({
  courseId,
  lesson,
  label,
}: {
  courseId: number;
  lesson: LessonLink | null;
  label: string;
}) {
  if (!lesson) {
    return <div />;
  }
  return (
    <Button
      asChild
      variant="outline"
      className="h-auto flex-col items-start whitespace-normal py-2"
    >
      <Link href={`/cours/${courseId}/lecons/${lesson.id}`}>
        <span className="text-xs text-muted-foreground">{label}</span>
        <span>{lesson.title}</span>
      </Link>
    </Button>
  );
}
