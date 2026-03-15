/**
 * API Route: /api/internal/publish/archive
 *
 * Archive a published Shopify listing.
 *
 * POST - Execute archive
 */

import { json, type ActionFunctionArgs } from "@remix-run/node";
import { defaultTenantId, defaultShopId, isShopifyPublishEnabled } from "../lib/env";
import { executeUsedPartArchive } from "../lib/publish-execution";

function getAuthContext(request: Request): {
  tenantId: string;
  shopId: string;
} {
  const tenantId = request.headers.get("x-tenant-id") || defaultTenantId;
  const shopId = request.headers.get("x-shop-id") || defaultShopId;
  return { tenantId, shopId };
}

// =============================================================================
// ACTION - POST /api/internal/publish/archive
// =============================================================================

interface ArchiveRequestBody {
  odooUsedPartId: number;
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ success: false, error: "Method not allowed" }, { status: 405 });
  }

  const auth = getAuthContext(request);
  const { tenantId, shopId } = auth;

  // Check if publish is enabled
  if (!isShopifyPublishEnabled()) {
    return json({
      success: false,
      error: "Shopify publish is not enabled",
      data: {
        enabled: false,
        message: "Set SHOPIFY_PUBLISH_ENABLED=true to enable archiving",
      },
    });
  }

  let body: ArchiveRequestBody;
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

  const actor = request.headers.get("x-actor") || undefined;

  try {
    const result = await executeUsedPartArchive({
      tenantId,
      shopId,
      odooUsedPartId: body.odooUsedPartId,
      actor,
    });

    return json({
      success: result.success,
      data: {
        success: result.success,
        odooUsedPartId: result.odooUsedPartId,
        executionRecordId: result.executionRecordId,
        shopifyProductId: result.shopifyProductId,
        error: result.error,
        blockers: result.blockers,
      },
    });
  } catch (error) {
    console.error("Archive execute error:", error);
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Archive failed",
      },
      { status: 500 }
    );
  }
}
