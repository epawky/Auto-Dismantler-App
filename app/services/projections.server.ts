/**
 * Projection Building Helpers
 *
 * Functions to transform Odoo mini.used.part records into
 * normalized UsedPartProjection records for Shopify publishing.
 */

import { createHash } from "crypto";
import type { OdooUsedPart } from "./odoo-used-part.server";
import type { Prisma, UsedPartSyncStatus } from "@prisma/client";

// =============================================================================
// TYPES
// =============================================================================

/**
 * Blocker codes that prevent publishing
 */
export type PublishBlocker =
  | "NO_PHOTO"           // Missing primary image
  | "NO_LISTING_COPY"    // Missing title or description
  | "NO_FITMENT"         // Missing fitment data
  | "NOT_SALEABLE"       // Part marked not saleable
  | "SOLD"               // Part already sold
  | "SCRAPPED"           // Part scrapped
  | "NO_PRODUCT"         // No product_id assigned
  | "NO_PRICE"           // No price set
  | "DRAFT_STATE"        // Still in draft state
  | "NEEDS_REVIEW";      // Flagged for review

/**
 * Pricing strategy used
 */
export type PricingStrategy =
  | "published"          // Use published_price
  | "estimated"          // Use estimated_sale_price
  | "cost_markup"        // Cost + markup
  | "manual";            // Manually set

/**
 * Projection input data
 */
export interface ProjectionInput {
  odooPart: OdooUsedPart;
  donorInfo?: {
    donorRef?: string;
    donorVin?: string;
  };
  imageUrls?: {
    primary?: string;
    additional?: string[];
  };
}

/**
 * Projection result
 */
export interface ProjectionResult {
  data: Prisma.UsedPartProjectionCreateInput;
  blockers: PublishBlocker[];
  isReady: boolean;
  checksums: {
    content: string;
    price: string;
    image: string;
  };
}

// =============================================================================
// CHECKSUM HELPERS
// =============================================================================

/**
 * Generate SHA-256 checksum for content change detection
 */
function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

/**
 * Generate content checksum from listing fields
 */
export function buildContentChecksum(part: OdooUsedPart): string {
  const content = JSON.stringify({
    title: part.listing_title || "",
    description: part.listing_description || "",
    conditionSummary: part.condition_summary || "",
    bulletPoints: part.bullet_points || "",
    buyerNotes: part.buyer_notes || "",
    conditionGrade: part.condition_grade || "",
    defectNotes: part.defect_notes || "",
    testingSummary: part.testing_summary || "",
  });
  return sha256(content);
}

/**
 * Generate price checksum
 */
export function buildPriceChecksum(part: OdooUsedPart): string {
  const price = JSON.stringify({
    estimated: part.estimated_sale_price || 0,
    published: part.published_price || 0,
    actual: part.actual_sale_price || 0,
    cost: part.cost_value || 0,
  });
  return sha256(price);
}

/**
 * Generate image checksum from image URLs or presence flags
 */
export function buildImageChecksum(part: OdooUsedPart, imageUrls?: { primary?: string; additional?: string[] }): string {
  const images = JSON.stringify({
    hasPhoto: part.has_primary_image || false,
    photoCount: part.photo_count || 0,
    primaryUrl: imageUrls?.primary || "",
    additionalUrls: imageUrls?.additional || [],
  });
  return sha256(images);
}

// =============================================================================
// BLOCKER DETECTION
// =============================================================================

/**
 * Compute publish blockers for a used part
 */
export function computePublishBlockers(part: OdooUsedPart): PublishBlocker[] {
  const blockers: PublishBlocker[] = [];

  // State blockers
  if (part.state === "scrapped") {
    blockers.push("SCRAPPED");
  }
  if (part.state === "sold") {
    blockers.push("SOLD");
  }
  if (part.state === "draft") {
    blockers.push("DRAFT_STATE");
  }

  // Saleable check
  if (part.is_saleable === false) {
    blockers.push("NOT_SALEABLE");
  }

  // Product check
  if (!part.product_id) {
    blockers.push("NO_PRODUCT");
  }

  // Photo check
  if (!part.has_primary_image && part.photo_count === 0) {
    blockers.push("NO_PHOTO");
  }

  // Listing copy check
  if (!part.has_listing_copy) {
    blockers.push("NO_LISTING_COPY");
  }

  // Fitment check (if applicable)
  if (part.is_missing_fitment) {
    blockers.push("NO_FITMENT");
  }

  // Price check - need at least one price
  if (!part.estimated_sale_price && !part.published_price) {
    blockers.push("NO_PRICE");
  }

  // Review flags
  if (part.internal_notes?.toLowerCase().includes("needs review")) {
    blockers.push("NEEDS_REVIEW");
  }

  return blockers;
}

