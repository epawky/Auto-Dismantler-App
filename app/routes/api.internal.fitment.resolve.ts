/**
 * API Route: /api/internal/fitment/resolve
 *
 * Resolve fitment for a used part from internal database records.
 *
 * POST - Resolve fitment and optionally apply to projection
 */

import { json, type ActionFunctionArgs } from "@remix-run/node";
import { defaultTenantId, defaultShopId } from "../lib/env";
import {
  resolveFitmentForUsedPart,
  applyFitmentResolutionToProjection,
  deriveFitmentPublishBlockers,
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

interface ResolveRequestBody {
  odooUsedPartId: number;
  applyToProjection?: boolean;
  canonicalVehicleFacts?: {
    generation?: string | null;
    model?: string | null;
    year?: number | null;
    engine?: string | null;
  } | null;
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ success: false, error: "Method not allowed" }, { status: 405 });
  }

  const auth = getAuthContext(request);
  const { tenantId, shopId } = auth;

  let body: ResolveRequestBody;
  try {
    body = await request.json();
  } catch {
    return json(
      { success: false, error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  const { odooUsedPartId, applyToProjection = false, canonicalVehicleFacts } = body;

  if (!odooUsedPartId || typeof odooUsedPartId !== "number") {
    return json(
      { success: false, error: "odooUsedPartId is required" },
      { status: 400 }
    );
  }

  try {
    if (applyToProjection) {
      const { projection, result } = await applyFitmentResolutionToProjection({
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
            id: projection.id,
            odooUsedPartId: projection.odooUsedPartId,
            title: projection.title,
            hasFitment: projection.hasFitment,
            fitmentSummary: projection.fitmentSummary,
            fitmentResolutionStatus: projection.fitmentResolutionStatus,
            fitmentResolvedAt: projection.fitmentResolvedAt,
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
          },
          warnings: result.warnings,
          publishBlockers,
          guardrailFlags,
        },
      });
    }

    const result = await resolveFitmentForUsedPart({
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
        action: "resolve_only",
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
  } catch (error) {
    console.error("Fitment resolution error:", error);
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Resolution failed",
      },
      { status: 500 }
    );
  }
}
