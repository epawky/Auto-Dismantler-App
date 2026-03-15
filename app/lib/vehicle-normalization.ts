/**
 * Vehicle Normalization
 *
 * Normalizes VIN decode output into canonical MINI vehicle structure.
 * Maps model years and body styles to MINI platform codes (R50, R53, F56, etc.)
 */

import type { NormalizedVinPayload } from "./vin";

// =============================================================================
// Types
// =============================================================================

export interface CanonicalMiniVehicle {
  make: string;
  model: string;
  trim: string | null;
  engine: string | null;
  bodyStyle: string | null;
  drivetrain: string | null;
  transmission: string | null;
  generation: string;
  modelYear: number;
}

export interface MiniPlatformDefinition {
  code: string;
  name: string;
  startYear: number;
  endYear: number | null;
  bodyStyles: string[];
  models: string[];
}

// =============================================================================
// MINI Platform Definitions
// =============================================================================

/**
 * MINI platform codes with year ranges and body styles
 * Reference: https://en.wikipedia.org/wiki/Mini_(marque)
 */
export const MINI_PLATFORMS: MiniPlatformDefinition[] = [
  // First Generation (R-series)
  {
    code: "R50",
    name: "First Gen Hardtop (One/Cooper)",
    startYear: 2002,
    endYear: 2006,
    bodyStyles: ["Hardtop", "Hatchback"],
    models: ["One", "Cooper"],
  },
  {
    code: "R52",
    name: "First Gen Convertible",
    startYear: 2004,
    endYear: 2008,
    bodyStyles: ["Convertible"],
    models: ["One", "Cooper", "Cooper S"],
  },
  {
    code: "R53",
    name: "First Gen Hardtop S/JCW",
    startYear: 2002,
    endYear: 2006,
    bodyStyles: ["Hardtop", "Hatchback"],
    models: ["Cooper S", "JCW", "John Cooper Works"],
  },
  // Second Generation (R-series)
  {
    code: "R55",
    name: "Clubman",
    startYear: 2007,
    endYear: 2014,
    bodyStyles: ["Clubman", "Estate", "Wagon"],
    models: ["One", "Cooper", "Cooper S", "Cooper D", "JCW", "John Cooper Works"],
  },
  {
    code: "R56",
    name: "Second Gen Hardtop",
    startYear: 2007,
    endYear: 2013,
    bodyStyles: ["Hardtop", "Hatchback"],
    models: ["One", "Cooper", "Cooper S", "Cooper D", "JCW", "John Cooper Works"],
  },
  {
    code: "R57",
    name: "Second Gen Convertible",
    startYear: 2009,
    endYear: 2015,
    bodyStyles: ["Convertible"],
    models: ["One", "Cooper", "Cooper S", "Cooper D", "JCW", "John Cooper Works"],
  },
  {
    code: "R58",
    name: "Coupe",
    startYear: 2011,
    endYear: 2015,
    bodyStyles: ["Coupe"],
    models: ["Cooper", "Cooper S", "Cooper SD", "JCW", "John Cooper Works"],
  },
  {
    code: "R59",
    name: "Roadster",
    startYear: 2012,
    endYear: 2015,
    bodyStyles: ["Roadster"],
    models: ["Cooper", "Cooper S", "Cooper SD", "JCW", "John Cooper Works"],
  },
  {
    code: "R60",
    name: "Countryman",
    startYear: 2010,
    endYear: 2016,
    bodyStyles: ["Countryman", "SUV", "Crossover"],
    models: ["One", "Cooper", "Cooper S", "Cooper D", "Cooper SD", "JCW", "John Cooper Works"],
  },
  {
    code: "R61",
    name: "Paceman",
    startYear: 2013,
    endYear: 2016,
    bodyStyles: ["Paceman", "Coupe SUV"],
    models: ["Cooper", "Cooper S", "Cooper D", "Cooper SD", "JCW", "John Cooper Works"],
  },
  // Third Generation (F-series)
  {
    code: "F54",
    name: "Clubman (Third Gen)",
    startYear: 2015,
    endYear: null,
    bodyStyles: ["Clubman", "Estate", "Wagon"],
    models: ["One", "Cooper", "Cooper S", "Cooper D", "Cooper SD", "JCW", "John Cooper Works"],
  },
  {
    code: "F55",
    name: "Hardtop 4-Door",
    startYear: 2014,
    endYear: null,
    bodyStyles: ["Hardtop 4 Door", "4 Door", "5 Door"],
    models: ["One", "Cooper", "Cooper S", "Cooper D", "JCW", "John Cooper Works"],
  },
  {
    code: "F56",
    name: "Hardtop 2-Door (Third Gen)",
    startYear: 2014,
    endYear: null,
    bodyStyles: ["Hardtop", "Hatchback", "2 Door", "3 Door"],
    models: ["One", "Cooper", "Cooper S", "Cooper D", "JCW", "John Cooper Works", "SE"],
  },
  {
    code: "F57",
    name: "Convertible (Third Gen)",
    startYear: 2016,
    endYear: null,
    bodyStyles: ["Convertible"],
    models: ["One", "Cooper", "Cooper S", "JCW", "John Cooper Works"],
  },
  {
    code: "F60",
    name: "Countryman (Third Gen)",
    startYear: 2017,
    endYear: null,
    bodyStyles: ["Countryman", "SUV", "Crossover"],
    models: ["One", "Cooper", "Cooper S", "Cooper D", "Cooper SD", "JCW", "John Cooper Works", "SE"],
  },
];

