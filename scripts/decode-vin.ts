/**
 * Mini VIN Decoder Script
 * 
 * Decodes a Mini VIN using RapidAPI and stores the result in the database.
 * 
 * Usage: npx tsx scripts/decode-vin.ts <VIN>
 */

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const RAPIDAPI_KEY = "e2acd64cd5msh5eff07b1f6f7455p12f3f0jsnc7c0526dc447";
const RAPIDAPI_HOST = "auto-parts-catalog.p.rapidapi.com";

async function decodeVin(vin: string) {
  console.log(`Decoding VIN: ${vin}...`);

  const response = await fetch(
    `https://${RAPIDAPI_HOST}/vin/decoder-v3/${vin}`,
    {
      method: "GET",
      headers: {
        "x-rapidapi-host": RAPIDAPI_HOST,
        "x-rapidapi-key": RAPIDAPI_KEY,
      },
    }
  );

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`API request failed: ${response.status} - ${text}`);
  }

  const data = await response.json();
  
  if (!data || !Array.isArray(data)) {
    throw new Error("Invalid response from API");
  }

  // Flatten the response for easier access
  const details: Record<string, string> = {};
  data.forEach((section: any) => {
    if (section.information) {
      Object.entries(section.information).forEach(([key, value]) => {
        details[key] = String(value);
      });
    }
  });

  console.log("Decoded information:");
  console.log(JSON.stringify(details, null, 2));

  // Save to database
  const result = await prisma.miniVin.upsert({
    where: { vin },
    update: {
      make: details["Make"] || details["Brand"],
      model: details["Model"],
      year: details["Year"] || details["Model year"],
      engine: details["Engine"] || details["Engine type"],
      fuelType: details["Fuel type"],
      details,
      rawData: data as any,
      updatedAt: new Date(),
    },
    create: {
      vin,
      make: details["Make"] || details["Brand"],
      model: details["Model"],
      year: details["Year"] || details["Model year"],
      engine: details["Engine"] || details["Engine type"],
      fuelType: details["Fuel type"],
      details,
      rawData: data as any,
    },
  });

  console.log(`\nSaved to database with ID: ${result.id}`);
  return result;
}

const vin = process.argv[2];

if (!vin) {
  console.error("Please provide a VIN as an argument.");
  console.log("Usage: npx tsx scripts/decode-vin.ts <VIN>");
  process.exit(1);
}

decodeVin(vin)
  .then(() => {
    console.log("Done!");
    process.exit(0);
  })
  .catch((error) => {
    console.error("Decoding failed:", error);
    process.exit(1);
  })
  .finally(() => {
    prisma.$disconnect();
  });
