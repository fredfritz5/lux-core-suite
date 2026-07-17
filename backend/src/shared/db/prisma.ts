import { PrismaClient } from "@prisma/client";

export const prisma = new PrismaClient();

export async function connectPostgres(): Promise<void> {
  await prisma.$connect();
  console.log("[postgres] connected");
}
