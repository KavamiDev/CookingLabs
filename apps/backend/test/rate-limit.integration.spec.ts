import { execSync } from "node:child_process";
import { type INestApplication, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import * as argon2 from "argon2";
import cookieParser from "cookie-parser";
import request from "supertest";
import { PrismaService } from "../src/prisma/prisma.service.js";

const PASSWORD = "bonmotdepasse";
// Low limit for the test: 5 requests per minute (read at each request, see getApiRateLimit)
const LIMIT = 5;

// In the tests, every request comes from the same IP (127.0.0.1): like the pages rendered by
// the Next server, which all reach the API from the IP of the Next server
describe("Rate limit: per account when logged in, per IP otherwise (real PostgreSQL database)", () => {
  let database: StartedPostgreSqlContainer;
  let prisma: PrismaService;
  let app: INestApplication;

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

  beforeAll(async () => {
    database = await new PostgreSqlContainer("postgres:17").start();
    process.env.DATABASE_URL = database.getConnectionUri();
    execSync("pnpm exec prisma migrate deploy", { env: process.env, stdio: "ignore" });

    prisma = new PrismaService();
    const passwordHash = await argon2.hash(PASSWORD);
    await prisma.user.createMany({
      data: [
        { email: "eleve1@test.local", passwordHash, activatedAt: new Date() },
        { email: "eleve2@test.local", passwordHash, activatedAt: new Date() },
      ],
    });
  });

  beforeEach(async () => {
    process.env.API_RATE_LIMIT = String(LIMIT);
    // A new app for each test: the counters start from 0
    app = await createApp();
  });

  afterEach(async () => {
    delete process.env.API_RATE_LIMIT;
    await app?.close();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await database?.stop();
  });

  it("a student who reaches the limit does not block the other students of the same IP", async () => {
    const first = await loginAs("eleve1@test.local");
    const second = await loginAs("eleve2@test.local");

    for (let i = 0; i < LIMIT; i++) {
      await first.get("/api/auth/me").expect(200);
    }
    await first.get("/api/auth/me").expect(429);

    // Same IP, another account: its own limit
    await second.get("/api/auth/me").expect(200);
  });

  it("a visitor is still counted by IP", async () => {
    const visitor = request(app.getHttpServer());
    for (let i = 0; i < LIMIT; i++) {
      await visitor.get("/api/courses").expect(401);
    }
    await visitor.get("/api/courses").expect(429);
  });
});
