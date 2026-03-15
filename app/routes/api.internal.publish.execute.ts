/**
 * API Route: /api/internal/publish/execute
 *
 * Execute publish to Shopify for approved used parts.
 * Supports single item or batch mode.
 *
 * POST - Execute publish
 */

import { json, type ActionFunctionArgs } from "@remix-run/node";
import { defaultTenantId, defaultShopId, isShopifyPublishEnabled } from "../lib/env";
import {
  executeUsedPartPublish,
  executePublishBatch,
} from "../lib/publish-execution";

function getAuthContext(request: Request): {
  tenantId: string;
  shopId: string;
} {
  const tenantId = request.headers.get("x-tenant-id") || defaultTenantId;
  const shopId = request.headers.get("x-shop-id") || defaultShopId;
  return { tenantId, shopId };
}

// =============================================================================
// ACTION - POST /api/internal/publish/execute
// =============================================================================

interface SingleExecuteRequest {
  mode: "single";
  odooUsedPartId: number;
}

interface BatchExecuteRequest {
  mode: "batch";
  onlyApproved?: boolean;
  page?: number;
  pageSize?: number;
}

type ExecuteRequestBody = SingleExecuteRequest | BatchExecuteRequest;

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
        message: "Set SHOPIFY_PUBLISH_ENABLED=true to enable publishing",
      },
    });
  }

  let body: ExecuteRequestBody;
  try {
    body = await request.json();
  } catch {
    return json(
      { success: false, error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  const actor = request.headers.get("x-actor") || undefined;

  try {
    if (body.mode === "single") {
      if (!body.odooUsedPartId || typeof body.odooUsedPartId !== "number") {
        return json(
          { success: false, error: "odooUsedPartId is required for single mode" },
          { status: 400 }
        );
      }

      const result = await executeUsedPartPublish({
        tenantId,
        shopId,
        odooUsedPartId: body.odooUsedPartId,
        actor,
      });

      return json({
        success: result.success,
        data: {
          mode: "single",
          result: {
            success: result.success,
            action: result.action,
            odooUsedPartId: result.odooUsedPartId,
            executionRecordId: result.executionRecordId,
            shopifyProductId: result.shopifyProductId,
            shopifyVariantId: result.shopifyVariantId,
            error: result.error,
            blockers: result.blockers,
            warnings: result.warnings,
          },
        },
      });
    }

    if (body.mode === "batch") {
      const result = await executePublishBatch({
        tenantId,
        shopId,
        onlyApproved: body.onlyApproved ?? true,
        page: body.page,
        pageSize: body.pageSize,
        actor,
      });

      return json({
        success: true,
        data: {
          mode: "batch",
          syncRunId: result.syncRunId,
          summary: {
            total: result.total,
            published: result.published,
            updated: result.updated,
            conflicts: result.conflicts,
            errors: result.errors,
            skipped: result.skipped,
          },
          results: result.results.map((r) => ({
            success: r.success,
            action: r.action,
            odooUsedPartId: r.odooUsedPartId,
            shopifyProductId: r.shopifyProductId,
            error: r.error,
            blockers: r.blockers,
          })),
        },
      });
    }

    return json(
      { success: false, error: "Invalid mode. Must be 'single' or 'batch'" },
      { status: 400 }
    );
  } catch (error) {
    console.error("Publish execute error:", error);
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Execute failed",
      },
      { status: 500 }
    );
  }
}
