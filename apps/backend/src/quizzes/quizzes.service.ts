import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import type { JwtPayload } from "../auth/auth.guard.js";
import { CourseAccessService } from "../courses/course-access.service.js";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import {
  answersFromChoiceIds,
  checkAnswers,
  gradeQuiz,
  type QuizGrade,
  type SubmittedAnswer,
} from "./grade-quiz.js";
import type { QuizFile } from "./validate-quiz.js";

// What the admin sees: the questions in file order, with the right answers.
// Never send this to a student (the right answers are in it).
const QUIZ_WITH_ANSWERS = {
  id: true,
  title: true,
  passThreshold: true,
  questions: {
    orderBy: { position: "asc" },
    select: {
      id: true,
      text: true,
      type: true,
      position: true,
      choices: { orderBy: { id: "asc" }, select: { id: true, text: true, isCorrect: true } },
    },
  },
} satisfies Prisma.QuizSelect;

// What a student sees: the same questions and choices, but WITHOUT isCorrect.
// A separate select (and not QUIZ_WITH_ANSWERS minus a field) so the answers cannot leak by mistake.
const QUIZ_FOR_STUDENT = {
  id: true,
  title: true,
  passThreshold: true,
  questions: {
    orderBy: { position: "asc" },
    select: {
      id: true,
      text: true,
      type: true,
      choices: { orderBy: { id: "asc" }, select: { id: true, text: true } },
    },
  },
} satisfies Prisma.QuizSelect;

// The wrong questions of an attempt, numbered like the student sees them (from 1).
// Only the number and the text: the right answers are never sent, the student can try again.
function describeMissedQuestions(questions: { id: number; text: string }[], grade: QuizGrade) {
  const missed: { number: number; text: string }[] = [];
  questions.forEach((question, index) => {
    if (grade.missedQuestionIds.includes(question.id)) {
      missed.push({ number: index + 1, text: question.text });
    }
  });
  return missed;
}

