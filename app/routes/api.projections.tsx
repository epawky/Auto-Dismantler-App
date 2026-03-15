/**
 * API Route: /api/projections
 *
 * Projection listing and batch operations
 *
 * GET  - List projections with filters
 * POST - Trigger batch sync operation
 */

import { json, type ActionFunctionArgs, type LoaderFunctionArgs } from "@remix-run/node";
import { prisma } from "../db.server";
import {
  syncBatch,
  syncReadyToPublish,
  syncRecent,
  getProjectionStats,
  archiveSoldParts,
  cleanupStaleProjections,
} from "../services/used-part-sync.server";

// =============================================================================
// LOADER - GET /api/projections
// =============================================================================

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);

  // Query parameters
  const status = url.searchParams.get("status");
  const blocker = url.searchParams.get("blocker");
  const platformCode = url.searchParams.get("platformCode");
  const limit = parseInt(url.searchParams.get("limit") || "50", 10);
  const offset = parseInt(url.searchParams.get("offset") || "0", 10);
  const includeStats = url.searchParams.get("stats") === "true";

  // Build where clause
  const where: any = {};

  if (status) {
    where.syncStatus = status;
  }

  if (blocker) {
    where.publishBlockers = { has: blocker };
  }

  if (platformCode) {
    where.platformCode = platformCode;
  }

  try {
    // Fetch projections
    const [items, total] = await Promise.all([
      prisma.usedPartProjection.findMany({
        where,
        orderBy: { projectedAt: "desc" },
        take: Math.min(limit, 100),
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
          isSaleable: true,
          publishBlockers: true,
          projectedAt: true,
          lastSyncAt: true,
        },
      }),
      prisma.usedPartProjection.count({ where }),
    ]);

    // Optionally include stats
    let stats = null;
    if (includeStats) {
      stats = await getProjectionStats();
    }

    return json({
      success: true,
      data: {
        items,
        pagination: {
          total,
          limit,
          offset,
          hasMore: offset + items.length < total,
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
// ACTION - POST /api/projections
// =============================================================================

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ success: false, error: "Method not allowed" }, { status: 405 });
  }

  try {
    const body = await request.json();
    const { operation, options = {} } = body;

    switch (operation) {
      case "sync": {
        // Full batch sync
        const result = await syncBatch({
          batchSize: options.batchSize || 50,
          maxRecords: options.maxRecords || 500,
          forceUpdate: options.forceUpdate || false,
        });

        return json({
          success: true,
          data: {
            operation: "sync",
            ...result,
            // Simplify results for response
            results: result.results.slice(0, 20), // Only return first 20 detailed results
          },
        });
      }

      case "syncReady": {
        // Sync only ready-to-publish parts
        const result = await syncReadyToPublish({
          batchSize: options.batchSize || 50,
          maxRecords: options.maxRecords || 200,
        });

        return json({
          success: true,
          data: {
            operation: "syncReady",
            ...result,
            results: result.results.slice(0, 20),
          },
        });
      }

      case "syncRecent": {
        // Sync recently modified
        const result = await syncRecent(options.sinceDays || 1, {
          batchSize: options.batchSize || 50,
          maxRecords: options.maxRecords || 200,
        });

        return json({
          success: true,
          data: {
            operation: "syncRecent",
            ...result,
            results: result.results.slice(0, 20),
          },
        });
      }

      case "archive": {
        // Archive sold/scrapped parts
        const count = await archiveSoldParts();
        return json({
          success: true,
          data: {
            operation: "archive",
            archivedCount: count,
          },
        });
      }

      case "cleanup": {
        // Clean up stale projections
        const count = await cleanupStaleProjections(options.olderThanDays || 90);
        return json({
          success: true,
          data: {
            operation: "cleanup",
            deletedCount: count,
          },
        });
      }

      case "stats": {
        // Get projection statistics
        const stats = await getProjectionStats();
        return json({
          success: true,
          data: {
            operation: "stats",
            stats,
          },
        });
      }

      default:
        return json(
          { success: false, error: `Unknown operation: ${operation}` },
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
