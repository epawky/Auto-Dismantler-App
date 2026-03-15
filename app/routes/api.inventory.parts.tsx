/**
 * API Route for Stock Lots (Harvested Parts)
 *
 * GET  /api/inventory/parts - List all stock lots
 * POST /api/inventory/parts - Create a new stock lot (manual entry)
 */

import { json, type ActionFunctionArgs, type LoaderFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient, type StockLot } from "~/services/odoo-fleet.server";

export async function loader({ request }: LoaderFunctionArgs) {
  try {
    const url = new URL(request.url);
    const vehicleId = url.searchParams.get("vehicleId");
    const productId = url.searchParams.get("productId");
    const condition = url.searchParams.get("condition");
    const limit = parseInt(url.searchParams.get("limit") || "500");
    const offset = parseInt(url.searchParams.get("offset") || "0");

    const client = createOdooFleetClient();
    const lots = await client.getStockLots({
      vehicleId: vehicleId ? parseInt(vehicleId) : undefined,
      productId: productId ? parseInt(productId) : undefined,
      condition: condition || undefined,
      limit,
      offset,
    });

    return json({ lots, count: lots.length });
  } catch (error) {
    console.error("Stock Lots API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to fetch lots" },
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
    const data = await request.json() as Partial<StockLot>;

    if (!data.name) {
      return json({ error: "name (serial number) is required" }, { status: 400 });
    }

    if (!data.product_id) {
      return json({ error: "product_id is required" }, { status: 400 });
    }

    const lotId = await client.createStockLot(data);
    const lot = await client.getStockLot(lotId);

    return json({ success: true, lot }, { status: 201 });
  } catch (error) {
    console.error("Stock Lots API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to create lot" },
      { status: 500 }
    );
  }
}
