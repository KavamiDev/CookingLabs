import { Module } from "@nestjs/common";
import { CoursesModule } from "../courses/courses.module.js";
import { QuizzesController } from "./quizzes.controller.js";
import { QuizzesService } from "./quizzes.service.js";

@Module({
  // CoursesModule gives CourseAccessService: a student answers only the quizzes of open courses
  imports: [CoursesModule],
  controllers: [QuizzesController],
  providers: [QuizzesService],
})
export class QuizzesModule {}
