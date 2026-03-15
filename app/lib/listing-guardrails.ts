/**
 * Listing Guardrails
 *
 * Post-generation validation and review flag derivation.
 * Ensures AI output adheres to business rules and doesn't make unsupported claims.
 * Fitment resolution status is checked for publish readiness.
 */

import type { UsedPartProjection } from "@prisma/client";
import type { AiListingGenerationRawOutput } from "./ai";
import type { ListingFactPayload, ResolvedFitmentFacts } from "./listing-facts";
import type { FitmentResolutionResult } from "./fitment";

// =============================================================================
// Types
// =============================================================================

export interface ListingValidationError {
  code: string;
  message: string;
  field?: string;
  severity: "error" | "warning";
}

export interface ListingReviewFlag {
  code: string;
  reason: string;
  blocking: boolean;
}

export interface ListingValidationResult {
  valid: boolean;
  errors: ListingValidationError[];
  warnings: ListingValidationError[];
  reviewFlags: ListingReviewFlag[];
}

// =============================================================================
// Validation
// =============================================================================

export interface ValidateAiListingOutputParams {
  projection: UsedPartProjection;
  factPayload: ListingFactPayload;
  aiOutput: AiListingGenerationRawOutput;
}

/**
 * Validate AI listing output against facts and business rules
 */
