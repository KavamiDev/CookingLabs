import { readFileSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";

// Accounts and group created by apps/backend/prisma/seed.ts
const ADMIN = "admin@cookinglabs.local";
const STUDENT = "test@cookinglabs.local";
const PASSWORD = "azerty974";
const TEST_GROUP = "Groupe de test";

// Quiz offered to the admins (3 questions, threshold 70 %)
const TEMPLATE = readFileSync("public/modele-qcm.json");

async function login(page: Page, email: string) {
  await page.goto("/connexion");
  // The form only works once React is loaded
  await page.waitForLoadState("networkidle");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL("/cours");
}

// The admin creates a course of 2 lessons, imports the template quiz on the first one
// and opens the course to the test student's group
async function createCourseWithQuiz(page: Page, title: string) {
  const created = await page.request.post("/api/courses", { data: { title } });
  expect(created.status()).toBe(201);
  const courseId: number = (await created.json()).id;

  const lessonIds: number[] = [];
  for (const lessonTitle of ["Pâte brisée", "Fonçage"]) {
    const imported = await page.request.post(`/api/courses/${courseId}/lessons/import`, {
      multipart: {
        title: lessonTitle,
        file: { name: "lecon.html", mimeType: "text/html", buffer: Buffer.from("<p>Cours</p>") },
      },
    });
    expect(imported.status()).toBe(201);
    lessonIds.push((await imported.json()).id);
  }

  const quiz = await page.request.post(
    `/api/courses/${courseId}/lessons/${lessonIds[0]}/quiz/import`,
    { multipart: { file: { name: "qcm.json", mimeType: "application/json", buffer: TEMPLATE } } },
  );
  expect(quiz.status()).toBe(201);

  const groups: { id: number; name: string }[] = await (
    await page.request.get("/api/groups")
  ).json();
  const testGroup = groups.find((group) => group.name === TEST_GROUP);
  const opened = await page.request.put(`/api/groups/${testGroup?.id}/courses/${courseId}`);
  expect(opened.status()).toBe(204);
  return { courseId, quizLessonId: lessonIds[0] };
}

// The student checks these choices, then sends the answers
async function answer(page: Page, choices: { radio?: string[]; checkbox?: string[] }) {
  for (const name of choices.radio ?? []) {
    await page.getByRole("radio", { name, exact: true }).check();
  }
  for (const name of choices.checkbox ?? []) {
    await page.getByRole("checkbox", { name, exact: true }).check();
  }
  await page.getByRole("button", { name: "Valider mes réponses" }).click();
}

test("a student fails the quiz, sees the wrong question, tries again and passes", async ({
  page,
  browser,
}) => {
  // Unique title: the tests can reuse an API started with the development database
  const courseTitle = `Cours QCM élève ${Date.now()}`;
  await login(page, ADMIN);
  const { courseId, quizLessonId } = await createCourseWithQuiz(page, courseTitle);

  const studentContext = await browser.newContext();
  const student = await studentContext.newPage();
  // visible: Next keeps the previous page hidden in the DOM
  const visible = (locator: Locator) => locator.filter({ visible: true });

  try {
    await login(student, STUDENT);
    await student.goto(`/cours/${courseId}/lecons/${quizLessonId}`);
    const quizSection = visible(student.locator("section").filter({ hasText: "QCM de la leçon" }));
    await expect(
      quizSection.getByText("Réussissez le QCM pour terminer cette leçon."),
    ).toBeVisible();
    // With a quiz, no "Marquer comme terminée" button
    await expect(student.getByRole("button", { name: "Marquer comme terminée" })).toHaveCount(0);

    // First attempt: "Sel" is missing on question 2, so 2 right answers out of 3 = 66 % < 70 %
    await quizSection.getByRole("link", { name: "Passer le QCM" }).click();
    await expect(student).toHaveURL(`/cours/${courseId}/lecons/${quizLessonId}/qcm`);
    await student.waitForLoadState("networkidle");
    await answer(student, {
      radio: ["Farine T55", "Pour qu'elle se rétracte moins à la cuisson"],
      checkbox: ["Farine", "Beurre"],
    });
    const result = visible(student.getByRole("status"));
    await expect(result).toContainText("66 %");
    await expect(result).toContainText("2 bonnes réponses sur 3 · seuil de réussite : 70 %");
    await expect(result).toContainText("Échoué");
    // The wrong question is shown, never its right answers
    await expect(result).toContainText(
      "Question 2 : Quels ingrédients entrent dans une pâte brisée ?",
    );
    await expect(result).not.toContainText("Question 1 :");
    await expect(student.getByRole("link", { name: "Leçon suivante" })).toHaveCount(0);

    // "Réessayer" empties the form on the same page
    await student.getByRole("button", { name: "Réessayer" }).click();
    await expect(student.getByRole("checkbox", { name: "Beurre", exact: true })).not.toBeChecked();

    // Back to the lesson: the failure and the wrong question are shown there too
    await student.goto(`/cours/${courseId}/lecons/${quizLessonId}/qcm`);
    await student.waitForLoadState("networkidle");
    await answer(student, {
      radio: ["Farine T55", "Pour qu'elle se rétracte moins à la cuisson"],
      checkbox: ["Farine", "Beurre"],
    });
    await expect(result).toContainText("Échoué");
    await student.getByRole("link", { name: "Revoir la leçon" }).click();
    await expect(quizSection.getByText("QCM échoué : 66 %")).toBeVisible();
    await expect(
      quizSection.getByText("Question 2 : Quels ingrédients entrent dans une pâte brisée ?"),
    ).toBeVisible();

    // The list of lessons of the course flags the failed quiz, with a text
    await student.goto(`/cours/${courseId}`);
    const lessons = visible(student.getByRole("listitem"));
    await expect(lessons.filter({ hasText: "Pâte brisée" })).toContainText("QCM échoué");
    await expect(lessons.filter({ hasText: "Fonçage" })).not.toContainText("QCM échoué");
    await student.goto(`/cours/${courseId}/lecons/${quizLessonId}`);

    // New attempt: everything right
    await quizSection.getByRole("link", { name: "Réessayer le QCM" }).click();
    await student.waitForLoadState("networkidle");
    await answer(student, {
      radio: ["Farine T55", "Pour qu'elle se rétracte moins à la cuisson"],
      checkbox: ["Farine", "Beurre", "Sel"],
    });
    await expect(result).toContainText("100 %");
    await expect(result).toContainText("Réussi : la leçon est terminée.");

    await student.getByRole("link", { name: "Leçon suivante" }).click();
    await expect(visible(student.getByRole("heading", { name: "Fonçage" }))).toBeVisible();

    // The progress of the course went up, and the failure flag is gone
    await student.goto(`/cours/${courseId}`);
    await expect(student.getByText("50 % · 1 leçon sur 2")).toBeVisible();
    await expect(lessons.filter({ hasText: "Pâte brisée" })).toContainText("Terminée");
    await expect(lessons.filter({ hasText: "Pâte brisée" })).not.toContainText("QCM échoué");
    await student.goto(`/cours/${courseId}/lecons/${quizLessonId}`);
    await expect(quizSection.getByText("✓ Leçon terminée : QCM réussi")).toBeVisible();
    await expect(quizSection.getByText("QCM échoué")).toHaveCount(0);
  } finally {
    await studentContext.close();
    // Useful when the tests reuse an API already started with the development database
    await page.request.delete(`/api/courses/${courseId}`);
  }
});
