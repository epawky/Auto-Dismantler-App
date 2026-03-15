/**
 * API Route: /api/projections/by-odoo/:odooId
 *
 * Look up projection by Odoo used part ID
 *
 * GET  - Get projection by Odoo ID
 * POST - Create/refresh projection from Odoo ID
 */

import { json, type ActionFunctionArgs, type LoaderFunctionArgs } from "@remix-run/node";
import { prisma } from "../db.server";
import { projectUsedPart, previewProjection } from "../services/used-part-sync.server";

// =============================================================================
// LOADER - GET /api/projections/by-odoo/:odooId
// =============================================================================

export async function loader({ params }: LoaderFunctionArgs) {
  const { odooId } = params;

  if (!odooId) {
    return json({ success: false, error: "Odoo ID required" }, { status: 400 });
  }

  const odooIdNum = parseInt(odooId, 10);
  if (isNaN(odooIdNum)) {
    return json({ success: false, error: "Invalid Odoo ID" }, { status: 400 });
  }

  try {
    // Fetch projection by Odoo ID
    const projection = await prisma.usedPartProjection.findUnique({
      where: { odooUsedPartId: odooIdNum },
    });

    if (!projection) {
      return json({
        success: true,
        data: {
          exists: false,
          projection: null,
        },
      });
    }

    return json({
      success: true,
      data: {
        exists: true,
        projection,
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
// ACTION - POST /api/projections/by-odoo/:odooId
// =============================================================================

export async function action({ params, request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ success: false, error: "Method not allowed" }, { status: 405 });
  }

  const { odooId } = params;

  if (!odooId) {
    return json({ success: false, error: "Odoo ID required" }, { status: 400 });
  }

  const odooIdNum = parseInt(odooId, 10);
  if (isNaN(odooIdNum)) {
    return json({ success: false, error: "Invalid Odoo ID" }, { status: 400 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const { preview = false, forceUpdate = false } = body;

    if (preview) {
      // Preview only
      const result = await previewProjection(odooIdNum);

      if (result.error) {
        return json(
          { success: false, error: result.error },
          { status: 400 }
        );
      }

      return json({
        success: true,
        data: {
          preview: true,
          isReady: result.isReady,
          blockers: result.blockers,
          projection: result.projection,
        },
      });
    }

    // Create or update projection
    const result = await projectUsedPart(odooIdNum, { forceUpdate });

    if (result.operation === "error") {
      return json(
        { success: false, error: result.error },
        { status: 500 }
      );
    }

    // Fetch the projection
    const projection = await prisma.usedPartProjection.findUnique({
      where: { odooUsedPartId: odooIdNum },
    });

    return json({
      success: true,
      data: {
        operation: result.operation,
        changes: result.changes,
        projection,
      },
    });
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
