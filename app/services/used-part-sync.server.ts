/**
 * Used Part Sync Orchestration
 *
 * Orchestrates the sync workflow between Odoo mini.used.part
 * and the local UsedPartProjection table for Shopify publishing.
 *
 * This module includes hardened sync behavior with:
 * - Conflict detection and explicit handling
 * - Idempotency controls
 * - Full audit trail via SyncRun and SyncAttempt records
 * - Publish preparation without actual Shopify calls
 */

import { prisma } from "../db.server";
import type {
  UsedPartProjection,
  UsedPartSyncEvent,
  UsedPartMapping,
  SyncRun,
  SyncAttempt,
  Prisma,
} from "@prisma/client";
import {
  createOdooUsedPartClient,
  type OdooUsedPart,
  type UsedPartListOptions,
} from "./odoo-used-part.server";
import {
  buildProjection,
  buildProjectionUpdate,
  projectionNeedsUpdate,
  buildContentChecksum,
  buildPriceChecksum,
  buildImageChecksum,
  type ProjectionInput,
} from "./projections.server";
import {
  buildProjectionRefreshIdempotencyKey,
  buildPublishPrepareIdempotencyKey,
} from "../lib/idempotency";
import {
  detectUsedPartMappingConflict,
  detectProjectionConflict,
  isConflictBlocking,
  hasConflict,
  conflictResultNone,
  type SyncConflictResult,
} from "../lib/conflicts";
import {
  createSyncRun,
  finishSyncRun,
  updateSyncRunCounts,
  createSyncAttempt,
  finishSyncAttemptSuccess,
  finishSyncAttemptError,
  finishSyncAttemptConflict,
  finishSyncAttemptSkipped,
  markUsedPartMappingConflict,
  clearUsedPartMappingConflict,
  markUsedPartMappingSyncSuccess,
  updateMappingProjectionChecksum,
} from "../lib/sync-audit";

// =============================================================================
// TYPES
// =============================================================================

/**
 * Result of a single projection operation
 */
export interface ProjectionOperationResult {
  odooId: number;
  projectionId?: string;
  operation: "created" | "updated" | "skipped" | "error";
  changes?: string[];
  error?: string;
}

/**
 * Result of a batch sync operation
 */
export interface SyncBatchResult {
  total: number;
  created: number;
  updated: number;
  skipped: number;
  errors: number;
  results: ProjectionOperationResult[];
  startedAt: Date;
  completedAt: Date;
  durationMs: number;
}

/**
 * Options for sync operations
 */
export interface SyncOptions {
  // Number of records to process in each batch
  batchSize?: number;
  // Maximum total records to process
  maxRecords?: number;
  // Only sync records modified since this date
  modifiedSince?: Date;
  // Force update even if checksums match
  forceUpdate?: boolean;
  // Additional Odoo filters
  odooFilters?: Partial<UsedPartListOptions>;
}

// =============================================================================
// SYNC EVENT LOGGING
// =============================================================================

/**
 * Log a sync event
 */
async function logSyncEvent(
  projectionId: string,
  eventType: string,
  eventData?: Record<string, unknown>,
  errorMessage?: string
): Promise<void> {
  try {
    await prisma.usedPartSyncEvent.create({
      data: {
        projectionId,
        eventType,
        eventData: eventData ? eventData : undefined,
        errorMessage,
      },
    });
  } catch (err) {
    // Don't fail sync operations due to logging errors
    console.error("Failed to log sync event:", err);
  }
}

// =============================================================================
// SINGLE RECORD OPERATIONS
// =============================================================================

/**
 * Project a single used part from Odoo
 */
