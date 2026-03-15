/**
 * Shopify Admin API Client
 *
 * Direct API calls for inventory management, product sync, etc.
 * Uses the Admin API access token for server-to-server communication.
 */

export interface ShopifyConfig {
  storeUrl: string;
  accessToken: string;
  apiVersion?: string;
}

export interface ShopifyProduct {
  id?: number;
  title?: string;
  body_html?: string;
  vendor?: string;
  product_type?: string;
  handle?: string;
  status?: 'active' | 'archived' | 'draft';
  tags?: string;
  variants?: ShopifyVariant[];
  images?: ShopifyImage[];
  options?: ShopifyOption[];
}

export interface ShopifyVariant {
  id?: number;
  product_id?: number;
  title?: string;
  sku?: string;
  price?: string;
  compare_at_price?: string;
  inventory_item_id?: number;
  inventory_quantity?: number;
  inventory_management?: 'shopify' | null;
  inventory_policy?: 'deny' | 'continue';
  barcode?: string;
  weight?: number;
  weight_unit?: 'kg' | 'g' | 'lb' | 'oz';
  option1?: string;
  option2?: string;
  option3?: string;
}

export interface ShopifyImage {
  id?: number;
  src?: string;
  alt?: string;
  position?: number;
}

export interface ShopifyOption {
  id?: number;
  name?: string;
  position?: number;
  values?: string[];
}

export interface ShopifyLocation {
  id: number;
  name: string;
  address1?: string;
  city?: string;
  province?: string;
  country?: string;
  active: boolean;
}

export interface ShopifyInventoryLevel {
  inventory_item_id: number;
  location_id: number;
  available: number;
}

export class ShopifyApiClient {
  private config: ShopifyConfig;
  private baseUrl: string;

  constructor(config: ShopifyConfig) {
    this.config = config;
    const version = config.apiVersion || '2024-01';
    // Handle both with and without https://
    const storeUrl = config.storeUrl.replace(/^https?:\/\//, '');
    this.baseUrl = `https://${storeUrl}/admin/api/${version}`;
  }

  private async request<T>(
    endpoint: string,
    options: {
      method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
      body?: any;
    } = {}
  ): Promise<T> {
    const { method = 'GET', body } = options;

    const response = await fetch(`${this.baseUrl}${endpoint}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': this.config.accessToken,
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Shopify API error (${response.status}): ${errorText}`);
    }

    return response.json();
  }

  // ==================== Products ====================

  /**
   * Get all products
   */
  async getProducts(options: {
    limit?: number;
    since_id?: number;
    status?: 'active' | 'archived' | 'draft';
    product_type?: string;
    vendor?: string;
  } = {}): Promise<ShopifyProduct[]> {
    const params = new URLSearchParams();
    if (options.limit) params.append('limit', options.limit.toString());
    if (options.since_id) params.append('since_id', options.since_id.toString());
    if (options.status) params.append('status', options.status);
    if (options.product_type) params.append('product_type', options.product_type);
    if (options.vendor) params.append('vendor', options.vendor);

    const query = params.toString() ? `?${params.toString()}` : '';
    const response = await this.request<{ products: ShopifyProduct[] }>(`/products.json${query}`);
    return response.products;
  }

  /**
   * Get a single product
   */
  async getProduct(id: number): Promise<ShopifyProduct> {
    const response = await this.request<{ product: ShopifyProduct }>(`/products/${id}.json`);
    return response.product;
  }

  /**
   * Create a product
   */
  async createProduct(product: ShopifyProduct): Promise<ShopifyProduct> {
    const response = await this.request<{ product: ShopifyProduct }>('/products.json', {
      method: 'POST',
      body: { product },
    });
    return response.product;
  }

  /**
   * Update a product
   */
  async updateProduct(id: number, product: Partial<ShopifyProduct>): Promise<ShopifyProduct> {
    const response = await this.request<{ product: ShopifyProduct }>(`/products/${id}.json`, {
      method: 'PUT',
      body: { product },
    });
    return response.product;
  }

  /**
   * Delete a product
   */
  async deleteProduct(id: number): Promise<void> {
    await this.request(`/products/${id}.json`, { method: 'DELETE' });
  }

  // ==================== Variants ====================

  /**
   * Get variants for a product
   */
  async getVariants(productId: number): Promise<ShopifyVariant[]> {
    const response = await this.request<{ variants: ShopifyVariant[] }>(
      `/products/${productId}/variants.json`
    );
    return response.variants;
  }

  /**
   * Create a variant
   */
  async createVariant(productId: number, variant: ShopifyVariant): Promise<ShopifyVariant> {
    const response = await this.request<{ variant: ShopifyVariant }>(
      `/products/${productId}/variants.json`,
      {
        method: 'POST',
        body: { variant },
      }
    );
    return response.variant;
  }

  /**
   * Update a variant
   */
  async updateVariant(id: number, variant: Partial<ShopifyVariant>): Promise<ShopifyVariant> {
    const response = await this.request<{ variant: ShopifyVariant }>(`/variants/${id}.json`, {
      method: 'PUT',
      body: { variant },
    });
    return response.variant;
  }

  // ==================== Inventory ====================

