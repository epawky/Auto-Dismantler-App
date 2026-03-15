/**
 * Publish Execution Orchestration
 *
 * Coordinates Shopify publish/archive operations with full audit trail.
 * Enforces review gating, idempotency, and proper state management.
 */

import prisma from "../db.server";
import type {
  PublishExecutionRecord,
  UsedPartMapping,
  UsedPartProjection,
  SyncRun,
  SyncAttempt,
} from "@prisma/client";
import {
  getShopifyAdminContext,
  createShopifyUsedPartListing,
  updateShopifyUsedPartListing,
  archiveShopifyUsedPartListing,
  type ShopifyPublishPayload,
  type ShopifyUpdatePayload,
} from "./shopify-admin";
import {
  prepareUsedPartPublishPayload,
  buildShopifyUsedPartArchivePayload,
  buildPublishIdempotencyKey,
  type PreparedPublishPayload,
} from "./publish-payloads";
import { isShopifyPublishEnabled } from "./env";

// =============================================================================
// Types
// =============================================================================

export interface ExecutePublishParams {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
  syncRunId?: string;
  actor?: string;
}

export interface ExecuteArchiveParams {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
  syncRunId?: string;
  actor?: string;
}

export interface ExecutePublishBatchParams {
  tenantId: string;
  shopId: string;
  onlyApproved?: boolean;
  page?: number;
  pageSize?: number;
  actor?: string;
}

export interface PublishExecutionResult {
  success: boolean;
  action?: "create" | "update";
  odooUsedPartId: number;
  executionRecordId?: string;
  shopifyProductId?: string;
  shopifyVariantId?: string;
  error?: string;
  blockers?: string[];
  warnings?: string[];
}

export interface ArchiveExecutionResult {
  success: boolean;
  odooUsedPartId: number;
  executionRecordId?: string;
  shopifyProductId?: string;
  error?: string;
  blockers?: string[];
}

export interface BatchPublishResult {
  syncRunId: string;
  total: number;
  published: number;
  updated: number;
  conflicts: number;
  errors: number;
  skipped: number;
  results: PublishExecutionResult[];
}

// =============================================================================
// Execution Record Management
// =============================================================================

export interface CreateExecutionRecordParams {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
  action: "create" | "update" | "archive";
  idempotencyKey: string;
  sourceChecksum?: string;
  usedPartProjectionId?: string;
  usedPartMappingId?: string;
  aiListingDraftId?: string;
  reviewItemId?: string;
  syncRunId?: string;
  syncAttemptId?: string;
  payloadJson?: unknown;
}

/**
 * Create a publish execution record
 */
export async function createPublishExecutionRecord(
  params: CreateExecutionRecordParams
): Promise<PublishExecutionRecord> {
  return prisma.publishExecutionRecord.create({
    data: {
      tenantId: params.tenantId,
      shopId: params.shopId,
      odooUsedPartId: params.odooUsedPartId,
      action: params.action,
      status: "pending",
      idempotencyKey: params.idempotencyKey,
      sourceChecksum: params.sourceChecksum,
      usedPartProjectionId: params.usedPartProjectionId,
      usedPartMappingId: params.usedPartMappingId,
      aiListingDraftId: params.aiListingDraftId,
      reviewItemId: params.reviewItemId,
      syncRunId: params.syncRunId,
      syncAttemptId: params.syncAttemptId,
      payloadJson: params.payloadJson as string | undefined,
      executedAt: new Date(),
    },
  });
}

/**
 * Mark execution as successful
 */
export async function finishPublishExecutionSuccess(params: {
  executionRecordId: string;
  shopifyProductId?: string;
  shopifyVariantId?: string;
  shopifyInventoryItemId?: string;
  resultJson?: unknown;
}): Promise<PublishExecutionRecord> {
  return prisma.publishExecutionRecord.update({
    where: { id: params.executionRecordId },
    data: {
      status: "success",
      shopifyProductId: params.shopifyProductId,
      shopifyVariantId: params.shopifyVariantId,
      shopifyInventoryItemId: params.shopifyInventoryItemId,
      resultJson: params.resultJson as string | undefined,
      finishedAt: new Date(),
    },
  });
}

