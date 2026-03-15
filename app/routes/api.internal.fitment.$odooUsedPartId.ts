/**
 * API Route: /api/internal/fitment/:odooUsedPartId
 *
 * Manage fitment records for a specific used part.
 *
 * GET  - Get fitment records and resolution status
 * POST - Actions: replace_fitment_records, resolve_and_apply
 */

import { json, type LoaderFunctionArgs, type ActionFunctionArgs } from "@remix-run/node";
import { prisma } from "../db.server";
import { defaultTenantId, defaultShopId } from "../lib/env";
import {
  listUsedPartFitmentRecords,
  replaceUsedPartFitmentRecords,
  fitmentRecordToDto,
  type FitmentRecordDto,
} from "../lib/fitment";
import {
  applyFitmentResolutionToProjection,
  deriveFitmentPublishBlockers,
  getFitmentResolutionStatus,
} from "../lib/fitment-resolution";
import { deriveFitmentGuardrailFlagsFromResult } from "../lib/listing-guardrails";

function getAuthContext(request: Request): {
  tenantId: string;
  shopId: string;
} {
  const tenantId = request.headers.get("x-tenant-id") || defaultTenantId;
  const shopId = request.headers.get("x-shop-id") || defaultShopId;
  return { tenantId, shopId };
}

// =============================================================================
// LOADER - GET /api/internal/fitment/:odooUsedPartId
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
    const [projection, fitmentRecords, resolutionStatus] = await Promise.all([
      prisma.usedPartProjection.findUnique({
        where: { odooUsedPartId },
        select: {
          id: true,
          odooUsedPartId: true,
          odooUsedPartRef: true,
          title: true,
          platformCode: true,
          sourceYear: true,
          sourceModel: true,
          hasFitment: true,
          fitmentSummary: true,
          fitmentResolutionStatus: true,
          fitmentResolvedAt: true,
        },
      }),
      listUsedPartFitmentRecords({ tenantId, shopId, odooUsedPartId }),
      getFitmentResolutionStatus(odooUsedPartId),
    ]);

    if (!projection) {
      return json(
        {
          success: false,
          error: `Projection not found for odooUsedPartId: ${odooUsedPartId}`,
        },
        { status: 404 }
      );
    }

    const recordDtos = fitmentRecords.map(fitmentRecordToDto);

    return json({
      success: true,
      data: {
        projection,
        fitmentRecords: recordDtos,
        recordCount: recordDtos.length,
        resolution: {
          status: resolutionStatus.status,
          summary: resolutionStatus.summary,
          resolvedAt: resolutionStatus.resolvedAt,
        },
      },
    });
  } catch (error) {
    console.error("Fitment lookup error:", error);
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
// ACTION - POST /api/internal/fitment/:odooUsedPartId
// =============================================================================

interface ReplaceFitmentAction {
  action: "replace_fitment_records";
  records: FitmentRecordDto[];
  resolveAfter?: boolean;
}

interface ResolveAction {
  action: "resolve_and_apply";
  canonicalVehicleFacts?: {
    generation?: string | null;
    model?: string | null;
    year?: number | null;
    engine?: string | null;
  } | null;
}

type ActionRequestBody = ReplaceFitmentAction | ResolveAction;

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

  try {
    // Verify projection exists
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

    switch (body.action) {
      case "replace_fitment_records": {
        const { records, resolveAfter = true } = body;

        // Validate records
        if (!Array.isArray(records)) {
          return json(
            { success: false, error: "records must be an array" },
            { status: 400 }
          );
        }

        for (const record of records) {
          if (!record.platformCode || typeof record.platformCode !== "string") {
            return json(
              { success: false, error: "Each record must have a platformCode" },
              { status: 400 }
            );
          }

          // Validate year range
          if (record.yearFrom !== null && record.yearTo !== null) {
            if (record.yearFrom > record.yearTo) {
              return json(
                { success: false, error: "yearFrom cannot be greater than yearTo" },
                { status: 400 }
              );
            }
          }
        }

        // Replace records
        const newRecords = await replaceUsedPartFitmentRecords({
          tenantId,
          shopId,
          odooUsedPartId,
          usedPartProjectionId: projection.id,
          records,
        });

        const recordDtos = newRecords.map(fitmentRecordToDto);

        // Optionally resolve and apply
        if (resolveAfter) {
          const { projection: updatedProjection, result } =
            await applyFitmentResolutionToProjection({
              tenantId,
              shopId,
              odooUsedPartId,
            });

          const publishBlockers = deriveFitmentPublishBlockers(result);
          const guardrailFlags = deriveFitmentGuardrailFlagsFromResult(result);

          return json({
            success: true,
            data: {
              action: "replace_fitment_records",
              recordCount: recordDtos.length,
              records: recordDtos,
              projection: {
                id: updatedProjection.id,
                hasFitment: updatedProjection.hasFitment,
                fitmentSummary: updatedProjection.fitmentSummary,
                fitmentResolutionStatus: updatedProjection.fitmentResolutionStatus,
                fitmentResolvedAt: updatedProjection.fitmentResolvedAt,
              },
              resolution: {
                status: result.status,
                summary: result.summary,
                canUseForListing: result.canUseForListing,
                requiresHumanReview: result.requiresHumanReview,
              },
              warnings: result.warnings,
              publishBlockers,
              guardrailFlags,
            },
          });
        }

        return json({
          success: true,
          data: {
            action: "replace_fitment_records",
            recordCount: recordDtos.length,
            records: recordDtos,
          },
        });
      }

      case "resolve_and_apply": {
        const { canonicalVehicleFacts } = body;

        const { projection: updatedProjection, result } =
          await applyFitmentResolutionToProjection({
            tenantId,
            shopId,
            odooUsedPartId,
            canonicalVehicleFacts,
          });

        const publishBlockers = deriveFitmentPublishBlockers(result);
        const guardrailFlags = deriveFitmentGuardrailFlagsFromResult(result);

        return json({
          success: true,
          data: {
            action: "resolve_and_apply",
            projection: {
              id: updatedProjection.id,
              odooUsedPartId: updatedProjection.odooUsedPartId,
              title: updatedProjection.title,
              hasFitment: updatedProjection.hasFitment,
              fitmentSummary: updatedProjection.fitmentSummary,
              fitmentResolutionStatus: updatedProjection.fitmentResolutionStatus,
              fitmentResolvedAt: updatedProjection.fitmentResolvedAt,
            },
            resolution: {
              status: result.status,
              summary: result.summary,
              recordCount: result.recordCount,
              verifiedCount: result.verifiedCount,
              exactCount: result.exactCount,
              canUseForListing: result.canUseForListing,
              requiresHumanReview: result.requiresHumanReview,
              primaryRecord: result.primaryRecord,
              records: result.records,
            },
            warnings: result.warnings,
            publishBlockers,
            guardrailFlags,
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
    console.error("Fitment action error:", error);
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Action failed",
      },
      { status: 500 }
    );
  }
}
