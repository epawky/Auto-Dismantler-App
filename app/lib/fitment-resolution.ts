/**
 * Fitment Resolution Engine
 *
 * Resolves fitment from internal database records into listing-safe summaries.
 * Internal fitment is authoritative - VIN decode enriches but does not override.
 */

import prisma from "../db.server";
import type { UsedPartProjection, UsedPartFitmentRecord } from "@prisma/client";
import {
  listUsedPartFitmentRecords,
  fitmentRecordToDto,
  formatFitmentLabel,
  formatYearRange,
  type FitmentRecordDto,
  type FitmentResolutionResult,
  type FitmentResolutionWarning,
  type FitmentResolutionStatus,
  type ListingFitmentSummary,
} from "./fitment";
import { createOrUpdateReviewItem } from "./review";

// =============================================================================
// Types
// =============================================================================

export interface FitmentContext {
  projection: UsedPartProjection | null;
  fitmentRecords: UsedPartFitmentRecord[];
  vinDecodedGeneration?: string | null;
}

export interface LoadFitmentContextParams {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
  includeVinDecode?: boolean;
}

export interface ResolveFitmentParams {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
  canonicalVehicleFacts?: {
    generation?: string | null;
    model?: string | null;
    year?: number | null;
    engine?: string | null;
  } | null;
  forceRefresh?: boolean;
}

export interface FitmentPublishBlocker {
  code: string;
  message: string;
  blocking: boolean;
}

// =============================================================================
// Context Loading
// =============================================================================

/**
 * Load fitment context for a used part
 */
export async function loadFitmentContext(
  params: LoadFitmentContextParams
): Promise<FitmentContext> {
  const { tenantId, shopId, odooUsedPartId } = params;

  const [projection, fitmentRecords] = await Promise.all([
    prisma.usedPartProjection.findUnique({
      where: { odooUsedPartId },
    }),
    listUsedPartFitmentRecords({ tenantId, shopId, odooUsedPartId }),
  ]);

  return {
    projection,
    fitmentRecords,
    vinDecodedGeneration: null,
  };
}

// =============================================================================
// Record Ranking
// =============================================================================

/**
 * Rank fitment records by priority
 * Order: primary > verified > exact > deterministic fallback
 */
export function rankFitmentRecords(
  records: UsedPartFitmentRecord[]
): UsedPartFitmentRecord[] {
  return [...records].sort((a, b) => {
    // Primary first
    if (a.isPrimary !== b.isPrimary) {
      return a.isPrimary ? -1 : 1;
    }

    // Verified before unverified
    if (a.isVerified !== b.isVerified) {
      return a.isVerified ? -1 : 1;
    }

    // Exact before non-exact
    if (a.isExact !== b.isExact) {
      return a.isExact ? -1 : 1;
    }

    // Then by platform code
    if (a.platformCode !== b.platformCode) {
      return a.platformCode.localeCompare(b.platformCode);
    }

    // Then by year
    const yearA = a.yearFrom || 0;
    const yearB = b.yearFrom || 0;
    return yearA - yearB;
  });
}

// =============================================================================
// Resolution Logic
// =============================================================================

/**
 * Resolve fitment for a used part
 */
