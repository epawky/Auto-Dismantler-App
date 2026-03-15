/**
 * Shopify Admin API Wrapper
 *
 * Provides typed access to Shopify Admin GraphQL API for product management.
 * Handles authentication, request formatting, and error surfacing.
 */

import prisma from "../db.server";
import { shopifyAdminApiVersion } from "./env";

// =============================================================================
// Types
// =============================================================================

export interface ShopifyAdminContext {
  shopId: string;
  shopDomain: string;
  accessToken: string;
  apiVersion: string;
}

export interface ShopifyPublishPayload {
  title: string;
  descriptionHtml: string;
  vendor?: string;
  productType?: string;
  tags?: string[];
  status?: "ACTIVE" | "DRAFT" | "ARCHIVED";
  handle?: string;
  variant: {
    price: string;
    sku?: string;
    inventoryPolicy?: "DENY" | "CONTINUE";
    inventoryQuantity?: number;
    requiresShipping?: boolean;
  };
  metafields?: Array<{
    namespace: string;
    key: string;
    value: string;
    type: string;
  }>;
}

export interface ShopifyUpdatePayload {
  productId: string;
  variantId?: string;
  title?: string;
  descriptionHtml?: string;
  vendor?: string;
  productType?: string;
  tags?: string[];
  status?: "ACTIVE" | "DRAFT" | "ARCHIVED";
  variant?: {
    price?: string;
    sku?: string;
    inventoryPolicy?: "DENY" | "CONTINUE";
  };
}

export interface ShopifyArchivePayload {
  productId: string;
}

export interface ShopifyPublishResult {
  success: boolean;
  productId?: string;
  variantId?: string;
  inventoryItemId?: string;
  handle?: string;
  error?: string;
  userErrors?: Array<{ field: string[]; message: string }>;
}

export interface ShopifyArchiveResult {
  success: boolean;
  productId?: string;
  error?: string;
  userErrors?: Array<{ field: string[]; message: string }>;
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: Array<{ message: string; locations?: unknown[] }>;
}

// =============================================================================
// Context Builder
// =============================================================================

/**
 * Build Shopify Admin API context for a shop
 */
export async function getShopifyAdminContext(
  shopId: string
): Promise<ShopifyAdminContext | null> {
  const session = await prisma.session.findFirst({
    where: {
      shop: { contains: shopId },
    },
    orderBy: {
      expires: "desc",
    },
  });

  if (!session || !session.accessToken) {
    return null;
  }

  return {
    shopId,
    shopDomain: session.shop,
    accessToken: session.accessToken,
    apiVersion: shopifyAdminApiVersion,
  };
}

// =============================================================================
// HTTP Helper
// =============================================================================

/**
 * Execute a GraphQL request to Shopify Admin API
 */
export async function shopifyAdminGraphqlRequest<T>(params: {
  context: ShopifyAdminContext;
  query: string;
  variables?: Record<string, unknown>;
}): Promise<{ data: T | null; errors: string[] }> {
  const { context, query, variables } = params;

  const url = `https://${context.shopDomain}/admin/api/${context.apiVersion}/graphql.json`;

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": context.accessToken,
      },
      body: JSON.stringify({ query, variables }),
    });

    if (!response.ok) {
      return {
        data: null,
        errors: [`HTTP ${response.status}: ${response.statusText}`],
      };
    }

    const json = (await response.json()) as GraphQLResponse<T>;

    if (json.errors && json.errors.length > 0) {
      return {
        data: json.data || null,
        errors: json.errors.map((e) => e.message),
      };
    }

    return {
      data: json.data || null,
      errors: [],
    };
  } catch (error) {
    return {
      data: null,
      errors: [error instanceof Error ? error.message : "Unknown error"],
    };
  }
}

// =============================================================================
// Product Operations
// =============================================================================

const CREATE_PRODUCT_MUTATION = `
  mutation productCreate($input: ProductInput!) {
    productCreate(input: $input) {
      product {
        id
        handle
        variants(first: 1) {
          edges {
            node {
              id
              inventoryItem {
                id
              }
            }
          }
        }
      }
      userErrors {
        field
        message
      }
    }
  }
`;

const UPDATE_PRODUCT_MUTATION = `
  mutation productUpdate($input: ProductInput!) {
    productUpdate(input: $input) {
      product {
        id
        handle
      }
      userErrors {
        field
        message
      }
    }
  }
`;

const ARCHIVE_PRODUCT_MUTATION = `
  mutation productUpdate($input: ProductInput!) {
    productUpdate(input: $input) {
      product {
        id
        status
      }
      userErrors {
        field
        message
      }
    }
  }
`;

interface ProductCreateResponse {
  productCreate: {
    product: {
      id: string;
      handle: string;
      variants: {
        edges: Array<{
          node: {
            id: string;
            inventoryItem: {
              id: string;
            };
          };
        }>;
      };
    } | null;
    userErrors: Array<{ field: string[]; message: string }>;
  };
}

interface ProductUpdateResponse {
  productUpdate: {
    product: {
      id: string;
      handle?: string;
      status?: string;
    } | null;
    userErrors: Array<{ field: string[]; message: string }>;
  };
}

/**
 * Create a new Shopify product for a used part listing
 */
