/**
 * Import ALL Mini Parts from TecDoc/RapidAPI Auto Parts Catalog
 *
 * MINI Manufacturer ID: 1523
 * Country Filter ID: 93
 *
 * Usage: npx tsx scripts/import-all-mini-parts.ts
 */

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const RAPIDAPI_KEY = "e2acd64cd5msh5eff07b1f6f7455p12f3f0jsnc7c0526dc447";
const RAPIDAPI_HOST = "auto-parts-catalog.p.rapidapi.com";
const BASE_URL = `https://${RAPIDAPI_HOST}`;

// Mini manufacturer ID in TecDoc
const MINI_MANUFACTURER_ID = 1523;
const COUNTRY_FILTER_ID = 93;
const TYPE_ID = 1; // Passenger cars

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

interface VehicleType {
  vehicleId: number;
  manufacturerName: string;
  modelName: string;
  typeEngineName: string;
}

interface Category {
  categoryId1?: number;
  categoryId2?: number;
  categoryId3?: number;
  categoryId4?: number;
  categoryName1?: string;
  categoryName2?: string;
  categoryName3?: string;
  categoryName4?: string;
  level: number;
}

interface TecDocArticle {
  articleId: number;
  articleNo: string;
  articleProductName?: string;
  supplierName?: string;
  supplierId?: number;
  s3image?: string;
  productId?: number;
}

interface CrossReference {
  crossManufacturerName: string;
  crossNumber: string;
}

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
      throw new Error("API quota exceeded - upgrade plan or wait for reset");
    }
    throw new Error(`API request failed: ${response.status} - ${text}`);
  }

  return response.json();
}

async function getVehicleTypes(modelId: number): Promise<VehicleType[]> {
  try {
    const data = await fetchFromAPI(
      `/types/type-id/${TYPE_ID}/list-vehicles-id/${modelId}/lang-id/4/country-filter-id/${COUNTRY_FILTER_ID}`
    );
    return data.modelTypes || [];
  } catch (error) {
    console.error(`Error fetching vehicle types for model ${modelId}:`, error);
    return [];
  }
}

async function getCategories(vehicleId: number): Promise<Category[]> {
  try {
    const data = await fetchFromAPI(
      `/category/type-id/${TYPE_ID}/products-groups-variant-1/${vehicleId}/lang-id/4`
    );
    return data.categories || [];
  } catch (error) {
    console.error(`Error fetching categories for vehicle ${vehicleId}:`, error);
    return [];
  }
}

async function getArticles(
  vehicleId: number,
  categoryId: number
): Promise<TecDocArticle[]> {
  try {
    const data = await fetchFromAPI(
      `/articles/list/type-id/${TYPE_ID}/vehicle-id/${vehicleId}/category-id/${categoryId}/lang-id/4`
    );
    return data.articles || [];
  } catch (error) {
    console.error(
      `Error fetching articles for vehicle ${vehicleId}, category ${categoryId}:`,
      error
    );
    return [];
  }
}

async function getCrossReferences(articleNo: string): Promise<CrossReference[]> {
  try {
    const data = await fetchFromAPI(
      `/artlookup/search-for-the-oem-cross-references-through-aftermarket-parts-references/article-oem-no/${encodeURIComponent(articleNo)}`
    );
    return data.articles || [];
  } catch (error) {
    // Cross-reference lookup may fail for some parts, that's okay
    return [];
  }
}

async function importArticle(
  article: TecDocArticle,
  modelName: string,
  categoryName: string,
  crossRefs: CrossReference[],
  platformId?: string | null
): Promise<boolean> {
  try {
    // Extract OEM numbers (from MINI/BMW manufacturers)
    const oemNumbers = crossRefs
      .filter((cr) => cr.crossManufacturerName === "MINI" || cr.crossManufacturerName === "BMW")
      .map((cr) => cr.crossNumber);

    // Extract cross-references (from other manufacturers)
    const crossReferences = crossRefs
      .filter((cr) => cr.crossManufacturerName !== "MINI" && cr.crossManufacturerName !== "BMW")
      .map((cr) => `${cr.crossManufacturerName}: ${cr.crossNumber}`);

    await prisma.miniPart.upsert({
      where: { articleNo: article.articleNo },
      update: {
        brandName: article.supplierName,
        brandId: article.supplierId,
        articleId: article.articleId,
        description: article.articleProductName,
        genericArticle: categoryName,
        oemNumbers: [...new Set(oemNumbers)], // Deduplicate
        crossReferences: [...new Set(crossReferences)], // Deduplicate
        imageUrl: article.s3image,
        platformId: platformId,
        rawData: { ...article, crossRefs } as any,
        updatedAt: new Date(),
      },
      create: {
        articleNo: article.articleNo,
        brandName: article.supplierName,
        brandId: article.supplierId,
        articleId: article.articleId,
        description: article.articleProductName,
        genericArticle: categoryName,
        oemNumbers: [...new Set(oemNumbers)],
        crossReferences: [...new Set(crossReferences)],
        imageUrl: article.s3image,
        platformId: platformId,
        rawData: { ...article, crossRefs } as any,
      },
    });
    return true;
  } catch (error) {
    console.error(`Error importing ${article.articleNo}:`, error);
    return false;
  }
}

