/**
 * API Route for Single Stock Lot
 *
 * GET /api/inventory/parts/:id - Get lot details
 * PUT /api/inventory/parts/:id - Update lot
 */

import { json, type ActionFunctionArgs, type LoaderFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient, type StockLot } from "~/services/odoo-fleet.server";

export async function loader({ params }: LoaderFunctionArgs) {
  const lotId = parseInt(params.id || "0");

  if (!lotId) {
    return json({ error: "Lot ID required" }, { status: 400 });
  }

  try {
    const client = createOdooFleetClient();
    const lot = await client.getStockLot(lotId);

    if (!lot) {
      return json({ error: "Lot not found" }, { status: 404 });
    }

    return json({ lot });
  } catch (error) {
    console.error("Stock Lot API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to fetch lot" },
      { status: 500 }
    );
  }
}

export async function action({ params, request }: ActionFunctionArgs) {
  const lotId = parseInt(params.id || "0");

  if (!lotId) {
    return json({ error: "Lot ID required" }, { status: 400 });
  }

  try {
    const client = createOdooFleetClient();

    if (request.method === "PUT") {
      const data = await request.json() as Partial<StockLot>;
      await client.updateStockLot(lotId, data);
      const lot = await client.getStockLot(lotId);
      return json({ success: true, lot });
    }

    return json({ error: "Method not allowed" }, { status: 405 });
  } catch (error) {
    console.error("Stock Lot API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to update lot" },
      { status: 500 }
    );
  }
}
