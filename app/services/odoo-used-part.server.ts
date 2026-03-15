/**
 * Odoo Used Part API Client
 *
 * Handles mini.used.part operations for the projection layer.
 * Extends the base Odoo client pattern to fetch used parts
 * with all fields needed for Shopify listing projection.
 */

import { OdooFleetClient, type OdooConfig } from "./odoo-fleet.server";

// =============================================================================
// INTERFACES
// =============================================================================

/**
 * Full used part record from Odoo mini.used.part model
 * Includes all fields needed for Shopify projection
 */
export interface OdooUsedPart {
  id: number;
  name?: string;
  active?: boolean;

  // Core identity
  internal_part_id?: string;
  serial_name?: string;

  // Relationships (Many2one returns [id, name])
  donor_vehicle_id?: number | [number, string];
  dismantle_plan_line_id?: number | [number, string];
  product_id?: number | [number, string];
  product_tmpl_id?: number | [number, string];
  location_id?: number | [number, string];
  company_id?: number | [number, string];
  stock_lot_id?: number | [number, string];

  // State machine
  state?: 'draft' | 'harvested' | 'cleaning' | 'testing' | 'ready' |
          'listed' | 'reserved' | 'sold' | 'core' | 'scrapped';
  workflow_location_key?: string;

  // Condition grading
  condition_grade?: 'a' | 'b' | 'c' | 'd';

  // Boolean flags
  is_saleable?: boolean;
  is_tested?: boolean;
  is_listed?: boolean;
  has_stock_unit?: boolean;

  // Images (base64 encoded in Odoo)
  image_1920?: string | false;
  image_2?: string | false;
  image_3?: string | false;
  image_4?: string | false;
  photo_count?: number;

  // Listing content
  listing_title?: string;
  listing_subtitle?: string;
  listing_description?: string; // HTML
  bullet_points?: string;
  buyer_notes?: string;
  condition_summary?: string;
  defect_notes?: string;
  missing_hardware_notes?: string;
  testing_summary?: string;

  // Listing status
  listing_status?: 'not_ready' | 'draft' | 'ready' | 'published' | 'archived';
  publish_channel?: 'shopify' | 'internal' | 'other';
  publish_reference?: string;
  publish_last_at?: string;
  published_price?: number;

  // Listing readiness (computed)
  has_primary_image?: boolean;
  has_listing_copy?: boolean;
  is_listing_ready?: boolean;
  is_missing_listing_content?: boolean;
  is_missing_fitment?: boolean;
  is_ready_to_publish?: boolean;
  days_since_create?: number;
  operational_bucket?: 'new_harvest' | 'needs_listing' | 'ready_to_list' |
                       'listed' | 'sold' | 'stale' | 'scrapped';

  // Donor vehicle metadata
  platform_code?: string;
  source_year?: number;
  source_model?: string;
  source_trim?: string;
  source_engine?: string;
  source_color?: string;
  source_side?: 'left' | 'right' | 'front' | 'rear';

  // Pricing
  cost_value?: number;
  estimated_sale_price?: number;
  actual_sale_price?: number;

  // Stock
  qty_available?: number;

  // Notes
  notes?: string;
  internal_notes?: string;

  // Timestamps
  create_date?: string;
  write_date?: string;
}

/**
 * Simplified summary for list views
 */
export interface OdooUsedPartSummary {
  id: number;
  name?: string;
  internal_part_id?: string;
  state?: string;
  listing_status?: string;
  operational_bucket?: string;
  platform_code?: string;
  condition_grade?: string;
  is_saleable?: boolean;
  is_listing_ready?: boolean;
  estimated_sale_price?: number;
  photo_count?: number;
  write_date?: string;
}

/**
 * Filter options for listing used parts
 */
export interface UsedPartListOptions {
  // Pagination
  limit?: number;
  offset?: number;

  // Filters
  state?: string | string[];
  listingStatus?: string | string[];
  operationalBucket?: string | string[];
  platformCode?: string;
  donorVehicleId?: number;
  isSaleable?: boolean;
  isListingReady?: boolean;

  // Modified since (for incremental sync)
  modifiedSince?: Date;

  // Field selection
  fields?: string[];
}

/**
 * Result wrapper with pagination info
 */
export interface OdooUsedPartListResult<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

// =============================================================================
// FIELD DEFINITIONS
// =============================================================================

/**
 * All fields needed for full projection
 */
