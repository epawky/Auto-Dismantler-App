/**
 * API Routes for Vehicle Inspections
 *
 * GET    /api/inspections              - List all inspections
 * GET    /api/inspections?id=X         - Get single inspection
 * GET    /api/inspections?vehicleId=X  - Get inspections for a vehicle
 * POST   /api/inspections              - Create new inspection
 * PUT    /api/inspections              - Update inspection
 * DELETE /api/inspections              - Delete inspection
 */

import { json, type ActionFunctionArgs, type LoaderFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient } from "~/services/odoo-fleet.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  const vehicleId = url.searchParams.get("vehicleId");
  const limit = parseInt(url.searchParams.get("limit") || "100");
  const offset = parseInt(url.searchParams.get("offset") || "0");

  try {
    const client = createOdooFleetClient();

    // Get single inspection by ID
    if (id) {
      const inspection = await client.getInspection(parseInt(id));
      if (!inspection) {
        return json({ error: "Inspection not found" }, { status: 404 });
      }
      return json({ inspection });
    }

    // Get inspections for a vehicle
    const inspections = await client.getInspections({
      vehicleId: vehicleId ? parseInt(vehicleId) : undefined,
      limit,
      offset,
    });

    return json({ inspections, count: inspections.length, limit, offset });

  } catch (error) {
    console.error("Inspection API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to fetch inspections" },
      { status: 500 }
    );
  }
}

export async function action({ request }: ActionFunctionArgs) {
  const method = request.method.toUpperCase();

  try {
    const client = createOdooFleetClient();

    if (method === "POST") {
      // Create new inspection
      const data = await request.json();

      if (!data.x_vehicle_id) {
        return json({ error: "Vehicle ID (x_vehicle_id) required" }, { status: 400 });
      }

      const id = await client.createInspection(data);
      const inspection = await client.getInspection(id);
      return json({ success: true, id, inspection }, { status: 201 });
    }

    if (method === "PUT") {
      // Update inspection
      const { id, ...data } = await request.json();
      if (!id) {
        return json({ error: "Inspection ID required" }, { status: 400 });
      }
      await client.updateInspection(id, data);
      const inspection = await client.getInspection(id);
      return json({ success: true, inspection });
    }

    if (method === "DELETE") {
      // Delete inspection
      const { id } = await request.json();
      if (!id) {
        return json({ error: "Inspection ID required" }, { status: 400 });
      }
      await client.deleteInspection(id);
      return json({ success: true });
    }

    return json({ error: "Method not allowed" }, { status: 405 });

  } catch (error) {
    console.error("Inspection API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Operation failed" },
      { status: 500 }
    );
  }
}
