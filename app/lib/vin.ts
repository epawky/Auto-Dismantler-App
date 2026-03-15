/**
 * VIN Decoder Provider Wrapper
 *
 * Abstracts VIN decoding across different providers (NHTSA, CarMD, Vincario, etc.)
 * Default provider is NHTSA (free, no API key required).
 */

import {
  vinDecoderEnabled,
  vinDecoderProvider,
  vinDecoderApiKey,
  isVinDecoderConfigured,
} from "./env";

// =============================================================================
// Types
// =============================================================================

export interface VinDecodeResult {
  success: boolean;
  vin: string;
  provider: string;
  providerVersion?: string;
  rawPayload: unknown;
  normalizedPayload: NormalizedVinPayload | null;
  error?: string;
  errorCode?: string;
}

export interface NormalizedVinPayload {
  make: string | null;
  model: string | null;
  modelYear: number | null;
  trim: string | null;
  bodyStyle: string | null;
  driveType: string | null;
  engineDisplacement: string | null;
  engineCylinders: number | null;
  fuelType: string | null;
  transmission: string | null;
  series: string | null;
  manufacturerName: string | null;
  plantCountry: string | null;
  vehicleType: string | null;
}

export interface NhtsaDecodeResponse {
  Count: number;
  Message: string;
  SearchCriteria: string;
  Results: NhtsaResultItem[];
}

export interface NhtsaResultItem {
  Variable: string;
  VariableId: number;
  Value: string | null;
  ValueId: string | null;
}

// =============================================================================
// Error Handling
// =============================================================================

export class VinDecodeError extends Error {
  constructor(
    message: string,
    public code: string,
    public provider: string
  ) {
    super(message);
    this.name = "VinDecodeError";
  }
}

// =============================================================================
// VIN Validation
// =============================================================================

/**
 * Basic VIN format validation
 * VINs must be exactly 17 alphanumeric characters (excluding I, O, Q)
 */
export function isValidVinFormat(vin: string): boolean {
  if (!vin || typeof vin !== "string") return false;
  const cleanVin = vin.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (cleanVin.length !== 17) return false;
  // VINs cannot contain I, O, or Q
  if (/[IOQ]/.test(cleanVin)) return false;
  return true;
}

/**
 * Normalize VIN to uppercase without spaces/dashes
 */
