/**
 * API Route: /api/projections/:id
 *
 * Single projection operations
 *
 * GET    - Get projection details
 * POST   - Refresh projection from Odoo
 * DELETE - Remove projection
 */

import { json, type ActionFunctionArgs, type LoaderFunctionArgs } from "@remix-run/node";
import { prisma } from "../db.server";
import {
  refreshProjection,
  getSyncEvents,
  previewProjection,
} from "../services/used-part-sync.server";

// =============================================================================
// LOADER - GET /api/projections/:id
// =============================================================================

export async function loader({ params, request }: LoaderFunctionArgs) {
  const { id } = params;

  if (!id) {
    return json({ success: false, error: "Projection ID required" }, { status: 400 });
  }

  const url = new URL(request.url);
  const includeEvents = url.searchParams.get("events") === "true";

  try {
    // Fetch projection
    const projection = await prisma.usedPartProjection.findUnique({
      where: { id },
    });

    if (!projection) {
      return json({ success: false, error: "Projection not found" }, { status: 404 });
    }

    // Optionally include sync events
    let events = null;
    if (includeEvents) {
      events = await getSyncEvents(id, { limit: 20 });
    }

    return json({
      success: true,
      data: {
        projection,
        ...(events && { events }),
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
// ACTION - POST/DELETE /api/projections/:id
// =============================================================================

export async function action({ params, request }: ActionFunctionArgs) {
  const { id } = params;

  if (!id) {
    return json({ success: false, error: "Projection ID required" }, { status: 400 });
  }

  // Handle DELETE
  if (request.method === "DELETE") {
    try {
      // Delete sync events first
      await prisma.usedPartSyncEvent.deleteMany({
        where: { projectionId: id },
      });

      // Delete projection
      await prisma.usedPartProjection.delete({
        where: { id },
      });

      return json({
        success: true,
        data: { deleted: true },
      });
    } catch (error) {
      console.error("Error deleting projection:", error);
      return json(
        {
          success: false,
          error: error instanceof Error ? error.message : "Failed to delete projection",
        },
        { status: 500 }
      );
    }
  }

  // Handle POST
  if (request.method !== "POST") {
    return json({ success: false, error: "Method not allowed" }, { status: 405 });
  }

  try {
    const body = await request.json();
    const { operation } = body;

    switch (operation) {
      case "refresh": {
        // Refresh projection from Odoo
        const result = await refreshProjection(id);

        if (result.operation === "error") {
          return json(
            { success: false, error: result.error },
            { status: 500 }
          );
        }

        // Fetch updated projection
        const projection = await prisma.usedPartProjection.findUnique({
          where: { id },
        });

        return json({
          success: true,
          data: {
            operation: result.operation,
            changes: result.changes,
            projection,
          },
        });
      }

      case "archive": {
        // Mark as archived
        const projection = await prisma.usedPartProjection.update({
          where: { id },
          data: {
            syncStatus: "archived",
            updatedAt: new Date(),
          },
        });

        return json({
          success: true,
          data: { projection },
        });
      }

      case "markReady": {
        // Mark as ready (clear blockers manually)
        const projection = await prisma.usedPartProjection.update({
          where: { id },
          data: {
            syncStatus: "ready",
            publishBlockers: [],
            updatedAt: new Date(),
          },
        });

        return json({
          success: true,
          data: { projection },
        });
      }

      case "clearShopify": {
        // Clear Shopify references
        const projection = await prisma.usedPartProjection.update({
          where: { id },
          data: {
            shopifyProductId: null,
            shopifyVariantId: null,
            shopifyInventoryItemId: null,
            syncStatus: "ready",
            lastSyncAt: null,
            lastSyncError: null,
            updatedAt: new Date(),
          },
        });

        return json({
          success: true,
          data: { projection },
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
