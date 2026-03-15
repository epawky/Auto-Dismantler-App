/**
 * Review Workflow Orchestration
 *
 * Manages the human review queue for AI-generated listing drafts,
 * fitment warnings, and publish blockers.
 */

import crypto from "crypto";
import prisma from "../db.server";
import type {
  UsedPartProjection,
  AiListingDraft,
  ReviewItem,
  ReviewDecision,
  ReviewItemStatus,
  ReviewType,
  ReviewPriority,
  ReviewDecisionType,
} from "@prisma/client";
import type { ListingReviewFlag } from "./listing-guardrails";
import type { FitmentResolutionResult, FitmentResolutionWarning } from "./fitment";

// =============================================================================
// Types
// =============================================================================

export type ReviewReasonCode =
  | "ai_validation_failed"
  | "missing_fitment"
  | "ambiguous_fitment"
  | "partial_fitment"
  | "unverified_fitment"
  | "missing_images"
  | "missing_listing_copy"
  | "manual_review_required"
  | "untested_part"
  | "significant_defects"
  | "poor_condition"
  | "missing_hardware"
  | "publish_blockers_present"
  | "no_vin_data"
  | "fitment_review_required"
  | "vin_fitment_mismatch";

export interface ReviewSnapshot {
  projection: {
    id: string;
    odooUsedPartId: number;
    title: string;
    syncStatus: string;
    hasFitment: boolean;
    hasPhoto: boolean;
    hasListingCopy: boolean;
    publishBlockers: string[];
    fitmentResolutionStatus: string | null;
    aiListingStatus: string | null;
  };
  aiDraft: {
    id: string;
    status: string;
    canonicalTitle: string;
    guardrailFlags: unknown[];
    validationErrors: unknown[];
  } | null;
  fitment: {
    status: string | null;
    summary: string | null;
    recordCount: number;
    warnings: FitmentResolutionWarning[];
  } | null;
  blockerCodes: string[];
  warningCodes: string[];
  reasonCodes: ReviewReasonCode[];
}

