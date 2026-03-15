/**
 * Populate Mini Vehicle Configurations
 * 
 * Extracts year, engine, trim, and drivetrain data from VehicleSpec records
 * and populates the MiniVehicle table.
 * 
 * Usage: npx tsx scripts/populate-vehicles.ts
 */

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function populate() {
  console.log("Populating Mini Vehicle Configurations...");
  
  const specs = await prisma.vehicleSpec.findMany({
    include: { platform: true }
  });
  console.log(`Processing ${specs.length} VehicleSpec records...`);

  let count = 0;
  for (const spec of specs) {
    if (!spec.platformId || !spec.platform) continue;

    const rawData = spec.rawData as any;
    const details = rawData?.vehicleTypeDetails || {};
    
    // Extract data
    const platformCode = spec.platform.platformCode;
    const model = spec.name || details.typeEngineName || "Unknown";
    
    // Parse years (constructionIntervalStart is "YYYY-MM-DD")
    const startYear = details.constructionIntervalStart 
      ? parseInt(details.constructionIntervalStart.split("-")[0]) 
      : spec.platform.startYear || 0;
    
    const endYearStr = details.constructionIntervalEnd;
    const endYear = endYearStr ? parseInt(endYearStr.split("-")[0]) : (spec.platform.endYear || 2024);

    // Extract engine code (e.g., "W10 B16 A" -> "W10")
    const engineCode = details.engCodes ? details.engCodes.split(" ")[0] : "Unknown";
    const drivetrain = details.driveType || "Unknown";
    
    // Generate years in range
    for (let year = startYear; year <= endYear; year++) {
      const vehicleId = `${platformCode}-${year}-${engineCode}`;
      
      await prisma.miniVehicle.upsert({
        where: { id: vehicleId },
        update: {
          model: model,
          engine: engineCode,
          drivetrain: drivetrain,
          updatedAt: new Date(),
        },
        create: {
          id: vehicleId,
          platformId: spec.platformId,
          year: year,
          model: model,
          engine: engineCode,
          drivetrain: drivetrain,
        },
      });
      count++;
    }
  }
  
  console.log(`\nCreated/Updated ${count} vehicle configuration entries.`);
}

populate()
  .then(() => {
    console.log("\nPopulation complete!");
    process.exit(0);
  })
  .catch((error) => {
    console.error("Population failed:", error);
    process.exit(1);
  })
  .finally(() => {
    prisma.$disconnect();
  });
