import { execSync } from "node:child_process";
import { type INestApplication, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import * as argon2 from "argon2";
import cookieParser from "cookie-parser";
import request from "supertest";
import { PrismaService } from "../src/prisma/prisma.service.js";

const PASSWORD = "bonmotdepasse";
const STUDENT_EMAIL = "eleve@test.local";
const ADMIN_EMAIL = "admin@test.local";
const ONE_MB = 1024 * 1024;

describe("PATCH /api/courses/:courseId/lessons/:lessonId (real PostgreSQL database)", () => {
  let database: StartedPostgreSqlContainer;
  let app: INestApplication;
  let prisma: PrismaService;
  let studentId: number;
  let courseId: number;
  let lessonId: number;

  async function createApp() {
    const { AppModule } = await import("../src/app.module.js");
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const nestApp = module.createNestApplication();
    // Same config as main.ts
    nestApp.setGlobalPrefix("api");
    nestApp.use(cookieParser());
    nestApp.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await nestApp.init();
    return nestApp;
  }

  async function loginAs(email: string) {
    const agent = request.agent(app.getHttpServer());
    await agent.post("/api/auth/login").send({ email, password: PASSWORD }).expect(200);
    return agent;
  }

  const lessonUrl = (course = courseId, lesson = lessonId) =>
    `/api/courses/${course}/lessons/${lesson}`;

  beforeAll(async () => {
    database = await new PostgreSqlContainer("postgres:17").start();
    process.env.DATABASE_URL = database.getConnectionUri();
    execSync("pnpm exec prisma migrate deploy", { env: process.env, stdio: "ignore" });

    const passwordHash = await argon2.hash(PASSWORD);
    prisma = new PrismaService();
    const student = await prisma.user.create({
      data: { email: STUDENT_EMAIL, passwordHash, activatedAt: new Date() },
    });
    studentId = student.id;
    await prisma.user.create({
      data: { email: ADMIN_EMAIL, passwordHash, activatedAt: new Date(), role: "admin" },
    });
  });

  beforeEach(async () => {
    app = await createApp();
    // A new course for each test: a first lesson, and the lesson to edit in position 2
    const course = await prisma.course.create({
      data: {
        title: "Tartes",
        lessons: { create: { title: "Intro", htmlContent: "<p>Intro</p>", position: 1 } },
      },
    });
    courseId = course.id;
    const lesson = await prisma.lesson.create({
      data: { courseId, title: "Pâte", htmlContent: "<p>Ancienne version</p>", position: 2 },
    });
    lessonId = lesson.id;
  });

  afterEach(async () => {
    await app?.close();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await database?.stop();
  });

  it("rejects a visitor (401) and a student (403), and changes nothing", async () => {
    await request(app.getHttpServer())
      .patch(lessonUrl())
      .field("title", "Piège")
      .field("htmlContent", "<p>x</p>")
      .expect(401);
    const student = await loginAs(STUDENT_EMAIL);
    await student
      .patch(lessonUrl())
      .field("title", "Piège")
      .field("htmlContent", "<p>x</p>")
      .expect(403);

    const saved = await prisma.lesson.findUniqueOrThrow({ where: { id: lessonId } });
    expect(saved).toMatchObject({ title: "Pâte", htmlContent: "<p>Ancienne version</p>" });
  });

  it("saves the title and the cleaned HTML, and returns them", async () => {
    const admin = await loginAs(ADMIN_EMAIL);
    const res = await admin
      .patch(lessonUrl())
      .field("title", "  La pâte brisée  ")
      .field("htmlContent", '<p onclick="steal()">Nouvelle version</p><script>steal()</script>')
      .expect(200);

    expect(res.body).toEqual({
      id: lessonId,
      title: "La pâte brisée",
      position: 2,
      htmlContent: "<p>Nouvelle version</p>",
    });
    // The student reads the new version
    const lesson = await prisma.lesson.findUniqueOrThrow({ where: { id: lessonId } });
    expect(lesson.htmlContent).toBe("<p>Nouvelle version</p>");
  });

  it("a .html file replaces the HTML of the text area", async () => {
    const admin = await loginAs(ADMIN_EMAIL);
    const res = await admin
      .patch(lessonUrl())
      .field("title", "Pâte")
      .field("htmlContent", "<p>Texte ignoré</p>")
      .attach("file", Buffer.from("<h2>Depuis le fichier</h2>"), "pâte.html")
      .expect(200);
    expect(res.body.htmlContent).toBe("<h2>Depuis le fichier</h2>");
  });

  it("keeps the position, the progress of the students and the quiz", async () => {
    await prisma.lessonProgress.create({ data: { userId: studentId, lessonId } });
    await prisma.quiz.create({ data: { lessonId, passThreshold: 70 } });

    const admin = await loginAs(ADMIN_EMAIL);
    await admin
      .patch(lessonUrl())
      .field("title", "Pâte v2")
      .field("htmlContent", "<p>v2</p>")
      .expect(200);

    const lesson = await prisma.lesson.findUniqueOrThrow({
      where: { id: lessonId },
      include: { quiz: true, progress: true },
    });
    expect(lesson.position).toBe(2);
    expect(lesson.quiz).not.toBeNull();
    expect(lesson.progress).toHaveLength(1);
  });

  it("answers 404 for a lesson of another course, or an unknown lesson", async () => {
    const other = await prisma.course.create({ data: { title: "Autre cours" } });
    const admin = await loginAs(ADMIN_EMAIL);
    await admin
      .patch(lessonUrl(other.id))
      .field("title", "Piège")
      .field("htmlContent", "<p>x</p>")
      .expect(404);
    await admin
      .patch(lessonUrl(courseId, 999_999))
      .field("title", "Piège")
      .field("htmlContent", "<p>x</p>")
      .expect(404);
    const saved = await prisma.lesson.findUniqueOrThrow({ where: { id: lessonId } });
    expect(saved.title).toBe("Pâte");
  });

  it("refuses with 400: empty after cleaning, no content, no title, not UTF-8, not .html", async () => {
    const admin = await loginAs(ADMIN_EMAIL);
    const send = () => admin.patch(lessonUrl()).field("title", "Pâte");

    const empty = await send().field("htmlContent", "<script>steal()</script>").expect(400);
    expect(empty.body.message).toBe("Le contenu est vide après nettoyage");
    const missing = await send().expect(400);
    expect(missing.body.message).toBe("Le contenu est obligatoire");
    await admin
      .patch(lessonUrl())
      .field("title", "  ")
      .field("htmlContent", "<p>x</p>")
      .expect(400);
    // "é" in Latin-1: not valid UTF-8
    const latin1 = await send()
      .attach("file", Buffer.from([0x3c, 0x70, 0x3e, 0xe9]), "a.html")
      .expect(400);
    expect(latin1.body.message).toBe("Le fichier doit être encodé en UTF-8");
    await send().attach("file", Buffer.from("<p>x</p>"), "a.txt").expect(400);

    const saved = await prisma.lesson.findUniqueOrThrow({ where: { id: lessonId } });
    expect(saved.htmlContent).toBe("<p>Ancienne version</p>");
  });

  it("accepts 1 MB, and refuses more (file: 413, text area: 400)", async () => {
    const admin = await loginAs(ADMIN_EMAIL);
    const html = (size: number) => `<p>${"a".repeat(size - 7)}</p>`;

    await admin
      .patch(lessonUrl())
      .field("title", "Pâte")
      .attach("file", Buffer.from(html(ONE_MB)), "a.html")
      .expect(200);
    await admin
      .patch(lessonUrl())
      .field("title", "Pâte")
      .attach("file", Buffer.from(html(ONE_MB + 1)), "a.html")
      .expect(413);
    await admin
      .patch(lessonUrl())
      .field("title", "Pâte")
      .field("htmlContent", html(ONE_MB + 1))
      .expect(400);
  });
});