// Business logic for quizzes: the controller only receives the request and calls this service
@Injectable()
export class QuizzesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly courseAccess: CourseAccessService,
  ) {}

  // Saves the quiz of a lesson, in one transaction: if anything fails, nothing is saved.
  // An existing quiz is replaced, unless students already answered it (their grades would be lost).
  async importQuiz(courseId: number, lessonId: number, quiz: QuizFile) {
    return this.prisma.$transaction(async (tx) => {
      // FOR UPDATE locks the lesson: two imports at the same time cannot both create a quiz
      const lessons = await tx.$queryRaw<{ id: number }[]>`
        SELECT id FROM lessons WHERE id = ${lessonId} AND "courseId" = ${courseId} FOR UPDATE`;
      if (lessons.length === 0) {
        throw new NotFoundException("Leçon introuvable");
      }

      const existingQuiz = await tx.quiz.findUnique({
        where: { lessonId },
        select: { id: true, _count: { select: { attempts: true } } },
      });
      if (existingQuiz && existingQuiz._count.attempts > 0) {
        throw new ConflictException(
          "Des élèves ont déjà répondu à ce QCM : il ne peut plus être remplacé",
        );
      }
      if (existingQuiz) {
        // Its questions and choices are deleted with it (onDelete: Cascade)
        await tx.quiz.delete({ where: { id: existingQuiz.id } });
      }

      return tx.quiz.create({
        data: {
          lessonId,
          title: quiz.title,
          passThreshold: quiz.passThreshold,
          questions: {
            create: quiz.questions.map((question, index) => ({
              text: question.text,
              type: question.type,
              position: index + 1,
              choices: { create: question.choices },
            })),
          },
        },
        select: QUIZ_WITH_ANSWERS,
      });
    });
  }

  // The quiz of a lesson with the right answers (admins only). 404 when the lesson has no quiz.
  async findWithAnswers(courseId: number, lessonId: number) {
    const quiz = await this.prisma.quiz.findFirst({
      where: { lessonId, lesson: { courseId } },
      select: QUIZ_WITH_ANSWERS,
    });
    if (!quiz) {
      throw new NotFoundException("Cette leçon n'a pas de QCM");
    }
    return quiz;
  }

  // The quiz of a lesson to answer it, without the right answers.
  // Same access rule as the lesson: 403 for a student when the course is not open to their groups.
  async findForStudent(user: JwtPayload, courseId: number, lessonId: number) {
    await this.courseAccess.checkCanRead(user, courseId);
    const quiz = await this.prisma.quiz.findFirst({
      where: { lessonId, lesson: { courseId } },
      select: QUIZ_FOR_STUDENT,
    });
    if (!quiz) {
      throw new NotFoundException("Cette leçon n'a pas de QCM");
    }

    // Did this user already pass it? (a success stays acquired)
    const passedAttempt = await this.prisma.quizAttempt.findFirst({
      where: { quizId: quiz.id, userId: user.sub, passed: true },
      select: { id: true },
    });
    return { ...quiz, passed: passedAttempt !== null };
  }

  // The student sends the answers: the server checks them, computes the score and saves the
  // attempt. Passing the quiz completes the lesson (the progress of the course goes up).
  async submitAttempt(
    user: JwtPayload,
    courseId: number,
    lessonId: number,
    answers: SubmittedAnswer[],
  ) {
    await this.courseAccess.checkCanRead(user, courseId);
    // The right answers are read here, on the server: the browser never receives them
    const quiz = await this.prisma.quiz.findFirst({
      where: { lessonId, lesson: { courseId } },
      select: QUIZ_WITH_ANSWERS,
    });
    if (!quiz) {
      throw new NotFoundException("Cette leçon n'a pas de QCM");
    }

    checkAnswers(quiz.questions, answers);
    const grade = gradeQuiz(quiz.questions, answers);
    const passed = grade.score >= quiz.passThreshold;

    // Transaction: the attempt, its answers and the progress are saved together
    const attempt = await this.prisma.$transaction(async (tx) => {
      const created = await tx.quizAttempt.create({
        data: {
          quizId: quiz.id,
          userId: user.sub,
          score: grade.score,
          passed,
          answers: {
            create: answers.flatMap((answer) => answer.choiceIds.map((choiceId) => ({ choiceId }))),
          },
        },
        select: { id: true },
      });
      if (passed) {
        // skipDuplicates: passing a second time changes nothing
        await tx.lessonProgress.createMany({
          data: { userId: user.sub, lessonId },
          skipDuplicates: true,
        });
      }
      return created;
    });

    // The result, with the wrong questions (but never the right answers)
    return {
      attemptId: attempt.id,
      score: grade.score,
      passThreshold: quiz.passThreshold,
      passed,
      correctCount: grade.correctCount,
      totalQuestions: grade.totalQuestions,
      missedQuestions: describeMissedQuestions(quiz.questions, grade),
    };
  }

  // The last attempt of the logged-in student on this quiz, with its wrong questions.
  // There is no attempt id in the route: the attempt is always searched with userId = the
  // logged-in user, so a student can never read the attempt of another student.
  async findLastAttempt(user: JwtPayload, courseId: number, lessonId: number) {
    await this.courseAccess.checkCanRead(user, courseId);
    const quiz = await this.prisma.quiz.findFirst({
      where: { lessonId, lesson: { courseId } },
      select: QUIZ_WITH_ANSWERS,
    });
    if (!quiz) {
      throw new NotFoundException("Cette leçon n'a pas de QCM");
    }

    const attempt = await this.prisma.quizAttempt.findFirst({
      where: { quizId: quiz.id, userId: user.sub },
      // The most recent one (id as a tie-breaker: two attempts in the same millisecond)
      orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        score: true,
        passed: true,
        submittedAt: true,
        answers: { select: { choiceId: true } },
      },
    });
    if (!attempt) {
      throw new NotFoundException("Aucune tentative pour ce QCM");
    }

    // The saved choices are graded again to know which questions were wrong
    const answers = answersFromChoiceIds(
      quiz.questions,
      attempt.answers.map((answer) => answer.choiceId),
    );
    const grade = gradeQuiz(quiz.questions, answers);
    return {
      attemptId: attempt.id,
      // The score saved at the time of the attempt
      score: attempt.score,
      passThreshold: quiz.passThreshold,
      passed: attempt.passed,
      correctCount: grade.correctCount,
      totalQuestions: grade.totalQuestions,
      missedQuestions: describeMissedQuestions(quiz.questions, grade),
      submittedAt: attempt.submittedAt,
    };
  }
}