export async function resolveFitmentForUsedPart(
  params: ResolveFitmentParams
): Promise<FitmentResolutionResult> {
  const { tenantId, shopId, odooUsedPartId, canonicalVehicleFacts } = params;

  const context = await loadFitmentContext({ tenantId, shopId, odooUsedPartId });
  const { projection, fitmentRecords } = context;

  const warnings: FitmentResolutionWarning[] = [];
  let status: FitmentResolutionStatus = "missing";
  let canUseForListing = false;
  let requiresHumanReview = false;

  // No fitment records
  if (fitmentRecords.length === 0) {
    warnings.push({
      code: "missing_fitment",
      message: "No fitment records found for this used part",
      severity: "warning",
      blocking: true,
    });

    return {
      status: "missing",
      summary: null,
      records: [],
      warnings,
      primaryRecord: null,
      canUseForListing: false,
      requiresHumanReview: true,
      recordCount: 0,
      verifiedCount: 0,
      exactCount: 0,
    };
  }

  // Rank records
  const rankedRecords = rankFitmentRecords(fitmentRecords);
  const recordDtos = rankedRecords.map(fitmentRecordToDto);

  // Find primary record
  const primaryRecord = recordDtos.find((r) => r.isPrimary) || recordDtos[0];

  // Count verified and exact
  const verifiedCount = recordDtos.filter((r) => r.isVerified).length;
  const exactCount = recordDtos.filter((r) => r.isExact).length;

  // Check for missing platform
  const missingPlatform = recordDtos.some(
    (r) => !r.platformCode || r.platformCode.trim() === ""
  );
  if (missingPlatform) {
    warnings.push({
      code: "missing_platform",
      message: "One or more fitment records are missing platform code",
      severity: "error",
      blocking: true,
    });
  }

  // Check for ambiguity: multiple broad rows with no primary
  const hasPrimary = recordDtos.some((r) => r.isPrimary);
  const broadRecords = recordDtos.filter(
    (r) => !r.yearFrom || !r.yearTo || (r.yearTo - r.yearFrom > 5)
  );
  if (!hasPrimary && broadRecords.length > 1) {
    warnings.push({
      code: "ambiguous_fitment",
      message: "Multiple broad fitment records without a designated primary",
      severity: "warning",
      blocking: false,
    });
    status = "ambiguous";
    requiresHumanReview = true;
  }

  // Check for inconsistent records (different platforms without explanation)
  const uniquePlatforms = new Set(recordDtos.map((r) => r.platformCode));
  if (uniquePlatforms.size > 2 && !hasPrimary) {
    warnings.push({
      code: "inconsistent_fitment",
      message: "Fitment records span multiple platforms without clear primary",
      severity: "warning",
      blocking: false,
    });
    status = "ambiguous";
    requiresHumanReview = true;
  }

  // Check for unverified fitment
  if (verifiedCount === 0) {
    warnings.push({
      code: "unverified_fitment",
      message: "No fitment records have been verified",
      severity: "info",
      blocking: false,
    });
    if (status !== "ambiguous") {
      status = "partial";
    }
    requiresHumanReview = true;
  }

  // VIN decode cross-reference check
  if (canonicalVehicleFacts?.generation) {
    const vinGeneration = canonicalVehicleFacts.generation;
    const hasMatchingPlatform = recordDtos.some(
      (r) => r.platformCode === vinGeneration
    );
    if (!hasMatchingPlatform) {
      warnings.push({
        code: "vin_fitment_mismatch",
        message: `VIN indicates ${vinGeneration} but no fitment records match this platform`,
        severity: "warning",
        blocking: false,
      });
      requiresHumanReview = true;
    }
  }

  // Determine final status
  const hasBlockingWarnings = warnings.some((w) => w.blocking);
  if (!hasBlockingWarnings) {
    if (status !== "ambiguous") {
      status = verifiedCount > 0 ? "resolved" : "partial";
    }
    canUseForListing = status === "resolved" || (status === "partial" && recordDtos.length > 0);
  }

  // Build summary
  const summary = buildListingFitmentSummary(recordDtos, status);

  return {
    status,
    summary: summary.text,
    records: recordDtos,
    warnings,
    primaryRecord,
    canUseForListing,
    requiresHumanReview,
    recordCount: recordDtos.length,
    verifiedCount,
    exactCount,
  };
}

// =============================================================================
// Summary Building
// =============================================================================

/**
 * Build a listing-safe fitment summary from resolved records
 */
export function buildListingFitmentSummary(
  records: FitmentRecordDto[],
  resolutionStatus: FitmentResolutionStatus
): ListingFitmentSummary {
  if (records.length === 0) {
    return {
      text: "",
      platformCodes: [],
      yearRange: null,
      isAmbiguous: true,
      requiresReview: true,
    };
  }

  // Get primary or first record
  const primary = records.find((r) => r.isPrimary) || records[0];

  // Collect unique platforms
  const platformCodes = [...new Set(records.map((r) => r.platformCode))];

  // Calculate overall year range
  const years = records
    .flatMap((r) => [r.yearFrom, r.yearTo])
    .filter((y): y is number => y !== null);
  const minYear = years.length > 0 ? Math.min(...years) : null;
  const maxYear = years.length > 0 ? Math.max(...years) : null;
  const yearRange = formatYearRange(minYear, maxYear);

  // Build summary text
  let text: string;

  if (resolutionStatus === "ambiguous" || resolutionStatus === "missing") {
    text = "Fitment requires review before publish.";
    return {
      text,
      platformCodes,
      yearRange,
      isAmbiguous: true,
      requiresReview: true,
    };
  }

  // Single record
  if (records.length === 1) {
    const r = primary;
    const parts: string[] = ["Fits"];

    parts.push(r.platformCode);

    const yr = formatYearRange(r.yearFrom, r.yearTo);
    if (yr) {
      parts.push(yr);
    }

    if (r.model) {
      parts.push(r.model);
    }

    if (r.engine) {
      parts.push(`with ${r.engine} engine`);
    }

    text = parts.join(" ") + ".";

    if (r.side) {
      text += ` ${r.side.charAt(0).toUpperCase() + r.side.slice(1)} side.`;
    }

    if (r.publicFitmentNotes) {
      text += ` ${r.publicFitmentNotes}`;
    }

    return {
      text,
      platformCodes,
      yearRange,
      isAmbiguous: false,
      requiresReview: resolutionStatus === "partial",
    };
  }

  // Multiple records - summarize
  const parts: string[] = ["Fits"];

  if (platformCodes.length === 1) {
    parts.push(platformCodes[0]);
  } else if (platformCodes.length <= 3) {
    parts.push(platformCodes.join(", "));
  } else {
    parts.push("select MINI");
  }

  if (yearRange) {
    parts.push(yearRange);
  }

  // Summarize models if consistent
  const models = [...new Set(records.map((r) => r.model).filter(Boolean))];
  if (models.length === 1 && models[0]) {
    parts.push(models[0]);
  } else if (models.length > 1 && models.length <= 3) {
    parts.push(models.join("/"));
  }

  parts.push("models");

  text = parts.join(" ") + ".";

  // Add cautionary note for partial resolution
  if (resolutionStatus === "partial") {
    text += " Review fitment details before publish.";
  }

  return {
    text,
    platformCodes,
    yearRange,
    isAmbiguous: false,
    requiresReview: resolutionStatus === "partial",
  };
}

