/**
 * API Route for VIN Decoding
 *
 * GET /api/vin?vin=XXXXX - Decode a VIN (checks cache first, then API)
 *
 * Tries RapidAPI Auto Parts Catalog first (more color data), falls back to NHTSA
 */

import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { prisma } from "../db.server";

// RapidAPI Auto Parts Catalog - has paint codes and colors
const RAPIDAPI_KEY = process.env.RAPIDAPI_KEY || "";
const RAPIDAPI_HOST = "auto-parts-catalog.p.rapidapi.com";

// NHTSA vPIC API - free fallback
const NHTSA_API_URL = "https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues";

interface VinDecodeResult {
  make: string | null;
  model: string | null;
  year: string | null;
  engine: string | null;
  engineCylinders: string | null;
  displacementL: string | null;
  turbo: string | null;
  fuelType: string | null;
  exteriorColor: string | null;
  exteriorColorCode: string | null;
  interiorColor: string | null;
  interiorColorCode: string | null;
  bodyClass: string | null;
  driveType: string | null;
  transmission: string | null;
  trim: string | null;
  series: string | null;
  details: Record<string, string>;
  rawData: any;
}

// Try RapidAPI Auto Parts Catalog first
async function tryRapidApi(vin: string): Promise<VinDecodeResult | null> {
  if (!RAPIDAPI_KEY) return null;

  try {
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
      console.log("RapidAPI returned:", response.status);
      return null;
    }

    const data = await response.json();

    if (!data || !Array.isArray(data) || data.length === 0) {
      return null;
    }

    // Flatten the response - RapidAPI returns array of sections
    const details: Record<string, string> = {};
    data.forEach((section: any) => {
      if (section.information) {
        Object.entries(section.information).forEach(([key, value]) => {
          if (value) details[key] = String(value);
        });
      }
    });

    return {
      make: details["Make"] || details["Brand"] || null,
      model: details["Model"] || null,
      year: details["Year"] || details["Model year"] || null,
      engine: details["Engine"] || details["Engine type"] || null,
      engineCylinders: details["Cylinders"] || details["Engine cylinders"] || null,
      displacementL: details["Displacement"] || details["Engine displacement"] || null,
      turbo: details["Turbo"] || details["Forced induction"] || null,
      fuelType: details["Fuel type"] || null,
      exteriorColor: details["Exterior color"] || details["Color"] || null,
      exteriorColorCode: details["Paint code"] || details["Color code"] || null,
      interiorColor: details["Interior color"] || details["Upholstery"] || null,
      interiorColorCode: details["Interior code"] || null,
      bodyClass: details["Body type"] || details["Body"] || null,
      driveType: details["Drive type"] || details["Drivetrain"] || null,
      transmission: details["Transmission"] || null,
      trim: details["Trim"] || details["Version"] || null,
      series: details["Series"] || null,
      details,
      rawData: data,
    };
  } catch (error) {
    console.error("RapidAPI error:", error);
    return null;
  }
}

