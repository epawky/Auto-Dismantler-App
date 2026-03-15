/**
 * Link Parts to Categories
 * 
 * Maps existing MiniPart records to the new MiniPartCategory hierarchy
 * based on their genericArticle (TecDoc category string).
 * 
 * Usage: npx tsx scripts/link-categories.ts
 */

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function link() {
  console.log("Linking parts to normalized categories...");
  
  const categories = await prisma.miniPartCategory.findMany();
  const parts = await prisma.miniPart.findMany({
    where: { categoryId: null }
  });

  console.log(`Processing ${parts.length} parts...`);

  let count = 0;
  for (const part of parts) {
    if (!part.genericArticle) continue;

    const genericArticle = part.genericArticle.toLowerCase();
    
    // Simple mapping logic based on keyword matching in TecDoc breadcrumbs
    let targetCategory = null;

    if (genericArticle.includes("engine")) {
      targetCategory = categories.find(c => c.name === "Engine");
    } else if (genericArticle.includes("cooling")) {
      targetCategory = categories.find(c => c.name === "Cooling");
    } else if (genericArticle.includes("suspension") || genericArticle.includes("shock") || genericArticle.includes("spring")) {
      targetCategory = categories.find(c => c.name === "Suspension");
    } else if (genericArticle.includes("body") || genericArticle.includes("light") || genericArticle.includes("trim")) {
      targetCategory = categories.find(c => c.name === "Body");
    } else if (genericArticle.includes("interior") || genericArticle.includes("seat") || genericArticle.includes("dash")) {
      targetCategory = categories.find(c => c.name === "Interior");
    } else if (genericArticle.includes("electric") || genericArticle.includes("sensor") || genericArticle.includes("battery")) {
      targetCategory = categories.find(c => c.name === "Electronics");
    } else if (genericArticle.includes("drivetrain") || genericArticle.includes("clutch") || genericArticle.includes("transmission")) {
      targetCategory = categories.find(c => c.name === "Drivetrain");
    } else if (genericArticle.includes("exhaust")) {
      targetCategory = categories.find(c => c.name === "Exhaust");
    }

    if (targetCategory) {
      await prisma.miniPart.update({
        where: { id: part.id },
        data: { categoryId: targetCategory.id }
      });
      count++;
    }
  }

  console.log(`\nLinked ${count} parts to categories.`);
}

link()
  .then(() => {
    console.log("\nLinking complete!");
    process.exit(0);
  })
  .catch((error) => {
    console.error("Linking failed:", error);
    process.exit(1);
  })
  .finally(() => {
    prisma.$disconnect();
  });
