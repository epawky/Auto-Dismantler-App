/**
 * Listing Generation Orchestration
 *
 * Coordinates AI listing draft generation, validation, and persistence.
 * Integrates with review workflow when validation fails or review is required.
 */

import prisma from "../db.server";
import type {
  UsedPartProjection,
  UsedPartMapping,
  AiListingDraft,
  AiListingDraftStatus,
} from "@prisma/client";
import {
  generateListingDraftWithAi,
  isAiGenerationAvailable,
  AiGenerationError,
} from "./ai";
import {
  buildListingFactPayload,
  factPayloadToAiInput,
  generateFactsChecksum,
  type VinDecodedFacts,
  type FitmentFactRow,
  type ListingFactPayload,
} from "./listing-facts";
import {
  validateAiListingOutput,
  determineDraftStatus,
  shouldRequireHumanReview,
  type ListingValidationResult,
  type ListingReviewFlag,
} from "./listing-guardrails";
import { createOrUpdateReviewItem } from "./review";

// =============================================================================
// Types
// =============================================================================

export interface GenerateAiListingDraftParams {
  tenantId: string;
  shopId: string;
  projection: UsedPartProjection;
  mapping?: UsedPartMapping | null;
  vinFacts?: VinDecodedFacts | null;
  fitmentFacts?: FitmentFactRow[] | null;
  syncRunId?: string | null;
  syncAttemptId?: string | null;
}

export interface GenerateAiListingDraftResult {
  success: boolean;
  draft: AiListingDraft | null;
  validation: ListingValidationResult | null;
  reviewFlags: ListingReviewFlag[];
  error?: string;
  errorCode?: string;
}

export interface GetLatestAiListingDraftParams {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
}

export interface ApproveAiListingDraftParams {
  tenantId: string;
  shopId: string;
  draftId: string;
}

// =============================================================================
// Generation
// =============================================================================

/**
 * Generate an AI listing draft for a projection
 */
