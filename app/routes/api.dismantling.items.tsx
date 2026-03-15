/**
 * API Route for Dismantling Items
 *
 * GET  /api/dismantling/items - List all items
 * POST /api/dismantling/items - Create a new item
 */

import { json, type ActionFunctionArgs, type LoaderFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient, type DismantlingItem } from "~/services/odoo-fleet.server";

export async function loader({ request }: LoaderFunctionArgs) {
  try {
    const url = new URL(request.url);
    const planId = url.searchParams.get("planId");
    const status = url.searchParams.get("status");
    const category = url.searchParams.get("category");
    const priority = url.searchParams.get("priority");
    const limit = parseInt(url.searchParams.get("limit") || "500");
    const offset = parseInt(url.searchParams.get("offset") || "0");

    const client = createOdooFleetClient();
    const items = await client.getItems({
      planId: planId ? parseInt(planId) : undefined,
      status: status || undefined,
      category: category || undefined,
      priority: priority || undefined,
      limit,
      offset,
    });

    return json({ items, count: items.length });
  } catch (error) {
    console.error("Items API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to fetch items" },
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
    const data = await request.json() as Partial<DismantlingItem>;

    if (!data.x_plan_id) {
      return json({ error: "x_plan_id is required" }, { status: 400 });
    }

    if (!data.x_part_name) {
      return json({ error: "x_part_name is required" }, { status: 400 });
    }

    const itemId = await client.createItem(data);
    const item = await client.getItem(itemId);

    return json({ success: true, item }, { status: 201 });
  } catch (error) {
    console.error("Items API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to create item" },
      { status: 500 }
    );
  }
}
