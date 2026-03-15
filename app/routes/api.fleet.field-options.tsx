/**
 * API Route for fetching Odoo field selection options
 *
 * GET /api/fleet/field-options?field=x_body_style
 *
 * Returns the valid selection options for a given field from Odoo
 */

import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { createOdooFleetClient } from "../services/odoo-fleet.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const fieldName = url.searchParams.get("field");
  const model = url.searchParams.get("model") || "fleet.vehicle";

  if (!fieldName) {
    return json({ error: "field parameter required" }, { status: 400 });
  }

  try {
    const client = createOdooFleetClient();
    await client.authenticate();

    // Use fields_get to retrieve field metadata including selection options
    const fieldsData = await client.execute(model, "fields_get", [[fieldName]], {
      attributes: ["type", "selection", "string", "help", "required"],
    });

    if (!fieldsData || !fieldsData[fieldName]) {
      return json({ error: `Field ${fieldName} not found on ${model}` }, { status: 404 });
    }

    const fieldInfo = fieldsData[fieldName];

    return json({
      success: true,
      field: fieldName,
      model,
      type: fieldInfo.type,
      label: fieldInfo.string,
      help: fieldInfo.help,
      required: fieldInfo.required,
      selection: fieldInfo.selection || [],
    });
  } catch (error) {
    console.error("Error fetching field options:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to fetch field options" },
      { status: 500 }
    );
  }
}
