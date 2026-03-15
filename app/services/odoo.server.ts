/**
 * Odoo XML-RPC Client for Inventory Sync
 *
 * This service handles communication with Odoo ERP via XML-RPC protocol.
 * It supports authentication, product sync, and inventory level updates.
 */

interface OdooConfig {
  url: string;
  db: string;
  username: string;
  apiKey: string;
}

interface OdooProduct {
  id: number;
  name: string;
  default_code: string; // SKU
  qty_available: number;
  list_price: number;
  barcode?: string;
}

interface SyncResult {
  success: boolean;
  synced: number;
  errors: string[];
  details: Array<{
    shopifyId: string;
    odooId?: number;
    action: "created" | "updated" | "skipped" | "error";
    message?: string;
  }>;
}

export class OdooClient {
  private config: OdooConfig;
  private uid: number | null = null;

  constructor(config: OdooConfig) {
    this.config = config;
  }

  /**
   * Authenticate with Odoo and get user ID
   */
  async authenticate(): Promise<number> {
    const response = await fetch(`${this.config.url}/xmlrpc/2/common`, {
      method: "POST",
      headers: {
        "Content-Type": "application/xml",
      },
      body: this.buildXmlRpcRequest("authenticate", [
        this.config.db,
        this.config.username,
        this.config.apiKey,
        {},
      ]),
    });

    const text = await response.text();
    const uid = this.parseXmlRpcResponse(text);

    if (!uid || uid === false) {
      throw new Error("Odoo authentication failed");
    }

    this.uid = uid;
    return uid;
  }

  /**
   * Test connection to Odoo
   */
  async testConnection(): Promise<{ success: boolean; message: string }> {
    try {
      await this.authenticate();
      return { success: true, message: "Successfully connected to Odoo" };
    } catch (error) {
      return {
        success: false,
        message: error instanceof Error ? error.message : "Connection failed",
      };
    }
  }

  /**
   * Fetch products from Odoo
   */
  async getProducts(limit = 100, offset = 0): Promise<OdooProduct[]> {
    if (!this.uid) {
      await this.authenticate();
    }

    const response = await fetch(`${this.config.url}/xmlrpc/2/object`, {
      method: "POST",
      headers: {
        "Content-Type": "application/xml",
      },
      body: this.buildXmlRpcRequest("execute_kw", [
        this.config.db,
        this.uid,
        this.config.apiKey,
        "product.product",
        "search_read",
        [[]],
        {
          fields: ["id", "name", "default_code", "qty_available", "list_price", "barcode"],
          limit,
          offset,
        },
      ]),
    });

    const text = await response.text();
    return this.parseXmlRpcResponse(text) || [];
  }

  /**
   * Search product by SKU
   */
  async findProductBySku(sku: string): Promise<OdooProduct | null> {
    if (!this.uid) {
      await this.authenticate();
    }

    const response = await fetch(`${this.config.url}/xmlrpc/2/object`, {
      method: "POST",
      headers: {
        "Content-Type": "application/xml",
      },
      body: this.buildXmlRpcRequest("execute_kw", [
        this.config.db,
        this.uid,
        this.config.apiKey,
        "product.product",
        "search_read",
        [[["default_code", "=", sku]]],
        {
          fields: ["id", "name", "default_code", "qty_available", "list_price", "barcode"],
          limit: 1,
        },
      ]),
    });

    const text = await response.text();
    const products = this.parseXmlRpcResponse(text) || [];
    return products[0] || null;
  }

  /**
   * Update inventory quantity in Odoo
   */
  async updateInventory(productId: number, quantity: number, locationId?: number): Promise<boolean> {
    if (!this.uid) {
      await this.authenticate();
    }

    // Create stock quant or update existing
    const response = await fetch(`${this.config.url}/xmlrpc/2/object`, {
      method: "POST",
      headers: {
        "Content-Type": "application/xml",
      },
      body: this.buildXmlRpcRequest("execute_kw", [
        this.config.db,
        this.uid,
        this.config.apiKey,
        "stock.quant",
        "create",
        [{
          product_id: productId,
          inventory_quantity: quantity,
          location_id: locationId || 8, // Default stock location
        }],
      ]),
    });

    const text = await response.text();
    const result = this.parseXmlRpcResponse(text);
    return !!result;
  }

