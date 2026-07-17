// One-off bootstrap for the first (or another) Super Admin account — there
// is deliberately no public self-signup for this, since anyone able to
// register one would have cross-tenant access to the whole platform.
// Usage: npx tsx src/scripts/createSuperAdmin.ts <email> <password>
import bcrypt from "bcryptjs";
import { prisma } from "../shared/db/prisma.js";

async function main() {
  const [email, password] = process.argv.slice(2);
  if (!email || !password) {
    console.error("Usage: npx tsx src/scripts/createSuperAdmin.ts <email> <password>");
    process.exit(1);
  }
  if (password.length < 8) {
    console.error("Password must be at least 8 characters.");
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const account = await prisma.superAdminUser.upsert({
    where: { email },
    update: { passwordHash },
    create: { email, passwordHash },
  });

  console.log(`Super admin ready: ${account.email} (${account.id})`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
