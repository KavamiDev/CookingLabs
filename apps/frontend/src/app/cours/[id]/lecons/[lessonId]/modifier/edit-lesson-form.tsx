"use client";
// Form to edit a lesson (admins): its title and its HTML in a text area (no rich editor),
// or a new .html file that replaces the HTML

import { useRouter } from "next/navigation";
import { useState } from "react";
import { updateLesson } from "@/app/_service/lessons/update-lesson";
import { Button } from "@/components/ui/button";

type EditLessonFormProps = {
  courseId: number;
  lessonId: number;
  initialTitle: string;
  initialHtml: string;
};

export function EditLessonForm({
  courseId,
  lessonId,
  initialTitle,
  initialHtml,
}: EditLessonFormProps) {
  const router = useRouter();
  const [title, setTitle] = useState(initialTitle);
  const [htmlContent, setHtmlContent] = useState(initialHtml);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (title.trim() === "") {
      setError("Le titre est obligatoire");
      return;
    }

    setError("");
    setIsSaving(true);
    try {
      const result = await updateLesson(courseId, lessonId, title, htmlContent, file);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      // Back to the lesson: it shows the HTML as the API cleaned and saved it
      router.push(`/cours/${courseId}/lecons/${lessonId}`);
      router.refresh();
    } catch {
      setError("Impossible d'enregistrer la leçon");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1">
        Titre de la leçon
        <input
          className="rounded-lg border px-3 py-2"
          value={title}
          maxLength={200}
          required
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>

      <label className="flex flex-col gap-1">
        Contenu HTML
        <textarea
          className="min-h-80 rounded-lg border px-3 py-2 font-mono text-sm"
          value={htmlContent}
          // The text area is ignored when a file is chosen
          disabled={file !== null}
          onChange={(event) => setHtmlContent(event.target.value)}
        />
      </label>

      <label className="flex flex-col gap-1">
        Ou remplacer le contenu par un fichier HTML (1 Mo maximum)
        <input
          className="w-full min-w-0 rounded-lg border px-3 py-2"
          type="file"
          accept=".html,.htm"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
      </label>
      {file && (
        <p className="text-sm text-muted-foreground">
          Le fichier « {file.name} » remplacera le contenu ci-dessus.
        </p>
      )}

      <p className="text-sm text-muted-foreground">
        Le contenu est nettoyé à l'enregistrement (scripts et attributs dangereux retirés).
      </p>

      {error !== "" && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}

      <Button type="submit" disabled={isSaving}>
        {isSaving ? "Enregistrement..." : "Enregistrer"}
      </Button>
    </form>
  );
}