export async function projectUsedPart(
  odooId: number,
  options: { forceUpdate?: boolean } = {}
): Promise<ProjectionOperationResult> {
  const client = createOdooUsedPartClient();

  try {
    // Fetch from Odoo
    const odooPart = await client.getUsedPart(odooId);

    if (!odooPart) {
      return {
        odooId,
        operation: "error",
        error: `Part not found in Odoo: ${odooId}`,
      };
    }

    // Check if projection exists
    const existing = await prisma.usedPartProjection.findUnique({
      where: { odooUsedPartId: odooId },
      select: {
        id: true,
        contentChecksum: true,
        priceChecksum: true,
        imageChecksum: true,
      },
    });

    // Build projection input
    const input: ProjectionInput = {
      odooPart,
      donorInfo: await getDonorInfo(client, odooPart),
      // Image URLs would come from a separate image service
      imageUrls: undefined,
    };

    if (existing) {
      // Check if update needed
      const result = buildProjection(input);
      const { needsUpdate, changes } = projectionNeedsUpdate(existing, result.checksums);

      if (!needsUpdate && !options.forceUpdate) {
        return {
          odooId,
          projectionId: existing.id,
          operation: "skipped",
        };
      }

      // Update existing projection
      const updateData = buildProjectionUpdate(input);
      const updated = await prisma.usedPartProjection.update({
        where: { id: existing.id },
        data: updateData,
      });

      await logSyncEvent(updated.id, "update", { changes });

      return {
        odooId,
        projectionId: updated.id,
        operation: "updated",
        changes,
      };
    } else {
      // Create new projection
      const result = buildProjection(input);
      const created = await prisma.usedPartProjection.create({
        data: result.data,
      });

      await logSyncEvent(created.id, "project", {
        blockers: result.blockers,
        isReady: result.isReady,
      });

      return {
        odooId,
        projectionId: created.id,
        operation: "created",
      };
    }
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    return {
      odooId,
      operation: "error",
      error: errorMessage,
    };
  }
}

/**
 * Get donor vehicle info for a used part
 */
async function getDonorInfo(
  client: ReturnType<typeof createOdooUsedPartClient>,
  part: OdooUsedPart
): Promise<{ donorRef?: string; donorVin?: string } | undefined> {
  const donorVehicleId = Array.isArray(part.donor_vehicle_id)
    ? part.donor_vehicle_id[0]
    : part.donor_vehicle_id;

  if (!donorVehicleId) return undefined;

  try {
    const vehicle = await client.getVehicle(donorVehicleId);
    if (vehicle) {
      return {
        donorRef: vehicle.x_donor_vehicle_id,
        donorVin: vehicle.vin_sn,
      };
    }
  } catch {
    // Ignore errors fetching donor info
  }

  return undefined;
}

/**
 * Refresh a single projection (re-fetch from Odoo and update)
 */
export async function refreshProjection(projectionId: string): Promise<ProjectionOperationResult> {
  const projection = await prisma.usedPartProjection.findUnique({
    where: { id: projectionId },
    select: { odooUsedPartId: true },
  });

  if (!projection) {
    return {
      odooId: 0,
      projectionId,
      operation: "error",
      error: "Projection not found",
    };
  }

  return projectUsedPart(projection.odooUsedPartId, { forceUpdate: true });
}

// =============================================================================
// BATCH OPERATIONS
// =============================================================================

/**
 * Sync a batch of used parts from Odoo
 */
export async function syncBatch(options: SyncOptions = {}): Promise<SyncBatchResult> {
  const {
    batchSize = 50,
    maxRecords = 500,
    modifiedSince,
    forceUpdate = false,
    odooFilters = {},
  } = options;

  const startedAt = new Date();
  const results: ProjectionOperationResult[] = [];
  let total = 0;
  let created = 0;
  let updated = 0;
  let skipped = 0;
  let errors = 0;

  const client = createOdooUsedPartClient();

  try {
    // Fetch parts from Odoo in batches
    let offset = 0;
    let hasMore = true;

    while (hasMore && total < maxRecords) {
      const listResult = await client.listUsedParts({
        ...odooFilters,
        limit: Math.min(batchSize, maxRecords - total),
        offset,
        modifiedSince,
      });

      for (const summary of listResult.items) {
        const result = await projectUsedPart(summary.id, { forceUpdate });
        results.push(result);

        switch (result.operation) {
          case "created":
            created++;
            break;
          case "updated":
            updated++;
            break;
          case "skipped":
            skipped++;
            break;
          case "error":
            errors++;
            break;
        }
        total++;
      }

      offset += listResult.items.length;
      hasMore = listResult.hasMore && total < maxRecords;
    }
  } catch (err) {
    console.error("Batch sync error:", err);
  }

  const completedAt = new Date();

  return {
    total,
    created,
    updated,
    skipped,
    errors,
    results,
    startedAt,
    completedAt,
    durationMs: completedAt.getTime() - startedAt.getTime(),
  };
}

