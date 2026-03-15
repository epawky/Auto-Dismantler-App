/**
 * API Route for Single Dismantling Template
 *
 * GET /api/dismantling/templates/:id - Get template with items
 */

import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient } from "~/services/odoo-fleet.server";

export async function loader({ params }: LoaderFunctionArgs) {
  const templateId = parseInt(params.id || "0");

  if (!templateId) {
    return json({ error: "Template ID required" }, { status: 400 });
  }

  try {
    const client = createOdooFleetClient();

    // Get template
    const templates = await client.getTemplates({ activeOnly: false });
    const template = templates.find(t => t.id === templateId);

    if (!template) {
      return json({ error: "Template not found" }, { status: 404 });
    }

    // Get template items
    const items = await client.getTemplateItems(templateId);

    // Calculate totals
    const totalValue = items.reduce((sum, item) => sum + (item.x_default_value || 0), 0);

    return json({
      template,
      items,
      itemCount: items.length,
      totalExpectedValue: totalValue,
    });
  } catch (error) {
    console.error("Template API error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to fetch template" },
      { status: 500 }
    );
  }
}