/**
 * Mark execution as error
 */
export async function finishPublishExecutionError(params: {
  executionRecordId: string;
  errorMessage: string;
  resultJson?: unknown;
}): Promise<PublishExecutionRecord> {
  return prisma.publishExecutionRecord.update({
    where: { id: params.executionRecordId },
    data: {
      status: "error",
      errorMessage: params.errorMessage,
      resultJson: params.resultJson as string | undefined,
      finishedAt: new Date(),
    },
  });
}

/**
 * Mark execution as conflict
 */
export async function finishPublishExecutionConflict(params: {
  executionRecordId: string;
  errorMessage: string;
}): Promise<PublishExecutionRecord> {
  return prisma.publishExecutionRecord.update({
    where: { id: params.executionRecordId },
    data: {
      status: "conflict",
      errorMessage: params.errorMessage,
      finishedAt: new Date(),
    },
  });
}

/**
 * Mark execution as skipped
 */
export async function finishPublishExecutionSkipped(params: {
  executionRecordId: string;
  errorMessage?: string;
}): Promise<PublishExecutionRecord> {
  return prisma.publishExecutionRecord.update({
    where: { id: params.executionRecordId },
    data: {
      status: "skipped",
      errorMessage: params.errorMessage,
      finishedAt: new Date(),
    },
  });
}

// =============================================================================
// Mapping Updates
// =============================================================================

/**
 * Update mapping after successful publish
 */
async function updateMappingAfterPublish(params: {
  mappingId: string;
  shopifyProductId: string;
  shopifyVariantId?: string;
  shopifyInventoryItemId?: string;
  sourceChecksum: string;
}): Promise<UsedPartMapping> {
  return prisma.usedPartMapping.update({
    where: { id: params.mappingId },
    data: {
      shopifyProductId: params.shopifyProductId,
      shopifyVariantId: params.shopifyVariantId,
      shopifyInventoryItemId: params.shopifyInventoryItemId,
      isPublished: true,
      publishState: "published",
      lastPublishedAt: new Date(),
      lastPublishedChecksum: params.sourceChecksum,
      lastSuccessfulSyncAt: new Date(),
      syncStatus: "synced",
      conflictStatus: "none",
      conflictMessage: null,
      lastPublishError: null,
    },
  });
}

/**
 * Update mapping after publish error
 */
async function updateMappingAfterPublishError(params: {
  mappingId: string;
  errorMessage: string;
}): Promise<UsedPartMapping> {
  return prisma.usedPartMapping.update({
    where: { id: params.mappingId },
    data: {
      publishState: "error",
      lastPublishError: params.errorMessage,
      lastAttemptAt: new Date(),
    },
  });
}

/**
 * Update mapping after archive
 */
async function updateMappingAfterArchive(params: {
  mappingId: string;
}): Promise<UsedPartMapping> {
  return prisma.usedPartMapping.update({
    where: { id: params.mappingId },
    data: {
      isPublished: false,
      publishState: "archived",
      lastArchivedAt: new Date(),
      lastSuccessfulSyncAt: new Date(),
      conflictStatus: "none",
      conflictMessage: null,
      lastPublishError: null,
    },
  });
}

/**
 * Ensure mapping exists for a used part
 */
async function ensureMapping(params: {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
  projectionId?: string;
}): Promise<UsedPartMapping> {
  const existing = await prisma.usedPartMapping.findUnique({
    where: { odooUsedPartId: params.odooUsedPartId },
  });

  if (existing) {
    return existing;
  }

  return prisma.usedPartMapping.create({
    data: {
      tenantId: params.tenantId,
      shopId: params.shopId,
      odooUsedPartId: params.odooUsedPartId,
      projectionId: params.projectionId,
      syncStatus: "pending",
    },
  });
}

// =============================================================================
// Publish Execution
// =============================================================================

/**
 * Execute publish for a single used part
 */