// Get the deepest category ID from a category object
function getDeepestCategoryId(category: Category): number | null {
  return category.categoryId4 || category.categoryId3 || category.categoryId2 || category.categoryId1 || null;
}

function getCategoryName(category: Category): string {
  const names = [
    category.categoryName1,
    category.categoryName2,
    category.categoryName3,
    category.categoryName4,
  ].filter(Boolean);
  return names.join(" > ");
}

async function importMiniPartsForModel(model: { id: number; name: string }): Promise<{ imported: number; errors: number }> {
  let totalImported = 0;
  let totalErrors = 0;
  const seenArticles = new Set<string>();

  console.log(`\n${"=".repeat(60)}`);
  console.log(`Processing: ${model.name} (Model ID: ${model.id})`);
  console.log("=".repeat(60));

  // Get vehicle types for this model
  const vehicleTypes = await getVehicleTypes(model.id);
  console.log(`Found ${vehicleTypes.length} vehicle types`);

  if (vehicleTypes.length === 0) {
    return { imported: 0, errors: 0 };
  }

  // Process first vehicle type (they share most parts)
  const vehicle = vehicleTypes[0];
  console.log(`\nUsing vehicle: ${vehicle.typeEngineName} (ID: ${vehicle.vehicleId})`);

  // Get categories for this vehicle
  const categories = await getCategories(vehicle.vehicleId);
  console.log(`Found ${categories.length} categories`);

  // Get unique leaf categories (deepest level)
  const leafCategories = categories.filter((cat) => {
    const catId = getDeepestCategoryId(cat);
    if (!catId) return false;
    // Check if this is a leaf (no other category has this as a parent)
    return !categories.some(
      (other) =>
        other.categoryId1 === catId ||
        other.categoryId2 === catId ||
        other.categoryId3 === catId
    );
  });

  console.log(`Processing ${leafCategories.length} leaf categories...`);

  for (const category of leafCategories) {
    const categoryId = getDeepestCategoryId(category);
    if (!categoryId) continue;

    const categoryName = getCategoryName(category);

    try {
      const articles = await getArticles(vehicle.vehicleId, categoryId);

      if (articles.length > 0) {
        console.log(`  ${categoryName}: ${articles.length} articles`);
      }

      // Find platform for this model
      const platforms = await prisma.miniPlatform.findMany();
      const platform = platforms.find(p => model.name.includes(p.platformCode));

      for (const article of articles) {
        // Skip if we've already processed this article
        if (seenArticles.has(article.articleNo)) continue;
        seenArticles.add(article.articleNo);

        // Get cross-references for this article
        const crossRefs = await getCrossReferences(article.articleNo);

        const success = await importArticle(article, model.name, categoryName, crossRefs, platform?.id);
        if (success) {
          totalImported++;
        } else {
          totalErrors++;
        }

        // Rate limiting - be gentle with the API
        await sleep(100);
      }

      // Rate limiting between categories
      await sleep(200);
    } catch (error) {
      console.error(`  Error processing category ${categoryName}:`, error);
      if (String(error).includes("quota exceeded")) {
        throw error; // Re-throw quota errors to stop processing
      }
    }
  }

  return { imported: totalImported, errors: totalErrors };
}

async function importAllMiniParts(): Promise<void> {
  console.log("=".repeat(60));
  console.log("  MINI Parts Import Script - FULL RUN");
  console.log("  Manufacturer ID: 1523");
  console.log("  Country Filter: 93");
  console.log(`  Models to process: ${MINI_MODELS.length}`);
  console.log("=".repeat(60));

  let grandTotalImported = 0;
  let grandTotalErrors = 0;

  // Process ALL models
  const modelsToProcess = MINI_MODELS;

  for (const model of modelsToProcess) {
    try {
      const { imported, errors } = await importMiniPartsForModel(model);
      grandTotalImported += imported;
      grandTotalErrors += errors;

      console.log(`\n  Model Complete: ${imported} imported, ${errors} errors`);
    } catch (error) {
      console.error(`\nError processing model ${model.name}:`, error);
      if (String(error).includes("quota exceeded")) {
        console.log("\n*** API QUOTA EXCEEDED - Stopping import ***");
        break;
      }
    }

    // Rate limiting between models
    await sleep(1000);
  }

  console.log("\n" + "=".repeat(60));
  console.log("  Import Complete!");
  console.log(`  Total Imported: ${grandTotalImported}`);
  console.log(`  Total Errors: ${grandTotalErrors}`);
  console.log("=".repeat(60));

  // Show sample of imported data
  const sampleParts = await prisma.miniPart.findMany({
    take: 5,
    orderBy: { createdAt: "desc" },
    select: {
      articleNo: true,
      brandName: true,
      description: true,
      oemNumbers: true,
      crossReferences: true,
    },
  });

  console.log("\nSample imported parts:");
  for (const part of sampleParts) {
    console.log(`  - ${part.articleNo} (${part.brandName}): ${part.description}`);
    if (part.oemNumbers.length > 0) {
      console.log(`    OEM: ${part.oemNumbers.slice(0, 3).join(", ")}${part.oemNumbers.length > 3 ? "..." : ""}`);
    }
    if (part.crossReferences.length > 0) {
      console.log(`    Cross-refs: ${part.crossReferences.slice(0, 2).join(", ")}${part.crossReferences.length > 2 ? "..." : ""}`);
    }
  }
}

// Main execution
importAllMiniParts()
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