  /**
   * Get inventory locations
   */
  async getLocations(): Promise<ShopifyLocation[]> {
    const response = await this.request<{ locations: ShopifyLocation[] }>('/locations.json');
    return response.locations;
  }

  /**
   * Get inventory levels for a location
   */
  async getInventoryLevels(locationId: number): Promise<ShopifyInventoryLevel[]> {
    const response = await this.request<{ inventory_levels: ShopifyInventoryLevel[] }>(
      `/inventory_levels.json?location_ids=${locationId}`
    );
    return response.inventory_levels;
  }

  /**
   * Set inventory level
   */
  async setInventoryLevel(
    inventoryItemId: number,
    locationId: number,
    available: number
  ): Promise<ShopifyInventoryLevel> {
    const response = await this.request<{ inventory_level: ShopifyInventoryLevel }>(
      '/inventory_levels/set.json',
      {
        method: 'POST',
        body: {
          location_id: locationId,
          inventory_item_id: inventoryItemId,
          available,
        },
      }
    );
    return response.inventory_level;
  }

  /**
   * Adjust inventory level (add or subtract)
   */
  async adjustInventoryLevel(
    inventoryItemId: number,
    locationId: number,
    adjustment: number
  ): Promise<ShopifyInventoryLevel> {
    const response = await this.request<{ inventory_level: ShopifyInventoryLevel }>(
      '/inventory_levels/adjust.json',
      {
        method: 'POST',
        body: {
          location_id: locationId,
          inventory_item_id: inventoryItemId,
          available_adjustment: adjustment,
        },
      }
    );
    return response.inventory_level;
  }

  // ==================== Used Parts Sync ====================

  /**
   * Create a product for a harvested part from Odoo
   *
   * @param part - Part data from Odoo (stock.lot with custom fields)
   * @param options - Additional options
   */
  async createPartProduct(
    part: {
      serial: string;
      productName: string;
      condition: string;
      price: number;
      donorId?: string;
      platform?: string;
      year?: number;
      color?: string;
      category?: string;
      notes?: string;
    },
    options: {
      locationId?: number;
      status?: 'active' | 'draft';
    } = {}
  ): Promise<ShopifyProduct> {
    // Build title: "2015 R56 Hood - Grade A - MINI-2026-00014-HOOD-01"
    const titleParts = [];
    if (part.year) titleParts.push(part.year.toString());
    if (part.platform) titleParts.push(part.platform);
    titleParts.push(part.productName);
    titleParts.push(`Grade ${part.condition}`);
    titleParts.push(part.serial);

    const title = titleParts.join(' - ');

    // Build description
    const descriptionParts = [
      `<p><strong>Condition:</strong> Grade ${part.condition}</p>`,
      `<p><strong>Serial:</strong> ${part.serial}</p>`,
    ];
    if (part.donorId) descriptionParts.push(`<p><strong>Donor Vehicle:</strong> ${part.donorId}</p>`);
    if (part.platform) descriptionParts.push(`<p><strong>Platform:</strong> ${part.platform}</p>`);
    if (part.year) descriptionParts.push(`<p><strong>Year:</strong> ${part.year}</p>`);
    if (part.color) descriptionParts.push(`<p><strong>Color:</strong> ${part.color}</p>`);
    if (part.notes) descriptionParts.push(`<p><strong>Notes:</strong> ${part.notes}</p>`);

    // Build tags
    const tags = ['used-part', 'mini'];
    if (part.platform) tags.push(part.platform.toLowerCase());
    if (part.condition) tags.push(`grade-${part.condition.toLowerCase()}`);
    if (part.category) tags.push(part.category.toLowerCase());
    if (part.year) tags.push(part.year.toString());

    const product: ShopifyProduct = {
      title,
      body_html: descriptionParts.join('\n'),
      vendor: 'Auto Dismantler Parts',
      product_type: part.category || 'Used Auto Parts',
      tags: tags.join(', '),
      status: options.status || 'draft',
      variants: [
        {
          sku: part.serial,
          price: part.price.toFixed(2),
          inventory_management: 'shopify',
          inventory_policy: 'deny',
          inventory_quantity: 1, // Single unique part
        },
      ],
    };

    const created = await this.createProduct(product);

    // Set inventory at location if specified
    if (options.locationId && created.variants?.[0]?.inventory_item_id) {
      await this.setInventoryLevel(
        created.variants[0].inventory_item_id,
        options.locationId,
        1
      );
    }

    return created;
  }

  /**
   * Mark a part as sold (set inventory to 0)
   */
  async markPartSold(variantId: number, locationId: number): Promise<void> {
    const variant = await this.request<{ variant: ShopifyVariant }>(`/variants/${variantId}.json`);
    if (variant.variant.inventory_item_id) {
      await this.setInventoryLevel(variant.variant.inventory_item_id, locationId, 0);
    }
  }
}

/**
 * Create Shopify client from environment
 */
export function createShopifyClient(config?: Partial<ShopifyConfig>): ShopifyApiClient {
  return new ShopifyApiClient({
    storeUrl: config?.storeUrl || process.env.SHOPIFY_STORE_URL || '',
    accessToken: config?.accessToken || process.env.SHOPIFY_ADMIN_API_TOKEN || '',
    apiVersion: config?.apiVersion || '2024-01',
  });
}
