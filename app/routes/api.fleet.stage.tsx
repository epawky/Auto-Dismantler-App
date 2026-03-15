/**
 * PUT /api/fleet/stage - Update vehicle stage
 */

import { json, type ActionFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient } from "~/services/odoo-fleet.server";

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "PUT") {
    return json({ error: "Method not allowed" }, { status: 405 });
  }

  try {
    const client = createOdooFleetClient();
    const { vehicleId, stageId } = await request.json();

    if (!vehicleId || !stageId) {
      return json({ error: "vehicleId and stageId required" }, { status: 400 });
    }

    await client.updateVehicleStage(vehicleId, stageId);
    const vehicle = await client.getVehicle(vehicleId);

    return json({ success: true, vehicle });
  } catch (error) {
    console.error("Fleet stage API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to update stage" },
      { status: 500 }
    );
  }
}
