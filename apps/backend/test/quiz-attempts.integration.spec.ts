import { execSync } from "node:child_process";
import { type INestApplication, ValidationPipe } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { Test } from "@nestjs/testing";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import * as argon2 from "argon2";
import cookieParser from "cookie-parser";
import request from "supertest";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { PrismaExceptionFilter } from "../src/prisma/prisma-exception.filter.js";

const PASSWORD = "bonmotdepasse";
const ADMIN_EMAIL = "admin@test.local";
const OUTSIDER_EMAIL = "hors-groupe@test.local";

// The quiz of the lesson, as the student receives it
type TakeQuiz = {
  id: number;
  passed: boolean;
  questions: { id: number; text: string; choices: { id: number; text: string }[] }[];
};

describe("A student takes the quiz of a lesson (real PostgreSQL database)", () => {
  let database: StartedPostgreSqlContainer;
  let prisma: PrismaService;
  let app: INestApplication;
  let groupId: number;
  let courseId: number;
  let quizLessonId: number;
  let plainLessonId: number;
  let studentCount = 0;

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
    nestApp.useGlobalFilters(new PrismaExceptionFilter(nestApp.get(HttpAdapterHost).httpAdapter));
    await nestApp.init();
    return nestApp;
  }

  async function loginAs(email: string) {
    const agent = request.agent(app.getHttpServer());
    await agent.post("/api/auth/login").send({ email, password: PASSWORD }).expect(200);
    return agent;
  }

  // A new student of the group (each test starts without attempts)
  async function newStudent() {
    studentCount++;
    const email = `eleve${studentCount}@test.local`;
    const user = await prisma.user.create({
      data: { email, passwordHash: await argon2.hash(PASSWORD), activatedAt: new Date() },
    });
    await prisma.groupMember.create({ data: { groupId, userId: user.id } });
    return { userId: user.id, agent: await loginAs(email) };
  }

  const quizUrl = (lessonId = quizLessonId) => `/api/courses/${courseId}/lessons/${lessonId}/quiz`;

  // The ids of the choices, found by their text
  async function takeQuiz(agent: ReturnType<typeof request.agent>): Promise<TakeQuiz> {
    const res = await agent.get(`${quizUrl()}/take`).expect(200);
    return res.body;
  }
  function choiceId(quiz: TakeQuiz, text: string): number {
    for (const question of quiz.questions) {
      const choice = question.choices.find((item) => item.text === text);
      if (choice) {
        return choice.id;
      }
    }
    throw new Error(`No choice "${text}"`);
  }
  // Answers given as the texts of the checked choices, question by question
  function answersFor(quiz: TakeQuiz, checked: string[][]) {
    return quiz.questions.map((question, index) => ({
      questionId: question.id,
      choiceIds: checked[index].map((text) => choiceId(quiz, text)),
    }));
  }

  beforeAll(async () => {
    database = await new PostgreSqlContainer("postgres:17").start();
    process.env.DATABASE_URL = database.getConnectionUri();
    execSync("pnpm exec prisma migrate deploy", { env: process.env, stdio: "ignore" });

    prisma = new PrismaService();
    const passwordHash = await argon2.hash(PASSWORD);
    await prisma.user.create({
      data: { email: ADMIN_EMAIL, passwordHash, activatedAt: new Date(), role: "admin" },
    });
    await prisma.user.create({
      data: { email: OUTSIDER_EMAIL, passwordHash, activatedAt: new Date() },
    });

    const course = await prisma.course.create({ data: { title: "Pâtisserie" } });
    courseId = course.id;
    const group = await prisma.group.create({
      data: { name: "CAP 1", courses: { create: { courseId } } },
    });
    groupId = group.id;

    const quizLesson = await prisma.lesson.create({
      data: {
        courseId,
        title: "La pâte brisée",
        htmlContent: "<p>Farine</p>",
        position: 1,
        // 2 questions, threshold 70: 1 right answer = 50 (failed), 2 = 100 (passed)
        quiz: {
          create: {
            passThreshold: 70,
            questions: {
              create: [
                {
                  text: "Quelle farine ?",
                  type: "single",
                  position: 1,
                  choices: {
                    create: [
                      { text: "T55", isCorrect: true },
                      { text: "T150", isCorrect: false },
                    ],
                  },
                },
                {
                  text: "Quels ingrédients ?",
                  type: "multiple",
                  position: 2,
                  choices: {
                    create: [
                      { text: "Beurre", isCorrect: true },
                      { text: "Sel", isCorrect: true },
                      { text: "Levure", isCorrect: false },
                    ],
                  },
                },
              ],
            },
          },
        },
      },
    });
    quizLessonId = quizLesson.id;
    const plainLesson = await prisma.lesson.create({
      data: { courseId, title: "Le fonçage", htmlContent: "<p>Moule</p>", position: 2 },
    });
    plainLessonId = plainLesson.id;
  });

  beforeEach(async () => {
    app = await createApp();
  });

  afterEach(async () => {
    await app?.close();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await database?.stop();
  });

  it("sends the questions in order, never the right answers", async () => {
    const { agent } = await newStudent();
    const res = await agent.get(`${quizUrl()}/take`).expect(200);

    expect(JSON.stringify(res.body)).not.toContain("isCorrect");
    expect(res.body).toMatchObject({ passThreshold: 70, passed: false });
    expect(res.body.questions.map((question: { text: string }) => question.text)).toEqual([
      "Quelle farine ?",
      "Quels ingrédients ?",
    ]);
    expect(res.body.questions[0].choices).toEqual([
      { id: expect.any(Number), text: "T55" },
      { id: expect.any(Number), text: "T150" },
    ]);
  });

  it("refuses a visitor (401), a student outside the groups (403) and an admin who answers (403)", async () => {
    const { agent } = await newStudent();
    const quiz = await takeQuiz(agent);
    const answers = answersFor(quiz, [["T55"], ["Beurre", "Sel"]]);

    await request(app.getHttpServer()).get(`${quizUrl()}/take`).expect(401);
    const outsider = await loginAs(OUTSIDER_EMAIL);
    await outsider.get(`${quizUrl()}/take`).expect(403);
    await outsider.post(`${quizUrl()}/attempts`).send({ answers }).expect(403);
    const admin = await loginAs(ADMIN_EMAIL);
    await admin.post(`${quizUrl()}/attempts`).send({ answers }).expect(403);
  });

  it("answers 404 for a lesson without quiz", async () => {
    const { agent } = await newStudent();
    await agent.get(`${quizUrl(plainLessonId)}/take`).expect(404);
    await agent
      .post(`${quizUrl(plainLessonId)}/attempts`)
      .send({ answers: [] })
      .expect(404);
  });

  it("a failed attempt is saved, and does not complete the lesson", async () => {
    const { userId, agent } = await newStudent();
    const quiz = await takeQuiz(agent);

    // Question 2 misses "Sel": only question 1 is right
    const res = await agent
      .post(`${quizUrl()}/attempts`)
      .send({ answers: answersFor(quiz, [["T55"], ["Beurre"]]) })
      .expect(201);
    expect(res.body).toEqual({
      attemptId: expect.any(Number),
      score: 50,
      passThreshold: 70,
      passed: false,
      correctCount: 1,
      totalQuestions: 2,
      missedQuestions: [{ number: 2, text: "Quels ingrédients ?" }],
    });

    const attempt = await prisma.quizAttempt.findUniqueOrThrow({
      where: { id: res.body.attemptId },
      include: { answers: true },
    });
    expect(attempt).toMatchObject({ userId, score: 50, passed: false });
    expect(attempt.answers.map((answer) => answer.choiceId).sort()).toEqual(
      [choiceId(quiz, "T55"), choiceId(quiz, "Beurre")].sort(),
    );
    expect(await prisma.lessonProgress.count({ where: { userId } })).toBe(0);
    expect((await takeQuiz(agent)).passed).toBe(false);
  });

  it("passing completes the lesson, and the success stays after a failed new attempt", async () => {
    const { userId, agent } = await newStudent();
    const quiz = await takeQuiz(agent);

    const passed = await agent
      .post(`${quizUrl()}/attempts`)
      .send({ answers: answersFor(quiz, [["T55"], ["Sel", "Beurre"]]) })
      .expect(201);
    expect(passed.body).toMatchObject({ score: 100, passed: true });

    const lesson = await agent.get(`/api/courses/${courseId}/lessons/${quizLessonId}`).expect(200);
    expect(lesson.body).toMatchObject({ completed: true, hasQuiz: true });
    const course = await agent.get(`/api/courses/${courseId}`).expect(200);
    expect(course.body).toMatchObject({ totalLessons: 2, completedLessons: 1 });

    // Unlimited attempts: a new one, failed
    const failed = await agent
      .post(`${quizUrl()}/attempts`)
      .send({ answers: answersFor(quiz, [["T150"], ["Levure"]]) })
      .expect(201);
    expect(failed.body).toMatchObject({ score: 0, passed: false });
    expect(await prisma.quizAttempt.count({ where: { userId } })).toBe(2);
    expect(await prisma.lessonProgress.count({ where: { userId } })).toBe(1);
    expect((await takeQuiz(agent)).passed).toBe(true);
  });

  it("refuses wrong answers with a 400, and saves nothing", async () => {
    const { userId, agent } = await newStudent();
    const quiz = await takeQuiz(agent);
    const [first, second] = quiz.questions;
    const send = (body: object) => agent.post(`${quizUrl()}/attempts`).send(body).expect(400);

    // A question without answer
    const missing = await send({
      answers: [{ questionId: first.id, choiceIds: [choiceId(quiz, "T55")] }],
    });
    expect(missing.body.message).toEqual(["Question 2 : choisissez au moins une réponse"]);

    // A choice of another question, two choices on a single question
    const wrong = await send({
      answers: [
        { questionId: first.id, choiceIds: [choiceId(quiz, "T55"), choiceId(quiz, "T150")] },
        { questionId: second.id, choiceIds: [choiceId(quiz, "T55")] },
      ],
    });
    expect(wrong.body.message).toEqual([
      "Question 1 : une seule réponse est possible",
      "Question 2 : un choix n'appartient pas à cette question",
    ]);

    // Invalid bodies, refused by the DTO
    await send({});
    await send({ answers: [{ questionId: first.id, choiceIds: ["abc"] }] });
    await send({ answers: [{ questionId: first.id, choiceIds: [1, 1] }] });
    await send({ answers: [], score: 100 });

    expect(await prisma.quizAttempt.count({ where: { userId } })).toBe(0);
  });

  it("a lesson with a quiz cannot be completed with the button, a lesson without can", async () => {
    const { agent } = await newStudent();
    const res = await agent
      .put(`/api/courses/${courseId}/lessons/${quizLessonId}/progress`)
      .expect(409);
    expect(res.body.message).toBe("Réussissez le QCM pour terminer cette leçon");
    await agent.put(`/api/courses/${courseId}/lessons/${plainLessonId}/progress`).expect(204);
  });

  it("the last attempt gives the wrong questions, never the right answers", async () => {
    const { agent } = await newStudent();
    const quiz = await takeQuiz(agent);
    const lastUrl = `${quizUrl()}/attempts/last`;

    // No attempt yet
    await agent.get(lastUrl).expect(404);

    // First attempt: everything wrong. Second (the last one): only question 2 wrong.
    await agent
      .post(`${quizUrl()}/attempts`)
      .send({ answers: answersFor(quiz, [["T150"], ["Levure"]]) })
      .expect(201);
    await agent
      .post(`${quizUrl()}/attempts`)
      .send({ answers: answersFor(quiz, [["T55"], ["Beurre", "Levure"]]) })
      .expect(201);

    const res = await agent.get(lastUrl).expect(200);
    expect(res.body).toEqual({
      attemptId: expect.any(Number),
      score: 50,
      passThreshold: 70,
      passed: false,
      correctCount: 1,
      totalQuestions: 2,
      missedQuestions: [{ number: 2, text: "Quels ingrédients ?" }],
      submittedAt: expect.any(String),
    });
    expect(JSON.stringify(res.body)).not.toContain("isCorrect");
  });

  it("a student never reads the attempt of another student", async () => {
    const first = await newStudent();
    const quiz = await takeQuiz(first.agent);
    await first.agent
      .post(`${quizUrl()}/attempts`)
      .send({ answers: answersFor(quiz, [["T150"], ["Levure"]]) })
      .expect(201);

    // The other student of the same group has no attempt: 404, not the first one's attempt
    const second = await newStudent();
    await second.agent.get(`${quizUrl()}/attempts/last`).expect(404);
    // Outside the groups: 403. Visitor: 401. Admin: 403 (attempts belong to students).
    const outsider = await loginAs(OUTSIDER_EMAIL);
    await outsider.get(`${quizUrl()}/attempts/last`).expect(403);
    await request(app.getHttpServer()).get(`${quizUrl()}/attempts/last`).expect(401);
    const admin = await loginAs(ADMIN_EMAIL);
    await admin.get(`${quizUrl()}/attempts/last`).expect(403);
  });

  it("the course flags a failed quiz, and the flag disappears after a success", async () => {
    const { agent } = await newStudent();
    const quiz = await takeQuiz(agent);
    const lessonsOf = async () =>
      (await agent.get(`/api/courses/${courseId}`).expect(200)).body.lessons.map(
        (lesson: { title: string; completed: boolean; quizFailed: boolean }) => ({
          title: lesson.title,
          completed: lesson.completed,
          quizFailed: lesson.quizFailed,
        }),
      );

    expect(await lessonsOf()).toEqual([
      { title: "La pâte brisée", completed: false, quizFailed: false },
      { title: "Le fonçage", completed: false, quizFailed: false },
    ]);

    await agent
      .post(`${quizUrl()}/attempts`)
      .send({ answers: answersFor(quiz, [["T150"], ["Beurre", "Sel"]]) })
      .expect(201);
    expect((await lessonsOf())[0]).toEqual({
      title: "La pâte brisée",
      completed: false,
      quizFailed: true,
    });

    await agent
      .post(`${quizUrl()}/attempts`)
      .send({ answers: answersFor(quiz, [["T55"], ["Beurre", "Sel"]]) })
      .expect(201);
    expect((await lessonsOf())[0]).toEqual({
      title: "La pâte brisée",
      completed: true,
      quizFailed: false,
    });
  });
});
