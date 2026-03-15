/**
 * Link Existing Data to Mini Platforms
 * 
 * Goes through existing VehicleSpec records and links them to the correct
 * MiniPlatform based on the model information in rawData.
 * 
 * Usage: npx tsx scripts/link-platforms.ts
 */

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function link() {
  console.log("Linking local data to Mini Platforms...");
  
  const platforms = await prisma.miniPlatform.findMany();
  console.log(`Found ${platforms.length} platforms.`);

  // 1. Link VehicleSpec
  const specs = await prisma.vehicleSpec.findMany({
    where: { platformId: null }
  });
  console.log(`Processing ${specs.length} VehicleSpec records...`);

  let specCount = 0;
  for (const spec of specs) {
    const rawData = spec.rawData as any;
    const modelType = rawData?.vehicleTypeDetails?.modelType || "";
    
    const platform = platforms.find(p => modelType.includes(p.platformCode));
    
    if (platform) {
      await prisma.vehicleSpec.update({
        where: { id: spec.id },
        data: { platformId: platform.id }
      });
      specCount++;
    }
  }
  console.log(`  Linked ${specCount} VehicleSpec records.`);

  // 2. MiniPart - Since we don't have model info in the table, we skip for now
  // or we could try to match by part number if we find them in VehicleSpec context,
  // but that's complex without active API lookups.
  console.log("MiniPart linking skipped (no direct model association in current table).");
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