const FULL_PROJECTION_FIELDS = [
  // Core identity
  "id", "name", "active", "internal_part_id", "serial_name",

  // Relationships
  "donor_vehicle_id", "dismantle_plan_line_id", "product_id",
  "product_tmpl_id", "location_id", "company_id", "stock_lot_id",

  // State
  "state", "workflow_location_key",

  // Condition
  "condition_grade",

  // Flags
  "is_saleable", "is_tested", "is_listed", "has_stock_unit",

  // Images - we fetch presence flags, not actual image data
  "photo_count",

  // Listing content
  "listing_title", "listing_subtitle", "listing_description",
  "bullet_points", "buyer_notes", "condition_summary",
  "defect_notes", "missing_hardware_notes", "testing_summary",

  // Listing status
  "listing_status", "publish_channel", "publish_reference",
  "publish_last_at", "published_price",

  // Listing readiness
  "has_primary_image", "has_listing_copy", "is_listing_ready",
  "is_missing_listing_content", "is_missing_fitment",
  "is_ready_to_publish", "days_since_create", "operational_bucket",

  // Donor metadata
  "platform_code", "source_year", "source_model", "source_trim",
  "source_engine", "source_color", "source_side",

  // Pricing
  "cost_value", "estimated_sale_price", "actual_sale_price",

  // Stock
  "qty_available",

  // Notes
  "notes", "internal_notes",

  // Timestamps
  "create_date", "write_date",
];

/**
 * Minimal fields for list/summary views
 */
const SUMMARY_FIELDS = [
  "id", "name", "internal_part_id", "state", "listing_status",
  "operational_bucket", "platform_code", "condition_grade",
  "is_saleable", "is_listing_ready", "estimated_sale_price",
  "photo_count", "write_date",
];

// =============================================================================
// CLIENT CLASS
// =============================================================================

export class OdooUsedPartClient extends OdooFleetClient {
  private static readonly MODEL = "mini.used.part";

  constructor(config: OdooConfig) {
    super(config);
  }

  // ===========================================================================
  // LIST OPERATIONS
  // ===========================================================================

  /**
   * List used parts with filters and pagination
   */
  async listUsedParts(options: UsedPartListOptions = {}): Promise<OdooUsedPartListResult<OdooUsedPartSummary>> {
    const {
      limit = 100,
      offset = 0,
      state,
      listingStatus,
      operationalBucket,
      platformCode,
      donorVehicleId,
      isSaleable,
      isListingReady,
      modifiedSince,
      fields = SUMMARY_FIELDS,
    } = options;

    // Build domain
    const domain: any[] = [];

    if (state) {
      if (Array.isArray(state)) {
        domain.push(["state", "in", state]);
      } else {
        domain.push(["state", "=", state]);
      }
    }

    if (listingStatus) {
      if (Array.isArray(listingStatus)) {
        domain.push(["listing_status", "in", listingStatus]);
      } else {
        domain.push(["listing_status", "=", listingStatus]);
      }
    }

    if (operationalBucket) {
      if (Array.isArray(operationalBucket)) {
        domain.push(["operational_bucket", "in", operationalBucket]);
      } else {
        domain.push(["operational_bucket", "=", operationalBucket]);
      }
    }

    if (platformCode) {
      domain.push(["platform_code", "=", platformCode]);
    }

    if (donorVehicleId) {
      domain.push(["donor_vehicle_id", "=", donorVehicleId]);
    }

    if (isSaleable !== undefined) {
      domain.push(["is_saleable", "=", isSaleable]);
    }

    if (isListingReady !== undefined) {
      domain.push(["is_listing_ready", "=", isListingReady]);
    }

    if (modifiedSince) {
      domain.push(["write_date", ">=", modifiedSince.toISOString()]);
    }

    // Get total count
    const total = await this.execute(OdooUsedPartClient.MODEL, "search_count", [domain]);

    // Get items
    const items = await this.execute(OdooUsedPartClient.MODEL, "search_read", [domain], {
      fields,
      limit,
      offset,
      order: "write_date desc",
    });

    return {
      items: items || [],
      total,
      limit,
      offset,
      hasMore: offset + (items?.length || 0) < total,
    };
  }

  /**
   * List used parts ready for Shopify sync
   * Filters to saleable parts with listing content ready
   */
  async listSyncCandidates(options: {
    limit?: number;
    offset?: number;
    platformCode?: string;
    modifiedSince?: Date;
  } = {}): Promise<OdooUsedPartListResult<OdooUsedPartSummary>> {
    return this.listUsedParts({
      ...options,
      state: ["ready", "listed"],
      isSaleable: true,
      isListingReady: true,
    });
  }

  /**
   * List parts that need attention (missing content, stale, etc.)
   */
  async listBacklog(bucket: string, options: {
    limit?: number;
    offset?: number;
  } = {}): Promise<OdooUsedPartListResult<OdooUsedPartSummary>> {
    return this.listUsedParts({
      ...options,
      operationalBucket: bucket,
    });
  }

  // ===========================================================================
  // SINGLE RECORD OPERATIONS
  // ===========================================================================

  /**
   * Get a single used part by ID with full projection fields
   */
  async getUsedPart(id: number): Promise<OdooUsedPart | null> {
    const parts = await this.execute(OdooUsedPartClient.MODEL, "search_read", [
      [["id", "=", id]]
    ], {
      fields: FULL_PROJECTION_FIELDS,
      limit: 1,
    });

    return parts?.[0] || null;
  }