export function normalizeVin(vin: string): string {
  return vin.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

// =============================================================================
// Provider Availability
// =============================================================================

/**
 * Check if VIN decoder is available
 */
export function isVinDecoderAvailable(): boolean {
  return vinDecoderEnabled && isVinDecoderConfigured();
}

// =============================================================================
// NHTSA Provider (Free, No API Key)
// =============================================================================

const NHTSA_BASE_URL = "https://vpic.nhtsa.dot.gov/api/vehicles";

/**
 * Decode VIN using NHTSA vPIC API (free, no key required)
 */
async function decodeVinWithNhtsa(vin: string): Promise<VinDecodeResult> {
  const normalizedVin = normalizeVin(vin);

  if (!isValidVinFormat(normalizedVin)) {
    return {
      success: false,
      vin: normalizedVin,
      provider: "nhtsa",
      rawPayload: null,
      normalizedPayload: null,
      error: "Invalid VIN format",
      errorCode: "INVALID_VIN_FORMAT",
    };
  }

  try {
    const url = `${NHTSA_BASE_URL}/DecodeVin/${normalizedVin}?format=json`;
    const response = await fetch(url);

    if (!response.ok) {
      return {
        success: false,
        vin: normalizedVin,
        provider: "nhtsa",
        rawPayload: null,
        normalizedPayload: null,
        error: `NHTSA API error: ${response.status}`,
        errorCode: "PROVIDER_ERROR",
      };
    }

    const data: NhtsaDecodeResponse = await response.json();

    // Check for decode errors in the response
    const errorCode = findNhtsaValue(data.Results, "Error Code");
    const errorText = findNhtsaValue(data.Results, "Error Text");

    // Error codes: 0 = no errors, 1 = VIN not found, etc.
    if (errorCode && parseInt(errorCode, 10) > 0) {
      // Check if it's a partial decode or complete failure
      const make = findNhtsaValue(data.Results, "Make");
      if (!make) {
        return {
          success: false,
          vin: normalizedVin,
          provider: "nhtsa",
          providerVersion: "vPIC",
          rawPayload: data,
          normalizedPayload: null,
          error: errorText || "VIN decode failed",
          errorCode: "DECODE_FAILED",
        };
      }
    }

    const normalizedPayload = normalizeNhtsaResponse(data.Results);

    return {
      success: true,
      vin: normalizedVin,
      provider: "nhtsa",
      providerVersion: "vPIC",
      rawPayload: data,
      normalizedPayload,
    };
  } catch (error) {
    return {
      success: false,
      vin: normalizedVin,
      provider: "nhtsa",
      rawPayload: null,
      normalizedPayload: null,
      error: error instanceof Error ? error.message : "Unknown error",
      errorCode: "FETCH_ERROR",
    };
  }
}

/**
 * Find a value from NHTSA results by variable name
 */
function findNhtsaValue(
  results: NhtsaResultItem[],
  variableName: string
): string | null {
  const item = results.find(
    (r) => r.Variable.toLowerCase() === variableName.toLowerCase()
  );
  return item?.Value || null;
}

/**
 * Normalize NHTSA response to common payload structure
 */
function normalizeNhtsaResponse(results: NhtsaResultItem[]): NormalizedVinPayload {
  const getValue = (name: string) => findNhtsaValue(results, name);

  const modelYearStr = getValue("Model Year");
  const modelYear = modelYearStr ? parseInt(modelYearStr, 10) : null;

  const cylindersStr = getValue("Engine Number of Cylinders");
  const cylinders = cylindersStr ? parseInt(cylindersStr, 10) : null;

  return {
    make: getValue("Make"),
    model: getValue("Model"),
    modelYear: modelYear && !isNaN(modelYear) ? modelYear : null,
    trim: getValue("Trim"),
    bodyStyle: getValue("Body Class"),
    driveType: getValue("Drive Type"),
    engineDisplacement: getValue("Displacement (L)"),
    engineCylinders: cylinders && !isNaN(cylinders) ? cylinders : null,
    fuelType: getValue("Fuel Type - Primary"),
    transmission: getValue("Transmission Style"),
    series: getValue("Series"),
    manufacturerName: getValue("Manufacturer Name"),
    plantCountry: getValue("Plant Country"),
    vehicleType: getValue("Vehicle Type"),
  };
}

// =============================================================================
// Main Decode Function
// =============================================================================

/**
 * Decode a VIN using the configured provider
 */
export async function decodeVin(vin: string): Promise<VinDecodeResult> {
  if (!isVinDecoderAvailable()) {
    return {
      success: false,
      vin,
      provider: vinDecoderProvider,
      rawPayload: null,
      normalizedPayload: null,
      error: "VIN decoder is not configured or enabled",
      errorCode: "NOT_CONFIGURED",
    };
  }

  const provider = vinDecoderProvider.toLowerCase();

  switch (provider) {
    case "nhtsa":
      return decodeVinWithNhtsa(vin);

    // Future providers can be added here:
    // case "carmd":
    //   return decodeVinWithCarMd(vin);
    // case "vincario":
    //   return decodeVinWithVincario(vin);

    default:
      // Default to NHTSA as fallback
      return decodeVinWithNhtsa(vin);
  }
}

/**
 * Batch decode multiple VINs
 */
export async function decodeVinBatch(
  vins: string[]
): Promise<Map<string, VinDecodeResult>> {
  const results = new Map<string, VinDecodeResult>();

  // Process sequentially to avoid rate limiting
  for (const vin of vins) {
    const normalizedVin = normalizeVin(vin);
    if (!results.has(normalizedVin)) {
      const result = await decodeVin(normalizedVin);
      results.set(normalizedVin, result);
    }
  }

  return results;
}