  /**
   * Sync products between Shopify and Odoo
   */
  async syncProducts(shopifyProducts: any[]): Promise<SyncResult> {
    const result: SyncResult = {
      success: true,
      synced: 0,
      errors: [],
      details: [],
    };

    if (!this.uid) {
      await this.authenticate();
    }

    for (const product of shopifyProducts) {
      for (const variant of product.node.variants.edges) {
        const sku = variant.node.sku;
        if (!sku) {
          result.details.push({
            shopifyId: variant.node.id,
            action: "skipped",
            message: "No SKU",
          });
          continue;
        }

        try {
          const odooProduct = await this.findProductBySku(sku);

          if (odooProduct) {
            result.details.push({
              shopifyId: variant.node.id,
              odooId: odooProduct.id,
              action: "updated",
              message: `Matched SKU ${sku}`,
            });
            result.synced++;
          } else {
            result.details.push({
              shopifyId: variant.node.id,
              action: "skipped",
              message: `SKU ${sku} not found in Odoo`,
            });
          }
        } catch (error) {
          result.errors.push(`Failed to sync ${sku}: ${error}`);
          result.details.push({
            shopifyId: variant.node.id,
            action: "error",
            message: error instanceof Error ? error.message : "Unknown error",
          });
          result.success = false;
        }
      }
    }

    return result;
  }

  // Helper: Build XML-RPC request
  private buildXmlRpcRequest(method: string, params: any[]): string {
    const paramXml = params.map((p) => this.valueToXml(p)).join("");
    return `<?xml version="1.0"?>
<methodCall>
  <methodName>${method}</methodName>
  <params>${paramXml}</params>
</methodCall>`;
  }

  // Helper: Convert value to XML-RPC format
  private valueToXml(value: any): string {
    if (value === null || value === undefined) {
      return "<param><value><boolean>0</boolean></value></param>";
    }
    if (typeof value === "string") {
      return `<param><value><string>${this.escapeXml(value)}</string></value></param>`;
    }
    if (typeof value === "number") {
      if (Number.isInteger(value)) {
        return `<param><value><int>${value}</int></value></param>`;
      }
      return `<param><value><double>${value}</double></value></param>`;
    }
    if (typeof value === "boolean") {
      return `<param><value><boolean>${value ? 1 : 0}</boolean></value></param>`;
    }
    if (Array.isArray(value)) {
      const items = value.map((v) => `<value>${this.valueToXmlInner(v)}</value>`).join("");
      return `<param><value><array><data>${items}</data></array></value></param>`;
    }
    if (typeof value === "object") {
      const members = Object.entries(value)
        .map(([k, v]) => `<member><name>${k}</name><value>${this.valueToXmlInner(v)}</value></member>`)
        .join("");
      return `<param><value><struct>${members}</struct></value></param>`;
    }
    return `<param><value><string>${value}</string></value></param>`;
  }

  private valueToXmlInner(value: any): string {
    if (value === null || value === undefined) {
      return "<boolean>0</boolean>";
    }
    if (typeof value === "string") {
      return `<string>${this.escapeXml(value)}</string>`;
    }
    if (typeof value === "number") {
      return Number.isInteger(value) ? `<int>${value}</int>` : `<double>${value}</double>`;
    }
    if (typeof value === "boolean") {
      return `<boolean>${value ? 1 : 0}</boolean>`;
    }
    if (Array.isArray(value)) {
      const items = value.map((v) => `<value>${this.valueToXmlInner(v)}</value>`).join("");
      return `<array><data>${items}</data></array>`;
    }
    if (typeof value === "object") {
      const members = Object.entries(value)
        .map(([k, v]) => `<member><name>${k}</name><value>${this.valueToXmlInner(v)}</value></member>`)
        .join("");
      return `<struct>${members}</struct>`;
    }
    return `<string>${value}</string>`;
  }

  private escapeXml(str: string): string {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  // Helper: Parse XML-RPC response (simplified parser)
  private parseXmlRpcResponse(xml: string): any {
    // Extract value content - this is a simplified parser
    // For production, use a proper XML parser like fast-xml-parser
    const valueMatch = xml.match(/<value>([\s\S]*?)<\/value>/);
    if (!valueMatch) return null;

    const content = valueMatch[1];

    // Handle different types
    if (content.includes("<int>")) {
      const match = content.match(/<int>(\d+)<\/int>/);
      return match ? parseInt(match[1], 10) : null;
    }
    if (content.includes("<boolean>")) {
      const match = content.match(/<boolean>([01])<\/boolean>/);
      return match ? match[1] === "1" : null;
    }
    if (content.includes("<string>")) {
      const match = content.match(/<string>([\s\S]*?)<\/string>/);
      return match ? match[1] : null;
    }
    if (content.includes("<array>")) {
      // Simplified array parsing
      const items: any[] = [];
      const itemMatches = content.matchAll(/<value>([\s\S]*?)<\/value>/g);
      for (const itemMatch of itemMatches) {
        items.push(this.parseXmlRpcResponse(`<value>${itemMatch[1]}</value>`));
      }
      return items;
    }

    return content;
  }
}

/**
 * Create Odoo client from database settings
 */
export async function createOdooClient(settings: {
  odooUrl: string;
  odooDb: string;
  odooUser: string;
  odooApiKey: string;
}): Promise<OdooClient> {
  return new OdooClient({
    url: settings.odooUrl,
    db: settings.odooDb,
    username: settings.odooUser,
    apiKey: settings.odooApiKey,
  });
}