// =============================================================================
// PRICING RESOLUTION
// =============================================================================

/**
 * Price candidate with source
 */
interface PriceCandidate {
  value: number;
  strategy: PricingStrategy;
  confidence: "high" | "medium" | "low";
}

/**
 * Get all price candidates for a part
 */
export function getPriceCandidates(part: OdooUsedPart): PriceCandidate[] {
  const candidates: PriceCandidate[] = [];

  // Published price - highest confidence
  if (part.published_price && part.published_price > 0) {
    candidates.push({
      value: part.published_price,
      strategy: "published",
      confidence: "high",
    });
  }

  // Estimated sale price - medium confidence
  if (part.estimated_sale_price && part.estimated_sale_price > 0) {
    candidates.push({
      value: part.estimated_sale_price,
      strategy: "estimated",
      confidence: "medium",
    });
  }

  // Cost + markup - low confidence fallback
  if (part.cost_value && part.cost_value > 0) {
    // Default 2x markup on cost
    candidates.push({
      value: part.cost_value * 2,
      strategy: "cost_markup",
      confidence: "low",
    });
  }

  return candidates;
}

/**
 * Resolve the best price to use
 */
export function resolvePrice(part: OdooUsedPart): { price: number | null; strategy: PricingStrategy | null } {
  const candidates = getPriceCandidates(part);

  if (!candidates.length) {
    return { price: null, strategy: null };
  }

  // Prefer highest confidence
  const sorted = candidates.sort((a, b) => {
    const order = { high: 0, medium: 1, low: 2 };
    return order[a.confidence] - order[b.confidence];
  });

  return {
    price: sorted[0].value,
    strategy: sorted[0].strategy,
  };
}

// =============================================================================
// CONTENT NORMALIZATION
// =============================================================================

/**
 * Build listing title from available fields
 */
export function buildListingTitle(part: OdooUsedPart): string {
  // Use explicit listing title if set
  if (part.listing_title?.trim()) {
    return part.listing_title.trim();
  }

  // Build from components
  const parts: string[] = [];

  if (part.platform_code) {
    parts.push(part.platform_code);
  }

  if (part.source_side) {
    const sideLabels: Record<string, string> = {
      left: "Left",
      right: "Right",
      front: "Front",
      rear: "Rear",
    };
    parts.push(sideLabels[part.source_side] || part.source_side);
  }

  // Get product name
  if (part.product_id) {
    const productName = Array.isArray(part.product_id)
      ? part.product_id[1]
      : undefined;
    if (productName) {
      // Remove platform prefix if already included
      let cleanName = productName;
      if (part.platform_code && cleanName.startsWith(part.platform_code)) {
        cleanName = cleanName.substring(part.platform_code.length).trim();
        if (cleanName.startsWith("-")) {
          cleanName = cleanName.substring(1).trim();
        }
      }
      if (cleanName) {
        parts.push(cleanName);
      }
    }
  }

  if (part.source_color && part.source_side) {
    // Include color for body/trim parts
    parts.push(`- ${part.source_color}`);
  }

  if (!parts.length && part.name) {
    return part.name;
  }

  return parts.join(" ") || "Used MINI Part";
}

/**
 * Parse bullet points from text (one per line)
 */
