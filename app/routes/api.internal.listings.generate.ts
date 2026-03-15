/**
 * API Route: /api/internal/listings/generate
 *
 * Generate AI listing drafts for used parts.
 *
 * POST - Generate a new AI listing draft
 */

import { json, type ActionFunctionArgs } from "@remix-run/node";
import { prisma } from "../db.server";
import { isAiGenerationAvailable } from "../lib/ai";
import { defaultTenantId, defaultShopId } from "../lib/env";
import {
  generateAiListingDraft,
  findExistingDraftByChecksum,
  buildDraftSummary,
} from "../lib/listing-generation";
import {
  buildListingFactPayload,
  generateFactsChecksum,
  type VinDecodedFacts,
  type FitmentFactRow,
} from "../lib/listing-facts";

function getAuthContext(request: Request): {
  tenantId: string;
  shopId: string;
} {
  const tenantId = request.headers.get("x-tenant-id") || defaultTenantId;
  const shopId = request.headers.get("x-shop-id") || defaultShopId;
  return { tenantId, shopId };
}

interface GenerateRequestBody {
  odooUsedPartId: number;
  vinFacts?: VinDecodedFacts;
  fitmentFacts?: FitmentFactRow[];
  forceNewDraft?: boolean;
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ success: false, error: "Method not allowed" }, { status: 405 });
  }

  const auth = getAuthContext(request);
  const { tenantId, shopId } = auth;

  if (!isAiGenerationAvailable()) {
    return json({
      success: false,
      error: "AI generation is not enabled",
      errorCode: "AI_NOT_ENABLED",
      aiConfig: {
        enabled: false,
        configured: false,
      },
    });
  }

  let body: GenerateRequestBody;
  try {
    body = await request.json();
  } catch {
    return json(
      { success: false, error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  const { odooUsedPartId, vinFacts, fitmentFacts, forceNewDraft } = body;

  if (!odooUsedPartId || typeof odooUsedPartId !== "number") {
    return json(
      { success: false, error: "odooUsedPartId is required" },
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

    const mapping = await prisma.usedPartMapping.findUnique({
      where: { odooUsedPartId },
    });

    if (!forceNewDraft) {
      const factPayload = buildListingFactPayload({
        projection,
        mapping,
        vinFacts,
        fitmentFacts,
      });
      const checksum = generateFactsChecksum(factPayload);

      const existingDraft = await findExistingDraftByChecksum({
        tenantId,
        shopId,
        odooUsedPartId,
        sourceChecksum: checksum,
      });

      if (existingDraft) {
        return json({
          success: true,
          data: {
            action: "reused_existing",
            projection: {
              id: projection.id,
              odooUsedPartId: projection.odooUsedPartId,
              title: projection.title,
              syncStatus: projection.syncStatus,
            },
            draft: buildDraftSummary(existingDraft),
            validation: null,
            reviewFlags: existingDraft.guardrailFlagsJson || [],
          },
        });
      }
    }

    const result = await generateAiListingDraft({
      tenantId,
      shopId,
      projection,
      mapping,
      vinFacts,
      fitmentFacts,
    });

    if (!result.success) {
      return json({
        success: false,
        error: result.error,
        errorCode: result.errorCode,
        projection: {
          id: projection.id,
          odooUsedPartId: projection.odooUsedPartId,
          title: projection.title,
        },
      });
    }

    return json({
      success: true,
      data: {
        action: "generated_new",
        projection: {
          id: projection.id,
          odooUsedPartId: projection.odooUsedPartId,
          title: projection.title,
          syncStatus: projection.syncStatus,
          aiListingStatus: result.draft?.status,
        },
        draft: result.draft ? buildDraftSummary(result.draft) : null,
        validation: result.validation
          ? {
              valid: result.validation.valid,
              errorCount: result.validation.errors.length,
              warningCount: result.validation.warnings.length,
              errors: result.validation.errors,
              warnings: result.validation.warnings,
            }
          : null,
        reviewFlags: result.reviewFlags,
      },
    });
  } catch (error) {
    console.error("Listing generation error:", error);
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Generation failed",
      },
      { status: 500 }
    );
  }
}
