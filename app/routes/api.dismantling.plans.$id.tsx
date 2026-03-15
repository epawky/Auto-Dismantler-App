/**
 * API Route for Single Dismantling Plan
 *
 * GET    /api/dismantling/plans/:id - Get plan details
 * PUT    /api/dismantling/plans/:id - Update plan
 * DELETE /api/dismantling/plans/:id - Delete plan
 */

import { json, type ActionFunctionArgs, type LoaderFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient, type DismantlingPlan } from "~/services/odoo-fleet.server";

export async function loader({ params }: LoaderFunctionArgs) {
  const planId = parseInt(params.id || "0");

  if (!planId) {
    return json({ error: "Plan ID required" }, { status: 400 });
  }

  try {
    const client = createOdooFleetClient();
    const plan = await client.getPlan(planId);

    if (!plan) {
      return json({ error: "Plan not found" }, { status: 404 });
    }

    // Also get the items for this plan
    const items = await client.getItems({ planId });

    return json({ plan, items });
  } catch (error) {
    console.error("Plan API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to fetch plan" },
      { status: 500 }
    );
  }
}

export async function action({ params, request }: ActionFunctionArgs) {
  const planId = parseInt(params.id || "0");

  if (!planId) {
    return json({ error: "Plan ID required" }, { status: 400 });
  }

  try {
    const client = createOdooFleetClient();

    if (request.method === "PUT") {
      const data = await request.json() as Partial<DismantlingPlan>;
      await client.updatePlan(planId, data);
      const plan = await client.getPlan(planId);
      return json({ success: true, plan });
    }

    if (request.method === "DELETE") {
      await client.deletePlan(planId);
      return json({ success: true });
    }

    return json({ error: "Method not allowed" }, { status: 405 });
  } catch (error) {
    console.error("Plan API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to update plan" },
      { status: 500 }
    );
  }
}
