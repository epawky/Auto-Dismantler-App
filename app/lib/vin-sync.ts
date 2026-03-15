/**
 * VIN Sync Orchestration
 *
 * Coordinates VIN decoding, caching, and normalization.
 * Manages VinDecodeRecord persistence and retrieval.
 */

import crypto from "crypto";
import prisma from "../db.server";
import type { VinDecodeRecord, VinDecodeStatus } from "@prisma/client";
import {
  decodeVin,
  isValidVinFormat,
  normalizeVin,
  isVinDecoderAvailable,
  type VinDecodeResult,
} from "./vin";
import {
  normalizeToCanonicalMini,
  isMiniVehicle,
  type CanonicalMiniVehicle,
} from "./vehicle-normalization";
import { vinDecoderCacheTtlDays, vinDecoderProvider } from "./env";

// =============================================================================
// Types
// =============================================================================

export interface DecodeAndCacheParams {
  tenantId: string;
  shopId: string;
  vin: string;
  forceRefresh?: boolean;
}

export interface DecodeAndCacheResult {
  success: boolean;
  record: VinDecodeRecord | null;
  canonical: CanonicalMiniVehicle | null;
  fromCache: boolean;
  error?: string;
  errorCode?: string;
}

export interface GetCachedVinParams {
  tenantId: string;
  shopId: string;
  vin: string;
}

export interface VinRecordSummary {
  id: string;
  vin: string;
  decodeStatus: string;
  canonicalMake: string | null;
  canonicalModel: string | null;
  canonicalGeneration: string | null;
  modelYear: number | null;
  provider: string;
  decodedAt: Date | null;
  lastUsedAt: Date | null;
}

// =============================================================================
// Helpers
// =============================================================================

/**
 * Generate SHA-256 hash of VIN for indexing
 */
