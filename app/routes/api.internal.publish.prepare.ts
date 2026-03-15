/**
 * API Route: /api/internal/publish/prepare
 *
 * Prepare a used part for publishing without executing.
 * Validates readiness, builds payload preview, and returns blockers/warnings.
 *
 * POST - Prepare publish payload
 */

import { json, type ActionFunctionArgs } from "@remix-run/node";
import { defaultTenantId, defaultShopId } from "../lib/env";
import { prepareUsedPartPublishPayload } from "../lib/publish-payloads";

function getAuthContext(request: Request): {
  tenantId: string;
  shopId: string;
} {
  const tenantId = request.headers.get("x-tenant-id") || defaultTenantId;
  const shopId = request.headers.get("x-shop-id") || defaultShopId;
  return { tenantId, shopId };
}

// =============================================================================
// ACTION - POST /api/internal/publish/prepare
// =============================================================================

interface PrepareRequestBody {
  odooUsedPartId: number;
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ success: false, error: "Method not allowed" }, { status: 405 });
  }

  const auth = getAuthContext(request);
  const { tenantId, shopId } = auth;

  let body: PrepareRequestBody;
  try {
    body = await request.json();
  } catch {
    return json(
      { success: false, error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  if (!body.odooUsedPartId || typeof body.odooUsedPartId !== "number") {
    return json(
      { success: false, error: "odooUsedPartId is required and must be a number" },
      { status: 400 }
    );
  }

  try {
    const result = await prepareUsedPartPublishPayload({
      tenantId,
      shopId,
      odooUsedPartId: body.odooUsedPartId,
    });

    if (!result.ready) {
      return json({
        success: true,
        data: {
          ready: false,
          action: result.action,
          blockers: result.blockers,
          warnings: result.warnings,
          selectedAiDraft: result.selectedAiDraft
            ? {
                id: result.selectedAiDraft.id,
                status: result.selectedAiDraft.status,
                canonicalTitle: result.selectedAiDraft.canonicalTitle,
                approvedForPublish: result.selectedAiDraft.approvedForPublish,
              }
            : null,
          reviewItem: result.reviewItem
            ? {
                id: result.reviewItem.id,
                status: result.reviewItem.status,
                approvedForPublish: result.reviewItem.approvedForPublish,
              }
            : null,
        },
      });
    }

    return json({
      success: true,
      data: {
        ready: true,
        action: result.action,
        blockers: [],
        warnings: result.warnings,
        payload: {
          sourceChecksum: result.payload?.sourceChecksum,
          metadata: result.payload?.metadata,
          payloadPreview: result.payload?.payload
            ? {
                title: (result.payload.payload as unknown as Record<string, unknown>).title,
                status: (result.payload.payload as unknown as Record<string, unknown>).status,
                hasDescription: !!(result.payload.payload as unknown as Record<string, unknown>).descriptionHtml,
                variant: (result.payload.payload as unknown as Record<string, unknown>).variant,
              }
            : null,
        },
        selectedAiDraft: result.selectedAiDraft
          ? {
              id: result.selectedAiDraft.id,
              status: result.selectedAiDraft.status,
              canonicalTitle: result.selectedAiDraft.canonicalTitle,
              approvedForPublish: result.selectedAiDraft.approvedForPublish,
            }
          : null,
        reviewItem: result.reviewItem
          ? {
              id: result.reviewItem.id,
              status: result.reviewItem.status,
              approvedForPublish: result.reviewItem.approvedForPublish,
            }
          : null,
      },
    });
  } catch (error) {
    console.error("Publish prepare error:", error);
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Prepare failed",
      },
      { status: 500 }
    );
  }
}
