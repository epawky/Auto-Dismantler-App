/**
 * Sync Audit Trail Helpers
 *
 * Provides functions for creating and managing audit records
 * for sync operations including SyncRun and SyncAttempt.
 */

import { prisma } from "../db.server";
import type {
  SyncRun,
  SyncAttempt,
  SyncRunType,
  SyncSource,
  SyncRunStatus,
  SyncTriggerMode,
  SyncEntityType,
  SyncOperation,
  SyncAttemptStatus,
  ConflictStatus,
  Prisma,
} from "@prisma/client";
import {
  buildSyncRunIdempotencyKey,
  buildSyncAttemptIdempotencyKey,
} from "./idempotency";
import { conflictCodeToStatus, type SyncConflictCode } from "./conflicts";

// =============================================================================
// SYNC RUN HELPERS
// =============================================================================

/**
 * Parameters for creating a sync run
 */
export interface CreateSyncRunParams {
  tenantId: string;
  shopId: string;
  runType: SyncRunType;
  source: SyncSource;
  triggerMode?: SyncTriggerMode;
  notes?: string;
  idempotencyKey?: string;
  batchId?: string;
}

/**
 * Create a new sync run record
 */
export async function createSyncRun(params: CreateSyncRunParams): Promise<SyncRun> {
  const {
    tenantId,
    shopId,
    runType,
    source,
    triggerMode = "manual",
    notes,
    idempotencyKey,
    batchId,
  } = params;

  const key =
    idempotencyKey ||
    buildSyncRunIdempotencyKey({
      tenantId,
      shopId,
      runType,
      triggerMode,
      batchId,
    });

  return prisma.syncRun.create({
    data: {
      tenantId,
      shopId,
      runType,
      source,
      triggerMode,
      status: "running",
      startedAt: new Date(),
      idempotencyKey: key,
      notes,
    },
  });
}

/**
 * Parameters for finishing a sync run
 */
export interface FinishSyncRunParams {
  syncRunId: string;
  status: SyncRunStatus;
  resultJson?: Prisma.InputJsonValue;
  notes?: string;
}

/**
 * Mark a sync run as finished
 */
export async function finishSyncRun(params: FinishSyncRunParams): Promise<SyncRun> {
  const { syncRunId, status, resultJson, notes } = params;

  return prisma.syncRun.update({
    where: { id: syncRunId },
    data: {
      status,
      finishedAt: new Date(),
      resultJson,
      notes: notes || undefined,
    },
  });
}

/**
 * Parameters for updating sync run counts
 */
export interface UpdateSyncRunCountsParams {
  syncRunId: string;
  totalItems?: number;
  successCount?: number;
  errorCount?: number;
  skippedCount?: number;
  conflictCount?: number;
  incrementSuccess?: number;
  incrementError?: number;
  incrementSkipped?: number;
  incrementConflict?: number;
}

/**
 * Update counts on a sync run
 */
export async function updateSyncRunCounts(
  params: UpdateSyncRunCountsParams
): Promise<SyncRun> {
  const {
    syncRunId,
    totalItems,
    successCount,
    errorCount,
    skippedCount,
    conflictCount,
    incrementSuccess,
    incrementError,
    incrementSkipped,
    incrementConflict,
  } = params;

  const data: Prisma.SyncRunUpdateInput = {};

  // Set absolute values if provided
  if (totalItems !== undefined) data.totalItems = totalItems;
  if (successCount !== undefined) data.successCount = successCount;
  if (errorCount !== undefined) data.errorCount = errorCount;
  if (skippedCount !== undefined) data.skippedCount = skippedCount;
  if (conflictCount !== undefined) data.conflictCount = conflictCount;

  // Handle increments
  if (incrementSuccess !== undefined) {
    data.successCount = { increment: incrementSuccess };
  }
  if (incrementError !== undefined) {
    data.errorCount = { increment: incrementError };
  }
  if (incrementSkipped !== undefined) {
    data.skippedCount = { increment: incrementSkipped };
  }
  if (incrementConflict !== undefined) {
    data.conflictCount = { increment: incrementConflict };
  }

  return prisma.syncRun.update({
    where: { id: syncRunId },
    data,
  });
}

// =============================================================================
// SYNC ATTEMPT HELPERS
// =============================================================================

/**
 * Parameters for creating a sync attempt
 */
export interface CreateSyncAttemptParams {
  tenantId: string;
  shopId: string;
  syncRunId?: string;
  usedPartMappingId?: string;
  usedPartProjectionId?: string;
  syncEventId?: string;
  entityType: SyncEntityType;
  entityKey: string;
  operation: SyncOperation;
  sourceChecksum?: string;
  targetChecksum?: string;
  payloadJson?: Prisma.InputJsonValue;
  idempotencyKey?: string;
}

/**
 * Create a new sync attempt record
 */
