/**
 * Publish Payload Builders
 *
 * Builds deterministic Shopify publish payloads from approved projection data.
 * Enforces review gating and canonical title preservation.
 */

import crypto from "crypto";
import prisma from "../db.server";
import type {
  UsedPartProjection,
  UsedPartMapping,
  AiListingDraft,
  ReviewItem,
} from "@prisma/client";
import type { ShopifyPublishPayload, ShopifyUpdatePayload } from "./shopify-admin";

// =============================================================================
// Types
// =============================================================================

export interface PreparedPublishPayload {
  action: "create" | "update";
  payload: ShopifyPublishPayload | ShopifyUpdatePayload;
  sourceChecksum: string;
  metadata: {
    odooUsedPartId: number;
    projectionId: string;
    mappingId?: string;
    aiDraftId?: string;
    reviewItemId?: string;
    canonicalTitle: string;
  };
}

export interface PreparedArchivePayload {
  productId: string;
  metadata: {
    odooUsedPartId: number;
    projectionId?: string;
    mappingId: string;
  };
}

export interface PublishPreparationResult {
  ready: boolean;
  action?: "create" | "update";
  payload?: PreparedPublishPayload;
  blockers: string[];
  warnings: string[];
  selectedAiDraft?: AiListingDraft | null;
  reviewItem?: ReviewItem | null;
}

export interface ArchivePreparationResult {
  ready: boolean;
  payload?: PreparedArchivePayload;
  blockers: string[];
}

interface SelectApprovedAiDraftParams {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
  projectionId?: string;
}

interface BuildDescriptionParams {
  projection: UsedPartProjection;
  aiDraft?: AiListingDraft | null;
}

interface BuildPublishPayloadParams {
  projection: UsedPartProjection;
  mapping?: UsedPartMapping | null;
  aiDraft?: AiListingDraft | null;
  reviewItem?: ReviewItem | null;
}

interface PreparePublishParams {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
}

// =============================================================================
// AI Draft Selection
// =============================================================================

/**
 * Select the best approved AI draft for a used part
 */
export async function selectApprovedAiDraft(
  params: SelectApprovedAiDraftParams
): Promise<AiListingDraft | null> {
  const { tenantId, shopId, odooUsedPartId } = params;

  // First try to find an approved draft
  const approvedDraft = await prisma.aiListingDraft.findFirst({
    where: {
      tenantId,
      shopId,
      odooUsedPartId,
      status: "approved",
      approvedForPublish: true,
      supersededAt: null,
    },
    orderBy: { createdAt: "desc" },
  });

  if (approvedDraft) {
    return approvedDraft;
  }

  // Fall back to validated draft if no approved
  const validatedDraft = await prisma.aiListingDraft.findFirst({
    where: {
      tenantId,
      shopId,
      odooUsedPartId,
      status: "validated",
      supersededAt: null,
    },
    orderBy: { createdAt: "desc" },
  });

  return validatedDraft;
}

// =============================================================================
// Description Builder
// =============================================================================

/**
 * Build approved description HTML from approved sources
 */
export function buildApprovedDescriptionHtml(params: BuildDescriptionParams): string {
  const { projection, aiDraft } = params;

  const sections: string[] = [];

  // Use AI-generated description if available and approved
  if (aiDraft?.generatedDescriptionHtml) {
    sections.push(aiDraft.generatedDescriptionHtml);
  } else if (projection.description) {
    // Fall back to projection description
    sections.push(`<div class="description">${projection.description}</div>`);
  }

  // Add condition summary
  const conditionSummary = aiDraft?.generatedConditionSummary || projection.conditionSummary;
  if (conditionSummary) {
    sections.push(`<div class="condition"><strong>Condition:</strong> ${conditionSummary}</div>`);
  }

  // Add bullet points
  const bulletPoints = aiDraft?.generatedBulletPointsJson as string[] | null;
  if (bulletPoints && bulletPoints.length > 0) {
    const bulletHtml = bulletPoints.map((bp) => `<li>${bp}</li>`).join("");
    sections.push(`<ul class="features">${bulletHtml}</ul>`);
  } else if (projection.bulletPoints && projection.bulletPoints.length > 0) {
    const bulletHtml = projection.bulletPoints.map((bp) => `<li>${bp}</li>`).join("");
    sections.push(`<ul class="features">${bulletHtml}</ul>`);
  }

  // Add fitment summary
  const fitmentSummary = aiDraft?.generatedFitmentSummary || projection.fitmentSummary;
  if (fitmentSummary) {
    sections.push(`<div class="fitment"><strong>Fitment:</strong> ${fitmentSummary}</div>`);
  }

  // Add buyer notes
  const buyerNotes = aiDraft?.generatedBuyerNotes || projection.buyerNotes;
  if (buyerNotes) {
    sections.push(`<div class="buyer-notes"><strong>Note:</strong> ${buyerNotes}</div>`);
  }

  return sections.join("\n");
}

