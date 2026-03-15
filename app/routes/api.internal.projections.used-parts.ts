/**
 * API Route: /api/internal/projections/used-parts
 *
 * Projection listing and batch operations with hardened sync support.
 *
 * GET  - List projections with conflict and readiness info
 * POST - Batch operations (refresh, prepare_publish_batch)
 */

import { json, type LoaderFunctionArgs, type ActionFunctionArgs } from "@remix-run/node";
import { prisma } from "../db.server";
import {
  syncBatch,
  getProjectionStats,
  prepareUsedPartPublishBatch,
} from "../services/used-part-sync.server";
import { createSyncRun, finishSyncRun } from "../lib/sync-audit";

function getAuthContext(request: Request): {
  tenantId: string;
  shopId: string;
} {
  const tenantId = request.headers.get("x-tenant-id") || "default-tenant";
  const shopId = request.headers.get("x-shop-id") || "default-shop";
  return { tenantId, shopId };
}

// =============================================================================
// LOADER - GET /api/internal/projections/used-parts
// =============================================================================

export async function loader({ request }: LoaderFunctionArgs) {
  const { searchParams } = new URL(request.url);

  // Query parameters
  const status = searchParams.get("status");
  const blocker = searchParams.get("blocker");
  const platformCode = searchParams.get("platformCode");
  const hasConflict = searchParams.get("hasConflict");
  const limit = Math.min(parseInt(searchParams.get("limit") || "50", 10), 100);
  const offset = parseInt(searchParams.get("offset") || "0", 10);
  const includeStats = searchParams.get("stats") === "true";
  const includeMappings = searchParams.get("mappings") === "true";

  try {
    // Build where clause for projections
    const projectionWhere: Record<string, unknown> = {};

    if (status) {
      projectionWhere.syncStatus = status;
    }

    if (blocker) {
      projectionWhere.publishBlockers = { has: blocker };
    }

    if (platformCode) {
      projectionWhere.platformCode = platformCode;
    }

    // Fetch projections
    const projections = await prisma.usedPartProjection.findMany({
      where: projectionWhere,
      orderBy: { projectedAt: "desc" },
      take: limit,
      skip: offset,
      select: {
        id: true,
        odooUsedPartId: true,
        odooUsedPartRef: true,
        shopifyProductId: true,
        syncStatus: true,
        title: true,
        partName: true,
        platformCode: true,
        conditionGrade: true,
        actualPrice: true,
        hasPhoto: true,
        hasListingCopy: true,
        hasFitment: true,
        isSaleable: true,
        publishBlockers: true,
        contentChecksum: true,
        projectedAt: true,
        lastSyncAt: true,
        version: true,
      },
    });

    const total = await prisma.usedPartProjection.count({ where: projectionWhere });

    // Optionally load mappings to include conflict status
    let itemsWithMappings: Array<typeof projections[0] & { mapping?: unknown }> = projections;
    if (includeMappings) {
      const odooIds = projections.map((p) => p.odooUsedPartId);
      const mappings = await prisma.usedPartMapping.findMany({
        where: { odooUsedPartId: { in: odooIds } },
        select: {
          odooUsedPartId: true,
          shopifyProductId: true,
          conflictStatus: true,
          conflictMessage: true,
          lastProjectionChecksum: true,
          lastPublishedChecksum: true,
          lastSuccessfulSyncAt: true,
        },
      });

      const mappingsByOdooId = new Map(mappings.map((m) => [m.odooUsedPartId, m]));

      itemsWithMappings = projections.map((p) => ({
        ...p,
        mapping: mappingsByOdooId.get(p.odooUsedPartId) || null,
      }));
    }

    // Filter by conflict status if requested
    let finalItems = itemsWithMappings;
    if (hasConflict !== null && includeMappings) {
      const wantConflict = hasConflict === "true";
      finalItems = itemsWithMappings.filter((item) => {
        const mapping = item.mapping as { conflictStatus?: string } | null;
        const hasConflictStatus =
          mapping?.conflictStatus && mapping.conflictStatus !== "none";
        return wantConflict ? hasConflictStatus : !hasConflictStatus;
      });
    }

    // Optionally include stats
    let stats: Record<string, unknown> | null = null;
    if (includeStats) {
      stats = await getProjectionStats();

      // Add conflict counts
      const conflictCounts = await prisma.usedPartMapping.groupBy({
        by: ["conflictStatus"],
        _count: true,
      });

      stats.byConflictStatus = conflictCounts.reduce(
        (acc, curr) => {
          acc[curr.conflictStatus] = curr._count;
          return acc;
        },
        {} as Record<string, number>
      );
    }

    return json({
      success: true,
      data: {
        items: finalItems,
        pagination: {
          total,
          limit,
          offset,
          hasMore: offset + projections.length < total,
        },
        ...(stats && { stats }),
      },
    });
  } catch (error) {
    console.error("Error loading projections:", error);
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Failed to load projections",
      },
      { status: 500 }
    );
  }
}