// =============================================================================
// Model Aliases
// =============================================================================

/**
 * Map of common model name variations to canonical names
 */
export const MODEL_ALIASES: Record<string, string> = {
  // Cooper variations
  "cooper s": "Cooper S",
  "coopers": "Cooper S",
  "cooper-s": "Cooper S",
  "jcw": "JCW",
  "john cooper works": "JCW",
  "johncooperworks": "JCW",
  // One variations
  "mini one": "One",
  // Diesel variations
  "cooper d": "Cooper D",
  "cooper sd": "Cooper SD",
  "cooperd": "Cooper D",
  "coopersd": "Cooper SD",
  // Electric
  "cooper se": "Cooper SE",
  "se": "Cooper SE",
};

/**
 * Map of body style variations to canonical names
 */
export const BODY_STYLE_ALIASES: Record<string, string> = {
  "hatchback": "Hardtop",
  "2dr hatchback": "Hardtop",
  "3dr hatchback": "Hardtop",
  "3-door": "Hardtop",
  "2-door": "Hardtop",
  "4dr hatchback": "Hardtop 4 Door",
  "5-door": "Hardtop 4 Door",
  "4-door": "Hardtop 4 Door",
  "wagon": "Clubman",
  "estate": "Clubman",
  "station wagon": "Clubman",
  "suv": "Countryman",
  "crossover": "Countryman",
  "sport utility": "Countryman",
  "coupe-suv": "Paceman",
  "cabrio": "Convertible",
  "cabriolet": "Convertible",
};

/**
 * Map of trim variations to canonical names
 */
export const TRIM_ALIASES: Record<string, string> = {
  "base": "Base",
  "classic": "Classic",
  "salt": "Salt",
  "pepper": "Pepper",
  "chili": "Chili",
  "s": "S",
  "works": "JCW",
  "john cooper works": "JCW",
};

// =============================================================================
// Normalization Functions
// =============================================================================

/**
 * Normalize a model name to canonical form
 */
