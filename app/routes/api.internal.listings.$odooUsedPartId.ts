/**
 * API Route: /api/internal/listings/:odooUsedPartId
 *
 * Single listing operations.
 *
 * GET  - Get projection and latest AI listing draft
 * POST - Actions: generate, approve_draft, reject_draft
 */

import { json, type LoaderFunctionArgs, type ActionFunctionArgs } from "@remix-run/node";
import { prisma } from "../db.server";
import { isAiGenerationAvailable } from "../lib/ai";
import { defaultTenantId, defaultShopId } from "../lib/env";
import {
  generateAiListingDraft,
  getLatestAiListingDraft,
  approveAiListingDraft,
  rejectAiListingDraft,
  buildDraftSummary,
} from "../lib/listing-generation";
import type { VinDecodedFacts, FitmentFactRow } from "../lib/listing-facts";

function getAuthContext(request: Request): {
  tenantId: string;
  shopId: string;
} {
  const tenantId = request.headers.get("x-tenant-id") || defaultTenantId;
  const shopId = request.headers.get("x-shop-id") || defaultShopId;
  return { tenantId, shopId };
}

// =============================================================================
// LOADER - GET /api/internal/listings/:odooUsedPartId
// =============================================================================

export async function loader({ request, params }: LoaderFunctionArgs) {
  const auth = getAuthContext(request);
  const { tenantId, shopId } = auth;

  const odooUsedPartId = parseInt(params.odooUsedPartId || "", 10);
  if (isNaN(odooUsedPartId)) {
    return json(
      { success: false, error: "Invalid odooUsedPartId" },
      { status: 400 }
    );
  }

  try {
    const projection = await prisma.usedPartProjection.findUnique({
      where: { odooUsedPartId },
    });

    if (!projection) {
      return json(
        {
          success: false,
          error: `Projection not found for odooUsedPartId: ${odooUsedPartId}`,
        },
        { status: 404 }
      );
    }

    const latestDraft = await getLatestAiListingDraft({
      tenantId,
      shopId,
      odooUsedPartId,
    });

    const mapping = await prisma.usedPartMapping.findUnique({
      where: { odooUsedPartId },
    });

    return json({
      success: true,
      data: {
        projection: {
          id: projection.id,
          odooUsedPartId: projection.odooUsedPartId,
          odooUsedPartRef: projection.odooUsedPartRef,
          title: projection.title,
          partName: projection.partName,
          conditionGrade: projection.conditionGrade,
          platformCode: projection.platformCode,
          sourceYear: projection.sourceYear,
          sourceModel: projection.sourceModel,
          syncStatus: projection.syncStatus,
          hasPhoto: projection.hasPhoto,
          hasListingCopy: projection.hasListingCopy,
          hasFitment: projection.hasFitment,
          isSaleable: projection.isSaleable,
          publishBlockers: projection.publishBlockers,
          aiListingStatus: projection.aiListingStatus,
          aiReadyForReview: projection.aiReadyForReview,
          latestAiListingDraftId: projection.latestAiListingDraftId,
        },
        mapping: mapping
          ? {
              id: mapping.id,
              shopifyProductId: mapping.shopifyProductId,
              syncStatus: mapping.syncStatus,
              conflictStatus: mapping.conflictStatus,
            }
          : null,
        latestDraft: latestDraft ? buildDraftSummary(latestDraft) : null,
        latestDraftFull: latestDraft
          ? {
              ...buildDraftSummary(latestDraft),
              generatedBulletPoints: latestDraft.generatedBulletPointsJson,
              generatedConditionSummary: latestDraft.generatedConditionSummary,
              generatedBuyerNotes: latestDraft.generatedBuyerNotes,
              generatedFitmentSummary: latestDraft.generatedFitmentSummary,
              generatedDescriptionHtml: latestDraft.generatedDescriptionHtml,
              generatedWarnings: latestDraft.generatedWarningsJson,
              guardrailFlags: latestDraft.guardrailFlagsJson,
              validationErrors: latestDraft.validationErrorsJson,
            }
          : null,
        aiGenerationAvailable: isAiGenerationAvailable(),
      },
    });
  } catch (error) {
    console.error("Error loading listing:", error);
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Failed to load listing",
      },
      { status: 500 }
    );
  }
}

// =============================================================================
// ACTION - POST /api/internal/listings/:odooUsedPartId
// =============================================================================

interface ActionRequestBody {
  action: "generate" | "approve_draft" | "reject_draft";
  draftId?: string;
  vinFacts?: VinDecodedFacts;
  fitmentFacts?: FitmentFactRow[];
  reason?: string;
}

export async function action({ request, params }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ success: false, error: "Method not allowed" }, { status: 405 });
  }

  const auth = getAuthContext(request);
  const { tenantId, shopId } = auth;

  const odooUsedPartId = parseInt(params.odooUsedPartId || "", 10);
  if (isNaN(odooUsedPartId)) {
    return json(
      { success: false, error: "Invalid odooUsedPartId" },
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

  const { action: actionType, draftId, vinFacts, fitmentFacts, reason } = body;

  try {
    switch (actionType) {
      case "generate": {
        if (!isAiGenerationAvailable()) {
          return json({
            success: false,
            error: "AI generation is not enabled",
            errorCode: "AI_NOT_ENABLED",
          });
        }

        const projection = await prisma.usedPartProjection.findUnique({
          where: { odooUsedPartId },
        });

        if (!projection) {
          return json(
            {
              success: false,
              error: `Projection not found for odooUsedPartId: ${odooUsedPartId}`,
            },
            { status: 404 }
          );
        }

        const mapping = await prisma.usedPartMapping.findUnique({
          where: { odooUsedPartId },
        });

        const result = await generateAiListingDraft({
          tenantId,
          shopId,
          projection,
          mapping,
          vinFacts,
          fitmentFacts,
        });

        return json({
          success: result.success,
          data: {
            action: "generate",
            draft: result.draft ? buildDraftSummary(result.draft) : null,
            validation: result.validation
              ? {
                  valid: result.validation.valid,
                  errorCount: result.validation.errors.length,
                  warningCount: result.validation.warnings.length,
                }
              : null,
            reviewFlags: result.reviewFlags,
            error: result.error,
            errorCode: result.errorCode,
          },
        });
      }

      case "approve_draft": {
        if (!draftId) {
          return json(
            { success: false, error: "draftId is required for approve_draft" },
            { status: 400 }
          );
        }

        const draft = await approveAiListingDraft({
          tenantId,
          shopId,
          draftId,
        });

        return json({
          success: true,
          data: {
            action: "approve_draft",
            draft: buildDraftSummary(draft),
          },
        });
      }

      case "reject_draft": {
        if (!draftId) {
          return json(
            { success: false, error: "draftId is required for reject_draft" },
            { status: 400 }
          );
        }

        const draft = await rejectAiListingDraft({
          tenantId,
          shopId,
          draftId,
          reason,
        });

        return json({
          success: true,
          data: {
            action: "reject_draft",
            draft: buildDraftSummary(draft),
          },
        });
      }

      default:
        return json(
          { success: false, error: `Unknown action: ${actionType}` },
          { status: 400 }
        );
    }
  } catch (error) {
    console.error("Listing action error:", error);
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Action failed",
      },
      { status: 500 }
    );
  }
}
