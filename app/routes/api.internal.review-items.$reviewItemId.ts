/**
 * API Route: /api/internal/review-items/:reviewItemId
 *
 * Manage a specific review item.
 *
 * GET  - Get review item details with related entities
 * POST - Actions: assign, start_review
 */

import { json, type LoaderFunctionArgs, type ActionFunctionArgs } from "@remix-run/node";
import { defaultTenantId, defaultShopId } from "../lib/env";
import {
  getReviewItemWithDetails,
  assignReviewItem,
  startReview,
  reviewItemToDto,
} from "../lib/review";

function getAuthContext(request: Request): {
  tenantId: string;
  shopId: string;
} {
  const tenantId = request.headers.get("x-tenant-id") || defaultTenantId;
  const shopId = request.headers.get("x-shop-id") || defaultShopId;
  return { tenantId, shopId };
}

// =============================================================================
// LOADER - GET /api/internal/review-items/:reviewItemId
// =============================================================================

export async function loader({ request, params }: LoaderFunctionArgs) {
  const auth = getAuthContext(request);
  const { tenantId, shopId } = auth;
  const { reviewItemId } = params;

  if (!reviewItemId) {
    return json(
      { success: false, error: "Review item ID is required" },
      { status: 400 }
    );
  }

  try {
    const result = await getReviewItemWithDetails({
      tenantId,
      shopId,
      reviewItemId,
    });

    if (!result) {
      return json(
        { success: false, error: "Review item not found" },
        { status: 404 }
      );
    }

    const { reviewItem, projection, aiDraft, decisions } = result;

    return json({
      success: true,
      data: {
        reviewItem: reviewItemToDto(reviewItem),
        projection: projection
          ? {
              id: projection.id,
              odooUsedPartId: projection.odooUsedPartId,
              odooUsedPartRef: projection.odooUsedPartRef,
              title: projection.title,
              platformCode: projection.platformCode,
              sourceYear: projection.sourceYear,
              sourceModel: projection.sourceModel,
              aiListingStatus: projection.aiListingStatus,
              hasFitment: projection.hasFitment,
              fitmentSummary: projection.fitmentSummary,
              fitmentResolutionStatus: projection.fitmentResolutionStatus,
            }
          : null,
        aiDraft: aiDraft
          ? {
              id: aiDraft.id,
              status: aiDraft.status,
              canonicalTitle: aiDraft.canonicalTitle,
              generatedSubtitle: aiDraft.generatedSubtitle,
              generatedBulletPointsJson: aiDraft.generatedBulletPointsJson,
              generatedConditionSummary: aiDraft.generatedConditionSummary,
              generatedFitmentSummary: aiDraft.generatedFitmentSummary,
              generatedDescriptionHtml: aiDraft.generatedDescriptionHtml,
              guardrailFlagsJson: aiDraft.guardrailFlagsJson,
              validationErrorsJson: aiDraft.validationErrorsJson,
              humanReviewed: aiDraft.humanReviewed,
              approvedForPublish: aiDraft.approvedForPublish,
              modelProvider: aiDraft.modelProvider,
              modelName: aiDraft.modelName,
              createdAt: aiDraft.createdAt,
            }
          : null,
        decisions: decisions.map((d) => ({
          id: d.id,
          decision: d.decision,
          decisionNotes: d.decisionNotes,
          overrideCodesJson: d.overrideCodesJson,
          decisionBy: d.decisionBy,
          createdAt: d.createdAt,
        })),
      },
    });
  } catch (error) {
    console.error("Review item lookup error:", error);
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Lookup failed",
      },
      { status: 500 }
    );
  }
}

// =============================================================================
// ACTION - POST /api/internal/review-items/:reviewItemId
// =============================================================================

interface AssignAction {
  action: "assign";
  assignedTo: string | null;
}

interface StartReviewAction {
  action: "start_review";
  reviewedBy: string;
}

type ActionRequestBody = AssignAction | StartReviewAction;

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

  let body: ActionRequestBody;
  try {
    body = await request.json();
  } catch {
    return json(
      { success: false, error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  try {
    switch (body.action) {
      case "assign": {
        const updated = await assignReviewItem({
          tenantId,
          shopId,
          reviewItemId,
          assignee: body.assignedTo || "",
        });

        return json({
          success: true,
          data: {
            action: "assign",
            reviewItem: reviewItemToDto(updated),
          },
        });
      }

      case "start_review": {
        if (!body.reviewedBy) {
          return json(
            { success: false, error: "reviewedBy is required" },
            { status: 400 }
          );
        }

        const updated = await startReview({
          tenantId,
          shopId,
          reviewItemId,
          reviewer: body.reviewedBy,
        });

        return json({
          success: true,
          data: {
            action: "start_review",
            reviewItem: reviewItemToDto(updated),
          },
        });
      }

      default:
        return json(
          { success: false, error: `Unknown action: ${(body as { action: string }).action}` },
          { status: 400 }
        );
    }
  } catch (error) {
    console.error("Review item action error:", error);
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Action failed",
      },
      { status: 500 }
    );
  }
}