export async function createSyncAttempt(
  params: CreateSyncAttemptParams
): Promise<SyncAttempt> {
  const {
    tenantId,
    shopId,
    syncRunId,
    usedPartMappingId,
    usedPartProjectionId,
    syncEventId,
    entityType,
    entityKey,
    operation,
    sourceChecksum,
    targetChecksum,
    payloadJson,
    idempotencyKey,
  } = params;

  const key =
    idempotencyKey ||
    (syncRunId
      ? buildSyncAttemptIdempotencyKey({
          syncRunId,
          entityType,
          entityKey,
          operation,
          sourceChecksum,
        })
      : undefined);

  return prisma.syncAttempt.create({
    data: {
      tenantId,
      shopId,
      syncRunId,
      usedPartMappingId,
      usedPartProjectionId,
      syncEventId,
      entityType,
      entityKey,
      operation,
      status: "pending",
      sourceChecksum,
      targetChecksum,
      payloadJson,
      idempotencyKey: key,
      attemptedAt: new Date(),
    },
  });
}

/**
 * Parameters for finishing a sync attempt as success
 */
export interface FinishSyncAttemptSuccessParams {
  attemptId: string;
  resultJson?: Prisma.InputJsonValue;
  targetChecksum?: string;
}

/**
 * Mark a sync attempt as successful
 */
export async function finishSyncAttemptSuccess(
  params: FinishSyncAttemptSuccessParams
): Promise<SyncAttempt> {
  const { attemptId, resultJson, targetChecksum } = params;

  const attempt = await prisma.syncAttempt.update({
    where: { id: attemptId },
    data: {
      status: "success",
      finishedAt: new Date(),
      resultJson,
      targetChecksum: targetChecksum || undefined,
    },
  });

  // Update run counts if part of a run
  if (attempt.syncRunId) {
    await updateSyncRunCounts({
      syncRunId: attempt.syncRunId,
      incrementSuccess: 1,
    });
  }

  return attempt;
}

/**
 * Parameters for finishing a sync attempt as error
 */
export interface FinishSyncAttemptErrorParams {
  attemptId: string;
  errorMessage: string;
  resultJson?: Prisma.InputJsonValue;
}

/**
 * Mark a sync attempt as failed
 */
export async function finishSyncAttemptError(
  params: FinishSyncAttemptErrorParams
): Promise<SyncAttempt> {
  const { attemptId, errorMessage, resultJson } = params;

  const attempt = await prisma.syncAttempt.update({
    where: { id: attemptId },
    data: {
      status: "error",
      finishedAt: new Date(),
      errorMessage,
      resultJson,
    },
  });

  // Update run counts if part of a run
  if (attempt.syncRunId) {
    await updateSyncRunCounts({
      syncRunId: attempt.syncRunId,
      incrementError: 1,
    });
  }

  return attempt;
}

/**
 * Parameters for finishing a sync attempt as conflict
 */
export interface FinishSyncAttemptConflictParams {
  attemptId: string;
  conflictCode: string;
  conflictMessage: string;
  resultJson?: Prisma.InputJsonValue;
}

/**
 * Mark a sync attempt as having a conflict
 */
export async function finishSyncAttemptConflict(
  params: FinishSyncAttemptConflictParams
): Promise<SyncAttempt> {
  const { attemptId, conflictCode, conflictMessage, resultJson } = params;

  const attempt = await prisma.syncAttempt.update({
    where: { id: attemptId },
    data: {
      status: "conflict",
      finishedAt: new Date(),
      conflictCode,
      conflictMessage,
      resultJson,
    },
  });

  // Update run counts if part of a run
  if (attempt.syncRunId) {
    await updateSyncRunCounts({
      syncRunId: attempt.syncRunId,
      incrementConflict: 1,
    });
  }

  return attempt;
}

/**
 * Parameters for finishing a sync attempt as skipped
 */
export interface FinishSyncAttemptSkippedParams {
  attemptId: string;
  reason: string;
  resultJson?: Prisma.InputJsonValue;
}

/**
 * Mark a sync attempt as skipped
 */
export async function finishSyncAttemptSkipped(
  params: FinishSyncAttemptSkippedParams
): Promise<SyncAttempt> {
  const { attemptId, reason, resultJson } = params;

  const attempt = await prisma.syncAttempt.update({
    where: { id: attemptId },
    data: {
      status: "skipped",
      finishedAt: new Date(),
      errorMessage: reason, // Store skip reason in errorMessage
      resultJson,
    },
  });

  // Update run counts if part of a run
  if (attempt.syncRunId) {
    await updateSyncRunCounts({
      syncRunId: attempt.syncRunId,
      incrementSkipped: 1,
    });
  }

  return attempt;
}

// =============================================================================
// MAPPING CONFLICT HELPERS
// =============================================================================

/**
 * Parameters for marking a mapping as having a conflict
 */
export interface MarkUsedPartMappingConflictParams {
  mappingId: string;
  conflictCode: SyncConflictCode;
  conflictMessage: string;
}

