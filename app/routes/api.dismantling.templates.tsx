/**
 * API Route for Dismantling Templates
 *
 * GET /api/dismantling/templates - List all templates
 */

import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient } from "~/services/odoo-fleet.server";

export async function loader({ request }: LoaderFunctionArgs) {
  try {
    const url = new URL(request.url);
    const activeOnly = url.searchParams.get("activeOnly") !== "false";

    const client = createOdooFleetClient();
    const templates = await client.getTemplates({ activeOnly });

    return json({ templates, count: templates.length });
  } catch (error) {
    console.error("Templates API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to fetch templates" },
      { status: 500 }
    );
  }
}
