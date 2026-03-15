/**
 * Listing Facts Builder
 *
 * Constructs structured facts payloads for AI listing generation.
 * Facts are the source of truth - AI generates copy from facts, not inventions.
 * Fitment comes from internal DB resolution, not AI invention.
 */

import type { UsedPartProjection, UsedPartMapping } from "@prisma/client";
import type { AiListingGenerationInput } from "./ai";
import type {
  FitmentRecordDto,
  FitmentResolutionResult,
  FitmentResolutionWarning,
  FitmentResolutionStatus,
} from "./fitment";

// =============================================================================
// Types
// =============================================================================

export interface VinDecodedFacts {
  make?: string;
  model?: string;
  year?: number;
  engine?: string;
  transmission?: string;
  drivetrain?: string;
  bodyStyle?: string;
  fuelType?: string;
  trim?: string;
  manufacturerCountry?: string;
}

export interface FitmentFactRow {
  platformCode: string;
  yearStart: number;
  yearEnd: number;
  engine?: string;
  notes?: string;
  categoryName?: string;
}

export interface ResolvedFitmentFacts {
  status: FitmentResolutionStatus;
  summary: string | null;
  records: FitmentRecordDto[];
  warnings: FitmentResolutionWarning[];
  canUseForListing: boolean;
  requiresHumanReview: boolean;
}

export interface ListingFactPayload {
  canonicalTitle: string;
  identity: {
    odooUsedPartId: number;
    odooUsedPartRef: string;
    partName: string;
    partCode?: string;
    conditionGrade?: string;
    serialNumber?: string;
  };
  donorVehicle: {
    year?: number;
    model?: string;
    trim?: string;
    engine?: string;
    color?: string;
    platformCode?: string;
    side?: string;
  };
  vinDecodedFacts?: VinDecodedFacts;
  fitment: {
    hasFitment: boolean;
    fitmentCount: number;
    fitmentRows: FitmentFactRow[];
  };
  resolvedFitment?: ResolvedFitmentFacts;
  condition: {
    grade?: string;
    isTested: boolean;
    testingSummary?: string;
    defectNotes?: string;
    missingHardwareNotes?: string;
    conditionSummary?: string;
  };
  pricing: {
    estimatedPrice?: number;
    publishedPrice?: number;
    actualPrice?: number;
  };
  publishRules: {
    channel: string;
    blockers: string[];
    isReadyToPublish: boolean;
  };
}

// =============================================================================
// Helpers
// =============================================================================

/**
 * Extract fitment facts from projection data
 */
export function extractFitmentFactsFromProjection(
  projection: UsedPartProjection
): FitmentFactRow[] {
  const fitmentRows: FitmentFactRow[] = [];

  if (projection.hasFitment && projection.platformCode) {
    fitmentRows.push({
      platformCode: projection.platformCode,
      yearStart: projection.sourceYear || 2000,
      yearEnd: projection.sourceYear || 2025,
      engine: projection.sourceEngine || undefined,
      notes: `From donor vehicle`,
    });
  }

  return fitmentRows;
}

/**
 * Build canonical title guardrail explanation
 */
export function buildCanonicalTitleGuardrail(projection: UsedPartProjection): {
  title: string;
  explanation: string;
} {
  return {
    title: projection.title,
    explanation:
      "This title is deterministic and built from Odoo form fields using a title template. " +
      "It must not be modified by AI generation. Return it exactly as provided.",
  };
}

/**
 * Determine if projection has sufficient data for AI generation
 */
export function hasMinimumFactsForGeneration(
  projection: UsedPartProjection
): { sufficient: boolean; missing: string[] } {
  const missing: string[] = [];

  if (!projection.title) {
    missing.push("canonical_title");
  }

  if (!projection.partName && !projection.title) {
    missing.push("part_name");
  }

  if (!projection.odooUsedPartRef) {
    missing.push("odoo_reference");
  }

  return {
    sufficient: missing.length === 0,
    missing,
  };
}

// =============================================================================
// Main Builder
// =============================================================================