/**
 * Mark a used part mapping as having a conflict
 */
export async function markUsedPartMappingConflict(
  params: MarkUsedPartMappingConflictParams
): Promise<void> {
  const { mappingId, conflictCode, conflictMessage } = params;

  await prisma.usedPartMapping.update({
    where: { id: mappingId },
    data: {
      conflictStatus: conflictCodeToStatus(conflictCode),
      conflictMessage,
      lastConflictAt: new Date(),
      lastAttemptAt: new Date(),
    },
  });
}

/**
 * Clear conflict status from a used part mapping
 */
export async function clearUsedPartMappingConflict(
  mappingId: string
): Promise<void> {
  await prisma.usedPartMapping.update({
    where: { id: mappingId },
    data: {
      conflictStatus: "none",
      conflictMessage: null,
    },
  });
}

/**
 * Parameters for marking a mapping sync as successful
 */
export interface MarkUsedPartMappingSyncSuccessParams {
  mappingId: string;
  projectionChecksum?: string;
  publishedChecksum?: string;
  shopifyProductId?: string;
  shopifyVariantId?: string;
  shopifyInventoryItemId?: string;
}

/**
 * Mark a used part mapping sync as successful
 */
export async function markUsedPartMappingSyncSuccess(
  params: MarkUsedPartMappingSyncSuccessParams
): Promise<void> {
  const {
    mappingId,
    projectionChecksum,
    publishedChecksum,
    shopifyProductId,
    shopifyVariantId,
    shopifyInventoryItemId,
  } = params;

  const now = new Date();

  await prisma.usedPartMapping.update({
    where: { id: mappingId },
    data: {
      syncStatus: "synced",
      lastSyncAt: now,
      lastSuccessfulSyncAt: now,
      lastAttemptAt: now,
      conflictStatus: "none",
      conflictMessage: null,
      lastProjectionChecksum: projectionChecksum || undefined,
      lastPublishedChecksum: publishedChecksum || undefined,
      shopifyProductId: shopifyProductId || undefined,
      shopifyVariantId: shopifyVariantId || undefined,
      shopifyInventoryItemId: shopifyInventoryItemId || undefined,
    },
  });
}

/**
 * Update mapping with projection checksum (after projection refresh)
 */
export async function updateMappingProjectionChecksum(
  mappingId: string,
  checksum: string
): Promise<void> {
  await prisma.usedPartMapping.update({
    where: { id: mappingId },
    data: {
      lastProjectionChecksum: checksum,
      lastAttemptAt: new Date(),
    },
  });
}

// =============================================================================
// QUERY HELPERS
// =============================================================================

/**
 * Get recent sync runs for a tenant/shop
 */
export async function getRecentSyncRuns(params: {
  tenantId: string;
  shopId: string;
  limit?: number;
  runType?: SyncRunType;
}): Promise<SyncRun[]> {
  const { tenantId, shopId, limit = 20, runType } = params;

  return prisma.syncRun.findMany({
    where: {
      tenantId,
      shopId,
      ...(runType && { runType }),
    },
    orderBy: { startedAt: "desc" },
    take: limit,
  });
}

/**
 * Get sync attempts for a run
 */
export async function getSyncAttemptsByRun(params: {
  syncRunId: string;
  status?: SyncAttemptStatus;
  limit?: number;
  offset?: number;
}): Promise<{ items: SyncAttempt[]; total: number }> {
  const { syncRunId, status, limit = 50, offset = 0 } = params;

  const where = {
    syncRunId,
    ...(status && { status }),
  };

  const [items, total] = await Promise.all([
    prisma.syncAttempt.findMany({
      where,
      orderBy: { attemptedAt: "desc" },
      take: limit,
      skip: offset,
    }),
    prisma.syncAttempt.count({ where }),
  ]);

  return { items, total };
}

/**
 * Get sync attempts for an entity
 */
export async function getSyncAttemptsByEntity(params: {
  entityKey: string;
  entityType?: SyncEntityType;
  limit?: number;
}): Promise<SyncAttempt[]> {
  const { entityKey, entityType, limit = 20 } = params;

  return prisma.syncAttempt.findMany({
    where: {
      entityKey,
      ...(entityType && { entityType }),
    },
    orderBy: { attemptedAt: "desc" },
    take: limit,
  });
}

/**
 * Check if an idempotency key has been used successfully
 */
export async function isIdempotencyKeyUsed(key: string): Promise<boolean> {
  const existing = await prisma.syncAttempt.findFirst({
    where: {
      idempotencyKey: key,
      status: "success",
    },
    select: { id: true },
  });

  return existing !== null;
}

/**
 * Get the result of a previous attempt by idempotency key
 */
export async function getAttemptByIdempotencyKey(
  key: string
): Promise<SyncAttempt | null> {
  return prisma.syncAttempt.findFirst({
    where: { idempotencyKey: key },
    orderBy: { attemptedAt: "desc" },
  });
}
