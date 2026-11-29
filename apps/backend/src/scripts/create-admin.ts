// Creates (or resets) the admin account of the website, from environment variables:
//   ADMIN_EMAIL=... ADMIN_PASSWORD=... pnpm --filter backend admin:create
// On Railway, in the API service: node dist/scripts/create-admin.js (see the README).
// The password is never written in the code nor in the logs.
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { createAdmin } from "../users/create-admin.js";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

try {
  const created = await createAdmin(prisma, process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
  console.log(
    created
      ? `Compte admin créé : ${process.env.ADMIN_EMAIL}`
      : `Compte existant passé admin, mot de passe changé : ${process.env.ADMIN_EMAIL}`,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