// =============================================================================
// Publish Blockers
// =============================================================================

/**
 * Derive fitment-related publish blockers from resolution result
 */
export function deriveFitmentPublishBlockers(
  result: FitmentResolutionResult
): FitmentPublishBlocker[] {
  const blockers: FitmentPublishBlocker[] = [];

  if (result.status === "missing") {
    blockers.push({
      code: "missing_fitment",
      message: "No fitment data available",
      blocking: true,
    });
  }

  if (result.status === "ambiguous") {
    blockers.push({
      code: "ambiguous_fitment",
      message: "Fitment is ambiguous and requires review",
      blocking: true,
    });
  }

  if (result.verifiedCount === 0 && result.recordCount > 0) {
    blockers.push({
      code: "unverified_fitment",
      message: "Fitment records are not verified",
      blocking: false,
    });
  }

  const hasMissingPlatform = result.warnings.some(
    (w) => w.code === "missing_platform"
  );
  if (hasMissingPlatform) {
    blockers.push({
      code: "missing_platform",
      message: "Fitment records missing platform code",
      blocking: true,
    });
  }

  return blockers;
}

// =============================================================================
// Projection Update
// =============================================================================

export interface ApplyFitmentResolutionParams {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
  canonicalVehicleFacts?: {
    generation?: string | null;
    model?: string | null;
    year?: number | null;
    engine?: string | null;
  } | null;
}

export interface ApplyFitmentResolutionOutput {
  projection: UsedPartProjection;
  result: FitmentResolutionResult;
}

/**
 * Resolve fitment and apply results to the projection
 */
export async function applyFitmentResolutionToProjection(
  params: ApplyFitmentResolutionParams
): Promise<ApplyFitmentResolutionOutput> {
  const { tenantId, shopId, odooUsedPartId, canonicalVehicleFacts } = params;

  // Resolve fitment
  const result = await resolveFitmentForUsedPart({
    tenantId,
    shopId,
    odooUsedPartId,
    canonicalVehicleFacts,
  });

  // Update projection
  const projection = await prisma.usedPartProjection.update({
    where: { odooUsedPartId },
    data: {
      hasFitment: result.recordCount > 0,
      fitmentSummary: result.summary,
      fitmentWarningsJson: (result.warnings.length > 0 ? result.warnings : []) as unknown as string,
      fitmentResolutionStatus: result.status,
      fitmentResolvedAt: new Date(),
    },
  });

  // Create or update review item if fitment requires human review
  if (result.requiresHumanReview || result.status === "ambiguous" || result.status === "missing") {
    const reviewResult = await createOrUpdateReviewItem({
      tenantId,
      shopId,
      projection,
      fitmentResolution: result,
      reviewType: "fitment",
    });

    if (reviewResult.reviewItem) {
      // Update projection review status
      await prisma.usedPartProjection.update({
        where: { id: projection.id },
        data: {
          reviewStatus: reviewResult.reviewItem.status,
          reviewLastAt: new Date(),
        },
      });
    }
  }

  return { projection, result };
}

/**
 * Get current fitment resolution status for a projection
 */
export async function getFitmentResolutionStatus(
  odooUsedPartId: number
): Promise<{
  status: FitmentResolutionStatus | null;
  summary: string | null;
  resolvedAt: Date | null;
}> {
  const projection = await prisma.usedPartProjection.findUnique({
    where: { odooUsedPartId },
    select: {
      fitmentResolutionStatus: true,
      fitmentSummary: true,
      fitmentResolvedAt: true,
    },
  });

  if (!projection) {
    return { status: null, summary: null, resolvedAt: null };
  }

  return {
    status: projection.fitmentResolutionStatus as FitmentResolutionStatus | null,
    summary: projection.fitmentSummary,
    resolvedAt: projection.fitmentResolvedAt,
  };
}
