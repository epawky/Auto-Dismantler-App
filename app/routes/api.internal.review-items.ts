/**
 * API Route: /api/internal/review-items
 *
 * List and query review items in the queue.
 *
 * GET - List review items with filters and pagination
 */

import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { defaultTenantId, defaultShopId } from "../lib/env";
import { listReviewItems } from "../lib/review";

function getAuthContext(request: Request): {
  tenantId: string;
  shopId: string;
} {
  const tenantId = request.headers.get("x-tenant-id") || defaultTenantId;
  const shopId = request.headers.get("x-shop-id") || defaultShopId;
  return { tenantId, shopId };
}

// =============================================================================
// LOADER - GET /api/internal/review-items
// =============================================================================

export async function loader({ request }: LoaderFunctionArgs) {
  const auth = getAuthContext(request);
  const { tenantId, shopId } = auth;
  const { searchParams } = new URL(request.url);

  try {
    // Parse query parameters
    const statusParam = searchParams.get("status");
    const status = statusParam
      ? (statusParam.split(",") as ("pending" | "in_review" | "approved" | "rejected" | "changes_requested" | "superseded")[])
      : undefined;

    const typeParam = searchParams.get("type");
    const reviewType = typeParam
      ? (typeParam as "listing" | "fitment" | "publish_readiness" | "manual")
      : undefined;

    const priorityParam = searchParams.get("priority");
    const priority = priorityParam
      ? (priorityParam as "low" | "medium" | "high" | "urgent")
      : undefined;

    const searchQuery = searchParams.get("search") || undefined;
    const page = parseInt(searchParams.get("page") || "1", 10);
    const pageSize = parseInt(searchParams.get("pageSize") || "20", 10);

    // Execute query
    const result = await listReviewItems({
      tenantId,
      shopId,
      status,
      reviewType,
      priority,
      search: searchQuery,
      page,
      pageSize,
    });

    return json({
      success: true,
      data: {
        items: result.items,
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
        hasMore: result.hasMore,
      },
    });
  } catch (error) {
    console.error("Review items list error:", error);
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : "List failed",
      },
      { status: 500 }
    );
  }
}
