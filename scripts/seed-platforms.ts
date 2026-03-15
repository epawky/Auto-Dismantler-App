/**
 * Seed Mini Vehicle Platforms
 * 
 * Populates the MiniPlatform table with data provided by the user.
 * 
 * Usage: npx tsx scripts/seed-platforms.ts
 */

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const PLATFORMS = [
  { platformCode: "R50", startYear: 2002, endYear: 2006, notes: "Cooper hatch" },
  { platformCode: "R52", startYear: 2005, endYear: 2008, notes: "Convertible" },
  { platformCode: "R53", startYear: 2002, endYear: 2006, notes: "Cooper S" },
  { platformCode: "R55", startYear: 2007, endYear: 2014, notes: "Clubman" },
  { platformCode: "R56", startYear: 2007, endYear: 2013, notes: "Hatch" },
  { platformCode: "R57", startYear: 2009, endYear: 2015, notes: "Convertible" },
  { platformCode: "R58", startYear: 2012, endYear: 2015, notes: "Coupe" },
  { platformCode: "R59", startYear: 2012, endYear: 2015, notes: "Roadster" },
  { platformCode: "R60", startYear: 2010, endYear: 2016, notes: "Countryman" },
  { platformCode: "R61", startYear: 2013, endYear: 2016, notes: "Paceman" },
  { platformCode: "F54", startYear: 2016, endYear: 2024, notes: "Clubman" }, // Using 2024 as "present" estimate
  { platformCode: "F55", startYear: 2015, endYear: 2024, notes: "4-door" },
  { platformCode: "F56", startYear: 2014, endYear: 2024, notes: "2-door" },
  { platformCode: "F57", startYear: 2016, endYear: 2024, notes: "Convertible" },
];

async function seed() {
  console.log("Seeding Mini Platforms...");
  
  for (const platform of PLATFORMS) {
    await prisma.miniPlatform.upsert({
      where: { platformCode: platform.platformCode },
      update: {
        startYear: platform.startYear,
        endYear: platform.endYear,
        notes: platform.notes,
        updatedAt: new Date(),
      },
      create: {
        platformCode: platform.platformCode,
        startYear: platform.startYear,
        endYear: platform.endYear,
        notes: platform.notes,
      },
    });
    console.log(`  Upserted: ${platform.platformCode}`);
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