export function parseBulletPoints(text: string | undefined): string[] {
  if (!text?.trim()) return [];

  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/**
 * Normalize condition grade to display format
 */
export function normalizeConditionGrade(grade: string | undefined): string | undefined {
  if (!grade) return undefined;

  const normalized = grade.toLowerCase();
  const gradeMap: Record<string, string> = {
    a: "A - Excellent",
    b: "B - Good",
    c: "C - Fair",
    d: "D - Poor",
  };

  return gradeMap[normalized] || grade.toUpperCase();
}

// =============================================================================
// MAIN PROJECTION BUILDER
// =============================================================================

/**
 * Build a projection from an Odoo used part
 */
export function buildProjection(input: ProjectionInput): ProjectionResult {
  const { odooPart, donorInfo, imageUrls } = input;

  // Compute blockers
  const blockers = computePublishBlockers(odooPart);
  const isReady = blockers.length === 0;

  // Resolve price
  const { price, strategy } = resolvePrice(odooPart);

  // Determine sync status
  let syncStatus: UsedPartSyncStatus = "pending";
  if (odooPart.state === "sold") {
    syncStatus = "archived";
  } else if (odooPart.state === "scrapped") {
    syncStatus = "archived";
  } else if (isReady) {
    syncStatus = "ready";
  } else {
    syncStatus = "blocked";
  }

  // Build checksums
  const checksums = {
    content: buildContentChecksum(odooPart),
    price: buildPriceChecksum(odooPart),
    image: buildImageChecksum(odooPart, imageUrls),
  };

  // Extract Many2one IDs
  const donorVehicleId = Array.isArray(odooPart.donor_vehicle_id)
    ? odooPart.donor_vehicle_id[0]
    : odooPart.donor_vehicle_id;

  const productId = Array.isArray(odooPart.product_id)
    ? odooPart.product_id[0]
    : odooPart.product_id;

  // Build projection data
  const data: Prisma.UsedPartProjectionCreateInput = {
    // Odoo source reference
    odooUsedPartId: odooPart.id,
    odooUsedPartRef: odooPart.internal_part_id || `UP-${odooPart.id}`,
    odooProductId: productId || null,
    odooDonorVehicleId: donorVehicleId || null,

    // Sync status
    syncStatus,
    syncAttempts: 0,

    // Checksums
    contentChecksum: checksums.content,
    priceChecksum: checksums.price,
    imageChecksum: checksums.image,

    // Listing content
    title: buildListingTitle(odooPart),
    description: odooPart.listing_description || null,
    conditionSummary: odooPart.condition_summary || null,
    bulletPoints: parseBulletPoints(odooPart.bullet_points),
    buyerNotes: odooPart.buyer_notes || null,

    // Part identification
    partCode: odooPart.platform_code || null,
    partName: Array.isArray(odooPart.product_id)
      ? odooPart.product_id[1]
      : null,
    conditionGrade: odooPart.condition_grade || null,
    sourceSide: odooPart.source_side || null,

    // Donor vehicle metadata
    donorRef: donorInfo?.donorRef || null,
    donorVin: donorInfo?.donorVin || null,
    sourceYear: odooPart.source_year || null,
    sourceModel: odooPart.source_model || null,
    sourceTrim: odooPart.source_trim || null,
    sourceEngine: odooPart.source_engine || null,
    sourceColor: odooPart.source_color || null,
    platformCode: odooPart.platform_code || null,

    // Pricing
    estimatedPrice: odooPart.estimated_sale_price || null,
    publishedPrice: odooPart.published_price || null,
    actualPrice: price,
    costValue: odooPart.cost_value || null,
    pricingStrategy: strategy,

    // Stock/inventory
    serialNumber: odooPart.serial_name || null,
    binLocation: odooPart.location_id
      ? (Array.isArray(odooPart.location_id)
          ? odooPart.location_id[1]
          : String(odooPart.location_id))
      : null,
    qtyAvailable: odooPart.qty_available ?? 1,

    // Images
    primaryImageUrl: imageUrls?.primary || null,
    additionalImageUrls: imageUrls?.additional || [],

    // Listing readiness flags
    hasPhoto: odooPart.has_primary_image || (odooPart.photo_count || 0) > 0,
    hasListingCopy: odooPart.has_listing_copy || false,
    hasFitment: !odooPart.is_missing_fitment,
    isSaleable: odooPart.is_saleable ?? true,
    isListed: odooPart.is_listed || false,

    // Publish blockers
    publishBlockers: blockers,

    // Odoo state tracking
    odooState: odooPart.state || null,
    odooListingStatus: odooPart.listing_status || null,
    odooOperationalBucket: odooPart.operational_bucket || null,

    // Timestamps
    odooCreatedAt: odooPart.create_date
      ? new Date(odooPart.create_date)
      : null,
    odooUpdatedAt: odooPart.write_date
      ? new Date(odooPart.write_date)
      : null,
    projectedAt: new Date(),
  };

  return {
    data,
    blockers,
    isReady,
    checksums,
  };
}

/**
 * Check if a projection needs update based on checksums
 */
export function projectionNeedsUpdate(
  existing: { contentChecksum: string | null; priceChecksum: string | null; imageChecksum: string | null },
  newChecksums: { content: string; price: string; image: string }
): { needsUpdate: boolean; changes: string[] } {
  const changes: string[] = [];

  if (existing.contentChecksum !== newChecksums.content) {
    changes.push("content");
  }
  if (existing.priceChecksum !== newChecksums.price) {
    changes.push("price");
  }
  if (existing.imageChecksum !== newChecksums.image) {
    changes.push("image");
  }

  return {
    needsUpdate: changes.length > 0,
    changes,
  };
}

/**
 * Build update data for an existing projection
 */
export function buildProjectionUpdate(
  input: ProjectionInput
): Prisma.UsedPartProjectionUpdateInput {
  const result = buildProjection(input);

  // Remove ID-related fields that shouldn't be updated
  const { odooUsedPartId, ...updateData } = result.data as any;

  return {
    ...updateData,
    updatedAt: new Date(),
  };
}
