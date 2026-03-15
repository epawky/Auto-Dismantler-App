/**
 * Seed Mini Model Aliases
 * 
 * Populates the MiniModelAlias table with common variants mapped to canonical values.
 * 
 * Usage: npx tsx scripts/seed-model-aliases.ts
 */

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const ALIAS_MAPPING = [
  { alias: "Mini", canonical: "MINI" },
  { alias: "MINI", canonical: "MINI" },
  { alias: "Mini Cooper", canonical: "MINI" },
  { alias: "Cooper", canonical: "Cooper" },
  { alias: "Cooper S", canonical: "Cooper S" },
  { alias: "JCW", canonical: "John Cooper Works" },
  { alias: "John Cooper Works", canonical: "John Cooper Works" },
  { alias: "One", canonical: "One" },
  { alias: "One D", canonical: "One D" },
  { alias: "Cooper D", canonical: "Cooper D" },
  { alias: "Cooper SD", canonical: "Cooper SD" }
];

async function seed() {
  console.log("Seeding Model Aliases...");
  
  for (const item of ALIAS_MAPPING) {
    await prisma.miniModelAlias.upsert({
      where: { alias: item.alias },
      update: { 
        canonicalModel: item.canonical,
        updatedAt: new Date() 
      },
      create: { 
        alias: item.alias, 
        canonicalModel: item.canonical 
      },
    });
    console.log(`  Mapped: "${item.alias}" -> "${item.canonical}"`);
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