export async function createShopifyUsedPartListing(
  context: ShopifyAdminContext,
  payload: ShopifyPublishPayload
): Promise<ShopifyPublishResult> {
  const input: Record<string, unknown> = {
    title: payload.title,
    descriptionHtml: payload.descriptionHtml,
    status: payload.status || "DRAFT",
    variants: [
      {
        price: payload.variant.price,
        sku: payload.variant.sku,
        inventoryPolicy: payload.variant.inventoryPolicy || "DENY",
        requiresShipping: payload.variant.requiresShipping ?? true,
      },
    ],
  };

  if (payload.vendor) {
    input.vendor = payload.vendor;
  }

  if (payload.productType) {
    input.productType = payload.productType;
  }

  if (payload.tags && payload.tags.length > 0) {
    input.tags = payload.tags;
  }

  if (payload.handle) {
    input.handle = payload.handle;
  }

  if (payload.metafields && payload.metafields.length > 0) {
    input.metafields = payload.metafields;
  }

  const { data, errors } = await shopifyAdminGraphqlRequest<ProductCreateResponse>({
    context,
    query: CREATE_PRODUCT_MUTATION,
    variables: { input },
  });

  if (errors.length > 0) {
    return {
      success: false,
      error: errors.join("; "),
    };
  }

  if (!data?.productCreate) {
    return {
      success: false,
      error: "No response from Shopify",
    };
  }

  const { product, userErrors } = data.productCreate;

  if (userErrors.length > 0) {
    return {
      success: false,
      error: userErrors.map((e) => e.message).join("; "),
      userErrors,
    };
  }

  if (!product) {
    return {
      success: false,
      error: "Product not created",
    };
  }

  const variant = product.variants.edges[0]?.node;

  return {
    success: true,
    productId: product.id,
    variantId: variant?.id,
    inventoryItemId: variant?.inventoryItem?.id,
    handle: product.handle,
  };
}

/**
 * Update an existing Shopify product
 */
export async function updateShopifyUsedPartListing(
  context: ShopifyAdminContext,
  payload: ShopifyUpdatePayload
): Promise<ShopifyPublishResult> {
  const input: Record<string, unknown> = {
    id: payload.productId,
  };

  if (payload.title !== undefined) {
    input.title = payload.title;
  }

  if (payload.descriptionHtml !== undefined) {
    input.descriptionHtml = payload.descriptionHtml;
  }

  if (payload.vendor !== undefined) {
    input.vendor = payload.vendor;
  }

  if (payload.productType !== undefined) {
    input.productType = payload.productType;
  }

  if (payload.tags !== undefined) {
    input.tags = payload.tags;
  }

  if (payload.status !== undefined) {
    input.status = payload.status;
  }

  const { data, errors } = await shopifyAdminGraphqlRequest<ProductUpdateResponse>({
    context,
    query: UPDATE_PRODUCT_MUTATION,
    variables: { input },
  });

  if (errors.length > 0) {
    return {
      success: false,
      error: errors.join("; "),
    };
  }

  if (!data?.productUpdate) {
    return {
      success: false,
      error: "No response from Shopify",
    };
  }

  const { product, userErrors } = data.productUpdate;

  if (userErrors.length > 0) {
    return {
      success: false,
      error: userErrors.map((e) => e.message).join("; "),
      userErrors,
    };
  }

  if (!product) {
    return {
      success: false,
      error: "Product not updated",
    };
  }

  return {
    success: true,
    productId: product.id,
    handle: product.handle,
  };
}

/**
 * Archive a Shopify product (set status to ARCHIVED)
 */
export async function archiveShopifyUsedPartListing(
  context: ShopifyAdminContext,
  payload: ShopifyArchivePayload
): Promise<ShopifyArchiveResult> {
  const input = {
    id: payload.productId,
    status: "ARCHIVED",
  };

  const { data, errors } = await shopifyAdminGraphqlRequest<ProductUpdateResponse>({
    context,
    query: ARCHIVE_PRODUCT_MUTATION,
    variables: { input },
  });

  if (errors.length > 0) {
    return {
      success: false,
      error: errors.join("; "),
    };
  }

  if (!data?.productUpdate) {
    return {
      success: false,
      error: "No response from Shopify",
    };
  }

  const { product, userErrors } = data.productUpdate;

  if (userErrors.length > 0) {
    return {
      success: false,
      error: userErrors.map((e) => e.message).join("; "),
      userErrors,
    };
  }

  if (!product) {
    return {
      success: false,
      error: "Product not archived",
    };
  }

  return {
    success: true,
    productId: product.id,
  };
}

/**
 * Get a product by ID to verify it exists
 */
export async function getShopifyProduct(
  context: ShopifyAdminContext,
  productId: string
): Promise<{ exists: boolean; status?: string; error?: string }> {
  const query = `
    query getProduct($id: ID!) {
      product(id: $id) {
        id
        status
      }
    }
  `;

  const { data, errors } = await shopifyAdminGraphqlRequest<{
    product: { id: string; status: string } | null;
  }>({
    context,
    query,
    variables: { id: productId },
  });

  if (errors.length > 0) {
    return {
      exists: false,
      error: errors.join("; "),
    };
  }

  if (!data?.product) {
    return {
      exists: false,
    };
  }

  return {
    exists: true,
    status: data.product.status,
  };
}
