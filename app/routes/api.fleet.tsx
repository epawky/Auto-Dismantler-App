/**
 * API Routes for Fleet Utilities
 *
 * GET /api/fleet/stages     - Get vehicle workflow stages
 * GET /api/fleet/models     - Get vehicle models (Mini Cooper, Cooper S, etc.)
 * GET /api/fleet/brands     - Get vehicle brands
 * GET /api/fleet/users      - Get users (for inspector selection)
 * GET /api/fleet/next-id    - Get next donor vehicle ID
 * PUT /api/fleet/stage      - Update vehicle stage
 */

import { json, type ActionFunctionArgs, type LoaderFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient } from "~/services/odoo-fleet.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const resource = url.pathname.split("/").pop();

  try {
    const client = createOdooFleetClient();

    switch (resource) {
      case "stages": {
        const stages = await client.getStages();
        return json({ stages });
      }

      case "models": {
        const models = await client.getVehicleModels();
        return json({ models });
      }

      case "brands": {
        const brands = await client.getVehicleBrands();
        return json({ brands });
      }

      case "users": {
        const users = await client.getUsers();
        return json({ users });
      }

      case "next-id": {
        const nextId = await client.getNextDonorId();
        return json({ nextId });
      }

      default:
        return json({ error: "Unknown resource" }, { status: 404 });
    }

  } catch (error) {
    console.error("Fleet API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to fetch data" },
      { status: 500 }
    );
  }
}

export async function action({ request }: ActionFunctionArgs) {
  const url = new URL(request.url);
  const resource = url.pathname.split("/").pop();

  try {
    const client = createOdooFleetClient();

    if (resource === "stage" && request.method === "PUT") {
      const { vehicleId, stageId } = await request.json();
      if (!vehicleId || !stageId) {
        return json({ error: "vehicleId and stageId required" }, { status: 400 });
      }
      await client.updateVehicleStage(vehicleId, stageId);
      return json({ success: true });
    }

    return json({ error: "Method not allowed" }, { status: 405 });

  } catch (error) {
    console.error("Fleet API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Operation failed" },
      { status: 500 }
    );
  }
}
