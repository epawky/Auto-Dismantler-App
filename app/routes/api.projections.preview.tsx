/**
 * API Route: /api/projections/preview
 *
 * Preview projection without saving
 *
 * POST - Preview what a projection would look like
 */

import { json, type ActionFunctionArgs } from "@remix-run/node";
import { previewProjection, projectUsedPart } from "../services/used-part-sync.server";

// =============================================================================
// ACTION - POST /api/projections/preview
// =============================================================================

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ success: false, error: "Method not allowed" }, { status: 405 });
  }

  try {
    const body = await request.json();
    const { odooId, save = false } = body;

    if (!odooId || typeof odooId !== "number") {
      return json(
        { success: false, error: "odooId (number) required" },
        { status: 400 }
      );
    }

    if (save) {
      // Actually create/update the projection
      const result = await projectUsedPart(odooId);

      if (result.operation === "error") {
        return json(
          {
            success: false,
            error: result.error,
          },
          { status: 500 }
        );
      }

      return json({
        success: true,
        data: {
          saved: true,
          operation: result.operation,
          projectionId: result.projectionId,
          changes: result.changes,
        },
      });
    }

    // Preview only (don't save)
    const preview = await previewProjection(odooId);

    if (preview.error) {
      return json(
        {
          success: false,
          error: preview.error,
        },
        { status: 400 }
      );
    }

    return json({
      success: true,
      data: {
        saved: false,
        isReady: preview.isReady,
        blockers: preview.blockers,
        projection: preview.projection,
      },
    });
  } catch (error) {
    console.error("Preview error:", error);
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Preview failed",
      },
      { status: 500 }
    );
  }
}
