/**
 * API Route for cleaning up test vehicles from Odoo
 *
 * GET /api/fleet/cleanup - List all vehicles (to see test entries)
 * DELETE /api/fleet/cleanup?ids=1,2,3 - Delete specific vehicles by ID
 */

import { json, type LoaderFunctionArgs, type ActionFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient } from "../services/odoo-fleet.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const includeArchived = url.searchParams.get("archived") === "1";

  try {
    const client = createOdooFleetClient();
    await client.authenticate();

    // Build domain - include archived if requested
    const domain = includeArchived ? ["|", ["active", "=", true], ["active", "=", false]] : [];

    // Get all vehicles with minimal fields to identify test entries
    const vehicles = await client.execute("fleet.vehicle", "search_read", [domain], {
      fields: ["id", "name", "vin_sn", "x_donor_vehicle_id", "x_model", "x_year", "create_date", "active"],
      order: "id desc",
      limit: 50,
    });

    return json({
      success: true,
      count: vehicles?.length || 0,
      includeArchived,
      vehicles: vehicles || [],
    });
  } catch (error) {
    console.error("Error listing vehicles:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to list vehicles" },
      { status: 500 }
    );
  }
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "DELETE") {
    return json({ error: "Method not allowed" }, { status: 405 });
  }

  const url = new URL(request.url);
  const idsParam = url.searchParams.get("ids");

  if (!idsParam) {
    return json({ error: "ids parameter required (comma-separated)" }, { status: 400 });
  }

  const ids = idsParam.split(",").map(id => parseInt(id.trim(), 10)).filter(id => !isNaN(id));

  if (ids.length === 0) {
    return json({ error: "No valid IDs provided" }, { status: 400 });
  }

  try {
    const client = createOdooFleetClient();
    await client.authenticate();

    // Delete each vehicle
    const results: Array<{ id: number; success: boolean; error?: string }> = [];

    for (const id of ids) {
      try {
        await client.execute("fleet.vehicle", "unlink", [[id]]);
        results.push({ id, success: true });
      } catch (err) {
        results.push({
          id,
          success: false,
          error: err instanceof Error ? err.message : "Failed to delete"
        });
      }
    }

    const successCount = results.filter(r => r.success).length;
    const failCount = results.filter(r => !r.success).length;

    return json({
      success: failCount === 0,
      message: `Deleted ${successCount} vehicles, ${failCount} failed`,
      results,
    });
  } catch (error) {
    console.error("Error deleting vehicles:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to delete vehicles" },
      { status: 500 }
    );
  }
}
