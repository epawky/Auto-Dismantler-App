/**
 * API Route for Generating a Dismantling Plan from Template
 *
 * POST /api/dismantling/generate - Generate plan from template
 */

import { json, type ActionFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient } from "~/services/odoo-fleet.server";

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, { status: 405 });
  }

  try {
    const data = await request.json() as {
      vehicleId: number;
      templateId: number;
    };

    if (!data.vehicleId) {
      return json({ error: "vehicleId is required" }, { status: 400 });
    }

    if (!data.templateId) {
      return json({ error: "templateId is required" }, { status: 400 });
    }

    const client = createOdooFleetClient();

    // Generate the plan from template
    const planId = await client.generatePlanFromTemplate(data.vehicleId, data.templateId);

    // Get the created plan with items
    const plan = await client.getPlan(planId);
    const items = await client.getItems({ planId });

    return json({
      success: true,
      plan,
      items,
      message: `Created plan "${plan?.x_name}" with ${items.length} items`,
    }, { status: 201 });
  } catch (error) {
    console.error("Generate API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to generate plan" },
      { status: 500 }
    );
  }
}