export interface BuildListingFactPayloadParams {
  projection: UsedPartProjection;
  mapping?: UsedPartMapping | null;
  vinFacts?: VinDecodedFacts | null;
  fitmentFacts?: FitmentFactRow[] | null;
  resolvedFitment?: FitmentResolutionResult | null;
}

/**
 * Build structured facts payload for AI listing generation
 */
export function buildListingFactPayload(
  params: BuildListingFactPayloadParams
): ListingFactPayload {
  const { projection, vinFacts, fitmentFacts, resolvedFitment } = params;

  const extractedFitment = fitmentFacts?.length
    ? fitmentFacts
    : extractFitmentFactsFromProjection(projection);

  const payload: ListingFactPayload = {
    canonicalTitle: projection.title,

    identity: {
      odooUsedPartId: projection.odooUsedPartId,
      odooUsedPartRef: projection.odooUsedPartRef,
      partName: projection.partName || projection.title,
      partCode: projection.partCode || undefined,
      conditionGrade: projection.conditionGrade || undefined,
      serialNumber: projection.serialNumber || undefined,
    },

    donorVehicle: {
      year: projection.sourceYear || undefined,
      model: projection.sourceModel || undefined,
      trim: projection.sourceTrim || undefined,
      engine: projection.sourceEngine || undefined,
      color: projection.sourceColor || undefined,
      platformCode: projection.platformCode || undefined,
      side: projection.sourceSide || undefined,
    },

    vinDecodedFacts: vinFacts || undefined,

    fitment: {
      hasFitment: projection.hasFitment,
      fitmentCount: extractedFitment.length,
      fitmentRows: extractedFitment,
    },

    resolvedFitment: resolvedFitment
      ? extractFitmentFactsFromResolution(resolvedFitment)
      : undefined,

    condition: {
      grade: projection.conditionGrade || undefined,
      isTested: projection.isListed || false,
      testingSummary: undefined,
      defectNotes: undefined,
      missingHardwareNotes: undefined,
      conditionSummary: projection.conditionSummary || undefined,
    },

    pricing: {
      estimatedPrice: projection.estimatedPrice || undefined,
      publishedPrice: projection.publishedPrice || undefined,
      actualPrice: projection.actualPrice || undefined,
    },

    publishRules: {
      channel: "shopify",
      blockers: projection.publishBlockers || [],
      isReadyToPublish:
        projection.syncStatus === "ready" &&
        projection.publishBlockers.length === 0 &&
        projection.isSaleable,
    },
  };

  return payload;
}

/**
 * Extract resolved fitment facts for listing generation
 */
export function extractFitmentFactsFromResolution(
  result: FitmentResolutionResult
): ResolvedFitmentFacts {
  return {
    status: result.status,
    summary: result.summary,
    records: result.records,
    warnings: result.warnings,
    canUseForListing: result.canUseForListing,
    requiresHumanReview: result.requiresHumanReview,
  };
}

/**
 * Convert ListingFactPayload to AiListingGenerationInput
 */
export function factPayloadToAiInput(
  payload: ListingFactPayload
): AiListingGenerationInput {
  return {
    canonicalTitle: payload.canonicalTitle,
    identity: payload.identity,
    donorVehicle: payload.donorVehicle,
    vinDecodedFacts: payload.vinDecodedFacts,
    fitment: payload.fitment,
    condition: payload.condition,
    pricing: payload.pricing,
    publishRules: payload.publishRules,
  };
}

/**
 * Generate a checksum for the facts payload for deduplication
 */
export function generateFactsChecksum(payload: ListingFactPayload): string {
  const normalized = JSON.stringify({
    title: payload.canonicalTitle,
    identity: payload.identity,
    donorVehicle: payload.donorVehicle,
    fitment: payload.fitment,
    condition: payload.condition,
  });

  let hash = 0;
  for (let i = 0; i < normalized.length; i++) {
    const char = normalized.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash;
  }

  return Math.abs(hash).toString(16).padStart(8, "0");
}
