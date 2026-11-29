import { execSync } from "node:child_process";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import * as argon2 from "argon2";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { createAdmin } from "../src/users/create-admin.js";

const PASSWORD = "un-mot-de-passe-long";

describe("createAdmin: the first admin of the website (real PostgreSQL database)", () => {
  let database: StartedPostgreSqlContainer;
  let prisma: PrismaService;

  beforeAll(async () => {
    database = await new PostgreSqlContainer("postgres:17").start();
    process.env.DATABASE_URL = database.getConnectionUri();
    execSync("pnpm exec prisma migrate deploy", { env: process.env, stdio: "ignore" });
    prisma = new PrismaService();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await database?.stop();
  });

  it("creates an activated admin, with the e-mail in lower case and a hashed password", async () => {
    expect(await createAdmin(prisma, "  Direction@Ecole.fr ", PASSWORD)).toBe(true);

    const admin = await prisma.user.findUniqueOrThrow({ where: { email: "direction@ecole.fr" } });
    expect(admin.role).toBe("admin");
    expect(admin.activatedAt).not.toBeNull();
    expect(admin.passwordHash).not.toBe(PASSWORD);
    expect(await argon2.verify(admin.passwordHash ?? "", PASSWORD)).toBe(true);
  });

  it("run again, it changes the password and makes the account admin, without a duplicate", async () => {
    await prisma.user.create({
      data: { email: "prof@ecole.fr", inviteToken: "hash-d-un-ancien-lien" },
    });

    expect(await createAdmin(prisma, "prof@ecole.fr", "nouveau-mot-de-passe")).toBe(false);

    const users = await prisma.user.findMany({ where: { email: "prof@ecole.fr" } });
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ role: "admin", inviteToken: null });
    expect(await argon2.verify(users[0].passwordHash ?? "", "nouveau-mot-de-passe")).toBe(true);
  });

  it("refuses an invalid e-mail and a password shorter than 12 characters", async () => {
    await expect(createAdmin(prisma, "pas-un-email", PASSWORD)).rejects.toThrow("ADMIN_EMAIL");
    await expect(createAdmin(prisma, undefined, PASSWORD)).rejects.toThrow("ADMIN_EMAIL");
    await expect(createAdmin(prisma, "a@ecole.fr", "court")).rejects.toThrow("ADMIN_PASSWORD");
    await expect(createAdmin(prisma, "a@ecole.fr", undefined)).rejects.toThrow("ADMIN_PASSWORD");
    expect(await prisma.user.findUnique({ where: { email: "a@ecole.fr" } })).toBeNull();
  });
});
