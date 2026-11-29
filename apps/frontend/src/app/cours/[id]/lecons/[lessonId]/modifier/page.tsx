import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/app/_service/auth/session";
import { fetchLesson } from "@/app/_service/lessons/service";
import { AccessDenied } from "@/components/access-denied";
import { EditLessonForm } from "./edit-lesson-form";

type EditParams = Promise<{ id: string; lessonId: string }>;

export default function EditLessonPage({ params }: { params: EditParams }) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-4 py-12 sm:px-6 sm:py-16">
      <Suspense fallback={<p className="text-muted-foreground">Chargement de la leçon...</p>}>
        <EditLesson params={params} />
      </Suspense>
    </main>
  );
}

// Admin only: a student who types the URL sees a message instead of the form
// (the API refuses the change anyway, with a 403)
async function EditLesson({ params }: { params: EditParams }) {
  const user = await requireUser();
  if (user.role !== "admin") {
    return <AccessDenied />;
  }
  const { id, lessonId } = await params;
  // The admin can read every course: never null here (404 page for an unknown lesson)
  const lesson = await fetchLesson(id, lessonId);
  if (!lesson) {
    return <AccessDenied />;
  }
  const lessonUrl = `/cours/${lesson.course.id}/lecons/${lesson.id}`;

  return (
    <>
      <div className="flex flex-col gap-2">
        <Link href={lessonUrl} className="text-sm text-muted-foreground">
          ← {lesson.title}
        </Link>
        <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">
          Modifier la leçon
        </h1>
      </div>
      {/* key: the form copies the lesson in its state. Next keeps this page in memory, so
          after a save the form restarts with the saved version instead of the old one. */}
      <EditLessonForm
        key={lesson.title + lesson.htmlContent}
        courseId={lesson.course.id}
        lessonId={lesson.id}
        initialTitle={lesson.title}
        initialHtml={lesson.htmlContent}
      />
    </>
  );
}