  /**
   * Get a used part by internal_part_id
   */
  async getUsedPartByRef(ref: string): Promise<OdooUsedPart | null> {
    const parts = await this.execute(OdooUsedPartClient.MODEL, "search_read", [
      [["internal_part_id", "=", ref]]
    ], {
      fields: FULL_PROJECTION_FIELDS,
      limit: 1,
    });

    return parts?.[0] || null;
  }

  /**
   * Get multiple used parts by IDs
   */
  async getUsedParts(ids: number[]): Promise<OdooUsedPart[]> {
    if (!ids.length) return [];

    const parts = await this.execute(OdooUsedPartClient.MODEL, "search_read", [
      [["id", "in", ids]]
    ], {
      fields: FULL_PROJECTION_FIELDS,
    });

    return parts || [];
  }

  /**
   * Get image data for a used part
   * Images in Odoo are base64 encoded
   */
  async getUsedPartImages(id: number): Promise<{
    primary?: string;
    image2?: string;
    image3?: string;
    image4?: string;
  }> {
    const parts = await this.execute(OdooUsedPartClient.MODEL, "search_read", [
      [["id", "=", id]]
    ], {
      fields: ["image_1920", "image_2", "image_3", "image_4"],
      limit: 1,
    });

    if (!parts?.length) return {};

    const part = parts[0];
    return {
      primary: part.image_1920 || undefined,
      image2: part.image_2 || undefined,
      image3: part.image_3 || undefined,
      image4: part.image_4 || undefined,
    };
  }

  // ===========================================================================
  // SYNC STATUS UPDATES
  // ===========================================================================

  /**
   * Update publish reference after successful Shopify sync
   */
  async updatePublishReference(id: number, data: {
    publishReference: string;
    publishedPrice?: number;
  }): Promise<boolean> {
    return this.execute(OdooUsedPartClient.MODEL, "write", [[id], {
      publish_reference: data.publishReference,
      publish_last_at: new Date().toISOString(),
      listing_status: "published",
      is_listed: true,
      ...(data.publishedPrice !== undefined ? { published_price: data.publishedPrice } : {}),
    }]);
  }

  /**
   * Mark part as listed in Shopify
   */
  async markAsListed(id: number, shopifyProductId: string): Promise<boolean> {
    return this.execute(OdooUsedPartClient.MODEL, "write", [[id], {
      publish_reference: shopifyProductId,
      publish_channel: "shopify",
      publish_last_at: new Date().toISOString(),
      listing_status: "published",
      is_listed: true,
    }]);
  }

  /**
   * Clear publish reference (e.g., on Shopify product deletion)
   */
  async clearPublishReference(id: number): Promise<boolean> {
    return this.execute(OdooUsedPartClient.MODEL, "write", [[id], {
      publish_reference: false,
      listing_status: "ready",
      is_listed: false,
    }]);
  }

  // ===========================================================================
  // BATCH OPERATIONS
  // ===========================================================================

  /**
   * Get IDs of parts modified since a given date
   * Useful for incremental sync
   */
  async getModifiedIds(since: Date, limit = 1000): Promise<number[]> {
    const ids = await this.execute(OdooUsedPartClient.MODEL, "search", [
      [["write_date", ">=", since.toISOString()]]
    ], {
      limit,
      order: "write_date asc",
    });

    return ids || [];
  }

  /**
   * Get count of parts by state
   */
  async getStateCounts(): Promise<Record<string, number>> {
    const states = ["draft", "harvested", "cleaning", "testing", "ready",
                    "listed", "reserved", "sold", "core", "scrapped"];
    const counts: Record<string, number> = {};

    for (const state of states) {
      counts[state] = await this.execute(OdooUsedPartClient.MODEL, "search_count", [
        [["state", "=", state]]
      ]);
    }

    return counts;
  }

  /**
   * Get count of parts by operational bucket
   */
  async getBucketCounts(): Promise<Record<string, number>> {
    const buckets = ["new_harvest", "needs_listing", "ready_to_list",
                     "listed", "sold", "stale", "scrapped"];
    const counts: Record<string, number> = {};

    for (const bucket of buckets) {
      counts[bucket] = await this.execute(OdooUsedPartClient.MODEL, "search_count", [
        [["operational_bucket", "=", bucket]]
      ]);
    }

    return counts;
  }
}

// =============================================================================
// FACTORY
// =============================================================================

/**
 * Create Used Part client from environment or settings
 */
export function createOdooUsedPartClient(config?: Partial<OdooConfig>): OdooUsedPartClient {
  return new OdooUsedPartClient({
    url: config?.url || process.env.ODOO_URL || "",
    db: config?.db || process.env.ODOO_DB || "",
    username: config?.username || process.env.ODOO_USER || "",
    apiKey: config?.apiKey || process.env.ODOO_API_KEY || "",
  });
}