// =============================================================================
// Payload Builders
// =============================================================================

/**
 * Build Shopify publish payload from approved sources
 */
export function buildShopifyUsedPartPublishPayload(
  params: BuildPublishPayloadParams
): { payload: ShopifyPublishPayload; blockers: string[]; warnings: string[] } {
  const { projection, mapping, aiDraft, reviewItem } = params;

  const blockers: string[] = [];
  const warnings: string[] = [];

  // Validate publish gating
  if (!projection.reviewApprovedForPublish) {
    blockers.push("review_not_approved");
  }

  // Check for blocking publish blockers
  if (projection.publishBlockers && projection.publishBlockers.length > 0) {
    for (const blocker of projection.publishBlockers) {
      blockers.push(`publish_blocker_${blocker}`);
    }
  }

  // Title must exist
  if (!projection.title || projection.title.trim() === "") {
    blockers.push("missing_title");
  }

  // Price must exist
  const price = projection.actualPrice || projection.publishedPrice || projection.estimatedPrice;
  if (!price || price <= 0) {
    blockers.push("missing_price");
  }

  // Add warnings for missing optional content
  if (!aiDraft?.generatedDescriptionHtml && !projection.description) {
    warnings.push("missing_description");
  }

  if (!projection.hasFitment) {
    warnings.push("missing_fitment");
  }

  if (!projection.hasPhoto) {
    warnings.push("missing_photos");
  }

  // Build the payload - canonical title is NEVER modified
  const canonicalTitle = projection.title;
  const descriptionHtml = buildApprovedDescriptionHtml({ projection, aiDraft });

  const tags: string[] = [];
  if (projection.platformCode) {
    tags.push(projection.platformCode);
  }
  if (projection.conditionGrade) {
    tags.push(`condition-${projection.conditionGrade}`);
  }
  if (projection.partCode) {
    tags.push(projection.partCode);
  }

  const sku = projection.serialNumber || `UP-${projection.odooUsedPartId}`;
  const handle = generateHandle(canonicalTitle, projection.odooUsedPartId);

  const payload: ShopifyPublishPayload = {
    title: canonicalTitle,
    descriptionHtml,
    vendor: "Auto Dismantler Parts",
    productType: "Used Auto Part",
    tags,
    status: "ACTIVE",
    handle,
    variant: {
      price: (price || 0).toFixed(2),
      sku,
      inventoryPolicy: "DENY",
      inventoryQuantity: projection.qtyAvailable,
      requiresShipping: true,
    },
    metafields: [
      {
        namespace: "autodismantler",
        key: "odoo_used_part_id",
        value: projection.odooUsedPartId.toString(),
        type: "number_integer",
      },
      {
        namespace: "autodismantler",
        key: "platform_code",
        value: projection.platformCode || "",
        type: "single_line_text_field",
      },
      {
        namespace: "autodismantler",
        key: "condition_grade",
        value: projection.conditionGrade || "",
        type: "single_line_text_field",
      },
    ],
  };

  return { payload, blockers, warnings };
}

/**
 * Build Shopify update payload
 */
export function buildShopifyUsedPartUpdatePayload(
  params: BuildPublishPayloadParams & { existingProductId: string; existingVariantId?: string }
): { payload: ShopifyUpdatePayload; blockers: string[]; warnings: string[] } {
  const { projection, aiDraft, existingProductId } = params;

  const { payload: createPayload, blockers, warnings } = buildShopifyUsedPartPublishPayload(params);

  const updatePayload: ShopifyUpdatePayload = {
    productId: existingProductId,
    title: createPayload.title,
    descriptionHtml: createPayload.descriptionHtml,
    vendor: createPayload.vendor,
    productType: createPayload.productType,
    tags: createPayload.tags,
    status: createPayload.status,
  };

  return { payload: updatePayload, blockers, warnings };
}

/**
 * Build archive payload
 */
export function buildShopifyUsedPartArchivePayload(params: {
  mapping: UsedPartMapping;
  projection?: UsedPartProjection | null;
}): ArchivePreparationResult {
  const { mapping, projection } = params;

  const blockers: string[] = [];

  if (!mapping.shopifyProductId) {
    blockers.push("no_shopify_product_link");
  }

  if (blockers.length > 0) {
    return { ready: false, blockers };
  }

  return {
    ready: true,
    payload: {
      productId: mapping.shopifyProductId!,
      metadata: {
        odooUsedPartId: mapping.odooUsedPartId,
        projectionId: projection?.id,
        mappingId: mapping.id,
      },
    },
    blockers: [],
  };
}