/**
 * Sync only parts that are ready to publish
 */
export async function syncReadyToPublish(options: Omit<SyncOptions, 'odooFilters'> = {}): Promise<SyncBatchResult> {
  return syncBatch({
    ...options,
    odooFilters: {
      state: ["ready", "listed"],
      isSaleable: true,
      isListingReady: true,
    },
  });
}

/**
 * Sync recently modified parts (incremental sync)
 */
export async function syncRecent(
  sinceDays: number = 1,
  options: Omit<SyncOptions, 'modifiedSince'> = {}
): Promise<SyncBatchResult> {
  const modifiedSince = new Date();
  modifiedSince.setDate(modifiedSince.getDate() - sinceDays);

  return syncBatch({
    ...options,
    modifiedSince,
  });
}

// =============================================================================
// QUERY OPERATIONS
// =============================================================================

/**
 * Get projections by status
 */
export async function getProjectionsByStatus(
  status: string,
  options: { limit?: number; offset?: number } = {}
): Promise<{ items: UsedPartProjection[]; total: number }> {
  const { limit = 50, offset = 0 } = options;

  const [items, total] = await Promise.all([
    prisma.usedPartProjection.findMany({
      where: { syncStatus: status as any },
      orderBy: { projectedAt: "desc" },
      take: limit,
      skip: offset,
    }),
    prisma.usedPartProjection.count({
      where: { syncStatus: status as any },
    }),
  ]);

  return { items, total };
}

/**
 * Get projections with specific blockers
 */
export async function getProjectionsWithBlocker(
  blocker: string,
  options: { limit?: number; offset?: number } = {}
): Promise<{ items: UsedPartProjection[]; total: number }> {
  const { limit = 50, offset = 0 } = options;

  const [items, total] = await Promise.all([
    prisma.usedPartProjection.findMany({
      where: {
        publishBlockers: { has: blocker },
      },
      orderBy: { projectedAt: "desc" },
      take: limit,
      skip: offset,
    }),
    prisma.usedPartProjection.count({
      where: {
        publishBlockers: { has: blocker },
      },
    }),
  ]);

  return { items, total };
}

/**
 * Get projection summary stats
 */
export async function getProjectionStats(): Promise<{
  total: number;
  byStatus: Record<string, number>;
  byBlocker: Record<string, number>;
  recentlyProjected: number;
  readyToPublish: number;
}> {
  const [
    total,
    pending,
    ready,
    blocked,
    synced,
    failed,
    archived,
    recentlyProjected,
  ] = await Promise.all([
    prisma.usedPartProjection.count(),
    prisma.usedPartProjection.count({ where: { syncStatus: "pending" } }),
    prisma.usedPartProjection.count({ where: { syncStatus: "ready" } }),
    prisma.usedPartProjection.count({ where: { syncStatus: "blocked" } }),
    prisma.usedPartProjection.count({ where: { syncStatus: "synced" } }),
    prisma.usedPartProjection.count({ where: { syncStatus: "failed" } }),
    prisma.usedPartProjection.count({ where: { syncStatus: "archived" } }),
    prisma.usedPartProjection.count({
      where: {
        projectedAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      },
    }),
  ]);

  // Get blocker counts
  const blockersResult = await prisma.usedPartProjection.findMany({
    where: {
      publishBlockers: { isEmpty: false },
    },
    select: { publishBlockers: true },
  });

  const byBlocker: Record<string, number> = {};
  for (const proj of blockersResult) {
    for (const blocker of proj.publishBlockers) {
      byBlocker[blocker] = (byBlocker[blocker] || 0) + 1;
    }
  }

  return {
    total,
    byStatus: { pending, ready, blocked, synced, failed, archived },
    byBlocker,
    recentlyProjected,
    readyToPublish: ready,
  };
}

// =============================================================================
// CLEANUP OPERATIONS
// =============================================================================

/**
 * Archive projections for sold/scrapped parts
 */
export async function archiveSoldParts(): Promise<number> {
  const result = await prisma.usedPartProjection.updateMany({
    where: {
      odooState: { in: ["sold", "scrapped"] },
      syncStatus: { not: "archived" },
    },
    data: {
      syncStatus: "archived",
      updatedAt: new Date(),
    },
  });

  return result.count;
}

