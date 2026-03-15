/**
 * API Route: /api/internal/vin/:vin
 *
 * Get cached VIN decode record or decode on demand.
 *
 * GET - Get cached record (returns 404 if not found)
 * POST - Decode and cache (or refresh existing)
 */

import { json, type LoaderFunctionArgs, type ActionFunctionArgs } from "@remix-run/node";
import { defaultTenantId, defaultShopId, getVinDecoderConfigSummary } from "../lib/env";
import { isVinDecoderAvailable, normalizeVin, isValidVinFormat } from "../lib/vin";
import {
  getCachedVinRecord,
  decodeAndCacheVin,
  buildVinRecordSummary,
  isCacheValid,
  vinRecordToFacts,
} from "../lib/vin-sync";

function getAuthContext(request: Request): {
  tenantId: string;
  shopId: string;
} {
  const tenantId = request.headers.get("x-tenant-id") || defaultTenantId;
  const shopId = request.headers.get("x-shop-id") || defaultShopId;
  return { tenantId, shopId };
}

// =============================================================================
// LOADER - GET /api/internal/vin/:vin
// =============================================================================

export async function loader({ request, params }: LoaderFunctionArgs) {
  const auth = getAuthContext(request);
  const { tenantId, shopId } = auth;
  const normalizedVin = normalizeVin(params.vin || "");

  if (!isValidVinFormat(normalizedVin)) {
    return json(
      {
        success: false,
        error: "Invalid VIN format",
        errorCode: "INVALID_VIN_FORMAT",
        vin: normalizedVin,
      },
      { status: 400 }
    );
  }

  try {
    const record = await getCachedVinRecord({
      tenantId,
      shopId,
      vin: normalizedVin,
    });

    if (!record) {
      return json(
        {
          success: false,
          error: "VIN not found in cache",
          errorCode: "NOT_FOUND",
          vin: normalizedVin,
        },
        { status: 404 }
      );
    }

    // Determine if cache is still valid
    const cacheValid = isCacheValid(record);

    return json({
      success: true,
      data: {
        vin: normalizedVin,
        record: buildVinRecordSummary(record),
        facts: vinRecordToFacts(record),
        cacheValid,
        rawPayload: record.rawPayloadJson,
        normalizedPayload: record.normalizedPayloadJson,
      },
    });
  } catch (error) {
    console.error("VIN lookup error:", error);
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
// ACTION - POST /api/internal/vin/:vin
// =============================================================================

interface PostRequestBody {
  forceRefresh?: boolean;
}

export async function action({ request, params }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ success: false, error: "Method not allowed" }, { status: 405 });
  }

  const auth = getAuthContext(request);
  const { tenantId, shopId } = auth;
  const normalizedVin = normalizeVin(params.vin || "");

  if (!isValidVinFormat(normalizedVin)) {
    return json(
      {
        success: false,
        error: "Invalid VIN format",
        errorCode: "INVALID_VIN_FORMAT",
        vin: normalizedVin,
      },
      { status: 400 }
    );
  }

  // Check if VIN decoder is available
  if (!isVinDecoderAvailable()) {
    return json({
      success: false,
      error: "VIN decoder is not enabled or configured",
      errorCode: "VIN_DECODER_NOT_AVAILABLE",
      config: getVinDecoderConfigSummary(),
    });
  }

  let body: PostRequestBody = {};
  try {
    const text = await request.text();
    if (text) {
      body = JSON.parse(text);
    }
  } catch {
    // Empty body is acceptable
  }

  const { forceRefresh = false } = body;

  try {
    const result = await decodeAndCacheVin({
      tenantId,
      shopId,
      vin: normalizedVin,
      forceRefresh,
    });

    if (!result.success) {
      return json({
        success: false,
        error: result.error,
        errorCode: result.errorCode,
        vin: normalizedVin,
        record: result.record ? buildVinRecordSummary(result.record) : null,
      });
    }

    return json({
      success: true,
      data: {
        vin: normalizedVin,
        fromCache: result.fromCache,
        record: result.record ? buildVinRecordSummary(result.record) : null,
        canonical: result.canonical,
        facts: result.record ? vinRecordToFacts(result.record) : null,
      },
    });
  } catch (error) {
    console.error("VIN decode error:", error);
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Decode failed",
      },
      { status: 500 }
    );
  }
}
