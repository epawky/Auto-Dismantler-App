/**
 * Conflict Detection Helpers
 *
 * Provides deterministic conflict detection rules for sync operations.
 * Conflicts must be explicit - the system should never silently resolve
 * ambiguous states.
 */

import type { UsedPartProjection, UsedPartMapping, ConflictStatus } from "@prisma/client";

/**
 * Conflict codes representing specific conflict scenarios
 */
export type SyncConflictCode =
  | "NONE"
  | "MISSING_PRODUCT_MAPPING"
  | "MISSING_USED_PART_MAPPING"
  | "MISSING_PROJECTION"
  | "NOT_READY_TO_PUBLISH"
  | "CHECKSUM_MISMATCH"
  | "STALE_PROJECTION"
  | "DELETED_IN_ODOO"
  | "DELETED_IN_SHOPIFY"
  | "MISSING_SHOPIFY_LINK"
  | "SHOPIFY_LINK_EXISTS"
  | "UNKNOWN_STATE"
  | "ARCHIVED_PROJECTION"
  | "FAILED_PROJECTION";

/**
 * Result of a conflict detection check
 */
export interface SyncConflictResult {
  code: SyncConflictCode;
  message: string;
  blocking: boolean;
  details?: Record<string, unknown>;
}

/**
 * Return a non-conflict result
 */
export function conflictResultNone(): SyncConflictResult {
  return {
    code: "NONE",
    message: "No conflict detected",
    blocking: false,
  };
}

/**
 * Create a conflict result
 */
function createConflict(
  code: SyncConflictCode,
  message: string,
  blocking: boolean,
  details?: Record<string, unknown>
): SyncConflictResult {
  return { code, message, blocking, details };
}

/**
 * Check if a conflict result is blocking
 */
export function isConflictBlocking(conflict: SyncConflictResult): boolean {
  return conflict.blocking;
}

/**
 * Check if there is any conflict
 */
export function hasConflict(conflict: SyncConflictResult): boolean {
  return conflict.code !== "NONE";
}

/**
 * Parameters for detecting used part mapping conflicts
 */
export interface DetectUsedPartMappingConflictParams {
  mapping: UsedPartMapping | null;
  projection: UsedPartProjection | null;
  requireShopifyLink?: boolean;
  requireProjection?: boolean;
  operation?: "create" | "update" | "archive" | "prepare";
}

/**
 * Detect conflicts for a used part mapping
 *
 * This function inspects the relationship between mapping and projection
 * to determine if there are any blocking issues preventing sync.
 */
export function detectUsedPartMappingConflict(
  params: DetectUsedPartMappingConflictParams
): SyncConflictResult {
  const {
    mapping,
    projection,
    requireShopifyLink = false,
    requireProjection = true,
    operation = "prepare",
  } = params;

  // Check for missing mapping
  if (!mapping) {
    return createConflict(
      "MISSING_USED_PART_MAPPING",
      "No mapping record exists for this used part",
      true,
      { operation }
    );
  }

  // Check for missing projection when required
  if (requireProjection && !projection) {
    return createConflict(
      "MISSING_PROJECTION",
      "No projection exists for this used part",
      true,
      { mappingId: mapping.id, operation }
    );
  }

  // If we have a projection, run projection-specific checks
  if (projection) {
    // Check for archived projection
    if (projection.syncStatus === "archived") {
      return createConflict(
        "ARCHIVED_PROJECTION",
        "Projection has been archived (part may be sold or scrapped)",
        true,
        { projectionId: projection.id, odooState: projection.odooState }
      );
    }

    // Check for failed projection
    if (projection.syncStatus === "failed") {
      return createConflict(
        "FAILED_PROJECTION",
        "Projection is in failed state and needs manual review",
        true,
        { projectionId: projection.id, lastSyncError: projection.lastSyncError }
      );
    }

    // Check for not ready to publish
    if (projection.syncStatus !== "ready" && projection.syncStatus !== "synced") {
      if (projection.publishBlockers.length > 0) {
        return createConflict(
          "NOT_READY_TO_PUBLISH",
          `Projection has ${projection.publishBlockers.length} publish blocker(s)`,
          true,
          {
            projectionId: projection.id,
            blockers: projection.publishBlockers,
            syncStatus: projection.syncStatus,
          }
        );
      }
    }

    // Check for deleted in Odoo (odooState indicates deletion)
    if (projection.odooState === "scrapped" || projection.odooState === "sold") {
      // This is informational for create operations, blocking for updates
      if (operation === "create") {
        return createConflict(
          "DELETED_IN_ODOO",
          `Part has been ${projection.odooState} in Odoo`,
          true,
          { projectionId: projection.id, odooState: projection.odooState }
        );
      }
    }

    // Check for checksum mismatch between mapping and projection
    if (
      mapping.lastProjectionChecksum &&
      projection.contentChecksum &&
      mapping.lastProjectionChecksum !== projection.contentChecksum
    ) {
      // For updates, this is expected. For creates, it's a warning.
      if (operation === "create") {
        return createConflict(
          "CHECKSUM_MISMATCH",
          "Mapping checksum does not match current projection",
          false, // Not blocking - just indicates content changed
          {
            mappingChecksum: mapping.lastProjectionChecksum,
            projectionChecksum: projection.contentChecksum,
          }
        );
      }
    }

    // Check for stale projection
    if (projection.supersededAt) {
      return createConflict(
        "STALE_PROJECTION",
        "Projection has been superseded by a newer version",
        true,
        { projectionId: projection.id, supersededAt: projection.supersededAt }
      );
    }
  }

  // Check for missing Shopify link when required for update operations
  if (requireShopifyLink && !mapping.shopifyProductId) {
    return createConflict(
      "MISSING_SHOPIFY_LINK",
      "No Shopify product linked - cannot perform update operation",
      true,
      { mappingId: mapping.id, operation }
    );
  }

  // Check for existing Shopify link when doing create operations
  if (operation === "create" && mapping.shopifyProductId) {
    return createConflict(
      "SHOPIFY_LINK_EXISTS",
      "Shopify product already exists - use update operation instead",
      true,
      { mappingId: mapping.id, shopifyProductId: mapping.shopifyProductId }
    );
  }

  // Check for deleted in Shopify (mapping has link but it's been cleared)
  if (operation === "update" && !mapping.shopifyProductId && mapping.lastPublishedChecksum) {
    return createConflict(
      "DELETED_IN_SHOPIFY",
      "Shopify product appears to have been deleted",
      true,
      { mappingId: mapping.id, lastPublishedChecksum: mapping.lastPublishedChecksum }
    );
  }

  // No conflicts detected
  return conflictResultNone();
}

