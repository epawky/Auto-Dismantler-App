/**
 * API Route for Dismantling Plans
 *
 * GET  /api/dismantling/plans - List all plans
 * POST /api/dismantling/plans - Create a new plan
 */

import { json, type ActionFunctionArgs, type LoaderFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient, type DismantlingPlan } from "~/services/odoo-fleet.server";

export async function loader({ request }: LoaderFunctionArgs) {
  try {
    const url = new URL(request.url);
    const vehicleId = url.searchParams.get("vehicleId");
    const status = url.searchParams.get("status");
    const limit = parseInt(url.searchParams.get("limit") || "100");
    const offset = parseInt(url.searchParams.get("offset") || "0");

    const client = createOdooFleetClient();
    const plans = await client.getPlans({
      vehicleId: vehicleId ? parseInt(vehicleId) : undefined,
      status: status || undefined,
      limit,
      offset,
    });

    return json({ plans, count: plans.length });
  } catch (error) {
    console.error("Plans API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to fetch plans" },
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
    const data = await request.json() as Partial<DismantlingPlan>;

    if (!data.x_vehicle_id) {
      return json({ error: "x_vehicle_id is required" }, { status: 400 });
    }

    const planId = await client.createPlan(data);
    const plan = await client.getPlan(planId);

    return json({ success: true, plan }, { status: 201 });
  } catch (error) {
    console.error("Plans API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to create plan" },
      { status: 500 }
    );
  }
}
