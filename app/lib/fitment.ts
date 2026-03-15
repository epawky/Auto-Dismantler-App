/**
 * Fitment Data Helpers
 *
 * Types and utilities for managing used part fitment records.
 * Internal fitment data is authoritative for listing compatibility.
 */

import crypto from "crypto";
import prisma from "../db.server";
import type { UsedPartFitmentRecord, FitmentRecordSource } from "@prisma/client";

// =============================================================================
// Types
// =============================================================================

export interface FitmentRecordDto {
  platformCode: string;
  yearFrom: number | null;
  yearTo: number | null;
  model: string | null;
  trim: string | null;
  engine: string | null;
  side: string | null;
  isExact: boolean;
  isVerified: boolean;
  isPrimary: boolean;
  publicFitmentNotes: string | null;
  exclusionNotes: string | null;
  fitmentNotes?: string | null;
  source?: FitmentRecordSource;
}

export interface FitmentResolutionWarning {
  code: string;
  message: string;
  severity: "error" | "warning" | "info";
  blocking: boolean;
}

export type FitmentResolutionStatus = "resolved" | "partial" | "missing" | "ambiguous";

export interface FitmentResolutionResult {
  status: FitmentResolutionStatus;
  summary: string | null;
  records: FitmentRecordDto[];
  warnings: FitmentResolutionWarning[];
  primaryRecord: FitmentRecordDto | null;
  canUseForListing: boolean;
  requiresHumanReview: boolean;
  recordCount: number;
  verifiedCount: number;
  exactCount: number;
}

export interface ListingFitmentSummary {
  text: string;
  platformCodes: string[];
  yearRange: string | null;
  isAmbiguous: boolean;
  requiresReview: boolean;
}

// =============================================================================
// Normalization Helpers
// =============================================================================

/**
 * Normalize a fitment string value (trim, uppercase for codes)
 */
export function normalizeFitmentString(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  return trimmed;
}

/**
 * Normalize a year value to integer
 */
export function normalizeYear(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    if (value < 1900 || value > 2100) return null;
    return Math.floor(value);
  }
  if (typeof value === "string") {
    const parsed = parseInt(value, 10);
    if (isNaN(parsed) || parsed < 1900 || parsed > 2100) return null;
    return parsed;
  }
  return null;
}

/**
 * Format year range for display
 */
export function formatYearRange(
  yearFrom?: number | null,
  yearTo?: number | null
): string | null {
  if (!yearFrom && !yearTo) return null;

  if (yearFrom && yearTo) {
    if (yearFrom === yearTo) {
      return `${yearFrom}`;
    }
    return `${yearFrom}–${yearTo}`;
  }

  if (yearFrom) {
    return `${yearFrom}+`;
  }

  if (yearTo) {
    return `–${yearTo}`;
  }

  return null;
}

/**
 * Format a single fitment record as a display label
 */
export function formatFitmentLabel(record: FitmentRecordDto): string {
  const parts: string[] = [];

  // Platform code
  parts.push(record.platformCode);

  // Year range
  const yearRange = formatYearRange(record.yearFrom, record.yearTo);
  if (yearRange) {
    parts.push(yearRange);
  }

  // Model
  if (record.model) {
    parts.push(record.model);
  }

  // Trim
  if (record.trim) {
    parts.push(record.trim);
  }

  // Engine
  if (record.engine) {
    parts.push(`(${record.engine})`);
  }

  // Side
  if (record.side) {
    parts.push(`[${record.side}]`);
  }

  return parts.join(" ");
}

/**
 * Build a checksum for a set of fitment records
 */
export function buildFitmentChecksum(records: FitmentRecordDto[]): string {
  const normalized = records
    .map((r) => ({
      platformCode: r.platformCode,
      yearFrom: r.yearFrom,
      yearTo: r.yearTo,
      model: r.model,
      trim: r.trim,
      engine: r.engine,
      side: r.side,
      isExact: r.isExact,
      isPrimary: r.isPrimary,
    }))
    .sort((a, b) => {
      if (a.platformCode !== b.platformCode) {
        return a.platformCode.localeCompare(b.platformCode);
      }
      return (a.yearFrom || 0) - (b.yearFrom || 0);
    });

  const payload = JSON.stringify(normalized);
  return crypto.createHash("sha256").update(payload).digest("hex").slice(0, 16);
}

/**
 * Convert Prisma record to DTO
 */
export function fitmentRecordToDto(record: UsedPartFitmentRecord): FitmentRecordDto {
  return {
    platformCode: record.platformCode,
    yearFrom: record.yearFrom,
    yearTo: record.yearTo,
    model: record.model,
    trim: record.trim,
    engine: record.engine,
    side: record.side,
    isExact: record.isExact,
    isVerified: record.isVerified,
    isPrimary: record.isPrimary,
    publicFitmentNotes: record.publicFitmentNotes,
    exclusionNotes: record.exclusionNotes,
    fitmentNotes: record.fitmentNotes,
    source: record.source,
  };
}

// =============================================================================
// Persistence Helpers
// =============================================================================

export interface ListUsedPartFitmentRecordsParams {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
}

/**
 * List all fitment records for a used part
 */
