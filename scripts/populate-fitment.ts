/**
 * Populate Mini Part Fitment Rules
 * 
 * Generates fitment rules (compatibility) based on VehicleSpec records.
 * Rules are grouped by Category and Platform.
 * 
 * Usage: npx tsx scripts/populate-fitment.ts
 */

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function populate() {
  console.log("Generating Fitment Rules from Vehicle Specs...");

  const platforms = await prisma.miniPlatform.findMany();
  const categories = await prisma.miniPartCategory.findMany();
  const specs = await prisma.vehicleSpec.findMany({
    include: { platform: true }
  });

  console.log(`Found ${platforms.length} platforms, ${categories.length} categories, and ${specs.length} specs.`);

  let fitmentCount = 0;

  // We group specs by Platform and Category to find the min/max years
  // Note: Since parts are currently mapped to categories, we use categories as the pivot.
  
  for (const platform of platforms) {
    console.log(`Processing Platform: ${platform.platformCode}...`);
    
    // For each platform, we find all engines used
    const platformSpecs = specs.filter(s => s.platformId === platform.id);
    const engines = [...new Set(platformSpecs.map(s => {
      const details = (s.rawData as any)?.vehicleTypeDetails;
      return details?.engCodes ? details.engCodes.split(" ")[0] : null;
    }).filter(Boolean))];

    for (const category of categories) {
      // 1. Create a "Global" rule for the platform + category (ALL engines)
      const catSpecs = platformSpecs.filter(s => {
        // This is a simplification: if a platform has specs, we assume the category applies
        // In a real scenario, we might check if any parts in this category exist for this platform
        return true; 
      });

      if (catSpecs.length > 0) {
        const years = catSpecs.map(s => {
          const details = (s.rawData as any)?.vehicleTypeDetails;
          return details?.constructionIntervalStart ? parseInt(details.constructionIntervalStart.split("-")[0]) : null;
        }).filter(Boolean) as number[];

        if (years.length > 0) {
          const yearStart = Math.min(...years);
          const yearEnd = Math.max(...years);

          // Create/Update the "ALL" engine rule
          await prisma.miniFitment.create({
            data: {
              categoryId: category.id,
              platformId: platform.id,
              engine: "ALL",
              yearStart: yearStart,
              yearEnd: yearEnd,
              notes: `General fitment for ${platform.platformCode} ${category.name}`
            }
          });
          fitmentCount++;

          // 2. Create engine-specific rules
          for (const engine of engines) {
            const engineSpecs = catSpecs.filter(s => {
              const details = (s.rawData as any)?.vehicleTypeDetails;
              return details?.engCodes?.includes(engine);
            });

            if (engineSpecs.length > 0) {
              const engineYears = engineSpecs.map(s => {
                const details = (s.rawData as any)?.vehicleTypeDetails;
                return details?.constructionIntervalStart ? parseInt(details.constructionIntervalStart.split("-")[0]) : null;
              }).filter(Boolean) as number[];

              if (engineYears.length > 0) {
                await prisma.miniFitment.create({
                  data: {
                    categoryId: category.id,
                    platformId: platform.id,
                    engine: engine as string,
                    yearStart: Math.min(...engineYears),
                    yearEnd: Math.max(...engineYears),
                    notes: `Specific fitment for ${engine} engine`
                  }
                });
                fitmentCount++;
              }
            }
          }
        }
      }
    }
  }

  console.log(`\nGenerated ${fitmentCount} fitment rules.`);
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
