// Progress of one student in one course, computed from the lessons (in course order)
// and the ids of the lessons this student marked as completed
export type CourseProgress = {
  totalLessons: number;
  completedLessons: number;
  // First lesson not completed yet (null when the course is finished or has no lesson)
  resumeLessonId: number | null;
};

export function summarizeProgress(
  orderedLessonIds: number[],
  completedLessonIds: Set<number>,
): CourseProgress {
  const notCompleted = orderedLessonIds.filter((id) => !completedLessonIds.has(id));
  return {
    totalLessons: orderedLessonIds.length,
    completedLessons: orderedLessonIds.length - notCompleted.length,
    resumeLessonId: notCompleted[0] ?? null,
  };
}

// Lessons whose quiz this student failed: at least one attempt, and none passed.
// A success stays acquired: a failed attempt after a success does not count.
export function failedQuizLessonIds(
  attempts: { lessonId: number; passed: boolean }[],
): Set<number> {
  const attempted = new Set(attempts.map((attempt) => attempt.lessonId));
  const passed = new Set(
    attempts.filter((attempt) => attempt.passed).map((attempt) => attempt.lessonId),
  );
  return new Set([...attempted].filter((lessonId) => !passed.has(lessonId)));
}