export function validateAiListingOutput(
  params: ValidateAiListingOutputParams
): ListingValidationResult {
  const { projection, factPayload, aiOutput } = params;
  const errors: ListingValidationError[] = [];
  const warnings: ListingValidationError[] = [];

  // Rule 1: Canonical title must be unchanged
  if (aiOutput.canonicalTitle !== projection.title) {
    errors.push({
      code: "TITLE_MODIFIED",
      message: `Canonical title was modified. Expected: "${projection.title}", Got: "${aiOutput.canonicalTitle}"`,
      field: "canonicalTitle",
      severity: "error",
    });
  }

  // Rule 2: No "tested/working" claims if not tested
  if (!factPayload.condition.isTested) {
    const combinedText = [
      aiOutput.subtitle,
      aiOutput.conditionSummary,
      aiOutput.buyerNotes,
      aiOutput.descriptionHtml,
      ...(aiOutput.bulletPoints || []),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    const testedClaimPatterns = [
      /\btested and working\b/,
      /\bfully tested\b/,
      /\bconfirmed working\b/,
      /\bverified functional\b/,
      /\bworks perfectly\b/,
      /\bin working order\b/,
    ];

    for (const pattern of testedClaimPatterns) {
      if (pattern.test(combinedText)) {
        errors.push({
          code: "UNTESTED_CLAIM",
          message: `Output claims part is tested/working but isTested is false`,
          severity: "error",
        });
        break;
      }
    }
  }

  // Rule 3: No broad fitment claims beyond provided facts
  if (!factPayload.fitment.hasFitment || factPayload.fitment.fitmentCount === 0) {
    const fitmentText = (aiOutput.fitmentSummary || "").toLowerCase();
    const broadFitmentPatterns = [
      /\bfits all\b/,
      /\buniversal fit\b/,
      /\bcompatible with all\b/,
      /\bfits .+ through .+/,
    ];

    for (const pattern of broadFitmentPatterns) {
      if (pattern.test(fitmentText)) {
        warnings.push({
          code: "BROAD_FITMENT_CLAIM",
          message: `Output makes broad fitment claims but no fitment data provided`,
          field: "fitmentSummary",
          severity: "warning",
        });
        break;
      }
    }
  }

  // Rule 4: No "complete with hardware" if missing hardware notes exist
  if (factPayload.condition.missingHardwareNotes) {
    const combinedText = [
      aiOutput.subtitle,
      aiOutput.conditionSummary,
      aiOutput.buyerNotes,
      aiOutput.descriptionHtml,
      ...(aiOutput.bulletPoints || []),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    const completeHardwarePatterns = [
      /\bcomplete with all hardware\b/,
      /\bincludes all mounting hardware\b/,
      /\bnothing missing\b/,
      /\ball hardware included\b/,
    ];

    for (const pattern of completeHardwarePatterns) {
      if (pattern.test(combinedText)) {
        warnings.push({
          code: "HARDWARE_CLAIM_CONFLICT",
          message: `Output claims complete hardware but missingHardwareNotes exists`,
          severity: "warning",
        });
        break;
      }
    }
  }

  // Rule 5: Bullet points must be array of strings
  if (aiOutput.bulletPoints !== undefined) {
    if (!Array.isArray(aiOutput.bulletPoints)) {
      errors.push({
        code: "INVALID_BULLET_POINTS",
        message: "bulletPoints must be an array",
        field: "bulletPoints",
        severity: "error",
      });
    } else {
      const invalidBullets = aiOutput.bulletPoints.filter(
        (b) => typeof b !== "string"
      );
      if (invalidBullets.length > 0) {
        errors.push({
          code: "INVALID_BULLET_POINT_TYPE",
          message: "All bulletPoints must be strings",
          field: "bulletPoints",
          severity: "error",
        });
      }
    }
  }

  // Rule 6: Required structure validation
  if (typeof aiOutput.canonicalTitle !== "string") {
    errors.push({
      code: "MISSING_CANONICAL_TITLE",
      message: "canonicalTitle is required",
      field: "canonicalTitle",
      severity: "error",
    });
  }

  // Derive review flags
  const reviewFlags = deriveListingReviewFlags({
    projection,
    factPayload,
    aiOutput,
    validationErrors: errors,
  });

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    reviewFlags,
  };
}

// =============================================================================
// Review Flags
// =============================================================================

export interface DeriveListingReviewFlagsParams {
  projection: UsedPartProjection;
  factPayload: ListingFactPayload;
  aiOutput: AiListingGenerationRawOutput;
  validationErrors: ListingValidationError[];
}

/**
 * Derive review flags based on facts, output, and validation
 */
export function deriveListingReviewFlags(
  params: DeriveListingReviewFlagsParams
): ListingReviewFlag[] {
  const { projection, factPayload, validationErrors } = params;
  const flags: ListingReviewFlag[] = [];

  // Flag: AI validation failed
  if (validationErrors.length > 0) {
    flags.push({
      code: "ai_validation_failed",
      reason: `AI output has ${validationErrors.length} validation error(s)`,
      blocking: true,
    });
  }

  // Flag: Fitment resolution issues
  const fitmentFlags = deriveFitmentGuardrailFlags(factPayload);
  flags.push(...fitmentFlags);

  // Flag: Missing images
  if (!projection.hasPhoto) {
    flags.push({
      code: "missing_images",
      reason: "Part has no primary image",
      blocking: false,
    });
  }

  // Flag: Untested part
  if (!factPayload.condition.isTested) {
    flags.push({
      code: "untested_part",
      reason: "Part has not been tested",
      blocking: false,
    });
  }

  // Flag: Significant defects
  if (factPayload.condition.defectNotes) {
    flags.push({
      code: "significant_defects",
      reason: "Part has noted defects that may need review",
      blocking: false,
    });
  }

  // Flag: Missing hardware
  if (factPayload.condition.missingHardwareNotes) {
    flags.push({
      code: "missing_hardware",
      reason: "Part has missing hardware noted",
      blocking: false,
    });
  }

  // Flag: No VIN data
  if (!factPayload.vinDecodedFacts) {
    flags.push({
      code: "no_vin_data",
      reason: "No VIN-decoded vehicle facts available",
      blocking: false,
    });
  }

  // Flag: Poor condition grade
  if (
    factPayload.condition.grade === "c" ||
    factPayload.condition.grade === "d"
  ) {
    flags.push({
      code: "poor_condition",
      reason: `Part has condition grade "${factPayload.condition.grade?.toUpperCase()}"`,
      blocking: false,
    });
  }

  // Flag: Publish blockers exist
  if (factPayload.publishRules.blockers.length > 0) {
    flags.push({
      code: "publish_blockers",
      reason: `Part has ${factPayload.publishRules.blockers.length} publish blocker(s)`,
      blocking: true,
    });
  }

  return flags;
}

/**
 * Determine if human review is required
 */
export function shouldRequireHumanReview(
  validationResult: ListingValidationResult
): boolean {
  if (!validationResult.valid) {
    return true;
  }

  const blockingFlags = validationResult.reviewFlags.filter((f) => f.blocking);
  if (blockingFlags.length > 0) {
    return true;
  }

  const concerningFlags = validationResult.reviewFlags.filter((f) =>
    ["significant_defects", "poor_condition", "missing_fitment"].includes(f.code)
  );
  if (concerningFlags.length >= 2) {
    return true;
  }

  return false;
}

/**
 * Determine draft status based on validation
 */
export function determineDraftStatus(
  validationResult: ListingValidationResult
): "validated" | "needs_review" | "rejected" {
  if (validationResult.errors.some((e) => e.code === "TITLE_MODIFIED")) {
    return "rejected";
  }

  if (!validationResult.valid) {
    return "rejected";
  }

  if (shouldRequireHumanReview(validationResult)) {
    return "needs_review";
  }

  return "validated";
}

// =============================================================================
// Fitment Guardrails
// =============================================================================

export interface FitmentGuardrailParams {
  resolvedFitment?: ResolvedFitmentFacts;
  fitment?: {
    hasFitment: boolean;
    fitmentCount: number;
  };
}

/**
 * Derive fitment-related guardrail flags from fact payload
 */
export function deriveFitmentGuardrailFlags(
  factPayload: ListingFactPayload
): ListingReviewFlag[] {
  const flags: ListingReviewFlag[] = [];

  // Check resolved fitment first (preferred)
  if (factPayload.resolvedFitment) {
    const resolved = factPayload.resolvedFitment;

    if (resolved.status === "missing") {
      flags.push({
        code: "missing_fitment",
        reason: "No fitment data available for this part",
        blocking: true,
      });
    } else if (resolved.status === "ambiguous") {
      flags.push({
        code: "ambiguous_fitment",
        reason: "Fitment is ambiguous and requires review",
        blocking: true,
      });
    } else if (resolved.status === "partial") {
      flags.push({
        code: "partial_fitment",
        reason: "Fitment data is partial and may need review",
        blocking: false,
      });
    }

    if (resolved.requiresHumanReview && resolved.status !== "missing") {
      flags.push({
        code: "fitment_review_required",
        reason: "Fitment resolution requires human review",
        blocking: false,
      });
    }

    // Add any warnings from resolution
    for (const warning of resolved.warnings) {
      if (warning.code === "unverified_fitment") {
        flags.push({
          code: "unverified_fitment",
          reason: "Fitment records are not verified",
          blocking: false,
        });
      } else if (warning.code === "missing_platform") {
        flags.push({
          code: "missing_platform",
          reason: "Fitment records missing platform code",
          blocking: true,
        });
      } else if (warning.code === "vin_fitment_mismatch") {
        flags.push({
          code: "vin_fitment_mismatch",
          reason: "VIN decode does not match fitment records",
          blocking: false,
        });
      }
    }

    return flags;
  }

  // Fallback to basic fitment check
  if (!factPayload.fitment.hasFitment || factPayload.fitment.fitmentCount === 0) {
    flags.push({
      code: "missing_fitment",
      reason: "No fitment data available for this part",
      blocking: true,
    });
  }

  return flags;
}

/**
 * Derive fitment guardrails from a resolution result directly
 */
export function deriveFitmentGuardrailFlagsFromResult(
  result: FitmentResolutionResult
): ListingReviewFlag[] {
  const flags: ListingReviewFlag[] = [];

  if (result.status === "missing") {
    flags.push({
      code: "missing_fitment",
      reason: "No fitment data available for this part",
      blocking: true,
    });
  } else if (result.status === "ambiguous") {
    flags.push({
      code: "ambiguous_fitment",
      reason: "Fitment is ambiguous and requires review",
      blocking: true,
    });
  } else if (result.status === "partial") {
    flags.push({
      code: "partial_fitment",
      reason: "Fitment data is partial and may need review",
      blocking: false,
    });
  }

  if (result.requiresHumanReview && result.status !== "missing") {
    flags.push({
      code: "fitment_review_required",
      reason: "Fitment resolution requires human review",
      blocking: false,
    });
  }

  if (result.verifiedCount === 0 && result.recordCount > 0) {
    flags.push({
      code: "unverified_fitment",
      reason: "Fitment records are not verified",
      blocking: false,
    });
  }

  // Check for blocking warnings
  const hasMissingPlatform = result.warnings.some(
    (w) => w.code === "missing_platform"
  );
  if (hasMissingPlatform) {
    flags.push({
      code: "missing_platform",
      reason: "Fitment records missing platform code",
      blocking: true,
    });
  }

  return flags;
}
