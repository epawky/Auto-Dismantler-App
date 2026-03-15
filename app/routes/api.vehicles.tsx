/**
 * API Routes for Donor Vehicles
 *
 * GET    /api/vehicles          - List all vehicles
 * GET    /api/vehicles?id=X     - Get single vehicle
 * GET    /api/vehicles?vin=X    - Get vehicle by VIN
 * GET    /api/vehicles?donorId=X - Get vehicle by donor ID
 * POST   /api/vehicles          - Create new vehicle
 * PUT    /api/vehicles          - Update vehicle
 * DELETE /api/vehicles          - Delete vehicle
 */

import { json, type ActionFunctionArgs, type LoaderFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient, type OdooFleetClient } from "~/services/odoo-fleet.server";

// Cache for Mini model ID to avoid repeated lookups
let cachedMiniModelId: number | null = null;

/**
 * Get or create the Mini brand and model in Odoo's fleet.vehicle.model
 * This is required because model_id is a mandatory field on fleet.vehicle
 */
async function getOrCreateMiniModel(client: OdooFleetClient): Promise<number> {
  // Return cached ID if available
  if (cachedMiniModelId) {
    return cachedMiniModelId;
  }

  try {
    // First, look for existing Mini model
    const existingModels = await client.execute("fleet.vehicle.model", "search_read",
      [[["name", "ilike", "Mini"]]],
      { fields: ["id", "name", "brand_id"], limit: 1 }
    );

    if (existingModels?.length > 0) {
      cachedMiniModelId = existingModels[0].id;
      console.log("Found existing Mini model:", cachedMiniModelId);
      return cachedMiniModelId;
    }

    // Look for or create Mini brand first
    let brandId: number;
    const existingBrands = await client.execute("fleet.vehicle.model.brand", "search_read",
      [[["name", "ilike", "Mini"]]],
      { fields: ["id", "name"], limit: 1 }
    );

    if (existingBrands?.length > 0) {
      brandId = existingBrands[0].id;
    } else {
      // Create Mini brand
      brandId = await client.execute("fleet.vehicle.model.brand", "create", [{
        name: "MINI",
      }]);
    }

    // Create Mini model
    const modelId = await client.execute("fleet.vehicle.model", "create", [{
      name: "MINI Cooper",
      brand_id: brandId,
    }]);

    cachedMiniModelId = modelId;
    return modelId;
  } catch (error) {
    console.error("Error in getOrCreateMiniModel:", error);
    // Fallback: We know MINI Cooper exists as ID 2 in this Odoo instance
    // This ensures vehicle creation doesn't fail due to model lookup issues
    return 2;
  }
}

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  const vin = url.searchParams.get("vin");
  const donorId = url.searchParams.get("donorId");
  const limit = parseInt(url.searchParams.get("limit") || "100");
  const offset = parseInt(url.searchParams.get("offset") || "0");
  const status = url.searchParams.get("status");
  const platform = url.searchParams.get("platform");

  try {
    const client = createOdooFleetClient();

    // Get single vehicle by ID
    if (id) {
      const vehicle = await client.getVehicle(parseInt(id));
      if (!vehicle) {
        return json({ error: "Vehicle not found" }, { status: 404 });
      }
      return json({ vehicle });
    }

    // Get vehicle by VIN
    if (vin) {
      const vehicle = await client.getVehicleByVin(vin);
      if (!vehicle) {
        return json({ error: "Vehicle not found" }, { status: 404 });
      }
      return json({ vehicle });
    }

    // Get vehicle by donor ID
    if (donorId) {
      const vehicle = await client.getVehicleByDonorId(donorId);
      if (!vehicle) {
        return json({ error: "Vehicle not found" }, { status: 404 });
      }
      return json({ vehicle });
    }

    // Build domain filters
    const domain: any[] = [];
    if (status) {
      domain.push(["x_status", "=", status]);
    }
    if (platform) {
      domain.push(["x_platform_code", "=", platform]);
    }

    // List all vehicles
    const vehicles = await client.getVehicles({ limit, offset, domain });
    return json({ vehicles, count: vehicles.length, limit, offset });

  } catch (error) {
    console.error("Vehicle API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to fetch vehicles" },
      { status: 500 }
    );
  }
}

export async function action({ request }: ActionFunctionArgs) {
  const method = request.method.toUpperCase();

  try {
    const client = createOdooFleetClient();

    if (method === "POST") {
      // Create new vehicle
      const data = await request.json();

      // Ensure model_id is set - this is required by Odoo's fleet module
      if (!data.model_id) {
        // Look up or create the Mini Cooper model in fleet.vehicle.model
        const modelId = await getOrCreateMiniModel(client);
        data.model_id = modelId;
      }

      const id = await client.createVehicle(data);
      const vehicle = await client.getVehicle(id);
      return json({ success: true, id, vehicle }, { status: 201 });
    }

    if (method === "PUT") {
      // Update vehicle
      const { id, ...data } = await request.json();
      if (!id) {
        return json({ error: "Vehicle ID required" }, { status: 400 });
      }
      await client.updateVehicle(id, data);
      const vehicle = await client.getVehicle(id);
      return json({ success: true, vehicle });
    }

    if (method === "DELETE") {
      // Delete vehicle
      const { id } = await request.json();
      if (!id) {
        return json({ error: "Vehicle ID required" }, { status: 400 });
      }
      await client.deleteVehicle(id);
      return json({ success: true });
    }

    return json({ error: "Method not allowed" }, { status: 405 });

  } catch (error) {
    console.error("Vehicle API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Operation failed" },
      { status: 500 }
    );
  }
}