export interface ReviewQueueItemDto {
  id: string;
  odooUsedPartId: number;
  title: string;
  summary: string | null;
  reviewType: ReviewType;
  status: ReviewItemStatus;
  priority: ReviewPriority;
  blockerCodes: string[];
  warningCodes: string[];
  reasonCodes: string[];
  requiresHumanReview: boolean;
  approvedForPublish: boolean;
  currentAssignee: string | null;
  lastDecisionAt: Date | null;
  lastDecisionBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DeriveReviewReasonsResult {
  reasonCodes: ReviewReasonCode[];
  blockerCodes: string[];
  warningCodes: string[];
  priority: ReviewPriority;
  requiresHumanReview: boolean;
}

export interface CreateOrUpdateReviewItemResult {
  reviewItem: ReviewItem;
  created: boolean;
  supersededItemId: string | null;
}

// =============================================================================
// Reason Derivation
// =============================================================================

export interface DeriveReviewReasonsParams {
  projection: UsedPartProjection;
  aiDraft?: AiListingDraft | null;
  fitmentResolution?: FitmentResolutionResult | null;
  guardrailFlags?: ListingReviewFlag[] | null;
}

/**
 * Derive review reasons from projection, AI draft, and fitment resolution
 */
export function deriveReviewReasons(
  params: DeriveReviewReasonsParams
): DeriveReviewReasonsResult {
  const { projection, aiDraft, fitmentResolution, guardrailFlags } = params;

  const reasonCodes: ReviewReasonCode[] = [];
  const blockerCodes: string[] = [];
  const warningCodes: string[] = [];
  let priority: ReviewPriority = "medium";
  let requiresHumanReview = false;

  // Check AI draft status
  if (aiDraft) {
    if (aiDraft.status === "rejected" || aiDraft.status === "needs_review") {
      reasonCodes.push("ai_validation_failed");
      blockerCodes.push("ai_validation_failed");
      requiresHumanReview = true;
    }

    // Check guardrail flags from draft
    const draftFlags = aiDraft.guardrailFlagsJson as ListingReviewFlag[] | null;
    if (draftFlags) {
      for (const flag of draftFlags) {
        if (flag.blocking) {
          blockerCodes.push(flag.code);
        } else {
          warningCodes.push(flag.code);
        }
      }
    }

    // Check validation errors
    const validationErrors = aiDraft.validationErrorsJson as unknown[] | null;
    if (validationErrors && validationErrors.length > 0) {
      reasonCodes.push("ai_validation_failed");
      blockerCodes.push("ai_validation_errors");
      requiresHumanReview = true;
    }
  }

  // Check guardrail flags passed directly
  if (guardrailFlags) {
    for (const flag of guardrailFlags) {
      if (flag.blocking && !blockerCodes.includes(flag.code)) {
        blockerCodes.push(flag.code);
      } else if (!flag.blocking && !warningCodes.includes(flag.code)) {
        warningCodes.push(flag.code);
      }

      // Map flag codes to reason codes
      const flagReasonMap: Record<string, ReviewReasonCode> = {
        missing_fitment: "missing_fitment",
        ambiguous_fitment: "ambiguous_fitment",
        partial_fitment: "partial_fitment",
        unverified_fitment: "unverified_fitment",
        missing_images: "missing_images",
        untested_part: "untested_part",
        significant_defects: "significant_defects",
        poor_condition: "poor_condition",
        missing_hardware: "missing_hardware",
        no_vin_data: "no_vin_data",
        fitment_review_required: "fitment_review_required",
        vin_fitment_mismatch: "vin_fitment_mismatch",
      };

      if (flagReasonMap[flag.code] && !reasonCodes.includes(flagReasonMap[flag.code])) {
        reasonCodes.push(flagReasonMap[flag.code]);
      }

      if (flag.blocking) {
        requiresHumanReview = true;
      }
    }
  }

  // Check fitment resolution
  if (fitmentResolution) {
    if (fitmentResolution.status === "missing") {
      if (!reasonCodes.includes("missing_fitment")) {
        reasonCodes.push("missing_fitment");
      }
      if (!blockerCodes.includes("missing_fitment")) {
        blockerCodes.push("missing_fitment");
      }
      requiresHumanReview = true;
    } else if (fitmentResolution.status === "ambiguous") {
      if (!reasonCodes.includes("ambiguous_fitment")) {
        reasonCodes.push("ambiguous_fitment");
      }
      if (!blockerCodes.includes("ambiguous_fitment")) {
        blockerCodes.push("ambiguous_fitment");
      }
      requiresHumanReview = true;
    } else if (fitmentResolution.status === "partial") {
      if (!reasonCodes.includes("partial_fitment")) {
        reasonCodes.push("partial_fitment");
      }
      if (!warningCodes.includes("partial_fitment")) {
        warningCodes.push("partial_fitment");
      }
    }

    if (fitmentResolution.requiresHumanReview) {
      if (!reasonCodes.includes("fitment_review_required")) {
        reasonCodes.push("fitment_review_required");
      }
      requiresHumanReview = true;
    }
  }

  // Check projection publish blockers
  if (projection.publishBlockers && projection.publishBlockers.length > 0) {
    reasonCodes.push("publish_blockers_present");
    for (const blocker of projection.publishBlockers) {
      if (!blockerCodes.includes(blocker)) {
        blockerCodes.push(blocker);
      }
    }
    requiresHumanReview = true;
  }

  // Check projection readiness flags
  if (!projection.hasPhoto) {
    if (!reasonCodes.includes("missing_images")) {
      reasonCodes.push("missing_images");
    }
    if (!warningCodes.includes("missing_images")) {
      warningCodes.push("missing_images");
    }
  }

  if (!projection.hasListingCopy) {
    if (!reasonCodes.includes("missing_listing_copy")) {
      reasonCodes.push("missing_listing_copy");
    }
    if (!warningCodes.includes("missing_listing_copy")) {
      warningCodes.push("missing_listing_copy");
    }
  }

  // Determine priority
  if (blockerCodes.length >= 3) {
    priority = "urgent";
  } else if (blockerCodes.length >= 1) {
    priority = "high";
  } else if (warningCodes.length >= 2) {
    priority = "medium";
  } else {
    priority = "low";
  }

  return {
    reasonCodes,
    blockerCodes,
    warningCodes,
    priority,
    requiresHumanReview,
  };
}

// =============================================================================
// Snapshot Building
// =============================================================================

export interface BuildReviewSnapshotParams {
  projection: UsedPartProjection;
  aiDraft?: AiListingDraft | null;
  fitmentResolution?: FitmentResolutionResult | null;
  reviewReasons: DeriveReviewReasonsResult;
}

/**
 * Build a structured snapshot for review
 */
export function buildReviewSnapshot(params: BuildReviewSnapshotParams): ReviewSnapshot {
  const { projection, aiDraft, fitmentResolution, reviewReasons } = params;

  return {
    projection: {
      id: projection.id,
      odooUsedPartId: projection.odooUsedPartId,
      title: projection.title,
      syncStatus: projection.syncStatus,
      hasFitment: projection.hasFitment,
      hasPhoto: projection.hasPhoto,
      hasListingCopy: projection.hasListingCopy,
      publishBlockers: projection.publishBlockers,
      fitmentResolutionStatus: projection.fitmentResolutionStatus,
      aiListingStatus: projection.aiListingStatus,
    },
    aiDraft: aiDraft
      ? {
          id: aiDraft.id,
          status: aiDraft.status,
          canonicalTitle: aiDraft.canonicalTitle,
          guardrailFlags: (aiDraft.guardrailFlagsJson as unknown[]) || [],
          validationErrors: (aiDraft.validationErrorsJson as unknown[]) || [],
        }
      : null,
    fitment: fitmentResolution
      ? {
          status: fitmentResolution.status,
          summary: fitmentResolution.summary,
          recordCount: fitmentResolution.recordCount,
          warnings: fitmentResolution.warnings,
        }
      : null,
    blockerCodes: reviewReasons.blockerCodes,
    warningCodes: reviewReasons.warningCodes,
    reasonCodes: reviewReasons.reasonCodes,
  };
}

/**
 * Compute a checksum for the review snapshot
 */
export function computeReviewSnapshotChecksum(snapshot: ReviewSnapshot): string {
  const normalized = JSON.stringify({
    projectionId: snapshot.projection.id,
    title: snapshot.projection.title,
    syncStatus: snapshot.projection.syncStatus,
    publishBlockers: snapshot.projection.publishBlockers.sort(),
    fitmentStatus: snapshot.projection.fitmentResolutionStatus,
    aiStatus: snapshot.projection.aiListingStatus,
    aiDraftId: snapshot.aiDraft?.id,
    aiDraftStatus: snapshot.aiDraft?.status,
    blockerCodes: snapshot.blockerCodes.sort(),
    warningCodes: snapshot.warningCodes.sort(),
    reasonCodes: snapshot.reasonCodes.sort(),
  });

  return crypto.createHash("sha256").update(normalized).digest("hex").slice(0, 16);
}

// =============================================================================
// Review Item CRUD
// =============================================================================

export interface CreateOrUpdateReviewItemParams {
  tenantId: string;
  shopId: string;
  projection: UsedPartProjection;
  aiDraft?: AiListingDraft | null;
  fitmentResolution?: FitmentResolutionResult | null;
  guardrailFlags?: ListingReviewFlag[] | null;
  reviewType?: ReviewType;
}

/**
 * Create or update a review item for a used part
 */
export async function createOrUpdateReviewItem(
  params: CreateOrUpdateReviewItemParams
): Promise<CreateOrUpdateReviewItemResult> {
  const {
    tenantId,
    shopId,
    projection,
    aiDraft,
    fitmentResolution,
    guardrailFlags,
    reviewType = "listing",
  } = params;

  // Derive review reasons
  const reviewReasons = deriveReviewReasons({
    projection,
    aiDraft,
    fitmentResolution,
    guardrailFlags,
  });

  // Build snapshot
  const snapshot = buildReviewSnapshot({
    projection,
    aiDraft,
    fitmentResolution,
    reviewReasons,
  });

  const snapshotChecksum = computeReviewSnapshotChecksum(snapshot);

  // Check for existing pending/in_review item with same checksum
  const existingItem = await prisma.reviewItem.findFirst({
    where: {
      tenantId,
      shopId,
      odooUsedPartId: projection.odooUsedPartId,
      status: { in: ["pending", "in_review"] },
    },
    orderBy: { createdAt: "desc" },
  });

  if (existingItem) {
    // If checksum matches, return existing item
    if (existingItem.snapshotChecksum === snapshotChecksum) {
      return {
        reviewItem: existingItem,
        created: false,
        supersededItemId: null,
      };
    }

    // Checksum changed - supersede old item
    await prisma.reviewItem.update({
      where: { id: existingItem.id },
      data: { status: "superseded" },
    });
  }

  // Build summary
  const summary = buildReviewSummary(reviewReasons);

  // Create new review item
  const reviewItem = await prisma.reviewItem.create({
    data: {
      tenantId,
      shopId,
      odooUsedPartId: projection.odooUsedPartId,
      usedPartProjectionId: projection.id,
      aiListingDraftId: aiDraft?.id || null,
      reviewType,
      status: "pending",
      priority: reviewReasons.priority,
      title: projection.title,
      summary,
      blockerCodesJson: reviewReasons.blockerCodes as unknown as string,
      warningCodesJson: reviewReasons.warningCodes as unknown as string,
      reviewReasonsJson: reviewReasons.reasonCodes as unknown as string,
      requiresHumanReview: reviewReasons.requiresHumanReview,
      approvedForPublish: false,
      snapshotChecksum,
      contextJson: snapshot as unknown as string,
    },
  });

  // Link AI draft to review item if present
  if (aiDraft) {
    await prisma.aiListingDraft.update({
      where: { id: aiDraft.id },
      data: { reviewItemId: reviewItem.id },
    });
  }

  return {
    reviewItem,
    created: true,
    supersededItemId: existingItem?.id || null,
  };
}

/**
 * Build a human-readable summary from review reasons
 */
function buildReviewSummary(reviewReasons: DeriveReviewReasonsResult): string {
  const parts: string[] = [];

  if (reviewReasons.blockerCodes.length > 0) {
    parts.push(`${reviewReasons.blockerCodes.length} blocker(s)`);
  }

  if (reviewReasons.warningCodes.length > 0) {
    parts.push(`${reviewReasons.warningCodes.length} warning(s)`);
  }

  if (parts.length === 0) {
    return "Ready for review";
  }

  return parts.join(", ") + " need attention";
}

// =============================================================================
// Review Item Queries
// =============================================================================

export interface ListReviewItemsParams {
  tenantId: string;
  shopId: string;
  status?: ReviewItemStatus | ReviewItemStatus[];
  reviewType?: ReviewType;
  priority?: ReviewPriority;
  approvedForPublish?: boolean;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface ListReviewItemsResult {
  items: ReviewQueueItemDto[];
  page: number;
  pageSize: number;
  total: number;
  hasMore: boolean;
}

/**
 * List review items with filters and pagination
 */
export async function listReviewItems(
  params: ListReviewItemsParams
): Promise<ListReviewItemsResult> {
  const {
    tenantId,
    shopId,
    status,
    reviewType,
    priority,
    approvedForPublish,
    search,
    page = 1,
    pageSize = 20,
  } = params;

  const where: Record<string, unknown> = {
    tenantId,
    shopId,
  };

  if (status) {
    where.status = Array.isArray(status) ? { in: status } : status;
  }

  if (reviewType) {
    where.reviewType = reviewType;
  }

  if (priority) {
    where.priority = priority;
  }

  if (approvedForPublish !== undefined) {
    where.approvedForPublish = approvedForPublish;
  }

  if (search) {
    where.OR = [
      { title: { contains: search, mode: "insensitive" } },
      { summary: { contains: search, mode: "insensitive" } },
    ];
  }

  const [items, total] = await Promise.all([
    prisma.reviewItem.findMany({
      where,
      orderBy: [
        { priority: "desc" },
        { createdAt: "desc" },
      ],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.reviewItem.count({ where }),
  ]);

  const dtos: ReviewQueueItemDto[] = items.map((item) => ({
    id: item.id,
    odooUsedPartId: item.odooUsedPartId,
    title: item.title,
    summary: item.summary,
    reviewType: item.reviewType,
    status: item.status,
    priority: item.priority,
    blockerCodes: (item.blockerCodesJson as string[]) || [],
    warningCodes: (item.warningCodesJson as string[]) || [],
    reasonCodes: (item.reviewReasonsJson as string[]) || [],
    requiresHumanReview: item.requiresHumanReview,
    approvedForPublish: item.approvedForPublish,
    currentAssignee: item.currentAssignee,
    lastDecisionAt: item.lastDecisionAt,
    lastDecisionBy: item.lastDecisionBy,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  }));

  return {
    items: dtos,
    page,
    pageSize,
    total,
    hasMore: page * pageSize < total,
  };
}

export interface GetReviewItemDetailsParams {
  tenantId: string;
  shopId: string;
  reviewItemId: string;
}

export interface ReviewItemDetails {
  reviewItem: ReviewItem;
  projection: UsedPartProjection | null;
  aiDraft: AiListingDraft | null;
  decisions: ReviewDecision[];
}

/**
 * Get review item with related entities
 */
export async function getReviewItemWithDetails(
  params: GetReviewItemDetailsParams
): Promise<ReviewItemDetails | null> {
  const { tenantId, shopId, reviewItemId } = params;

  const reviewItem = await prisma.reviewItem.findFirst({
    where: {
      id: reviewItemId,
      tenantId,
      shopId,
    },
    include: {
      decisions: {
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!reviewItem) {
    return null;
  }

  const [projection, aiDraft] = await Promise.all([
    prisma.usedPartProjection.findUnique({
      where: { id: reviewItem.usedPartProjectionId },
    }),
    reviewItem.aiListingDraftId
      ? prisma.aiListingDraft.findUnique({
          where: { id: reviewItem.aiListingDraftId },
        })
      : null,
  ]);

  return {
    reviewItem,
    projection,
    aiDraft,
    decisions: reviewItem.decisions,
  };
}

// =============================================================================
// Review Decisions
// =============================================================================

export interface RecordReviewDecisionParams {
  tenantId: string;
  shopId: string;
  reviewItemId: string;
  decision: ReviewDecisionType;
  decisionBy: string;
  decisionNotes?: string | null;
  overrideCodes?: string[] | null;
  approveForPublish?: boolean;
}

export interface RecordReviewDecisionResult {
  reviewItem: ReviewItem;
  decision: ReviewDecision;
}

/**
 * Record a review decision and update review item status
 */
export async function recordReviewDecision(
  params: RecordReviewDecisionParams
): Promise<RecordReviewDecisionResult> {
  const {
    tenantId,
    shopId,
    reviewItemId,
    decision,
    decisionBy,
    decisionNotes,
    overrideCodes,
    approveForPublish = false,
  } = params;

  // Load review item
  const reviewItem = await prisma.reviewItem.findFirst({
    where: {
      id: reviewItemId,
      tenantId,
      shopId,
    },
  });

  if (!reviewItem) {
    throw new Error("Review item not found");
  }

  // Determine resulting status
  let resultingStatus: ReviewItemStatus;
  let finalApprovedForPublish = approveForPublish;

  switch (decision) {
    case "approve":
      resultingStatus = "approved";
      finalApprovedForPublish = true;
      break;
    case "reject":
      resultingStatus = "rejected";
      finalApprovedForPublish = false;
      break;
    case "request_changes":
      resultingStatus = "changes_requested";
      finalApprovedForPublish = false;
      break;
    case "override_blockers":
      // Override keeps current status but may approve for publish
      resultingStatus = approveForPublish ? "approved" : reviewItem.status;
      break;
    case "reopen":
      resultingStatus = "pending";
      finalApprovedForPublish = false;
      break;
    default:
      resultingStatus = reviewItem.status;
  }

  // Build snapshot at time of decision
  const snapshotJson = {
    reviewItemState: {
      status: reviewItem.status,
      blockerCodes: reviewItem.blockerCodesJson,
      warningCodes: reviewItem.warningCodesJson,
      approvedForPublish: reviewItem.approvedForPublish,
    },
    decision,
    overrideCodes,
    approveForPublish,
    timestamp: new Date().toISOString(),
  };

  // Create decision record
  const reviewDecision = await prisma.reviewDecision.create({
    data: {
      tenantId,
      shopId,
      reviewItemId,
      decision,
      decisionBy,
      decisionNotes,
      overrideCodesJson: (overrideCodes || []) as unknown as string,
      resultingStatus,
      approvedForPublish: finalApprovedForPublish,
      snapshotJson: snapshotJson as unknown as string,
    },
  });

  // Update review item
  const updatedReviewItem = await prisma.reviewItem.update({
    where: { id: reviewItemId },
    data: {
      status: resultingStatus,
      approvedForPublish: finalApprovedForPublish,
      lastDecisionAt: new Date(),
      lastDecisionBy: decisionBy,
      latestDecisionId: reviewDecision.id,
    },
  });

  // Update linked projection if present
  if (reviewItem.usedPartProjectionId) {
    await prisma.usedPartProjection.update({
      where: { id: reviewItem.usedPartProjectionId },
      data: {
        reviewStatus: resultingStatus,
        reviewApprovedForPublish: finalApprovedForPublish,
        reviewLastAt: new Date(),
      },
    });
  }

  return {
    reviewItem: updatedReviewItem,
    decision: reviewDecision,
  };
}

// =============================================================================
// Review Item Actions
// =============================================================================

export interface AssignReviewItemParams {
  tenantId: string;
  shopId: string;
  reviewItemId: string;
  assignee: string;
}

/**
 * Assign a review item to a reviewer
 */
export async function assignReviewItem(
  params: AssignReviewItemParams
): Promise<ReviewItem> {
  const { tenantId, shopId, reviewItemId, assignee } = params;

  return prisma.reviewItem.update({
    where: { id: reviewItemId },
    data: {
      currentAssignee: assignee,
    },
  });
}

export interface StartReviewParams {
  tenantId: string;
  shopId: string;
  reviewItemId: string;
  reviewer: string;
}

/**
 * Start reviewing an item (sets status to in_review)
 */
export async function startReview(params: StartReviewParams): Promise<ReviewItem> {
  const { tenantId, shopId, reviewItemId, reviewer } = params;

  const reviewItem = await prisma.reviewItem.findFirst({
    where: {
      id: reviewItemId,
      tenantId,
      shopId,
    },
  });

  if (!reviewItem) {
    throw new Error("Review item not found");
  }

  if (reviewItem.status !== "pending") {
    throw new Error(`Cannot start review on item with status: ${reviewItem.status}`);
  }

  return prisma.reviewItem.update({
    where: { id: reviewItemId },
    data: {
      status: "in_review",
      currentReviewer: reviewer,
    },
  });
}

/**
 * Convert ReviewItem to DTO for API responses
 */
export function reviewItemToDto(item: ReviewItem): ReviewQueueItemDto {
  return {
    id: item.id,
    odooUsedPartId: item.odooUsedPartId,
    title: item.title,
    summary: item.summary,
    reviewType: item.reviewType,
    status: item.status,
    priority: item.priority,
    blockerCodes: (item.blockerCodesJson as string[]) || [],
    warningCodes: (item.warningCodesJson as string[]) || [],
    reasonCodes: (item.reviewReasonsJson as string[]) || [],
    requiresHumanReview: item.requiresHumanReview,
    approvedForPublish: item.approvedForPublish,
    currentAssignee: item.currentAssignee,
    lastDecisionAt: item.lastDecisionAt,
    lastDecisionBy: item.lastDecisionBy,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}
