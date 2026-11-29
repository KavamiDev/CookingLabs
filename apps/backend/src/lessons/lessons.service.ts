import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { JwtPayload } from "../auth/auth.guard.js";
import { CourseAccessService } from "../courses/course-access.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { sanitizeLessonHtml } from "./sanitize-lesson-html.js";

// Same rule for the import and the edit: the HTML is cleaned, and must not be empty afterwards
function cleanHtml(html: string): string {
  const htmlContent = sanitizeLessonHtml(html).trim();
  if (htmlContent === "") {
    throw new BadRequestException("Le contenu est vide après nettoyage");
  }
  return htmlContent;
}

// Business logic for lessons: the controller only receives the request and calls this service
@Injectable()
export class LessonsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly courseAccess: CourseAccessService,
  ) {}

  // Saves the cleaned HTML as the last lesson of the course
  async importHtml(courseId: number, title: string, html: string) {
    const htmlContent = cleanHtml(html);

    return this.prisma.$transaction(async (tx) => {
      // FOR UPDATE locks the course: two imports at the same time cannot get the same position
      const courses = await tx.$queryRaw<{ id: number }[]>`
        SELECT id FROM courses WHERE id = ${courseId} FOR UPDATE`;
      if (courses.length === 0) {
        throw new NotFoundException("Cours introuvable");
      }

      const lastLesson = await tx.lesson.findFirst({
        where: { courseId },
        orderBy: { position: "desc" },
        select: { position: true },
      });

      return tx.lesson.create({
        data: { courseId, title, htmlContent, position: (lastLesson?.position ?? 0) + 1 },
        select: { id: true, title: true, position: true },
      });
    });
  }

  // Changes the title and the HTML of a lesson (admins). Only these two fields are written:
  // the position, the progress of the students and the quiz of the lesson are kept.
  // 404 when the lesson does not exist or belongs to another course.
  async update(courseId: number, lessonId: number, title: string, html: string) {
    const htmlContent = cleanHtml(html);

    const lesson = await this.prisma.lesson.findFirst({
      where: { id: lessonId, courseId },
      select: { id: true },
    });
    if (!lesson) {
      throw new NotFoundException("Leçon introuvable");
    }
    // Returns the cleaned result, so the admin sees what was really saved
    return this.prisma.lesson.update({
      where: { id: lessonId },
      data: { title, htmlContent },
      select: { id: true, title: true, position: true, htmlContent: true },
    });
  }

  // One lesson of a course, with its cleaned HTML and the previous / next lessons for navigation.
  // Same access rule as the course: 403 for a student when the course is not open to their groups.
  async findOne(user: JwtPayload, courseId: number, lessonId: number) {
    await this.courseAccess.checkCanRead(user, courseId);

    const lesson = await this.prisma.lesson.findFirst({
      where: { id: lessonId, courseId },
      include: { course: { select: { id: true, title: true } }, quiz: { select: { id: true } } },
    });
    if (!lesson) {
      throw new NotFoundException("Lesson not found");
    }

    // Previous lesson = the closest one with a smaller position (null for the first lesson)
    const previousLesson = await this.prisma.lesson.findFirst({
      where: { courseId, position: { lt: lesson.position } },
      orderBy: { position: "desc" },
      select: { id: true, title: true },
    });

    // Next lesson = the closest one with a bigger position (null for the last lesson)
    const nextLesson = await this.prisma.lesson.findFirst({
      where: { courseId, position: { gt: lesson.position } },
      orderBy: { position: "asc" },
      select: { id: true, title: true },
    });

    // Did this user already mark the lesson as completed?
    const progress = await this.prisma.lessonProgress.findUnique({
      where: { userId_lessonId: { userId: user.sub, lessonId } },
      select: { lessonId: true },
    });

    return {
      id: lesson.id,
      title: lesson.title,
      position: lesson.position,
      htmlContent: sanitizeLessonHtml(lesson.htmlContent),
      course: lesson.course,
      previousLesson,
      nextLesson,
      completed: progress !== null,
      // With a quiz, the lesson is completed by passing it (not with the button)
      hasQuiz: lesson.quiz !== null,
    };
  }

  // The student marks the lesson as completed. It cannot be undone.
  async markCompleted(user: JwtPayload, courseId: number, lessonId: number) {
    await this.courseAccess.checkCanRead(user, courseId);

    const lesson = await this.prisma.lesson.findFirst({
      where: { id: lessonId, courseId },
      select: { id: true, quiz: { select: { id: true } } },
    });
    if (!lesson) {
      throw new NotFoundException("Lesson not found");
    }
    // A lesson with a quiz is completed by passing the quiz (QuizzesService.submitAttempt)
    if (lesson.quiz) {
      throw new ConflictException("Réussissez le QCM pour terminer cette leçon");
    }

    // skipDuplicates (ON CONFLICT DO NOTHING): a double click, even two requests at the same
    // time, still gives one row, and never an error
    await this.prisma.lessonProgress.createMany({
      data: { userId: user.sub, lessonId },
      skipDuplicates: true,
    });
  }
}
