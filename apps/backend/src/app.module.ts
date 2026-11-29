import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { AuthModule } from "./auth/auth.module.js";
import { getApiRateLimit } from "./config/env.js";
import { CoursesModule } from "./courses/courses.module.js";
import { GroupsModule } from "./groups/groups.module.js";
import { HealthController } from "./health/health.controller.js";
import { InvitationsModule } from "./invitations/invitations.module.js";
import { LessonsModule } from "./lessons/lessons.module.js";
import { PrismaModule } from "./prisma/prisma.module.js";
import { QuizzesModule } from "./quizzes/quizzes.module.js";
import { getThrottleTracker } from "./throttler/throttle-tracker.js";

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    // Default limit: 100 requests per minute (API_RATE_LIMIT), per account for a logged-in user
    // and per IP for a visitor (see getThrottleTracker).
    // The login has its own limit (@Throttle in AuthController).
    // limit is a function: read when a request comes, after the .env file is loaded.
    // forRootAsync: the factory receives JwtService (global, registered by AuthModule).
    ThrottlerModule.forRootAsync({
      inject: [JwtService],
      useFactory: (jwtService: JwtService) => ({
        throttlers: [{ ttl: 60_000, limit: () => getApiRateLimit() }],
        getTracker: (request) => getThrottleTracker(request, jwtService),
      }),
    }),
    CoursesModule,
    LessonsModule,
    GroupsModule,
    QuizzesModule,
    InvitationsModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
