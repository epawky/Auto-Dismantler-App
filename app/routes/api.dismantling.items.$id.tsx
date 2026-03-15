/**
 * API Route for Single Dismantling Item
 *
 * GET    /api/dismantling/items/:id - Get item details
 * PUT    /api/dismantling/items/:id - Update item
 * DELETE /api/dismantling/items/:id - Delete item
 */

import { json, type ActionFunctionArgs, type LoaderFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient, type DismantlingItem } from "~/services/odoo-fleet.server";

export async function loader({ params }: LoaderFunctionArgs) {
  const itemId = parseInt(params.id || "0");

  if (!itemId) {
    return json({ error: "Item ID required" }, { status: 400 });
  }

  try {
    const client = createOdooFleetClient();
    const item = await client.getItem(itemId);

    if (!item) {
      return json({ error: "Item not found" }, { status: 404 });
    }

    return json({ item });
  } catch (error) {
    console.error("Item API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to fetch item" },
      { status: 500 }
    );
  }
}

export async function action({ params, request }: ActionFunctionArgs) {
  const itemId = parseInt(params.id || "0");

  if (!itemId) {
    return json({ error: "Item ID required" }, { status: 400 });
  }

  try {
    const client = createOdooFleetClient();

    if (request.method === "PUT") {
      const data = await request.json() as Partial<DismantlingItem>;
      await client.updateItem(itemId, data);
      const item = await client.getItem(itemId);
      return json({ success: true, item });
    }

    if (request.method === "DELETE") {
      await client.deleteItem(itemId);
      return json({ success: true });
    }

    return json({ error: "Method not allowed" }, { status: 405 });
  } catch (error) {
    console.error("Item API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to update item" },
      { status: 500 }
    );
  }
}
