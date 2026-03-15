/**
 * Seed Mini Part Categories
 * 
 * Populates the MiniPartCategory table with the requested top-level categories.
 * 
 * Usage: npx tsx scripts/seed-categories.ts
 */

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const CATEGORIES = [
  "Engine",
  "Cooling",
  "Suspension",
  "Body",
  "Interior",
  "Electronics",
  "Drivetrain",
  "Exhaust"
];

async function seed() {
  console.log("Seeding Part Categories...");
  
  for (const name of CATEGORIES) {
    await prisma.miniPartCategory.upsert({
      where: { name },
      update: { updatedAt: new Date() },
      create: { name },
    });
    console.log(`  Upserted: ${name}`);
  }
}

seed()
  .then(() => {
    console.log("\nSeeding complete!");
    process.exit(0);
  })
  .catch((error) => {
    console.error("Seeding failed:", error);
    process.exit(1);
  })
  .finally(() => {
    prisma.$disconnect();
  });
