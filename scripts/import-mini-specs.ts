/**
 * Import Mini Vehicle Technical Specifications
 * 
 * Iterates through Mini models and vehicle types to pull detailed 
 * technical specifications and store them in the database.
 * 
 * Usage: npx tsx scripts/import-mini-specs.ts
 */

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const RAPIDAPI_KEY = "e2acd64cd5msh5eff07b1f6f7455p12f3f0jsnc7c0526dc447";
const RAPIDAPI_HOST = "auto-parts-catalog.p.rapidapi.com";
const BASE_URL = `https://${RAPIDAPI_HOST}`;

const MINI_MANUFACTURER_ID = 1523;
const COUNTRY_FILTER_ID = 93;
const TYPE_ID = 1;

// Mini model IDs
const MINI_MODELS = [
  { id: 4768, name: "MINI (R50, R53)" },
  { id: 5088, name: "MINI Convertible (R52)" },
  { id: 6444, name: "MINI CLUBMAN (R55)" },
  { id: 7996, name: "MINI (R56)" },
  { id: 8045, name: "MINI Convertible (R57)" },
  { id: 8981, name: "MINI COUNTRYMAN (R60)" },
  { id: 9725, name: "MINI Coupe (R58)" },
  { id: 10090, name: "MINI Roadster (R59)" },
  { id: 11083, name: "MINI CLUBVAN (R55)" },
  { id: 11216, name: "MINI PACEMAN (R61)" },
  { id: 11753, name: "MINI (F56)" },
  { id: 12860, name: "MINI (F55)" },
  { id: 14380, name: "MINI CLUBMAN (F54)" },
  { id: 14829, name: "MINI Convertible (F57)" },
  { id: 37158, name: "MINI COUNTRYMAN (F60)" },
  { id: 44849, name: "MINI COUNTRYMAN (U25)" },
  { id: 44856, name: "MINI COOPER (J01)" },
  { id: 45244, name: "MINI (F66, F65)" },
  { id: 45387, name: "MINI ACEMAN (J05)" },
  { id: 90127, name: "MINI Convertible (F67)" },
];

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchFromAPI(endpoint: string): Promise<any> {
  const response = await fetch(`${BASE_URL}${endpoint}`, {
    method: "GET",
    headers: {
      "x-rapidapi-host": RAPIDAPI_HOST,
      "x-rapidapi-key": RAPIDAPI_KEY,
    },
  });

  if (!response.ok) {
    const text = await response.text();
    if (text.includes("exceeded") || text.includes("limit")) {
      throw new Error("API quota exceeded");
    }
    throw new Error(`API request failed: ${response.status} - ${text}`);
  }

  return response.json();
}

async function getVehicleTypes(modelId: number) {
  const data = await fetchFromAPI(
    `/types/type-id/${TYPE_ID}/list-vehicles-id/${modelId}/lang-id/4/country-filter-id/${COUNTRY_FILTER_ID}`
  );
  return data.modelTypes || [];
}

async function getVehicleDetails(vehicleId: number) {
  // Try two endpoints to get the most data
  try {
    const details = await fetchFromAPI(
        `/types/type-id/${TYPE_ID}/vehicle-type-details/${vehicleId}/lang-id/4/country-filter-id/${COUNTRY_FILTER_ID}`
    );
    return details;
  } catch (e) {
    console.error(`Error fetching details for vehicle ${vehicleId}`);
    return null;
  }
}

async function importSpecs() {
  console.log("Starting Mini Vehicle Specifications Import...");
  
  for (const model of MINI_MODELS) {
    console.log(`\nProcessing Model: ${model.name} (${model.id})`);
    
    try {
      const types = await getVehicleTypes(model.id);
      console.log(`Found ${types.length} vehicle types`);
      
      for (const type of types) {
        console.log(`  Importing specs for: ${type.typeEngineName} (${type.vehicleId})...`);
        
        const details = await getVehicleDetails(type.vehicleId);
        if (!details) continue;

        // Find platform by matching code in model name or details
        const modelName = model.name;
        const platforms = await prisma.miniPlatform.findMany();
        const platform = platforms.find(p => modelName.includes(p.platformCode));

        await prisma.vehicleSpec.upsert({
          where: { vehicleId: type.vehicleId },
          update: {
            manufacturerId: MINI_MANUFACTURER_ID,
            modelId: model.id,
            name: type.typeEngineName,
            constructionType: details.constructionType,
            engineType: details.engineType,
            powerHp: details.powerHp,
            powerKw: details.powerKw,
            capacity: details.capacity,
            cylinders: details.cylinders,
            valves: details.valves,
            fuelType: details.fuelType,
            driveType: details.driveType,
            brakeSystem: details.brakeSystem,
            platformId: platform?.id,
            details: details as any,
            rawData: details as any,
            updatedAt: new Date(),
          },
          create: {
            vehicleId: type.vehicleId,
            manufacturerId: MINI_MANUFACTURER_ID,
            modelId: model.id,
            name: type.typeEngineName,
            constructionType: details.constructionType,
            engineType: details.engineType,
            powerHp: details.powerHp,
            powerKw: details.powerKw,
            capacity: details.capacity,
            cylinders: details.cylinders,
            valves: details.valves,
            fuelType: details.fuelType,
            driveType: details.driveType,
            brakeSystem: details.brakeSystem,
            platformId: platform?.id,
            details: details as any,
            rawData: details as any,
          },
        });

        // Rate limiting
        await sleep(200);
      }
    } catch (error) {
      console.error(`Error processing model ${model.name}:`, error);
      if (String(error).includes("quota exceeded")) {
        console.log("Quotal exceeded, stopping.");
        break;
      }
    }
    
    await sleep(500);
  }
}

importSpecs()
  .then(() => {
    console.log("\nDone!");
    process.exit(0);
  })
  .catch((error) => {
    console.error("Import failed:", error);
    process.exit(1);
  })
  .finally(() => {
    prisma.$disconnect();
  });