/**
 * Parameters for detecting projection-only conflicts (without mapping)
 */
export interface DetectProjectionConflictParams {
  projection: UsedPartProjection | null;
  operation?: "refresh" | "prepare" | "publish";
}

/**
 * Detect conflicts for a projection without requiring a mapping
 */
export function detectProjectionConflict(
  params: DetectProjectionConflictParams
): SyncConflictResult {
  const { projection, operation = "refresh" } = params;

  if (!projection) {
    return createConflict(
      "MISSING_PROJECTION",
      "No projection exists",
      true,
      { operation }
    );
  }

  // Check for archived projection
  if (projection.syncStatus === "archived") {
    return createConflict(
      "ARCHIVED_PROJECTION",
      "Projection has been archived",
      operation !== "refresh", // Not blocking for refresh operations
      { projectionId: projection.id }
    );
  }

  // Check for failed projection
  if (projection.syncStatus === "failed" && operation !== "refresh") {
    return createConflict(
      "FAILED_PROJECTION",
      "Projection is in failed state",
      true,
      { projectionId: projection.id, lastSyncError: projection.lastSyncError }
    );
  }

  // Check for stale projection
  if (projection.supersededAt) {
    return createConflict(
      "STALE_PROJECTION",
      "Projection has been superseded",
      true,
      { projectionId: projection.id, supersededAt: projection.supersededAt }
    );
  }

  // For publish operations, check readiness
  if (operation === "publish" || operation === "prepare") {
    if (projection.publishBlockers.length > 0) {
      return createConflict(
        "NOT_READY_TO_PUBLISH",
        `Projection has ${projection.publishBlockers.length} publish blocker(s)`,
        true,
        { projectionId: projection.id, blockers: projection.publishBlockers }
      );
    }

    if (projection.syncStatus !== "ready" && projection.syncStatus !== "synced") {
      return createConflict(
        "NOT_READY_TO_PUBLISH",
        `Projection status is ${projection.syncStatus}, not ready`,
        true,
        { projectionId: projection.id, syncStatus: projection.syncStatus }
      );
    }
  }

  return conflictResultNone();
}

/**
 * Convert a SyncConflictCode to a ConflictStatus for mapping storage
 */
export function conflictCodeToStatus(code: SyncConflictCode): ConflictStatus {
  switch (code) {
    case "NONE":
      return "none";
    case "CHECKSUM_MISMATCH":
      return "checksum_mismatch";
    case "MISSING_SHOPIFY_LINK":
      return "missing_shopify_link";
    case "DELETED_IN_ODOO":
    case "DELETED_IN_SHOPIFY":
      return "deleted_upstream";
    case "STALE_PROJECTION":
    case "ARCHIVED_PROJECTION":
    case "FAILED_PROJECTION":
      return "stale_projection";
    default:
      return "needs_review";
  }
}

/**
 * Aggregate multiple conflict results into a summary
 */
export function aggregateConflicts(conflicts: SyncConflictResult[]): {
  hasBlocking: boolean;
  blockingCount: number;
  warningCount: number;
  codes: SyncConflictCode[];
} {
  const blocking = conflicts.filter((c) => c.blocking);
  const warnings = conflicts.filter((c) => !c.blocking && c.code !== "NONE");

  return {
    hasBlocking: blocking.length > 0,
    blockingCount: blocking.length,
    warningCount: warnings.length,
    codes: conflicts.filter((c) => c.code !== "NONE").map((c) => c.code),
  };
}
