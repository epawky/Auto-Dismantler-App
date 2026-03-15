/**
 * API Route: /api/internal/review-items/:reviewItemId/decision
 *
 * Record a review decision for an item.
 *
 * POST - Record decision (approve, reject, request_changes, override_blockers, reopen)
 */

import { json, type ActionFunctionArgs } from "@remix-run/node";
import { defaultTenantId, defaultShopId } from "../lib/env";
import { recordReviewDecision, reviewItemToDto } from "../lib/review";

function getAuthContext(request: Request): {
  tenantId: string;
  shopId: string;
} {
  const tenantId = request.headers.get("x-tenant-id") || defaultTenantId;
  const shopId = request.headers.get("x-shop-id") || defaultShopId;
  return { tenantId, shopId };
}

// =============================================================================
// ACTION - POST /api/internal/review-items/:reviewItemId/decision
// =============================================================================

interface RecordDecisionRequestBody {
  decision: "approve" | "reject" | "request_changes" | "override_blockers" | "reopen";
  decisionBy: string;
  decisionNotes?: string | null;
  overrideCodes?: string[] | null;
  approveForPublish?: boolean;
}

export async function action({ request, params }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ success: false, error: "Method not allowed" }, { status: 405 });
  }

  const auth = getAuthContext(request);
  const { tenantId, shopId } = auth;
  const { reviewItemId } = params;

  if (!reviewItemId) {
    return json(
      { success: false, error: "Review item ID is required" },
      { status: 400 }
    );
  }

  let body: RecordDecisionRequestBody;
  try {
    body = await request.json();
  } catch {
    return json(
      { success: false, error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  // Validate required fields
  if (!body.decision) {
    return json(
      { success: false, error: "decision is required" },
      { status: 400 }
    );
  }

  const validDecisions = ["approve", "reject", "request_changes", "override_blockers", "reopen"];
  if (!validDecisions.includes(body.decision)) {
    return json(
      {
        success: false,
        error: `Invalid decision. Must be one of: ${validDecisions.join(", ")}`,
      },
      { status: 400 }
    );
  }

  if (!body.decisionBy) {
    return json(
      { success: false, error: "decisionBy is required" },
      { status: 400 }
    );
  }

  // Validate decision-specific requirements
  if (body.decision === "override_blockers" && !body.overrideCodes?.length) {
    return json(
      { success: false, error: "overrideCodes is required for override_blockers decision" },
      { status: 400 }
    );
  }

  try {
    const { reviewItem, decision } = await recordReviewDecision({
      tenantId,
      shopId,
      reviewItemId,
      decision: body.decision,
      decisionBy: body.decisionBy,
      decisionNotes: body.decisionNotes,
      overrideCodes: body.overrideCodes,
      approveForPublish: body.approveForPublish,
    });

    return json({
      success: true,
      data: {
        reviewItem: reviewItemToDto(reviewItem),
        decision: {
          id: decision.id,
          decision: decision.decision,
          decisionNotes: decision.decisionNotes,
          overrideCodesJson: decision.overrideCodesJson,
          decisionBy: decision.decisionBy,
          createdAt: decision.createdAt,
        },
      },
    });
  } catch (error) {
    console.error("Review decision error:", error);
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Decision failed",
      },
      { status: 500 }
    );
  }
}
