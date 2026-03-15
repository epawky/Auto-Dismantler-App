/**
 * Idempotency Key Helpers
 *
 * Provides deterministic, stable idempotency key generation for sync operations.
 * Keys are prefixed by operation type for readability and debugging.
 */

import { createHash } from "crypto";

/**
 * Build a SHA-256 hash from normalized parts
 */
function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

/**
 * Normalize a value to a string for hashing
 */
function normalizeValue(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  return String(value);
}

/**
 * Build a stable idempotency key from an array of parts
 *
 * Parts are normalized to strings, joined with colons, and hashed.
 * Empty/undefined values are treated as empty strings.
 */
export function buildIdempotencyKey(
  parts: Array<string | number | boolean | null | undefined>
): string {
  const normalized = parts.map(normalizeValue).join(":");
  return sha256(normalized);
}

/**
 * Build an idempotency key for projection refresh operations
 */
export function buildProjectionRefreshIdempotencyKey(params: {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
  sourceChecksum?: string | null;
  timestamp?: Date;
}): string {
  const { tenantId, shopId, odooUsedPartId, sourceChecksum, timestamp } = params;

  // Include date (not time) to allow daily retries but prevent same-day duplicates
  const dateStr = timestamp
    ? timestamp.toISOString().split("T")[0]
    : new Date().toISOString().split("T")[0];

  const hash = buildIdempotencyKey([
    "projection_refresh",
    tenantId,
    shopId,
    odooUsedPartId,
    sourceChecksum,
    dateStr,
  ]);

  return `proj_refresh_${hash.substring(0, 24)}`;
}

/**
 * Build an idempotency key for publish preparation operations
 */
export function buildPublishPrepareIdempotencyKey(params: {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
  projectionChecksum?: string | null;
}): string {
  const { tenantId, shopId, odooUsedPartId, projectionChecksum } = params;

  const hash = buildIdempotencyKey([
    "publish_prepare",
    tenantId,
    shopId,
    odooUsedPartId,
    projectionChecksum,
  ]);

  return `pub_prep_${hash.substring(0, 24)}`;
}

/**
 * Build an idempotency key for Shopify publish mutation operations
 */
export function buildPublishMutationIdempotencyKey(params: {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
  operation: "create" | "update" | "archive";
  contentChecksum: string;
  shopifyProductId?: string | null;
}): string {
  const {
    tenantId,
    shopId,
    odooUsedPartId,
    operation,
    contentChecksum,
    shopifyProductId,
  } = params;

  const hash = buildIdempotencyKey([
    "publish_mutation",
    tenantId,
    shopId,
    odooUsedPartId,
    operation,
    contentChecksum,
    shopifyProductId,
  ]);

  return `pub_mut_${operation}_${hash.substring(0, 20)}`;
}

/**
 * Build an idempotency key for sync run operations
 */
export function buildSyncRunIdempotencyKey(params: {
  tenantId: string;
  shopId: string;
  runType: string;
  triggerMode: string;
  timestamp?: Date;
  batchId?: string | null;
}): string {
  const { tenantId, shopId, runType, triggerMode, timestamp, batchId } = params;

  // Include timestamp to minute precision for scheduled runs
  const timeStr = timestamp
    ? timestamp.toISOString().substring(0, 16) // YYYY-MM-DDTHH:MM
    : new Date().toISOString().substring(0, 16);

  const hash = buildIdempotencyKey([
    "sync_run",
    tenantId,
    shopId,
    runType,
    triggerMode,
    timeStr,
    batchId,
  ]);

  return `sync_run_${runType}_${hash.substring(0, 20)}`;
}

/**
 * Build an idempotency key for a sync attempt within a run
 */
export function buildSyncAttemptIdempotencyKey(params: {
  syncRunId: string;
  entityType: string;
  entityKey: string;
  operation: string;
  sourceChecksum?: string | null;
}): string {
  const { syncRunId, entityType, entityKey, operation, sourceChecksum } = params;

  const hash = buildIdempotencyKey([
    "sync_attempt",
    syncRunId,
    entityType,
    entityKey,
    operation,
    sourceChecksum,
  ]);

  return `attempt_${hash.substring(0, 24)}`;
}

/**
 * Build an idempotency key for webhook processing
 */
export function buildWebhookIdempotencyKey(params: {
  webhookId: string;
  topic: string;
  shopDomain: string;
}): string {
  const { webhookId, topic, shopDomain } = params;

  const hash = buildIdempotencyKey([
    "webhook",
    webhookId,
    topic,
    shopDomain,
  ]);

  return `webhook_${hash.substring(0, 24)}`;
}

/**
 * Extract operation type from an idempotency key prefix
 */
export function getIdempotencyKeyType(
  key: string
): "projection_refresh" | "publish_prepare" | "publish_mutation" | "sync_run" | "attempt" | "webhook" | "unknown" {
  if (key.startsWith("proj_refresh_")) return "projection_refresh";
  if (key.startsWith("pub_prep_")) return "publish_prepare";
  if (key.startsWith("pub_mut_")) return "publish_mutation";
  if (key.startsWith("sync_run_")) return "sync_run";
  if (key.startsWith("attempt_")) return "attempt";
  if (key.startsWith("webhook_")) return "webhook";
  return "unknown";
}
