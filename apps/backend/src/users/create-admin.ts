import * as argon2 from "argon2";
import { isEmail } from "class-validator";
import type { PrismaClient } from "../generated/prisma/client.js";
import { MIN_PASSWORD_LENGTH } from "../invitations/dto/activate.dto.js";

// Creates the admin account used to start the website in production (the database is empty,
// and the seed must never run there: its passwords are public). Used by scripts/create-admin.ts.
//
// If the e-mail already exists, the account becomes an activated admin with this password:
// running it again resets the password of a forgotten admin account.
// Returns true when the account was created, false when an existing one was updated.
export async function createAdmin(
  prisma: PrismaClient,
  rawEmail: string | undefined,
  password: string | undefined,
): Promise<boolean> {
  // Same normalization as the login (LoginDto): the admin can log in with any case
  const email = rawEmail?.trim().toLowerCase() ?? "";
  if (!isEmail(email)) {
    throw new Error("ADMIN_EMAIL doit être une adresse e-mail valide");
  }
  if (!password || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`ADMIN_PASSWORD doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères`);
  }

  const passwordHash = await argon2.hash(password);
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  // The account is active: no invitation link is needed (an old one is deleted)
  const admin = {
    role: "admin" as const,
    passwordHash,
    activatedAt: new Date(),
    inviteToken: null,
    inviteExpiresAt: null,
  };

  if (existing) {
    await prisma.user.update({ where: { id: existing.id }, data: admin });
    return false;
  }
  await prisma.user.create({ data: { email, ...admin } });
  return true;
}