export async function listUsedPartFitmentRecords(
  params: ListUsedPartFitmentRecordsParams
): Promise<UsedPartFitmentRecord[]> {
  const { tenantId, shopId, odooUsedPartId } = params;

  return prisma.usedPartFitmentRecord.findMany({
    where: {
      tenantId,
      shopId,
      odooUsedPartId,
    },
    orderBy: [
      { isPrimary: "desc" },
      { isVerified: "desc" },
      { isExact: "desc" },
      { platformCode: "asc" },
      { yearFrom: "asc" },
    ],
  });
}

export interface ReplaceUsedPartFitmentRecordsParams {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
  usedPartProjectionId?: string | null;
  records: FitmentRecordDto[];
}

/**
 * Replace all fitment records for a used part (delete + create)
 */
export async function replaceUsedPartFitmentRecords(
  params: ReplaceUsedPartFitmentRecordsParams
): Promise<UsedPartFitmentRecord[]> {
  const { tenantId, shopId, odooUsedPartId, usedPartProjectionId, records } = params;

  const checksum = buildFitmentChecksum(records);

  return prisma.$transaction(async (tx) => {
    // Delete existing records
    await tx.usedPartFitmentRecord.deleteMany({
      where: {
        tenantId,
        shopId,
        odooUsedPartId,
      },
    });

    // Create new records
    const created: UsedPartFitmentRecord[] = [];
    for (const record of records) {
      const newRecord = await tx.usedPartFitmentRecord.create({
        data: {
          tenantId,
          shopId,
          odooUsedPartId,
          usedPartProjectionId: usedPartProjectionId || null,
          platformCode: record.platformCode,
          yearFrom: record.yearFrom,
          yearTo: record.yearTo,
          model: normalizeFitmentString(record.model),
          trim: normalizeFitmentString(record.trim),
          engine: normalizeFitmentString(record.engine),
          side: normalizeFitmentString(record.side),
          fitmentNotes: normalizeFitmentString(record.fitmentNotes),
          exclusionNotes: normalizeFitmentString(record.exclusionNotes),
          publicFitmentNotes: normalizeFitmentString(record.publicFitmentNotes),
          isExact: record.isExact ?? false,
          isVerified: record.isVerified ?? false,
          isPrimary: record.isPrimary ?? false,
          source: record.source || "manual",
          checksum,
        },
      });
      created.push(newRecord);
    }

    return created;
  });
}

export interface UpsertUsedPartFitmentRecordsParams {
  tenantId: string;
  shopId: string;
  odooUsedPartId: number;
  usedPartProjectionId?: string | null;
  records: FitmentRecordDto[];
  clearExisting?: boolean;
}

/**
 * Upsert fitment records for a used part
 */
export async function upsertUsedPartFitmentRecords(
  params: UpsertUsedPartFitmentRecordsParams
): Promise<UsedPartFitmentRecord[]> {
  const { clearExisting = false } = params;

  if (clearExisting) {
    return replaceUsedPartFitmentRecords(params);
  }

  const { tenantId, shopId, odooUsedPartId, usedPartProjectionId, records } = params;

  const existing = await listUsedPartFitmentRecords({ tenantId, shopId, odooUsedPartId });
  const existingKeys = new Set(
    existing.map((r) => `${r.platformCode}|${r.yearFrom}|${r.yearTo}|${r.engine}`)
  );

  const newRecords: FitmentRecordDto[] = records.filter((r) => {
    const key = `${r.platformCode}|${r.yearFrom}|${r.yearTo}|${r.engine}`;
    return !existingKeys.has(key);
  });

  if (newRecords.length === 0) {
    return existing;
  }

  const checksum = buildFitmentChecksum([...records]);

  const created: UsedPartFitmentRecord[] = [];
  for (const record of newRecords) {
    const newRecord = await prisma.usedPartFitmentRecord.create({
      data: {
        tenantId,
        shopId,
        odooUsedPartId,
        usedPartProjectionId: usedPartProjectionId || null,
        platformCode: record.platformCode,
        yearFrom: record.yearFrom,
        yearTo: record.yearTo,
        model: normalizeFitmentString(record.model),
        trim: normalizeFitmentString(record.trim),
        engine: normalizeFitmentString(record.engine),
        side: normalizeFitmentString(record.side),
        fitmentNotes: normalizeFitmentString(record.fitmentNotes),
        exclusionNotes: normalizeFitmentString(record.exclusionNotes),
        publicFitmentNotes: normalizeFitmentString(record.publicFitmentNotes),
        isExact: record.isExact ?? false,
        isVerified: record.isVerified ?? false,
        isPrimary: record.isPrimary ?? false,
        source: record.source || "manual",
        checksum,
      },
    });
    created.push(newRecord);
  }

  return [...existing, ...created];
}

/**
 * Delete all fitment records for a used part
 */
export async function deleteUsedPartFitmentRecords(
  params: ListUsedPartFitmentRecordsParams
): Promise<number> {
  const { tenantId, shopId, odooUsedPartId } = params;

  const result = await prisma.usedPartFitmentRecord.deleteMany({
    where: {
      tenantId,
      shopId,
      odooUsedPartId,
    },
  });

  return result.count;
}

/**
 * Count fitment records for a used part
 */
export async function countUsedPartFitmentRecords(
  params: ListUsedPartFitmentRecordsParams
): Promise<number> {
  const { tenantId, shopId, odooUsedPartId } = params;

  return prisma.usedPartFitmentRecord.count({
    where: {
      tenantId,
      shopId,
      odooUsedPartId,
    },
  });
}
