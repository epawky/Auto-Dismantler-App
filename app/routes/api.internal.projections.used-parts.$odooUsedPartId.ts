/**
 * API Route: /api/internal/projections/used-parts/:odooUsedPartId
 *
 * Single projection operations with hardened sync support.
 *
 * GET  - Get projection, mapping, conflict and readiness summary
 * POST - Actions: refresh_projection, prepare_publish, get_conflict_summary
 */

import { json, type LoaderFunctionArgs, type ActionFunctionArgs } from "@remix-run/node";
import { prisma } from "../db.server";
import {
  upsertUsedPartProjection,
  prepareUsedPartForPublish,
  getUsedPartConflictSummary,
  getSyncEvents,
} from "../services/used-part-sync.server";
import { getSyncAttemptsByEntity } from "../lib/sync-audit";

function getAuthContext(request: Request): {
  tenantId: string;
  shopId: string;
} {
  const tenantId = request.headers.get("x-tenant-id") || "default-tenant";
  const shopId = request.headers.get("x-shop-id") || "default-shop";
  return { tenantId, shopId };
}

// =============================================================================
// LOADER - GET /api/internal/projections/used-parts/:odooUsedPartId
// =============================================================================

export async function loader({ request, params }: LoaderFunctionArgs) {
  const odooUsedPartId = parseInt(params.odooUsedPartId || "", 10);
  if (isNaN(odooUsedPartId)) {
    return json(
      { success: false, error: "Invalid odooUsedPartId" },
      { status: 400 }
    );
  }

  const { searchParams } = new URL(request.url);
  const includeEvents = searchParams.get("events") === "true";
  const includeAttempts = searchParams.get("attempts") === "true";

  try {
    // Get projection
    const projection = await prisma.usedPartProjection.findUnique({
      where: { odooUsedPartId },
    });

    // Get mapping
    const mapping = await prisma.usedPartMapping.findUnique({
      where: { odooUsedPartId },
    });

    // Get conflict summary
    const conflictSummary = await getUsedPartConflictSummary(odooUsedPartId);

    // Build readiness summary
    const readinessSummary = projection
      ? {
          hasPhoto: projection.hasPhoto,
          hasListingCopy: projection.hasListingCopy,
          hasFitment: projection.hasFitment,
          isSaleable: projection.isSaleable,
          isListed: projection.isListed,
          syncStatus: projection.syncStatus,
          publishBlockers: projection.publishBlockers,
          isReadyToPublish:
            projection.syncStatus === "ready" &&
            projection.publishBlockers.length === 0 &&
            projection.isSaleable,
        }
      : null;

    // Optionally include events
    let events = null;
    if (includeEvents && projection) {
      events = await getSyncEvents(projection.id, { limit: 20 });
    }

    // Optionally include sync attempts
    let attempts = null;
    if (includeAttempts) {
      attempts = await getSyncAttemptsByEntity({
        entityKey: `odoo:${odooUsedPartId}`,
        entityType: "used_part",
        limit: 20,
      });
    }

    return json({
      success: true,
      data: {
        projection,
        mapping,
        conflict: {
          hasConflict: conflictSummary.hasConflict,
          isBlocking: conflictSummary.isBlocking,
          code: conflictSummary.conflict.code,
          message: conflictSummary.conflict.message,
          details: conflictSummary.conflict.details,
        },
        readiness: readinessSummary,
        ...(events && { events }),
        ...(attempts && { attempts }),
      },
    });
  } catch (error) {
    console.error("Error loading projection:", error);
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Failed to load projection",
      },
      { status: 500 }
    );
  }
}

// =============================================================================
// ACTION - POST /api/internal/projections/used-parts/:odooUsedPartId
// =============================================================================

export async function action({ request, params }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ success: false, error: "Method not allowed" }, { status: 405 });
  }

  const { tenantId, shopId } = getAuthContext(request);

  const odooUsedPartId = parseInt(params.odooUsedPartId || "", 10);
  if (isNaN(odooUsedPartId)) {
    return json(
      { success: false, error: "Invalid odooUsedPartId" },
      { status: 400 }
    );
  }

  try {
    const body = await request.json();
    const { action: actionType, options = {} } = body;

    switch (actionType) {
      case "refresh_projection": {
        // Refresh projection from Odoo with audit trail
        const result = await upsertUsedPartProjection(odooUsedPartId, {
          tenantId,
          shopId,
          createSyncAttempt: true,
          forceUpdate: options.forceUpdate || false,
        });

        // Get updated projection
        const projection = result.projectionId
          ? await prisma.usedPartProjection.findUnique({
              where: { id: result.projectionId },
            })
          : null;

        return json({
          success: result.operation !== "error",
          data: {
            action: "refresh_projection",
            operation: result.operation,
            projectionId: result.projectionId,
            attemptId: result.attemptId,
            checksum: result.checksum,
            mappingUpdated: result.mappingUpdated,
            changes: result.changes,
            error: result.error,
            projection,
          },
        });
      }

      case "prepare_publish": {
        // Prepare for publishing without calling Shopify
        const result = await prepareUsedPartForPublish({
          tenantId,
          shopId,
          odooUsedPartId,
          requireExistingShopifyLink: options.requireExistingShopifyLink || false,
          createSyncAttempt: true,
        });

        return json({
          success: result.ok,
          data: {
            action: "prepare_publish",
            ok: result.ok,
            attemptId: result.attemptId,
            conflict: result.conflict
              ? {
                  code: result.conflict.code,
                  message: result.conflict.message,
                  blocking: result.conflict.blocking,
                  details: result.conflict.details,
                }
              : null,
            payload: result.payload
              ? {
                  projectionId: result.payload.projectionId,
                  mappingId: result.payload.mappingId,
                  title: result.payload.title,
                  price: result.payload.price,
                  operationType: result.payload.operationType,
                  contentChecksum: result.payload.contentChecksum,
                  hasPhoto: result.payload.hasPhoto,
                  hasListingCopy: result.payload.hasListingCopy,
                  shopifyProductId: result.payload.shopifyProductId,
                }
              : null,
            error: result.error,
          },
        });
      }

      case "get_conflict_summary": {
        // Get detailed conflict analysis
        const summary = await getUsedPartConflictSummary(odooUsedPartId);

        return json({
          success: true,
          data: {
            action: "get_conflict_summary",
            hasConflict: summary.hasConflict,
            isBlocking: summary.isBlocking,
            conflict: {
              code: summary.conflict.code,
              message: summary.conflict.message,
              blocking: summary.conflict.blocking,
              details: summary.conflict.details,
            },
            mappingStatus: summary.mapping
              ? {
                  id: summary.mapping.id,
                  syncStatus: summary.mapping.syncStatus,
                  conflictStatus: summary.mapping.conflictStatus,
                  conflictMessage: summary.mapping.conflictMessage,
                  shopifyProductId: summary.mapping.shopifyProductId,
                  lastSuccessfulSyncAt: summary.mapping.lastSuccessfulSyncAt,
                }
              : null,
            projectionStatus: summary.projection
              ? {
                  id: summary.projection.id,
                  syncStatus: summary.projection.syncStatus,
                  publishBlockers: summary.projection.publishBlockers,
                  version: summary.projection.version,
                }
              : null,
          },
        });
      }

      default:
        return json(
          { success: false, error: `Unknown action: ${actionType}` },
          { status: 400 }
        );
    }
  } catch (error) {
    console.error("Projection action error:", error);
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Operation failed",
      },
      { status: 500 }
    );
  }
}
