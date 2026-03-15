/**
 * API Route for Products (Part Types)
 *
 * GET  /api/inventory/products - List MINI part products
 * POST /api/inventory/products - Create a new product
 */

import { json, type ActionFunctionArgs, type LoaderFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient, type ProductTemplate } from "~/services/odoo-fleet.server";

export async function loader({ request }: LoaderFunctionArgs) {
  try {
    const url = new URL(request.url);
    const category = url.searchParams.get("category");
    const miniPartsOnly = url.searchParams.get("miniPartsOnly") !== "false";
    const limit = parseInt(url.searchParams.get("limit") || "500");
    const offset = parseInt(url.searchParams.get("offset") || "0");

    const client = createOdooFleetClient();
    const products = await client.getProducts({
      miniPartsOnly,
      category: category || undefined,
      limit,
      offset,
    });

    return json({ products, count: products.length });
  } catch (error) {
    console.error("Products API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to fetch products" },
      { status: 500 }
    );
  }
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, { status: 405 });
  }

  try {
    const client = createOdooFleetClient();
    const data = await request.json() as Partial<ProductTemplate>;

    if (!data.name) {
      return json({ error: "name is required" }, { status: 400 });
    }

    const productId = await client.createProduct(data);
    const product = await client.getProduct(productId);

    return json({ success: true, product }, { status: 201 });
  } catch (error) {
    console.error("Products API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to create product" },
      { status: 500 }
    );
  }
}