// =============================================================================
// ACTION - POST /api/internal/projections/used-parts
// =============================================================================

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ success: false, error: "Method not allowed" }, { status: 405 });
  }

  const { tenantId, shopId } = getAuthContext(request);

  try {
    const body = await request.json();
    const { mode, options = {} } = body;

    switch (mode) {
      case "refresh_batch": {
        // Batch refresh projections from Odoo
        const syncRun = await createSyncRun({
          tenantId,
          shopId,
          runType: "projection_refresh",
          source: "odoo",
          triggerMode: "manual",
        });

        try {
          const result = await syncBatch({
            batchSize: options.batchSize || 50,
            maxRecords: options.maxRecords || 500,
            forceUpdate: options.forceUpdate || false,
          });

          await finishSyncRun({
            syncRunId: syncRun.id,
            status: result.errors > 0 ? "partial" : "success",
            resultJson: {
              total: result.total,
              created: result.created,
              updated: result.updated,
              skipped: result.skipped,
              errors: result.errors,
              durationMs: result.durationMs,
            },
          });

          return json({
            success: true,
            data: {
              mode: "refresh_batch",
              syncRunId: syncRun.id,
              ...result,
              results: result.results.slice(0, 20), // Limit detailed results
            },
          });
        } catch (err) {
          await finishSyncRun({
            syncRunId: syncRun.id,
            status: "error",
            resultJson: { error: err instanceof Error ? err.message : String(err) },
          });
          throw err;
        }
      }

      case "prepare_publish_batch": {
        // Prepare batch for publishing (without actual Shopify calls)
        const result = await prepareUsedPartPublishBatch({
          tenantId,
          shopId,
          onlyReady: options.onlyReady !== false,
          page: options.page || 1,
          pageSize: options.pageSize || 50,
        });

        return json({
          success: true,
          data: {
            mode: "prepare_publish_batch",
            syncRunId: result.syncRunId,
            total: result.total,
            prepared: result.prepared,
            conflicts: result.conflicts,
            errors: result.errors,
            skipped: result.skipped,
            // Include first 20 items with basic info
            items: result.items.slice(0, 20).map((item) => ({
              odooUsedPartId: item.odooUsedPartId,
              ok: item.result.ok,
              conflictCode: item.result.conflict?.code,
              error: item.result.error,
            })),
          },
        });
      }

      case "stats": {
        const stats = await getProjectionStats();

        // Add conflict counts
        const conflictCounts = await prisma.usedPartMapping.groupBy({
          by: ["conflictStatus"],
          _count: true,
        });

        return json({
          success: true,
          data: {
            mode: "stats",
            ...stats,
            byConflictStatus: conflictCounts.reduce(
              (acc, curr) => {
                acc[curr.conflictStatus] = curr._count;
                return acc;
              },
              {} as Record<string, number>
            ),
          },
        });
      }

      default:
        return json(
          { success: false, error: `Unknown mode: ${mode}` },
          { status: 400 }
        );
    }
  } catch (error) {
    console.error("Projection batch operation error:", error);
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Operation failed",
      },
      { status: 500 }
    );
  }
}