export async function executeUsedPartPublish(
  params: ExecutePublishParams
): Promise<PublishExecutionResult> {
  const { tenantId, shopId, odooUsedPartId, syncRunId, actor } = params;

  // Check if publish is enabled
  if (!isShopifyPublishEnabled()) {
    return {
      success: false,
      odooUsedPartId,
      error: "Shopify publish is not enabled",
      blockers: ["publish_disabled"],
    };
  }

  // Prepare payload
  const preparation = await prepareUsedPartPublishPayload({
    tenantId,
    shopId,
    odooUsedPartId,
  });

  if (!preparation.ready || !preparation.payload) {
    return {
      success: false,
      odooUsedPartId,
      error: "Not ready for publish",
      blockers: preparation.blockers,
      warnings: preparation.warnings,
    };
  }

  const { payload: preparedPayload, action } = preparation;

  // Get Shopify admin context
  const context = await getShopifyAdminContext(shopId);
  if (!context) {
    return {
      success: false,
      odooUsedPartId,
      error: "Shopify admin context not available",
      blockers: ["no_shopify_context"],
    };
  }

  // Ensure mapping exists
  const mapping = await ensureMapping({
    tenantId,
    shopId,
    odooUsedPartId,
    projectionId: preparedPayload.metadata.projectionId,
  });

  // Build idempotency key
  const idempotencyKey = buildPublishIdempotencyKey({
    odooUsedPartId,
    action: action!,
    sourceChecksum: preparedPayload.sourceChecksum,
  });

  // Create execution record
  const executionRecord = await createPublishExecutionRecord({
    tenantId,
    shopId,
    odooUsedPartId,
    action: action!,
    idempotencyKey,
    sourceChecksum: preparedPayload.sourceChecksum,
    usedPartProjectionId: preparedPayload.metadata.projectionId,
    usedPartMappingId: mapping.id,
    aiListingDraftId: preparedPayload.metadata.aiDraftId,
    reviewItemId: preparedPayload.metadata.reviewItemId,
    syncRunId,
    payloadJson: preparedPayload.payload,
  });

  try {
    let result;

    if (action === "create") {
      result = await createShopifyUsedPartListing(
        context,
        preparedPayload.payload as ShopifyPublishPayload
      );
    } else {
      result = await updateShopifyUsedPartListing(
        context,
        preparedPayload.payload as ShopifyUpdatePayload
      );
    }

    if (!result.success) {
      await finishPublishExecutionError({
        executionRecordId: executionRecord.id,
        errorMessage: result.error || "Unknown Shopify error",
        resultJson: result,
      });

      await updateMappingAfterPublishError({
        mappingId: mapping.id,
        errorMessage: result.error || "Unknown Shopify error",
      });

      return {
        success: false,
        action,
        odooUsedPartId,
        executionRecordId: executionRecord.id,
        error: result.error,
      };
    }

    // Success - update records
    await finishPublishExecutionSuccess({
      executionRecordId: executionRecord.id,
      shopifyProductId: result.productId,
      shopifyVariantId: result.variantId,
      shopifyInventoryItemId: result.inventoryItemId,
      resultJson: result,
    });

    await updateMappingAfterPublish({
      mappingId: mapping.id,
      shopifyProductId: result.productId!,
      shopifyVariantId: result.variantId,
      shopifyInventoryItemId: result.inventoryItemId,
      sourceChecksum: preparedPayload.sourceChecksum,
    });

    // Update projection sync status
    await prisma.usedPartProjection.update({
      where: { odooUsedPartId },
      data: {
        shopifyProductId: result.productId,
        shopifyVariantId: result.variantId,
        shopifyInventoryItemId: result.inventoryItemId,
        syncStatus: "synced",
        lastSyncAt: new Date(),
        lastSyncError: null,
      },
    });

    return {
      success: true,
      action,
      odooUsedPartId,
      executionRecordId: executionRecord.id,
      shopifyProductId: result.productId,
      shopifyVariantId: result.variantId,
      warnings: preparation.warnings,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error";

    await finishPublishExecutionError({
      executionRecordId: executionRecord.id,
      errorMessage,
    });

    await updateMappingAfterPublishError({
      mappingId: mapping.id,
      errorMessage,
    });

    return {
      success: false,
      action,
      odooUsedPartId,
      executionRecordId: executionRecord.id,
      error: errorMessage,
    };
  }
}

// =============================================================================
// Archive Execution
// =============================================================================

/**
 * Execute archive for a single used part
 */
export async function executeUsedPartArchive(
  params: ExecuteArchiveParams
): Promise<ArchiveExecutionResult> {
  const { tenantId, shopId, odooUsedPartId, syncRunId, actor } = params;

  // Check if publish is enabled
  if (!isShopifyPublishEnabled()) {
    return {
      success: false,
      odooUsedPartId,
      error: "Shopify publish is not enabled",
      blockers: ["publish_disabled"],
    };
  }

  // Load mapping
  const mapping = await prisma.usedPartMapping.findUnique({
    where: { odooUsedPartId },
  });

  if (!mapping) {
    return {
      success: false,
      odooUsedPartId,
      error: "Mapping not found",
      blockers: ["mapping_not_found"],
    };
  }

  // Load projection (optional)
  const projection = await prisma.usedPartProjection.findUnique({
    where: { odooUsedPartId },
  });

  // Prepare archive payload
  const archivePrep = buildShopifyUsedPartArchivePayload({
    mapping,
    projection,
  });

  if (!archivePrep.ready || !archivePrep.payload) {
    return {
      success: false,
      odooUsedPartId,
      error: "Not ready for archive",
      blockers: archivePrep.blockers,
    };
  }

  // Get Shopify admin context
  const context = await getShopifyAdminContext(shopId);
  if (!context) {
    return {
      success: false,
      odooUsedPartId,
      error: "Shopify admin context not available",
      blockers: ["no_shopify_context"],
    };
  }

  // Build idempotency key
  const idempotencyKey = buildPublishIdempotencyKey({
    odooUsedPartId,
    action: "archive",
    sourceChecksum: `archive-${Date.now()}`,
  });

  // Create execution record
  const executionRecord = await createPublishExecutionRecord({
    tenantId,
    shopId,
    odooUsedPartId,
    action: "archive",
    idempotencyKey,
    usedPartProjectionId: projection?.id,
    usedPartMappingId: mapping.id,
    syncRunId,
  });

  try {
    const result = await archiveShopifyUsedPartListing(context, {
      productId: archivePrep.payload.productId,
    });

    if (!result.success) {
      await finishPublishExecutionError({
        executionRecordId: executionRecord.id,
        errorMessage: result.error || "Unknown Shopify error",
        resultJson: result,
      });

      return {
        success: false,
        odooUsedPartId,
        executionRecordId: executionRecord.id,
        shopifyProductId: archivePrep.payload.productId,
        error: result.error,
      };
    }

    // Success - update records
    await finishPublishExecutionSuccess({
      executionRecordId: executionRecord.id,
      shopifyProductId: result.productId,
      resultJson: result,
    });

    await updateMappingAfterArchive({
      mappingId: mapping.id,
    });

    // Update projection sync status
    if (projection) {
      await prisma.usedPartProjection.update({
        where: { id: projection.id },
        data: {
          syncStatus: "archived",
          lastSyncAt: new Date(),
          isListed: false,
        },
      });
    }

    return {
      success: true,
      odooUsedPartId,
      executionRecordId: executionRecord.id,
      shopifyProductId: result.productId,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error";

    await finishPublishExecutionError({
      executionRecordId: executionRecord.id,
      errorMessage,
    });

    return {
      success: false,
      odooUsedPartId,
      executionRecordId: executionRecord.id,
      error: errorMessage,
    };
  }
}

// =============================================================================
// Batch Execution
// =============================================================================

/**
 * Execute publish for a batch of approved used parts
 */
export async function executePublishBatch(
  params: ExecutePublishBatchParams
): Promise<BatchPublishResult> {
  const {
    tenantId,
    shopId,
    onlyApproved = true,
    page = 1,
    pageSize = 50,
    actor,
  } = params;

  // Check if publish is enabled
  if (!isShopifyPublishEnabled()) {
    return {
      syncRunId: "",
      total: 0,
      published: 0,
      updated: 0,
      conflicts: 0,
      errors: 0,
      skipped: 0,
      results: [],
    };
  }

  // Create sync run
  const syncRun = await prisma.syncRun.create({
    data: {
      tenantId,
      shopId,
      runType: "publish_push",
      source: "app",
      status: "running",
      triggerMode: actor ? "manual" : "internal",
      notes: actor ? `Triggered by ${actor}` : undefined,
    },
  });

  const results: PublishExecutionResult[] = [];
  let published = 0;
  let updated = 0;
  let conflicts = 0;
  let errors = 0;
  let skipped = 0;

  try {
    // Build where clause
    const whereClause: Record<string, unknown> = {};

    if (onlyApproved) {
      whereClause.reviewApprovedForPublish = true;
    }

    // Query projections that are ready
    const projections = await prisma.usedPartProjection.findMany({
      where: {
        ...whereClause,
        syncStatus: { in: ["pending", "ready", "blocked"] },
      },
      orderBy: { projectedAt: "asc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: { odooUsedPartId: true },
    });

    const total = projections.length;

    // Execute each publish
    for (const projection of projections) {
      const result = await executeUsedPartPublish({
        tenantId,
        shopId,
        odooUsedPartId: projection.odooUsedPartId,
        syncRunId: syncRun.id,
        actor,
      });

      results.push(result);

      if (result.success) {
        if (result.action === "create") {
          published++;
        } else {
          updated++;
        }
      } else if (result.blockers?.some((b) => b.includes("conflict"))) {
        conflicts++;
      } else if (result.blockers && result.blockers.length > 0) {
        skipped++;
      } else {
        errors++;
      }
    }

    // Finalize sync run
    await prisma.syncRun.update({
      where: { id: syncRun.id },
      data: {
        status: errors > 0 ? "partial" : "success",
        finishedAt: new Date(),
        totalItems: total,
        successCount: published + updated,
        errorCount: errors,
        skippedCount: skipped,
        conflictCount: conflicts,
        resultJson: {
          published,
          updated,
          conflicts,
          errors,
          skipped,
        } as unknown as string,
      },
    });

    return {
      syncRunId: syncRun.id,
      total,
      published,
      updated,
      conflicts,
      errors,
      skipped,
      results,
    };
  } catch (error) {
    // Finalize sync run with error
    await prisma.syncRun.update({
      where: { id: syncRun.id },
      data: {
        status: "error",
        finishedAt: new Date(),
        resultJson: {
          error: error instanceof Error ? error.message : "Unknown error",
        } as unknown as string,
      },
    });

    throw error;
  }
}

// =============================================================================
// Queries
// =============================================================================

/**
 * Get recent publish execution records for a used part
 */
export async function getPublishExecutionHistory(params: {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
  limit?: number;
}): Promise<PublishExecutionRecord[]> {
  return prisma.publishExecutionRecord.findMany({
    where: {
      tenantId: params.tenantId,
      shopId: params.shopId,
      odooUsedPartId: params.odooUsedPartId,
    },
    orderBy: { executedAt: "desc" },
    take: params.limit || 10,
  });
}

/**
 * Get publish-ready candidates
 */
export async function getPublishReadyCandidates(params: {
  tenantId: string;
  shopId: string;
  page?: number;
  pageSize?: number;
}): Promise<{ projections: UsedPartProjection[]; total: number }> {
  const { tenantId, shopId, page = 1, pageSize = 50 } = params;

  const [projections, total] = await Promise.all([
    prisma.usedPartProjection.findMany({
      where: {
        reviewApprovedForPublish: true,
        syncStatus: { in: ["pending", "ready"] },
      },
      orderBy: { projectedAt: "asc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.usedPartProjection.count({
      where: {
        reviewApprovedForPublish: true,
        syncStatus: { in: ["pending", "ready"] },
      },
    }),
  ]);

  return { projections, total };
}
