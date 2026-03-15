/**
 * API Route: /api/internal/vin/decode
 *
 * Decode a VIN and return normalized vehicle data.
 *
 * POST - Decode a single VIN or batch of VINs
 */

import { json, type ActionFunctionArgs } from "@remix-run/node";
import { defaultTenantId, defaultShopId, getVinDecoderConfigSummary } from "../lib/env";
import { isVinDecoderAvailable, normalizeVin, isValidVinFormat } from "../lib/vin";
import {
  decodeAndCacheVin,
  decodeAndCacheVinBatch,
  buildVinRecordSummary,
  type DecodeAndCacheResult,
} from "../lib/vin-sync";

function getAuthContext(request: Request): {
  tenantId: string;
  shopId: string;
} {
  const tenantId = request.headers.get("x-tenant-id") || defaultTenantId;
  const shopId = request.headers.get("x-shop-id") || defaultShopId;
  return { tenantId, shopId };
}

interface DecodeRequestBody {
  vin?: string;
  vins?: string[];
  forceRefresh?: boolean;
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ success: false, error: "Method not allowed" }, { status: 405 });
  }

  const auth = getAuthContext(request);
  const { tenantId, shopId } = auth;

  // Check if VIN decoder is available
  if (!isVinDecoderAvailable()) {
    return json({
      success: false,
      error: "VIN decoder is not enabled or configured",
      errorCode: "VIN_DECODER_NOT_AVAILABLE",
      config: getVinDecoderConfigSummary(),
    });
  }

  let body: DecodeRequestBody;
  try {
    body = await request.json();
  } catch {
    return json(
      { success: false, error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  const { vin, vins, forceRefresh = false } = body;

  // Validate input
  if (!vin && (!vins || vins.length === 0)) {
    return json(
      { success: false, error: "vin or vins array is required" },
      { status: 400 }
    );
  }

  // Single VIN decode
  if (vin) {
    const normalizedVin = normalizeVin(vin);

    if (!isValidVinFormat(normalizedVin)) {
      return json({
        success: false,
        error: "Invalid VIN format",
        errorCode: "INVALID_VIN_FORMAT",
        vin: normalizedVin,
      });
    }

    try {
      const result = await decodeAndCacheVin({
        tenantId,
        shopId,
        vin: normalizedVin,
        forceRefresh,
      });

      return json({
        success: result.success,
        data: {
          vin: normalizedVin,
          fromCache: result.fromCache,
          record: result.record ? buildVinRecordSummary(result.record) : null,
          canonical: result.canonical,
          error: result.error,
          errorCode: result.errorCode,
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

  // Batch VIN decode
  if (vins && vins.length > 0) {
    // Limit batch size
    const MAX_BATCH_SIZE = 50;
    if (vins.length > MAX_BATCH_SIZE) {
      return json(
        {
          success: false,
          error: `Batch size exceeds maximum of ${MAX_BATCH_SIZE}`,
          errorCode: "BATCH_TOO_LARGE",
        },
        { status: 400 }
      );
    }

    try {
      const results = await decodeAndCacheVinBatch({
        tenantId,
        shopId,
        vins,
        forceRefresh,
      });

      const output: Array<{
        vin: string;
        success: boolean;
        fromCache: boolean;
        record: ReturnType<typeof buildVinRecordSummary> | null;
        canonical: DecodeAndCacheResult["canonical"];
        error?: string;
      }> = [];

      for (const [normalizedVin, result] of results) {
        output.push({
          vin: normalizedVin,
          success: result.success,
          fromCache: result.fromCache,
          record: result.record ? buildVinRecordSummary(result.record) : null,
          canonical: result.canonical,
          error: result.error,
        });
      }

      const successCount = output.filter((r) => r.success).length;
      const cacheHitCount = output.filter((r) => r.fromCache).length;

      return json({
        success: true,
        data: {
          totalCount: output.length,
          successCount,
          cacheHitCount,
          results: output,
        },
      });
    } catch (error) {
      console.error("VIN batch decode error:", error);
      return json(
        {
          success: false,
          error: error instanceof Error ? error.message : "Batch decode failed",
        },
        { status: 500 }
      );
    }
  }

  return json(
    { success: false, error: "Invalid request" },
    { status: 400 }
  );
}