export async function generateAiListingDraft(
  params: GenerateAiListingDraftParams
): Promise<GenerateAiListingDraftResult> {
  const {
    tenantId,
    shopId,
    projection,
    mapping,
    vinFacts,
    fitmentFacts,
    syncRunId,
    syncAttemptId,
  } = params;

  if (!isAiGenerationAvailable()) {
    return {
      success: false,
      draft: null,
      validation: null,
      reviewFlags: [],
      error: "AI generation is not available",
      errorCode: "AI_NOT_AVAILABLE",
    };
  }

  const factPayload = buildListingFactPayload({
    projection,
    mapping,
    vinFacts,
    fitmentFacts,
  });

  const sourceChecksum = generateFactsChecksum(factPayload);

  try {
    const aiInput = factPayloadToAiInput(factPayload);
    const aiResult = await generateListingDraftWithAi(aiInput);

    const validation = validateAiListingOutput({
      projection,
      factPayload,
      aiOutput: aiResult.output,
    });

    const status = determineDraftStatus(validation);
    const needsReview = shouldRequireHumanReview(validation);

    await supersedeOlderAiDrafts({
      tenantId,
      shopId,
      odooUsedPartId: projection.odooUsedPartId,
      excludeDraftId: undefined,
    });

    const draft = await prisma.aiListingDraft.create({
      data: {
        tenantId,
        shopId,
        odooUsedPartId: projection.odooUsedPartId,
        usedPartProjectionId: projection.id,
        usedPartMappingId: mapping?.id || null,
        syncRunId: syncRunId || null,
        syncAttemptId: syncAttemptId || null,
        sourceChecksum,
        canonicalTitle: projection.title,
        generatedSubtitle: aiResult.output.subtitle || null,
        generatedBulletPointsJson: (aiResult.output.bulletPoints || []) as unknown as string,
        generatedConditionSummary: aiResult.output.conditionSummary || null,
        generatedBuyerNotes: aiResult.output.buyerNotes || null,
        generatedFitmentSummary: aiResult.output.fitmentSummary || null,
        generatedDescriptionHtml: aiResult.output.descriptionHtml || null,
        generatedWarningsJson: (aiResult.output.warnings || []) as unknown as string,
        guardrailFlagsJson: validation.reviewFlags as unknown as string,
        validationErrorsJson:
          (validation.errors.length > 0 ? validation.errors : []) as unknown as string,
        modelProvider: aiResult.provider,
        modelName: aiResult.model,
        promptVersion: aiResult.promptVersion,
        status: status as AiListingDraftStatus,
        humanReviewed: false,
        approvedForPublish: false,
        rawResponseJson: aiResult.rawResponse as unknown as string,
      },
    });

    await prisma.usedPartProjection.update({
      where: { id: projection.id },
      data: {
        latestAiListingDraftId: draft.id,
        aiListingStatus: status,
        aiReadyForReview: needsReview,
      },
    });

    // Create or update review item if validation failed or review is required
    if (needsReview || !validation.valid) {
      const reviewResult = await createOrUpdateReviewItem({
        tenantId,
        shopId,
        projection,
        aiDraft: draft,
        guardrailFlags: validation.reviewFlags,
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

    return {
      success: true,
      draft,
      validation,
      reviewFlags: validation.reviewFlags,
    };
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : "Unknown error";
    const errorCode =
      error instanceof AiGenerationError ? error.code : "UNKNOWN_ERROR";

    return {
      success: false,
      draft: null,
      validation: null,
      reviewFlags: [],
      error: errorMessage,
      errorCode,
    };
  }
}

// =============================================================================
// Queries
// =============================================================================

/**
 * Get the latest AI listing draft for a used part
 */
export async function getLatestAiListingDraft(
  params: GetLatestAiListingDraftParams
): Promise<AiListingDraft | null> {
  const { tenantId, shopId, odooUsedPartId } = params;

  return prisma.aiListingDraft.findFirst({
    where: {
      tenantId,
      shopId,
      odooUsedPartId,
      supersededAt: null,
    },
    orderBy: {
      createdAt: "desc",
    },
  });
}

/**
 * Get AI listing draft by ID
 */
export async function getAiListingDraftById(
  draftId: string
): Promise<AiListingDraft | null> {
  return prisma.aiListingDraft.findUnique({
    where: { id: draftId },
  });
}

/**
 * Check if a draft with matching checksum already exists
 */
export async function findExistingDraftByChecksum(params: {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
  sourceChecksum: string;
}): Promise<AiListingDraft | null> {
  const { tenantId, shopId, odooUsedPartId, sourceChecksum } = params;

  return prisma.aiListingDraft.findFirst({
    where: {
      tenantId,
      shopId,
      odooUsedPartId,
      sourceChecksum,
      supersededAt: null,
      status: { in: ["validated", "approved"] },
    },
    orderBy: {
      createdAt: "desc",
    },
  });
}

// =============================================================================
// Mutations
// =============================================================================

/**
 * Approve an AI listing draft for publish
 */
export async function approveAiListingDraft(
  params: ApproveAiListingDraftParams
): Promise<AiListingDraft> {
  const { tenantId, shopId, draftId } = params;

  const draft = await prisma.aiListingDraft.findFirst({
    where: {
      id: draftId,
      tenantId,
      shopId,
    },
  });

  if (!draft) {
    throw new Error("Draft not found");
  }

  if (draft.status === "rejected") {
    throw new Error("Cannot approve a rejected draft");
  }

  const updated = await prisma.aiListingDraft.update({
    where: { id: draftId },
    data: {
      status: "approved",
      humanReviewed: true,
      approvedForPublish: true,
    },
  });

  if (draft.usedPartProjectionId) {
    await prisma.usedPartProjection.update({
      where: { id: draft.usedPartProjectionId },
      data: {
        aiListingStatus: "approved",
        aiReadyForReview: false,
      },
    });
  }

  return updated;
}

/**
 * Reject an AI listing draft
 */
export async function rejectAiListingDraft(params: {
  tenantId: string;
  shopId: string;
  draftId: string;
  reason?: string;
}): Promise<AiListingDraft> {
  const { tenantId, shopId, draftId } = params;

  const draft = await prisma.aiListingDraft.findFirst({
    where: {
      id: draftId,
      tenantId,
      shopId,
    },
  });

  if (!draft) {
    throw new Error("Draft not found");
  }

  return prisma.aiListingDraft.update({
    where: { id: draftId },
    data: {
      status: "rejected",
      humanReviewed: true,
      approvedForPublish: false,
    },
  });
}

/**
 * Supersede older drafts for a used part
 */
export async function supersedeOlderAiDrafts(params: {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
  excludeDraftId?: string;
}): Promise<number> {
  const { tenantId, shopId, odooUsedPartId, excludeDraftId } = params;

  const result = await prisma.aiListingDraft.updateMany({
    where: {
      tenantId,
      shopId,
      odooUsedPartId,
      supersededAt: null,
      status: { in: ["draft", "validated", "needs_review"] },
      ...(excludeDraftId ? { id: { not: excludeDraftId } } : {}),
    },
    data: {
      supersededAt: new Date(),
      status: "superseded",
    },
  });

  return result.count;
}

// =============================================================================
// Helpers
// =============================================================================

/**
 * Build a summary of the AI listing draft for API responses
 */
export function buildDraftSummary(draft: AiListingDraft): {
  id: string;
  status: string;
  canonicalTitle: string;
  generatedSubtitle: string | null;
  bulletPointCount: number;
  hasDescription: boolean;
  humanReviewed: boolean;
  approvedForPublish: boolean;
  createdAt: Date;
  modelProvider: string;
  modelName: string;
} {
  const bulletPoints = draft.generatedBulletPointsJson as string[] | null;

  return {
    id: draft.id,
    status: draft.status,
    canonicalTitle: draft.canonicalTitle,
    generatedSubtitle: draft.generatedSubtitle,
    bulletPointCount: bulletPoints?.length || 0,
    hasDescription: !!draft.generatedDescriptionHtml,
    humanReviewed: draft.humanReviewed,
    approvedForPublish: draft.approvedForPublish,
    createdAt: draft.createdAt,
    modelProvider: draft.modelProvider,
    modelName: draft.modelName,
  };
}
