/**
 * Environment Configuration
 *
 * Centralized environment variable parsing and validation.
 * AI configuration is optional - routes fail gracefully if not configured.
 */

function parseBoolean(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined || value === "") return defaultValue;
  return value.toLowerCase() === "true" || value === "1";
}

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Required environment variable ${key} is not set`);
  }
  return value;
}

function optionalEnv(key: string, defaultValue: string = ""): string {
  return process.env[key] || defaultValue;
}

// =============================================================================
// Database Configuration
// =============================================================================

export const databaseUrl = process.env.DATABASE_URL || "";
export const databaseUrlUnpooled = process.env.DATABASE_URL_UNPOOLED || "";

// =============================================================================
// Shopify Configuration
// =============================================================================

export const shopifyApiKey = process.env.SHOPIFY_API_KEY || "";
export const shopifyApiSecret = process.env.SHOPIFY_API_SECRET || "";
export const shopifyAppUrl = process.env.SHOPIFY_APP_URL || "";
export const shopifyScopes = process.env.SCOPES || "read_products,write_products";
export const shopifyAdminApiVersion = optionalEnv("SHOPIFY_ADMIN_API_VERSION", "2024-10");
export const shopifyPublishEnabled = parseBoolean(
  process.env.SHOPIFY_PUBLISH_ENABLED,
  false
);

/**
 * Check if Shopify publish is enabled
 */
export function isShopifyPublishEnabled(): boolean {
  return shopifyPublishEnabled;
}

/**
 * Shopify publish configuration summary
 */
export function getShopifyPublishConfigSummary(): {
  enabled: boolean;
  apiVersion: string;
} {
  return {
    enabled: shopifyPublishEnabled,
    apiVersion: shopifyAdminApiVersion,
  };
}

// =============================================================================
// Odoo Configuration
// =============================================================================

export const odooUrl = process.env.ODOO_URL || "";
export const odooDb = process.env.ODOO_DB || "";
export const odooUser = process.env.ODOO_USER || "";
export const odooApiKey = process.env.ODOO_API_KEY || "";

// =============================================================================
// AI Configuration (Optional)
// =============================================================================

export const aiGenerationEnabled = parseBoolean(
  process.env.AI_GENERATION_ENABLED,
  false
);

export const aiProvider = optionalEnv("AI_PROVIDER", "openai");
export const aiModel = optionalEnv("AI_MODEL", "gpt-4o-mini");
export const aiPromptVersion = optionalEnv("AI_LISTING_PROMPT_VERSION", "1.0.0");
export const openaiApiKey = optionalEnv("OPENAI_API_KEY");
export const anthropicApiKey = optionalEnv("ANTHROPIC_API_KEY");

/**
 * Get AI API key based on configured provider
 */
export function getAiApiKey(): string | null {
  switch (aiProvider.toLowerCase()) {
    case "openai":
      return openaiApiKey || null;
    case "anthropic":
      return anthropicApiKey || null;
    default:
      return openaiApiKey || null;
  }
}

/**
 * Check if AI generation is fully configured and enabled
 */
export function isAiConfigured(): boolean {
  if (!aiGenerationEnabled) return false;
  const apiKey = getAiApiKey();
  return !!apiKey;
}

/**
 * AI configuration summary for debugging
 */
export function getAiConfigSummary(): {
  enabled: boolean;
  configured: boolean;
  provider: string;
  model: string;
  promptVersion: string;
} {
  return {
    enabled: aiGenerationEnabled,
    configured: isAiConfigured(),
    provider: aiProvider,
    model: aiModel,
    promptVersion: aiPromptVersion,
  };
}

// =============================================================================
// VIN Decoder Configuration (Optional)
// =============================================================================

export const vinDecoderEnabled = parseBoolean(
  process.env.VIN_DECODER_ENABLED,
  false
);

export const vinDecoderProvider = optionalEnv("VIN_DECODER_PROVIDER", "nhtsa");
export const vinDecoderApiKey = optionalEnv("VIN_DECODER_API_KEY");
export const vinDecoderCacheTtlDays = parseInt(
  optionalEnv("VIN_DECODER_CACHE_TTL_DAYS", "90"),
  10
);

/**
 * Check if VIN decoder is fully configured and enabled
 */
export function isVinDecoderConfigured(): boolean {
  if (!vinDecoderEnabled) return false;
  // NHTSA is free and requires no API key
  if (vinDecoderProvider.toLowerCase() === "nhtsa") return true;
  // Other providers require API keys
  return !!vinDecoderApiKey;
}

/**
 * VIN decoder configuration summary for debugging
 */
export function getVinDecoderConfigSummary(): {
  enabled: boolean;
  configured: boolean;
  provider: string;
  cacheTtlDays: number;
} {
  return {
    enabled: vinDecoderEnabled,
    configured: isVinDecoderConfigured(),
    provider: vinDecoderProvider,
    cacheTtlDays: vinDecoderCacheTtlDays,
  };
}

// =============================================================================
// Application Configuration
// =============================================================================

export const nodeEnv = process.env.NODE_ENV || "development";
export const isProduction = nodeEnv === "production";
export const isDevelopment = nodeEnv === "development";

// =============================================================================
// Tenant/Shop Defaults (for development)
// =============================================================================

export const defaultTenantId = optionalEnv("DEFAULT_TENANT_ID", "default-tenant");
export const defaultShopId = optionalEnv("DEFAULT_SHOP_ID", "default-shop");