// Fallback to NHTSA
async function tryNhtsa(vin: string): Promise<VinDecodeResult | null> {
  try {
    const response = await fetch(
      `${NHTSA_API_URL}/${vin}?format=json`,
      {
        method: "GET",
        headers: { "Accept": "application/json" },
      }
    );

    if (!response.ok) return null;

    const data = await response.json();

    if (!data?.Results?.[0]) return null;

    const result = data.Results[0];

    // Check for complete errors
    if (result.ErrorCode && result.ErrorCode !== "0" && result.ErrorCode !== "1") {
      if (!result.Make && !result.Model && !result.ModelYear) {
        return null;
      }
    }

    // Build engine description with more details
    const engineParts = [
      result.DisplacementL ? `${result.DisplacementL}L` : null,
      result.EngineCylinders ? `${result.EngineCylinders}cyl` : null,
      result.EngineConfiguration,
      result.FuelTypePrimary,
      result.Turbo === "Yes" ? "Turbo" : null,
      result.EngineHP ? `${result.EngineHP}hp` : null,
    ].filter(Boolean);
    const engine = engineParts.join(" ") || null;

    // Build trim - combine multiple possible sources
    const trimParts = [
      result.Trim,
      result.Series,
    ].filter(Boolean);
    const trim = trimParts.join(" ") || null;

    // Build details object
    const details: Record<string, string> = {};
    Object.entries(result).forEach(([key, value]) => {
      if (value && typeof value === "string" && value.trim() !== "") {
        details[key] = value;
      }
    });

    return {
      make: result.Make || null,
      model: result.Model || null,
      year: result.ModelYear || null,
      engine,
      engineCylinders: result.EngineCylinders || null,
      displacementL: result.DisplacementL || null,
      turbo: result.Turbo || null,
      fuelType: result.FuelTypePrimary || null,
      exteriorColor: result.ExteriorColor || null,
      exteriorColorCode: null, // NHTSA doesn't provide paint codes
      interiorColor: null, // NHTSA doesn't provide interior color
      interiorColorCode: null,
      bodyClass: result.BodyClass || null,
      driveType: result.DriveType || null,
      transmission: result.TransmissionStyle || null,
      trim,
      series: result.Series || null,
      details,
      rawData: data,
    };
  } catch (error) {
    console.error("NHTSA API error:", error);
    return null;
  }
}

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const vin = url.searchParams.get("vin");

  if (!vin) {
    return json({ error: "VIN parameter required" }, { status: 400 });
  }

  const vinUpper = vin.toUpperCase().trim();

  // Validate VIN format (should be 17 characters for modern vehicles)
  if (vinUpper.length < 11) {
    return json({ error: "VIN must be at least 11 characters" }, { status: 400 });
  }

  try {
    // Check cache first
    const cached = await prisma.miniVin.findFirst({
      where: { vin: vinUpper },
    });

    if (cached) {
      // Look up platform code based on year
      const yearNum = cached.year ? parseInt(cached.year, 10) : null;
      let platformCode: string | null = null;

      if (yearNum) {
        const platform = await prisma.miniPlatform.findFirst({
          where: {
            AND: [
              { startYear: { lte: yearNum } },
              { endYear: { gte: yearNum } },
            ],
          },
          select: { platformCode: true },
        });
        platformCode = platform?.platformCode || null;
      }

      // Get colors from cached details
      const details = cached.details as Record<string, string> | null;

      return json({
        source: "cache",
        vin: cached.vin,
        make: cached.make,
        model: cached.model,
        year: cached.year,
        engine: cached.engine,
        fuelType: cached.fuelType,
        exteriorColor: details?.["Exterior color"] || details?.ExteriorColor || details?.Color || null,
        exteriorColorCode: details?.["Paint code"] || details?.["Color code"] || null,
        interiorColor: details?.["Interior color"] || details?.Upholstery || null,
        interiorColorCode: details?.["Interior code"] || null,
        bodyClass: details?.["Body type"] || details?.BodyClass || null,
        driveType: details?.["Drive type"] || details?.DriveType || null,
        transmission: details?.Transmission || details?.TransmissionStyle || null,
        trim: details?.Trim || null,
        series: details?.Series || null,
        platformCode,
        details: cached.details,
      });
    }

    // Try RapidAPI first (more detailed color data), fall back to NHTSA
    let result = await tryRapidApi(vinUpper);
    let source = "rapidapi";

    if (!result) {
      result = await tryNhtsa(vinUpper);
      source = "nhtsa";
    }

    if (!result) {
      return json({ error: "VIN decode failed - no data from APIs" }, { status: 404 });
    }

    // Save to cache
    await prisma.miniVin.upsert({
      where: { vin: vinUpper },
      update: {
        make: result.make,
        model: result.model,
        year: result.year,
        engine: result.engine,
        fuelType: result.fuelType,
        details: result.details,
        rawData: result.rawData,
        updatedAt: new Date(),
      },
      create: {
        vin: vinUpper,
        make: result.make,
        model: result.model,
        year: result.year,
        engine: result.engine,
        fuelType: result.fuelType,
        details: result.details,
        rawData: result.rawData,
      },
    });

    // Look up platform code based on year
    const yearNum = result.year ? parseInt(result.year, 10) : null;
    let platformCode: string | null = null;

    if (yearNum) {
      const platform = await prisma.miniPlatform.findFirst({
        where: {
          AND: [
            { startYear: { lte: yearNum } },
            { endYear: { gte: yearNum } },
          ],
        },
        select: { platformCode: true },
      });
      platformCode = platform?.platformCode || null;
    }

    return json({
      source,
      vin: vinUpper,
      make: result.make,
      model: result.model,
      year: result.year,
      engine: result.engine,
      engineCylinders: result.engineCylinders,
      displacementL: result.displacementL,
      turbo: result.turbo,
      fuelType: result.fuelType,
      exteriorColor: result.exteriorColor,
      exteriorColorCode: result.exteriorColorCode,
      interiorColor: result.interiorColor,
      interiorColorCode: result.interiorColorCode,
      bodyClass: result.bodyClass,
      driveType: result.driveType,
      transmission: result.transmission,
      trim: result.trim,
      series: result.series,
      platformCode,
      details: result.details,
    });

  } catch (error) {
    console.error("VIN API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "VIN decode failed" },
      { status: 500 }
    );
  }
}