/**
 * Remove projections older than specified days with no Shopify link
 */
export async function cleanupStaleProjections(olderThanDays: number = 90): Promise<number> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - olderThanDays);

  const result = await prisma.usedPartProjection.deleteMany({
    where: {
      projectedAt: { lt: cutoff },
      shopifyProductId: null,
      syncStatus: { in: ["blocked", "pending", "archived"] },
    },
  });

  return result.count;
}

/**
 * Get sync events for a projection
 */
export async function getSyncEvents(
  projectionId: string,
  options: { limit?: number } = {}
): Promise<UsedPartSyncEvent[]> {
  const { limit = 50 } = options;

  return prisma.usedPartSyncEvent.findMany({
    where: { projectionId },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
}

// =============================================================================
// PREVIEW OPERATIONS
// =============================================================================

/**
 * Preview what a projection would look like without saving
 */
export async function previewProjection(odooId: number): Promise<{
  projection: Prisma.UsedPartProjectionCreateInput | null;
  blockers: string[];
  isReady: boolean;
  error?: string;
}> {
  const client = createOdooUsedPartClient();

  try {
    const odooPart = await client.getUsedPart(odooId);

    if (!odooPart) {
      return {
        projection: null,
        blockers: [],
        isReady: false,
        error: `Part not found in Odoo: ${odooId}`,
      };
    }

    const input: ProjectionInput = {
      odooPart,
      donorInfo: await getDonorInfo(client, odooPart),
    };

    const result = buildProjection(input);

    return {
      projection: result.data,
      blockers: result.blockers,
      isReady: result.isReady,
    };
  } catch (err) {
    return {
      projection: null,
      blockers: [],
      isReady: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// =============================================================================
// HARDENED PROJECTION OPERATIONS WITH AUDIT TRAIL
// =============================================================================

/**
 * Extended options for projection operations with audit support
 */
export interface HardenedProjectionOptions {
  tenantId: string;
  shopId: string;
  syncRunId?: string;
  createSyncAttempt?: boolean;
  forceUpdate?: boolean;
}

/**
 * Result of a hardened projection operation
 */
export interface HardenedProjectionResult extends ProjectionOperationResult {
  attemptId?: string;
  checksum?: string;
  mappingUpdated?: boolean;
}

/**
 * Upsert a used part projection with audit trail support
 *
 * This function:
 * - Updates UsedPartMapping.lastProjectionChecksum
 * - Clears stale conflict state when projection is valid
 * - Optionally attaches to a SyncRun
 * - Creates a SyncAttempt when requested
 */
export async function upsertUsedPartProjection(
  odooId: number,
  options: HardenedProjectionOptions
): Promise<HardenedProjectionResult> {
  const { tenantId, shopId, syncRunId, createSyncAttempt: shouldCreateAttempt, forceUpdate } = options;

  let attemptId: string | undefined;
  let attempt: SyncAttempt | undefined;

  // Create sync attempt if requested
  if (shouldCreateAttempt) {
    attempt = await createSyncAttempt({
      tenantId,
      shopId,
      syncRunId,
      entityType: "used_part",
      entityKey: `odoo:${odooId}`,
      operation: "projection_refresh",
    });
    attemptId = attempt.id;
  }

  try {
    // Perform the projection
    const result = await projectUsedPart(odooId, { forceUpdate });

    if (result.operation === "error") {
      if (attempt) {
        await finishSyncAttemptError({
          attemptId: attempt.id,
          errorMessage: result.error || "Unknown error",
        });
      }
      return { ...result, attemptId };
    }

    // Get the projection to extract checksum
    let checksum: string | undefined;
    let mappingUpdated = false;

    if (result.projectionId) {
      const projection = await prisma.usedPartProjection.findUnique({
        where: { id: result.projectionId },
        select: { contentChecksum: true },
      });
      checksum = projection?.contentChecksum || undefined;

      // Try to update mapping if it exists
      const mapping = await prisma.usedPartMapping.findUnique({
        where: { odooUsedPartId: odooId },
      });

      if (mapping && checksum) {
        await updateMappingProjectionChecksum(mapping.id, checksum);

        // Clear conflict if projection is now valid
        if (mapping.conflictStatus === "stale_projection") {
          await clearUsedPartMappingConflict(mapping.id);
        }
        mappingUpdated = true;
      }
    }

    // Finish attempt as success
    if (attempt) {
      await finishSyncAttemptSuccess({
        attemptId: attempt.id,
        targetChecksum: checksum,
        resultJson: {
          operation: result.operation,
          projectionId: result.projectionId,
          changes: result.changes,
        },
      });
    }

    return {
      ...result,
      attemptId,
      checksum,
      mappingUpdated,
    };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);

    if (attempt) {
      await finishSyncAttemptError({
        attemptId: attempt.id,
        errorMessage,
      });
    }

    return {
      odooId,
      operation: "error",
      error: errorMessage,
      attemptId,
    };
  }
}

// =============================================================================
// PUBLISH PREPARATION (WITHOUT ACTUAL SHOPIFY CALLS)
// =============================================================================

/**
 * Result of publish preparation
 */
export interface PublishPrepareResult {
  ok: boolean;
  conflict?: SyncConflictResult;
  attemptId?: string;
  payload?: PublishPreparePayload;
  error?: string;
}

/**
 * Payload prepared for Shopify publishing
 */
export interface PublishPreparePayload {
  projectionId: string;
  mappingId: string;
  odooUsedPartId: number;
  odooUsedPartRef: string;
  title: string;
  descriptionHtml: string | null;
  price: number | null;
  compareAtPrice: number | null;
  sku: string | null;
  barcode: string | null;
  contentChecksum: string;
  priceChecksum: string | null;
  imageChecksum: string | null;
  hasPhoto: boolean;
  hasListingCopy: boolean;
  hasFitment: boolean;
  isSaleable: boolean;
  shopifyProductId: string | null;
  shopifyVariantId: string | null;
  shopifyInventoryItemId: string | null;
  operationType: "create" | "update";
}

/**
 * Parameters for preparing a used part for publish
 */
export interface PrepareUsedPartForPublishParams {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
  requireExistingShopifyLink?: boolean;
  syncRunId?: string;
  createSyncAttempt?: boolean;
}

/**
 * Prepare a used part for Shopify publishing
 *
 * This function:
 * - Loads mapping and projection
 * - Detects conflicts via conflict detection helpers
 * - Creates a SyncAttempt for the operation
 * - If blocking conflict: finishes attempt as conflict, marks mapping
 * - If no blocking conflict: prepares normalized payload
 *
 * Does NOT call Shopify - this is preparation only
 */
export async function prepareUsedPartForPublish(
  params: PrepareUsedPartForPublishParams
): Promise<PublishPrepareResult> {
  const {
    tenantId,
    shopId,
    odooUsedPartId,
    requireExistingShopifyLink = false,
    syncRunId,
    createSyncAttempt: shouldCreateAttempt = true,
  } = params;

  let attempt: SyncAttempt | undefined;

  // Create sync attempt
  if (shouldCreateAttempt) {
    attempt = await createSyncAttempt({
      tenantId,
      shopId,
      syncRunId,
      entityType: "used_part",
      entityKey: `odoo:${odooUsedPartId}`,
      operation: "publish_prepare",
    });
  }

  try {
    // Load mapping
    const mapping = await prisma.usedPartMapping.findUnique({
      where: { odooUsedPartId },
    });

    // Load projection
    const projection = await prisma.usedPartProjection.findUnique({
      where: { odooUsedPartId },
    });

    // Determine operation type
    const operationType = mapping?.shopifyProductId ? "update" : "create";

    // Detect conflicts
    const conflict = detectUsedPartMappingConflict({
      mapping,
      projection,
      requireShopifyLink: requireExistingShopifyLink,
      requireProjection: true,
      operation: operationType === "update" ? "update" : "create",
    });

    // Handle blocking conflict
    if (isConflictBlocking(conflict)) {
      if (mapping) {
        await markUsedPartMappingConflict({
          mappingId: mapping.id,
          conflictCode: conflict.code,
          conflictMessage: conflict.message,
        });
      }

      if (attempt) {
        await finishSyncAttemptConflict({
          attemptId: attempt.id,
          conflictCode: conflict.code,
          conflictMessage: conflict.message,
          resultJson: { details: conflict.details },
        });
      }

      return {
        ok: false,
        conflict,
        attemptId: attempt?.id,
      };
    }

    // Clear conflict if there was one previously
    if (mapping && mapping.conflictStatus !== "none") {
      await clearUsedPartMappingConflict(mapping.id);
    }

    // Build publish payload
    if (!projection || !mapping) {
      // Should not happen after conflict check, but be safe
      const error = "Missing projection or mapping after conflict check";
      if (attempt) {
        await finishSyncAttemptError({
          attemptId: attempt.id,
          errorMessage: error,
        });
      }
      return { ok: false, error, attemptId: attempt?.id };
    }

    const payload: PublishPreparePayload = {
      projectionId: projection.id,
      mappingId: mapping.id,
      odooUsedPartId,
      odooUsedPartRef: projection.odooUsedPartRef,
      title: projection.title,
      descriptionHtml: projection.description,
      price: projection.actualPrice,
      compareAtPrice: projection.estimatedPrice,
      sku: projection.serialNumber,
      barcode: null, // Could be added from projection
      contentChecksum: projection.contentChecksum || "",
      priceChecksum: projection.priceChecksum,
      imageChecksum: projection.imageChecksum,
      hasPhoto: projection.hasPhoto,
      hasListingCopy: projection.hasListingCopy,
      hasFitment: projection.hasFitment,
      isSaleable: projection.isSaleable,
      shopifyProductId: mapping.shopifyProductId,
      shopifyVariantId: mapping.shopifyVariantId,
      shopifyInventoryItemId: mapping.shopifyInventoryItemId,
      operationType,
    };

    // Finish attempt as success (prepared, not published)
    if (attempt) {
      await finishSyncAttemptSuccess({
        attemptId: attempt.id,
        targetChecksum: projection.contentChecksum || undefined,
        resultJson: {
          operationType,
          ready: true,
        },
      });
    }

    return {
      ok: true,
      attemptId: attempt?.id,
      payload,
    };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);

    if (attempt) {
      await finishSyncAttemptError({
        attemptId: attempt.id,
        errorMessage,
      });
    }

    return {
      ok: false,
      error: errorMessage,
      attemptId: attempt?.id,
    };
  }
}

// =============================================================================
// BATCH PUBLISH PREPARATION
// =============================================================================

/**
 * Result of batch publish preparation
 */
export interface PublishBatchPrepareResult {
  syncRunId: string;
  total: number;
  prepared: number;
  conflicts: number;
  errors: number;
  skipped: number;
  items: Array<{
    odooUsedPartId: number;
    result: PublishPrepareResult;
  }>;
}

/**
 * Parameters for batch publish preparation
 */
export interface PrepareUsedPartPublishBatchParams {
  tenantId: string;
  shopId: string;
  onlyReady?: boolean;
  page?: number;
  pageSize?: number;
  syncRunId?: string;
}

/**
 * Prepare a batch of used parts for publishing
 *
 * This function:
 * - Creates a SyncRun for the batch
 * - Loads projections/mappings for tenant/shop
 * - Optionally filters to ready-to-publish projections
 * - Iterates through items with per-item prepare call
 * - Returns summary with honest failure reporting
 */
export async function prepareUsedPartPublishBatch(
  params: PrepareUsedPartPublishBatchParams
): Promise<PublishBatchPrepareResult> {
  const {
    tenantId,
    shopId,
    onlyReady = true,
    page = 1,
    pageSize = 50,
    syncRunId: existingSyncRunId,
  } = params;

  // Create or use existing sync run
  let syncRun: SyncRun;
  if (existingSyncRunId) {
    const existing = await prisma.syncRun.findUnique({
      where: { id: existingSyncRunId },
    });
    if (!existing) {
      throw new Error(`SyncRun not found: ${existingSyncRunId}`);
    }
    syncRun = existing;
  } else {
    syncRun = await createSyncRun({
      tenantId,
      shopId,
      runType: "publish_prepare",
      source: "app",
      triggerMode: "manual",
    });
  }

  const items: PublishBatchPrepareResult["items"] = [];
  let prepared = 0;
  let conflicts = 0;
  let errors = 0;
  let skipped = 0;

  try {
    // Build query for projections
    const where: Prisma.UsedPartProjectionWhereInput = {};

    if (onlyReady) {
      where.syncStatus = { in: ["ready", "synced"] };
      where.publishBlockers = { isEmpty: true };
      where.isSaleable = true;
    }

    // Get total count
    const total = await prisma.usedPartProjection.count({ where });

    // Get projections for this page
    const projections = await prisma.usedPartProjection.findMany({
      where,
      orderBy: { projectedAt: "desc" },
      take: pageSize,
      skip: (page - 1) * pageSize,
      select: { odooUsedPartId: true },
    });

    // Update run with total
    await updateSyncRunCounts({
      syncRunId: syncRun.id,
      totalItems: projections.length,
    });

    // Process each projection
    for (const proj of projections) {
      const result = await prepareUsedPartForPublish({
        tenantId,
        shopId,
        odooUsedPartId: proj.odooUsedPartId,
        syncRunId: syncRun.id,
        createSyncAttempt: true,
      });

      items.push({
        odooUsedPartId: proj.odooUsedPartId,
        result,
      });

      if (result.ok) {
        prepared++;
      } else if (result.conflict && isConflictBlocking(result.conflict)) {
        conflicts++;
      } else if (result.error) {
        errors++;
      } else {
        skipped++;
      }
    }

    // Finish sync run
    const status = errors > 0 ? "partial" : conflicts > 0 ? "partial" : "success";
    await finishSyncRun({
      syncRunId: syncRun.id,
      status,
      resultJson: {
        total,
        prepared,
        conflicts,
        errors,
        skipped,
        page,
        pageSize,
      },
    });

    return {
      syncRunId: syncRun.id,
      total,
      prepared,
      conflicts,
      errors,
      skipped,
      items,
    };
  } catch (err) {
    // Mark run as error
    await finishSyncRun({
      syncRunId: syncRun.id,
      status: "error",
      resultJson: {
        error: err instanceof Error ? err.message : String(err),
        prepared,
        conflicts,
        errors,
        skipped,
      },
    });

    throw err;
  }
}

// =============================================================================
// MAPPING MANAGEMENT
// =============================================================================

/**
 * Ensure a UsedPartMapping exists for an Odoo used part
 */
export async function ensureUsedPartMapping(params: {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
  odooUsedPartRef?: string;
  projectionId?: string;
}): Promise<UsedPartMapping> {
  const { tenantId, shopId, odooUsedPartId, odooUsedPartRef, projectionId } = params;

  const existing = await prisma.usedPartMapping.findUnique({
    where: { odooUsedPartId },
  });

  if (existing) {
    // Update if projectionId changed
    if (projectionId && existing.projectionId !== projectionId) {
      return prisma.usedPartMapping.update({
        where: { id: existing.id },
        data: { projectionId },
      });
    }
    return existing;
  }

  return prisma.usedPartMapping.create({
    data: {
      tenantId,
      shopId,
      odooUsedPartId,
      odooUsedPartRef,
      projectionId,
      syncStatus: "pending",
    },
  });
}

/**
 * Get mapping with projection for an Odoo used part
 */
export async function getMappingWithProjection(odooUsedPartId: number): Promise<{
  mapping: UsedPartMapping | null;
  projection: UsedPartProjection | null;
}> {
  const [mapping, projection] = await Promise.all([
    prisma.usedPartMapping.findUnique({
      where: { odooUsedPartId },
    }),
    prisma.usedPartProjection.findUnique({
      where: { odooUsedPartId },
    }),
  ]);

  return { mapping, projection };
}

/**
 * Get conflict summary for a used part
 */
export async function getUsedPartConflictSummary(odooUsedPartId: number): Promise<{
  hasConflict: boolean;
  isBlocking: boolean;
  conflict: SyncConflictResult;
  mapping: UsedPartMapping | null;
  projection: UsedPartProjection | null;
}> {
  const { mapping, projection } = await getMappingWithProjection(odooUsedPartId);

  const conflict = detectUsedPartMappingConflict({
    mapping,
    projection,
    requireProjection: true,
    operation: mapping?.shopifyProductId ? "update" : "create",
  });

  return {
    hasConflict: hasConflict(conflict),
    isBlocking: isConflictBlocking(conflict),
    conflict,
    mapping,
    projection,
  };
}
