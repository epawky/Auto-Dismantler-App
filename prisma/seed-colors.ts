/**
 * Seed script for Mini Cooper colors
 * Run with: npx tsx prisma/seed-colors.ts
 */

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// Comprehensive list of Mini Cooper exterior colors
const exteriorColors = [
  // Solid Colors
  { code: "A94", name: "Pepper White", hexCode: "#F5F5F5", isMetallic: false },
  { code: "B86", name: "Chili Red", hexCode: "#B91C1C", isMetallic: false },
  { code: "A63", name: "Volcanic Orange", hexCode: "#EA580C", isMetallic: false },
  { code: "901", name: "Solid Black", hexCode: "#1C1C1C", isMetallic: false },

  // Metallic Colors
  { code: "A96", name: "Melting Silver", hexCode: "#C0C0C0", isMetallic: true },
  { code: "B22", name: "Sparkling Silver", hexCode: "#A8A8A8", isMetallic: true },
  { code: "A62", name: "Starlight Blue", hexCode: "#1E3A5F", isMetallic: true },
  { code: "B71", name: "Midnight Black", hexCode: "#0A0A0A", isMetallic: true },
  { code: "C1B", name: "Moonwalk Grey", hexCode: "#6B7280", isMetallic: true },
  { code: "C2Y", name: "Thunder Grey", hexCode: "#4B5563", isMetallic: true },
  { code: "C4P", name: "Island Blue", hexCode: "#0284C7", isMetallic: true },
  { code: "B59", name: "Deep Blue", hexCode: "#1E40AF", isMetallic: true },
  { code: "C2K", name: "British Racing Green IV", hexCode: "#14532D", isMetallic: true },
  { code: "A67", name: "British Racing Green", hexCode: "#166534", isMetallic: true },
  { code: "C1M", name: "Jungle Green", hexCode: "#15803D", isMetallic: true },
  { code: "C1D", name: "Blazing Red", hexCode: "#DC2626", isMetallic: true },
  { code: "C3Z", name: "Rebel Green", hexCode: "#22C55E", isMetallic: true },
  { code: "C1K", name: "Electric Blue", hexCode: "#2563EB", isMetallic: true },
  { code: "C4B", name: "Zesty Yellow", hexCode: "#FACC15", isMetallic: false },
  { code: "B17", name: "Astro Black", hexCode: "#171717", isMetallic: true },
  { code: "A75", name: "Iced Chocolate", hexCode: "#78350F", isMetallic: true },
  { code: "A44", name: "Pure Silver", hexCode: "#E5E7EB", isMetallic: true },
  { code: "B48", name: "Rooftop Grey", hexCode: "#9CA3AF", isMetallic: true },
  { code: "C38", name: "Enigmatic Black", hexCode: "#0F0F0F", isMetallic: true },
  { code: "C2X", name: "Sage Green", hexCode: "#84CC16", isMetallic: true },
  { code: "C49", name: "Nanuq White", hexCode: "#FAFAFA", isMetallic: true },
  { code: "C5F", name: "Sunny Side", hexCode: "#FDE047", isMetallic: false },
  { code: "C5B", name: "Rooftop Grey Metallic", hexCode: "#71717A", isMetallic: true },
  { code: "C2S", name: "White Silver", hexCode: "#F3F4F6", isMetallic: true },
  { code: "B85", name: "Chestnut", hexCode: "#92400E", isMetallic: true },
  { code: "C1T", name: "Solaris Orange", hexCode: "#F97316", isMetallic: true },
  { code: "A93", name: "Oxygen Blue", hexCode: "#0EA5E9", isMetallic: true },
  { code: "C2R", name: "Untold Purple", hexCode: "#7C3AED", isMetallic: true },
  { code: "C5A", name: "Legend Grey", hexCode: "#52525B", isMetallic: true },
];

// Mini Cooper interior colors/upholstery options
const interiorColors = [
  // Leather Options
  { code: "LCSW", name: "Leather Carbon Black", hexCode: "#1F1F1F", isMetallic: false },
  { code: "LCMW", name: "Leather Chestnut Brown", hexCode: "#78350F", isMetallic: false },
  { code: "LCMR", name: "Leather Malt Brown", hexCode: "#A16207", isMetallic: false },
  { code: "LCCR", name: "Leather Cross Punch Carbon Black", hexCode: "#262626", isMetallic: false },
  { code: "LCDW", name: "Leather Dark Maroon", hexCode: "#7F1D1D", isMetallic: false },
  { code: "LCBW", name: "Leather Beige", hexCode: "#D4C4A8", isMetallic: false },
  { code: "LCRW", name: "Leather Red", hexCode: "#B91C1C", isMetallic: false },
  { code: "LCSB", name: "Leather Satellite Grey", hexCode: "#6B7280", isMetallic: false },

  // Cloth Options
  { code: "CLCB", name: "Cloth Carbon Black", hexCode: "#262626", isMetallic: false },
  { code: "CLFW", name: "Cloth Firework", hexCode: "#404040", isMetallic: false },
  { code: "CLSW", name: "Cloth Satellite Grey", hexCode: "#71717A", isMetallic: false },
  { code: "CLDB", name: "Cloth Double Stripe Black", hexCode: "#1C1C1C", isMetallic: false },

  // Lounge Leather
  { code: "LLCB", name: "Lounge Leather Carbon Black", hexCode: "#171717", isMetallic: false },
  { code: "LLSW", name: "Lounge Leather Satellite Grey", hexCode: "#6B7280", isMetallic: false },
  { code: "LLMB", name: "Lounge Leather Malt Brown", hexCode: "#92400E", isMetallic: false },
  { code: "LLCH", name: "Lounge Leather Chester", hexCode: "#7C2D12", isMetallic: false },

  // JCW Options
  { code: "JCWC", name: "JCW Carbon Black Dinamica", hexCode: "#0A0A0A", isMetallic: false },
  { code: "JCWR", name: "JCW Red Dinamica", hexCode: "#DC2626", isMetallic: false },
];

async function main() {
  console.log("Seeding Mini colors...");

  // Upsert exterior colors
  for (const color of exteriorColors) {
    await prisma.miniColor.upsert({
      where: { code: color.code },
      update: {
        name: color.name,
        colorType: "exterior",
        hexCode: color.hexCode,
        isMetallic: color.isMetallic,
      },
      create: {
        code: color.code,
        name: color.name,
        colorType: "exterior",
        hexCode: color.hexCode,
        isMetallic: color.isMetallic,
      },
    });
  }
  console.log(`Seeded ${exteriorColors.length} exterior colors`);

  // Upsert interior colors
  for (const color of interiorColors) {
    await prisma.miniColor.upsert({
      where: { code: color.code },
      update: {
        name: color.name,
        colorType: "interior",
        hexCode: color.hexCode,
        isMetallic: color.isMetallic,
      },
      create: {
        code: color.code,
        name: color.name,
        colorType: "interior",
        hexCode: color.hexCode,
        isMetallic: color.isMetallic,
      },
    });
  }
  console.log(`Seeded ${interiorColors.length} interior colors`);

  console.log("Done seeding colors!");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
