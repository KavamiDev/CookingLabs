import Link from "next/link";
import type { Lesson } from "@/app/_service/courses/service";

// Read-only list of the lessons of a course (students): each title opens the lesson,
// a check mark follows the lessons the student completed, a cross the failed quizzes.
// Always a text next to the symbol: the colour alone is not enough (colour blindness).
export function LessonsList({ courseId, lessons }: { courseId: number; lessons: Lesson[] }) {
  return (
    <div className="flex flex-col gap-4 border-t pt-6">
      <h2 className="font-semibold text-lg">Leçons</h2>
      {lessons.length === 0 ? (
        <p className="text-muted-foreground">Ce cours n'a pas encore de leçon.</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {lessons.map((lesson, index) => (
            <li key={lesson.id} className="flex items-center gap-2">
              <Link href={`/cours/${courseId}/lecons/${lesson.id}`} className="hover:underline">
                {index + 1}. {lesson.title}
              </Link>
              {lesson.completed && (
                <span className="text-sm text-green-700">
                  <span aria-hidden="true">✓</span> Terminée
                </span>
              )}
              {lesson.quizFailed && (
                <span className="text-sm font-medium text-red-700">
                  <span aria-hidden="true">✗</span> QCM échoué
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