export function generateVinHash(vin: string): string {
  const normalized = normalizeVin(vin);
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

/**
 * Generate checksum of normalized fields for change detection
 */
export function generateNormalizedChecksum(canonical: CanonicalMiniVehicle): string {
  const payload = JSON.stringify({
    make: canonical.make,
    model: canonical.model,
    trim: canonical.trim,
    engine: canonical.engine,
    bodyStyle: canonical.bodyStyle,
    drivetrain: canonical.drivetrain,
    transmission: canonical.transmission,
    generation: canonical.generation,
    modelYear: canonical.modelYear,
  });
  return crypto.createHash("sha256").update(payload).digest("hex");
}

/**
 * Check if a cached record is still valid (not expired)
 */
export function isCacheValid(record: VinDecodeRecord): boolean {
  if (record.decodeStatus !== "success" && record.decodeStatus !== "partial") {
    // Don't cache errors forever - allow retry after 1 day
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    return record.decodedAt ? record.decodedAt > oneDayAgo : false;
  }

  if (!record.decodedAt) return false;

  const ttlMs = vinDecoderCacheTtlDays * 24 * 60 * 60 * 1000;
  const expiresAt = new Date(record.decodedAt.getTime() + ttlMs);
  return new Date() < expiresAt;
}

// =============================================================================
// Cache Operations
// =============================================================================

/**
 * Get cached VIN decode record
 */
export async function getCachedVinRecord(
  params: GetCachedVinParams
): Promise<VinDecodeRecord | null> {
  const { tenantId, shopId, vin } = params;

  const normalizedVin = normalizeVin(vin);
  const vinHash = generateVinHash(normalizedVin);

  return prisma.vinDecodeRecord.findUnique({
    where: {
      tenantId_shopId_vinHash: {
        tenantId,
        shopId,
        vinHash,
      },
    },
  });
}

/**
 * Update lastUsedAt timestamp for a cached record
 */
export async function touchVinRecord(recordId: string): Promise<void> {
  await prisma.vinDecodeRecord.update({
    where: { id: recordId },
    data: { lastUsedAt: new Date() },
  });
}

// =============================================================================
// Main Orchestration
// =============================================================================

/**
 * Decode a VIN with caching and normalization
 */
export async function decodeAndCacheVin(
  params: DecodeAndCacheParams
): Promise<DecodeAndCacheResult> {
  const { tenantId, shopId, vin, forceRefresh = false } = params;

  const normalizedVin = normalizeVin(vin);

  // Validate VIN format
  if (!isValidVinFormat(normalizedVin)) {
    return {
      success: false,
      record: null,
      canonical: null,
      fromCache: false,
      error: "Invalid VIN format",
      errorCode: "INVALID_VIN_FORMAT",
    };
  }

  const vinHash = generateVinHash(normalizedVin);

  // Check cache first (unless force refresh)
  if (!forceRefresh) {
    const cached = await getCachedVinRecord({ tenantId, shopId, vin: normalizedVin });
    if (cached && isCacheValid(cached)) {
      // Update lastUsedAt
      await touchVinRecord(cached.id);

      // Reconstruct canonical from cached fields
      const canonical: CanonicalMiniVehicle | null = cached.canonicalMake
        ? {
            make: cached.canonicalMake,
            model: cached.canonicalModel || "Cooper",
            trim: cached.canonicalTrim,
            engine: cached.canonicalEngine,
            bodyStyle: cached.canonicalBodyStyle,
            drivetrain: cached.canonicalDrivetrain,
            transmission: cached.canonicalTransmission,
            generation: cached.canonicalGeneration || "UNKNOWN",
            modelYear: cached.modelYear || 0,
          }
        : null;

      return {
        success: cached.decodeStatus === "success" || cached.decodeStatus === "partial",
        record: cached,
        canonical,
        fromCache: true,
      };
    }
  }

  // Check if decoder is available
  if (!isVinDecoderAvailable()) {
    return {
      success: false,
      record: null,
      canonical: null,
      fromCache: false,
      error: "VIN decoder is not configured or enabled",
      errorCode: "NOT_CONFIGURED",
    };
  }

  // Decode VIN
  const decodeResult = await decodeVin(normalizedVin);

  // Determine decode status
  let decodeStatus: VinDecodeStatus = "error";
  if (decodeResult.success && decodeResult.normalizedPayload) {
    if (isMiniVehicle(decodeResult.normalizedPayload)) {
      decodeStatus = "success";
    } else {
      decodeStatus = "partial"; // Decoded but not a MINI
    }
  } else if (decodeResult.errorCode === "INVALID_VIN_FORMAT") {
    decodeStatus = "invalid_vin";
  }

  // Normalize to canonical MINI if applicable
  let canonical: CanonicalMiniVehicle | null = null;
  if (decodeResult.normalizedPayload && isMiniVehicle(decodeResult.normalizedPayload)) {
    canonical = normalizeToCanonicalMini(decodeResult.normalizedPayload);
  }

  // Persist to database
  const record = await prisma.vinDecodeRecord.upsert({
    where: {
      tenantId_shopId_vinHash: {
        tenantId,
        shopId,
        vinHash,
      },
    },
    create: {
      tenantId,
      shopId,
      vin: normalizedVin,
      vinHash,
      provider: decodeResult.provider,
      providerVersion: decodeResult.providerVersion,
      decodeStatus,
      rawPayloadJson: decodeResult.rawPayload as object,
      normalizedPayloadJson: decodeResult.normalizedPayload as object,
      canonicalMake: canonical?.make || null,
      canonicalModel: canonical?.model || null,
      canonicalTrim: canonical?.trim || null,
      canonicalEngine: canonical?.engine || null,
      canonicalBodyStyle: canonical?.bodyStyle || null,
      canonicalDrivetrain: canonical?.drivetrain || null,
      canonicalTransmission: canonical?.transmission || null,
      canonicalGeneration: canonical?.generation || null,
      modelYear: canonical?.modelYear || null,
      checksum: canonical ? generateNormalizedChecksum(canonical) : null,
      errorMessage: decodeResult.error,
      decodedAt: new Date(),
      lastUsedAt: new Date(),
    },
    update: {
      provider: decodeResult.provider,
      providerVersion: decodeResult.providerVersion,
      decodeStatus,
      rawPayloadJson: decodeResult.rawPayload as object,
      normalizedPayloadJson: decodeResult.normalizedPayload as object,
      canonicalMake: canonical?.make || null,
      canonicalModel: canonical?.model || null,
      canonicalTrim: canonical?.trim || null,
      canonicalEngine: canonical?.engine || null,
      canonicalBodyStyle: canonical?.bodyStyle || null,
      canonicalDrivetrain: canonical?.drivetrain || null,
      canonicalTransmission: canonical?.transmission || null,
      canonicalGeneration: canonical?.generation || null,
      modelYear: canonical?.modelYear || null,
      checksum: canonical ? generateNormalizedChecksum(canonical) : null,
      errorMessage: decodeResult.error,
      decodedAt: new Date(),
      lastUsedAt: new Date(),
    },
  });

  return {
    success: decodeResult.success,
    record,
    canonical,
    fromCache: false,
    error: decodeResult.error,
    errorCode: decodeResult.errorCode,
  };
}

/**
 * Batch decode multiple VINs with caching
 */
export async function decodeAndCacheVinBatch(
  params: Omit<DecodeAndCacheParams, "vin"> & { vins: string[] }
): Promise<Map<string, DecodeAndCacheResult>> {
  const { tenantId, shopId, vins, forceRefresh = false } = params;
  const results = new Map<string, DecodeAndCacheResult>();

  for (const vin of vins) {
    const normalizedVin = normalizeVin(vin);
    if (!results.has(normalizedVin)) {
      const result = await decodeAndCacheVin({
        tenantId,
        shopId,
        vin: normalizedVin,
        forceRefresh,
      });
      results.set(normalizedVin, result);
    }
  }

  return results;
}

// =============================================================================
// Query Operations
// =============================================================================

/**
 * Get VIN record by ID
 */
export async function getVinRecordById(id: string): Promise<VinDecodeRecord | null> {
  return prisma.vinDecodeRecord.findUnique({
    where: { id },
  });
}

/**
 * Get VIN record by VIN
 */
export async function getVinRecordByVin(
  params: GetCachedVinParams
): Promise<VinDecodeRecord | null> {
  return getCachedVinRecord(params);
}

/**
 * List recent VIN decode records
 */
export async function listRecentVinRecords(params: {
  tenantId: string;
  shopId: string;
  limit?: number;
  offset?: number;
}): Promise<{ records: VinDecodeRecord[]; total: number }> {
  const { tenantId, shopId, limit = 50, offset = 0 } = params;

  const [records, total] = await Promise.all([
    prisma.vinDecodeRecord.findMany({
      where: { tenantId, shopId },
      orderBy: { decodedAt: "desc" },
      take: limit,
      skip: offset,
    }),
    prisma.vinDecodeRecord.count({
      where: { tenantId, shopId },
    }),
  ]);

  return { records, total };
}

/**
 * Search VIN records by generation/platform
 */
export async function searchVinRecordsByGeneration(params: {
  tenantId: string;
  shopId: string;
  generation: string;
  limit?: number;
}): Promise<VinDecodeRecord[]> {
  const { tenantId, shopId, generation, limit = 100 } = params;

  return prisma.vinDecodeRecord.findMany({
    where: {
      tenantId,
      shopId,
      canonicalGeneration: generation,
      decodeStatus: "success",
    },
    orderBy: { lastUsedAt: "desc" },
    take: limit,
  });
}

// =============================================================================
// Summary Helpers
// =============================================================================

/**
 * Build a summary of a VIN record for API responses
 */
export function buildVinRecordSummary(record: VinDecodeRecord): VinRecordSummary {
  return {
    id: record.id,
    vin: record.vin,
    decodeStatus: record.decodeStatus,
    canonicalMake: record.canonicalMake,
    canonicalModel: record.canonicalModel,
    canonicalGeneration: record.canonicalGeneration,
    modelYear: record.modelYear,
    provider: record.provider,
    decodedAt: record.decodedAt,
    lastUsedAt: record.lastUsedAt,
  };
}

/**
 * Convert VIN record to VinDecodedFacts format for listing generation
 */
export function vinRecordToFacts(record: VinDecodeRecord): {
  make: string | null;
  model: string | null;
  modelYear: number | null;
  generation: string | null;
  trim: string | null;
  engine: string | null;
  bodyStyle: string | null;
  drivetrain: string | null;
  transmission: string | null;
} {
  return {
    make: record.canonicalMake,
    model: record.canonicalModel,
    modelYear: record.modelYear,
    generation: record.canonicalGeneration,
    trim: record.canonicalTrim,
    engine: record.canonicalEngine,
    bodyStyle: record.canonicalBodyStyle,
    drivetrain: record.canonicalDrivetrain,
    transmission: record.canonicalTransmission,
  };
}