// =============================================================================
// Preparation Orchestration
// =============================================================================

/**
 * Prepare a used part for publishing - validates readiness without executing
 */
export async function prepareUsedPartPublishPayload(
  params: PreparePublishParams
): Promise<PublishPreparationResult> {
  const { tenantId, shopId, odooUsedPartId } = params;

  const blockers: string[] = [];
  const warnings: string[] = [];

  // Load projection
  const projection = await prisma.usedPartProjection.findUnique({
    where: { odooUsedPartId },
  });

  if (!projection) {
    return {
      ready: false,
      blockers: ["projection_not_found"],
      warnings: [],
    };
  }

  // Load mapping
  const mapping = await prisma.usedPartMapping.findUnique({
    where: { odooUsedPartId },
  });

  // Load approved AI draft
  const aiDraft = await selectApprovedAiDraft({
    tenantId,
    shopId,
    odooUsedPartId,
    projectionId: projection.id,
  });

  // Load active review item
  const reviewItem = await prisma.reviewItem.findFirst({
    where: {
      tenantId,
      shopId,
      odooUsedPartId,
      status: { in: ["approved", "pending", "in_review"] },
    },
    orderBy: { createdAt: "desc" },
  });

  // Check review approval
  if (!projection.reviewApprovedForPublish) {
    blockers.push("review_not_approved");
  }

  // Check review status
  if (reviewItem && reviewItem.status !== "approved") {
    blockers.push("review_not_complete");
  }

  // Check for conflicts
  if (mapping?.conflictStatus && mapping.conflictStatus !== "none") {
    blockers.push(`mapping_conflict_${mapping.conflictStatus}`);
  }

  // Determine action
  const action: "create" | "update" = mapping?.shopifyProductId ? "update" : "create";

  // Build payload
  let payloadResult: { payload: ShopifyPublishPayload | ShopifyUpdatePayload; blockers: string[]; warnings: string[] };

  if (action === "create") {
    payloadResult = buildShopifyUsedPartPublishPayload({
      projection,
      mapping,
      aiDraft,
      reviewItem,
    });
  } else {
    payloadResult = buildShopifyUsedPartUpdatePayload({
      projection,
      mapping,
      aiDraft,
      reviewItem,
      existingProductId: mapping!.shopifyProductId!,
      existingVariantId: mapping?.shopifyVariantId || undefined,
    });
  }

  blockers.push(...payloadResult.blockers);
  warnings.push(...payloadResult.warnings);

  if (blockers.length > 0) {
    return {
      ready: false,
      action,
      blockers,
      warnings,
      selectedAiDraft: aiDraft,
      reviewItem,
    };
  }

  // Compute source checksum
  const sourceChecksum = computePublishSourceChecksum({
    projection,
    aiDraft,
    reviewItem,
  });

  return {
    ready: true,
    action,
    payload: {
      action,
      payload: payloadResult.payload,
      sourceChecksum,
      metadata: {
        odooUsedPartId,
        projectionId: projection.id,
        mappingId: mapping?.id,
        aiDraftId: aiDraft?.id,
        reviewItemId: reviewItem?.id,
        canonicalTitle: projection.title,
      },
    },
    blockers: [],
    warnings,
    selectedAiDraft: aiDraft,
    reviewItem,
  };
}

// =============================================================================
// Helpers
// =============================================================================

/**
 * Generate a URL-safe handle from title
 */
function generateHandle(title: string, odooId: number): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 200);

  return `${base}-${odooId}`;
}

/**
 * Compute a checksum of the publish source data
 */
function computePublishSourceChecksum(params: {
  projection: UsedPartProjection;
  aiDraft?: AiListingDraft | null;
  reviewItem?: ReviewItem | null;
}): string {
  const { projection, aiDraft, reviewItem } = params;

  const checksumData = {
    projectionId: projection.id,
    title: projection.title,
    contentChecksum: projection.contentChecksum,
    priceChecksum: projection.priceChecksum,
    aiDraftId: aiDraft?.id,
    aiDraftStatus: aiDraft?.status,
    reviewStatus: reviewItem?.status,
    reviewApproved: projection.reviewApprovedForPublish,
  };

  return crypto
    .createHash("sha256")
    .update(JSON.stringify(checksumData))
    .digest("hex")
    .slice(0, 16);
}

/**
 * Build idempotency key for publish operation
 */
export function buildPublishIdempotencyKey(params: {
  odooUsedPartId: number;
  action: "create" | "update" | "archive";
  sourceChecksum: string;
}): string {
  return `publish:${params.action}:${params.odooUsedPartId}:${params.sourceChecksum}`;
}
