import { expect, type Locator, type Page, test } from "@playwright/test";

// Accounts and group created by apps/backend/prisma/seed.ts
const ADMIN = "admin@cookinglabs.local";
const STUDENT = "test@cookinglabs.local";
const PASSWORD = "azerty974";
const TEST_GROUP = "Groupe de test";

async function login(page: Page, email: string) {
  await page.goto("/connexion");
  // The form only works once React is loaded
  await page.waitForLoadState("networkidle");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL("/cours");
}

// The admin creates a course of one lesson and opens it to the test student's group
async function createCourseWithLesson(page: Page, title: string) {
  const created = await page.request.post("/api/courses", { data: { title } });
  expect(created.status()).toBe(201);
  const courseId: number = (await created.json()).id;

  const imported = await page.request.post(`/api/courses/${courseId}/lessons/import`, {
    multipart: {
      title: "Pâte brisée",
      file: {
        name: "lecon.html",
        mimeType: "text/html",
        buffer: Buffer.from("<p>Ancienne version</p>"),
      },
    },
  });
  expect(imported.status()).toBe(201);
  const lessonId: number = (await imported.json()).id;

  const groups: { id: number; name: string }[] = await (
    await page.request.get("/api/groups")
  ).json();
  const testGroup = groups.find((group) => group.name === TEST_GROUP);
  const opened = await page.request.put(`/api/groups/${testGroup?.id}/courses/${courseId}`);
  expect(opened.status()).toBe(204);
  return { courseId, lessonId };
}

test("the admin corrects a lesson and the student sees the new version", async ({
  page,
  browser,
}) => {
  // Unique title: the tests can reuse an API started with the development database
  await login(page, ADMIN);
  const { courseId, lessonId } = await createCourseWithLesson(
    page,
    `Cours à modifier ${Date.now()}`,
  );
  // visible: Next keeps the previous page hidden in the DOM
  const visible = (locator: Locator) => locator.filter({ visible: true });
  const article = visible(page.locator("article.lesson-content"));

  try {
    // The admin edits the title and the HTML in the text area, with a script that is removed
    await page.goto(`/cours/${courseId}/lecons/${lessonId}`);
    await visible(page.getByRole("link", { name: "Modifier la leçon" })).click();
    await expect(page).toHaveURL(`/cours/${courseId}/lecons/${lessonId}/modifier`);
    await page.waitForLoadState("networkidle");
    const main = visible(page.getByRole("main"));
    await expect(main.getByLabel("Contenu HTML")).toHaveValue("<p>Ancienne version</p>");
    await main.getByLabel("Titre de la leçon").fill("Pâte brisée (corrigée)");
    await main
      .getByLabel("Contenu HTML")
      .fill("<p>Nouvelle version</p><script>window.hacked = true</script>");
    await main.getByRole("button", { name: "Enregistrer" }).click();

    // Back on the lesson: the cleaned result
    await expect(page).toHaveURL(`/cours/${courseId}/lecons/${lessonId}`);
    await expect(
      visible(page.getByRole("heading", { name: "Pâte brisée (corrigée)" })),
    ).toBeVisible();
    await expect(article.getByText("Nouvelle version")).toBeVisible();
    await expect(article.locator("script")).toHaveCount(0);

    // The student reloads the lesson and sees the new version
    const studentContext = await browser.newContext();
    const student = await studentContext.newPage();
    try {
      await login(student, STUDENT);
      await student.goto(`/cours/${courseId}/lecons/${lessonId}`);
      const studentArticle = visible(student.locator("article.lesson-content"));
      await expect(studentArticle.getByText("Nouvelle version")).toBeVisible();
      await expect(student.getByRole("link", { name: "Modifier la leçon" })).toHaveCount(0);

      // A student who types the URL of the edit page does not get the form
      await student.goto(`/cours/${courseId}/lecons/${lessonId}/modifier`);
      await expect(student.getByLabel("Contenu HTML")).toHaveCount(0);
    } finally {
      await studentContext.close();
    }

    // The admin replaces the content with a .html file
    await visible(page.getByRole("link", { name: "Modifier la leçon" })).click();
    await page.waitForLoadState("networkidle");
    // The form starts again from the saved version
    await expect(main.getByLabel("Contenu HTML")).toHaveValue("<p>Nouvelle version</p>");
    await main.getByLabel(/remplacer le contenu par un fichier/).setInputFiles({
      name: "version-3.html",
      mimeType: "text/html",
      buffer: Buffer.from("<h2>Depuis le fichier</h2>"),
    });
    await main.getByRole("button", { name: "Enregistrer" }).click();
    await expect(article.getByRole("heading", { name: "Depuis le fichier" })).toBeVisible();
  } finally {
    // Useful when the tests reuse an API already started with the development database
    await page.request.delete(`/api/courses/${courseId}`);
  }
});