export function normalizeModel(model: string | null): string {
  if (!model) return "Cooper";

  const lowerModel = model.toLowerCase().trim();

  // Check aliases first
  if (MODEL_ALIASES[lowerModel]) {
    return MODEL_ALIASES[lowerModel];
  }

  // Try to extract known model names
  if (lowerModel.includes("jcw") || lowerModel.includes("john cooper works")) {
    return "JCW";
  }
  if (lowerModel.includes("cooper se") || lowerModel.includes("electric")) {
    return "Cooper SE";
  }
  if (lowerModel.includes("cooper sd")) {
    return "Cooper SD";
  }
  if (lowerModel.includes("cooper d")) {
    return "Cooper D";
  }
  if (lowerModel.includes("cooper s")) {
    return "Cooper S";
  }
  if (lowerModel.includes("cooper")) {
    return "Cooper";
  }
  if (lowerModel.includes("one")) {
    return "One";
  }

  // Return title-cased original if no match
  return model.split(" ")
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

/**
 * Normalize a body style to canonical form
 */
export function normalizeBodyStyle(bodyStyle: string | null): string | null {
  if (!bodyStyle) return null;

  const lowerStyle = bodyStyle.toLowerCase().trim();

  // Check aliases
  if (BODY_STYLE_ALIASES[lowerStyle]) {
    return BODY_STYLE_ALIASES[lowerStyle];
  }

  // Check for keywords
  if (lowerStyle.includes("convertible") || lowerStyle.includes("cabrio")) {
    return "Convertible";
  }
  if (lowerStyle.includes("clubman") || lowerStyle.includes("wagon") || lowerStyle.includes("estate")) {
    return "Clubman";
  }
  if (lowerStyle.includes("countryman") || lowerStyle.includes("crossover")) {
    return "Countryman";
  }
  if (lowerStyle.includes("paceman")) {
    return "Paceman";
  }
  if (lowerStyle.includes("coupe") && !lowerStyle.includes("suv")) {
    return "Coupe";
  }
  if (lowerStyle.includes("roadster")) {
    return "Roadster";
  }
  if (lowerStyle.includes("4 door") || lowerStyle.includes("4-door") || lowerStyle.includes("5 door")) {
    return "Hardtop 4 Door";
  }
  if (lowerStyle.includes("hatch") || lowerStyle.includes("2 door") || lowerStyle.includes("3 door")) {
    return "Hardtop";
  }

  return bodyStyle;
}

/**
 * Normalize a trim level to canonical form
 */
export function normalizeTrim(trim: string | null): string | null {
  if (!trim) return null;

  const lowerTrim = trim.toLowerCase().trim();

  if (TRIM_ALIASES[lowerTrim]) {
    return TRIM_ALIASES[lowerTrim];
  }

  // Return title-cased original
  return trim.split(" ")
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

/**
 * Normalize drivetrain to canonical form
 */
export function normalizeDrivetrain(driveType: string | null): string | null {
  if (!driveType) return null;

  const lowerDrive = driveType.toLowerCase().trim();

  if (lowerDrive.includes("all") || lowerDrive.includes("awd") || lowerDrive.includes("4wd")) {
    return "AWD";
  }
  if (lowerDrive.includes("front") || lowerDrive.includes("fwd")) {
    return "FWD";
  }
  if (lowerDrive.includes("rear") || lowerDrive.includes("rwd")) {
    return "RWD";
  }

  return driveType;
}

/**
 * Normalize transmission to canonical form
 */
export function normalizeTransmission(transmission: string | null): string | null {
  if (!transmission) return null;

  const lowerTrans = transmission.toLowerCase().trim();

  if (lowerTrans.includes("manual")) {
    // Try to extract speed
    const speedMatch = lowerTrans.match(/(\d+)[- ]?speed/);
    if (speedMatch) {
      return `Manual ${speedMatch[1]}-speed`;
    }
    return "Manual";
  }
  if (lowerTrans.includes("automatic") || lowerTrans.includes("auto")) {
    const speedMatch = lowerTrans.match(/(\d+)[- ]?speed/);
    if (speedMatch) {
      return `Automatic ${speedMatch[1]}-speed`;
    }
    if (lowerTrans.includes("cvt")) {
      return "CVT";
    }
    if (lowerTrans.includes("dct") || lowerTrans.includes("dual clutch")) {
      return "DCT";
    }
    return "Automatic";
  }
  if (lowerTrans.includes("cvt")) {
    return "CVT";
  }

  return transmission;
}

/**
 * Normalize engine description to canonical form
 */
export function normalizeEngine(
  displacement: string | null,
  cylinders: number | null,
  fuelType: string | null,
  series: string | null
): string | null {
  const parts: string[] = [];

  // Add displacement
  if (displacement) {
    // Ensure it has "L" suffix
    const dispStr = displacement.toString();
    if (!dispStr.toLowerCase().includes("l")) {
      parts.push(`${dispStr}L`);
    } else {
      parts.push(dispStr);
    }
  }

  // Add cylinder count
  if (cylinders) {
    parts.push(`${cylinders}-cyl`);
  }

  // Add fuel type indicator
  if (fuelType) {
    const lowerFuel = fuelType.toLowerCase();
    if (lowerFuel.includes("diesel")) {
      parts.push("Diesel");
    } else if (lowerFuel.includes("electric")) {
      parts.push("Electric");
    } else if (lowerFuel.includes("hybrid")) {
      parts.push("Hybrid");
    }
  }

  // Check for supercharged/turbo from series
  if (series) {
    const lowerSeries = series.toLowerCase();
    if (lowerSeries.includes("supercharged")) {
      parts.push("Supercharged");
    } else if (lowerSeries.includes("turbo")) {
      parts.push("Turbo");
    }
  }

  return parts.length > 0 ? parts.join(" ") : null;
}

// =============================================================================
// Platform Detection
// =============================================================================

/**
 * Determine the MINI platform code based on year, body style, and model
 */
export function determinePlatformCode(
  modelYear: number,
  bodyStyle: string | null,
  model: string | null
): string {
  const normalizedBody = normalizeBodyStyle(bodyStyle);
  const normalizedModel = normalizeModel(model);

  // Find matching platforms
  const candidates = MINI_PLATFORMS.filter((p) => {
    // Check year range
    if (modelYear < p.startYear) return false;
    if (p.endYear && modelYear > p.endYear) return false;

    // Check body style if available
    if (normalizedBody) {
      const bodyMatches = p.bodyStyles.some((bs) =>
        bs.toLowerCase().includes(normalizedBody.toLowerCase()) ||
        normalizedBody.toLowerCase().includes(bs.toLowerCase())
      );
      if (!bodyMatches) return false;
    }

    return true;
  });

  if (candidates.length === 0) {
    // Fallback: try to determine by year only
    if (modelYear >= 2002 && modelYear <= 2006) {
      // First gen - check if S model
      if (normalizedModel === "Cooper S" || normalizedModel === "JCW") {
        return "R53";
      }
      return "R50";
    }
    if (modelYear >= 2007 && modelYear <= 2013) {
      return "R56";
    }
    if (modelYear >= 2014) {
      return "F56";
    }
    return "UNKNOWN";
  }

  if (candidates.length === 1) {
    return candidates[0].code;
  }

  // Multiple candidates - try to narrow down by model
  // For R50/R53 distinction, check if it's an S model
  if (normalizedModel === "Cooper S" || normalizedModel === "JCW") {
    const sCandidate = candidates.find(
      (c) => c.code === "R53" || c.models.includes("Cooper S") || c.models.includes("JCW")
    );
    if (sCandidate) return sCandidate.code;
  }

  // Return the first match as best guess
  return candidates[0].code;
}

// =============================================================================
// Main Normalization Function
// =============================================================================

/**
 * Normalize VIN decode output to canonical MINI vehicle structure
 */
export function normalizeToCanonicalMini(
  payload: NormalizedVinPayload
): CanonicalMiniVehicle | null {
  // Validate this is a MINI
  const make = payload.make?.toUpperCase();
  if (!make || !make.includes("MINI")) {
    return null;
  }

  if (!payload.modelYear) {
    return null;
  }

  const normalizedModel = normalizeModel(payload.model);
  const normalizedBodyStyle = normalizeBodyStyle(payload.bodyStyle);
  const normalizedTrim = normalizeTrim(payload.trim);
  const normalizedDrivetrain = normalizeDrivetrain(payload.driveType);
  const normalizedTransmission = normalizeTransmission(payload.transmission);
  const normalizedEngine = normalizeEngine(
    payload.engineDisplacement,
    payload.engineCylinders,
    payload.fuelType,
    payload.series
  );

  const generation = determinePlatformCode(
    payload.modelYear,
    normalizedBodyStyle,
    normalizedModel
  );

  return {
    make: "MINI",
    model: normalizedModel,
    trim: normalizedTrim,
    engine: normalizedEngine,
    bodyStyle: normalizedBodyStyle,
    drivetrain: normalizedDrivetrain,
    transmission: normalizedTransmission,
    generation,
    modelYear: payload.modelYear,
  };
}

/**
 * Check if a VIN decode result is for a MINI vehicle
 */
export function isMiniVehicle(payload: NormalizedVinPayload): boolean {
  const make = payload.make?.toUpperCase();
  return !!make && make.includes("MINI");
}

/**
 * Get platform details by code
 */
export function getPlatformByCode(code: string): MiniPlatformDefinition | null {
  return MINI_PLATFORMS.find((p) => p.code === code) || null;
}

/**
 * Get all platforms valid for a given year
 */
export function getPlatformsForYear(year: number): MiniPlatformDefinition[] {
  return MINI_PLATFORMS.filter((p) => {
    if (year < p.startYear) return false;
    if (p.endYear && year > p.endYear) return false;
    return true;
  });
}
