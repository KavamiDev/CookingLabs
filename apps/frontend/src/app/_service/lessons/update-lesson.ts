// Client Component call: the browser sends the new title and HTML to /api/... (same origin,
// cookie included). Not in service.ts, which is for Server Components only.

const MAX_SIZE = 1024 * 1024; // 1 MB, same limit as the API
const TOO_BIG = "Le contenu dépasse 1 Mo";

export type UpdateResult = { ok: true } | { ok: false; error: string };

// file: an optional .html file that replaces the HTML of the text area
export async function updateLesson(
  courseId: number,
  lessonId: number,
  title: string,
  htmlContent: string,
  file: File | null,
): Promise<UpdateResult> {
  // Checked here to answer before the upload. The API checks it again.
  // Blob.size: the size in bytes (an "é" takes 2 bytes in UTF-8), like the API counts it
  const size = file ? file.size : new Blob([htmlContent]).size;
  if (size > MAX_SIZE) {
    return { ok: false, error: TOO_BIG };
  }

  const body = new FormData();
  body.append("title", title);
  body.append("htmlContent", htmlContent);
  if (file) {
    body.append("file", file);
  }

  // No Content-Type header: the browser adds the multipart boundary itself
  const response = await fetch(`/api/courses/${courseId}/lessons/${lessonId}`, {
    method: "PATCH",
    body,
  });

  if (response.status === 413) {
    return { ok: false, error: TOO_BIG };
  }
  if (response.status === 400) {
    // The API explains in French what is wrong (a string, or a list for the title)
    const { message } = await response.json();
    return { ok: false, error: Array.isArray(message) ? message[0] : message };
  }
  if (!response.ok) {
    return { ok: false, error: "Impossible d'enregistrer la leçon" };
  }
  return { ok: true };
}
