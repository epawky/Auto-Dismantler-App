/**
 * Debug API Route for fetching raw Odoo fields_get response
 */

import { json, type LoaderFunctionArgs } from "@remix-run/node";

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const model = url.searchParams.get("model") || "fleet.vehicle";
  const fieldFilter = url.searchParams.get("field") || "";

  const odooUrl = process.env.ODOO_URL;
  const odooDb = process.env.ODOO_DB;
  const odooUser = process.env.ODOO_USER;
  const odooApiKey = process.env.ODOO_API_KEY;

  if (!odooUrl || !odooDb || !odooUser || !odooApiKey) {
    return json({ error: "Missing Odoo configuration" }, { status: 500 });
  }

  try {
    // Step 1: Authenticate
    const authResponse = await fetch(`${odooUrl}/xmlrpc/2/common`, {
      method: "POST",
      headers: { "Content-Type": "application/xml" },
      body: `<?xml version="1.0"?>
<methodCall>
  <methodName>authenticate</methodName>
  <params>
    <param><value><string>${odooDb}</string></value></param>
    <param><value><string>${odooUser}</string></value></param>
    <param><value><string>${odooApiKey}</string></value></param>
    <param><value><struct></struct></value></param>
  </params>
</methodCall>`,
    });

    const authText = await authResponse.text();
    const uidMatch = authText.match(/<int>(\d+)<\/int>/);
    if (!uidMatch) {
      return json({ error: "Authentication failed", authResponse: authText }, { status: 401 });
    }
    const uid = parseInt(uidMatch[1], 10);

    // Step 2: Call fields_get
    const fieldsArgs = fieldFilter ? `<value><array><data><value><string>${fieldFilter}</string></value></data></array></value>` : `<value><array><data></data></array></value>`;

    const fieldsResponse = await fetch(`${odooUrl}/xmlrpc/2/object`, {
      method: "POST",
      headers: { "Content-Type": "application/xml" },
      body: `<?xml version="1.0"?>
<methodCall>
  <methodName>execute_kw</methodName>
  <params>
    <param><value><string>${odooDb}</string></value></param>
    <param><value><int>${uid}</int></value></param>
    <param><value><string>${odooApiKey}</string></value></param>
    <param><value><string>${model}</string></value></param>
    <param><value><string>fields_get</string></value></param>
    <param>${fieldsArgs}</param>
    <param><value><struct>
      <member><name>attributes</name><value><array><data>
        <value><string>type</string></value>
        <value><string>selection</string></value>
        <value><string>string</string></value>
      </data></array></value></member>
    </struct></value></param>
  </params>
</methodCall>`,
    });

    const fieldsText = await fieldsResponse.text();

    // Parse selection fields from raw XML
    const selectionFields: Array<{ name: string; label: string; options: Array<[string, string]> }> = [];

    // Look for struct members that have selection arrays
    const memberRegex = /<member>\s*<name>([^<]+)<\/name>\s*<value>\s*<struct>([\s\S]*?)<\/struct>\s*<\/value>\s*<\/member>/g;
    let memberMatch;

    while ((memberMatch = memberRegex.exec(fieldsText)) !== null) {
      const fieldName = memberMatch[1];
      const fieldContent = memberMatch[2];

      // Check if this field has a selection
      if (fieldContent.includes('<name>selection</name>')) {
        // Extract the label (string field)
        const labelMatch = fieldContent.match(/<name>string<\/name>\s*<value>\s*<string>([^<]*)<\/string>/);
        const label = labelMatch ? labelMatch[1] : fieldName;

        // Extract selection options
        const selectionMatch = fieldContent.match(/<name>selection<\/name>\s*<value>\s*<array>\s*<data>([\s\S]*?)<\/data>\s*<\/array>/);
        if (selectionMatch) {
          const options: Array<[string, string]> = [];
          const optionRegex = /<array>\s*<data>\s*<value>\s*<string>([^<]*)<\/string>\s*<\/value>\s*<value>\s*<string>([^<]*)<\/string>\s*<\/value>\s*<\/data>\s*<\/array>/g;
          let optionMatch;
          while ((optionMatch = optionRegex.exec(selectionMatch[1])) !== null) {
            options.push([optionMatch[1], optionMatch[2]]);
          }
          if (options.length > 0) {
            selectionFields.push({ name: fieldName, label, options });
          }
        }
      }
    }

    // Filter by field name if specified
    const filtered = fieldFilter
      ? selectionFields.filter(f => f.name.toLowerCase().includes(fieldFilter.toLowerCase()))
      : selectionFields;

    // Also search for x_ custom fields specifically
    const customFields = selectionFields.filter(f => f.name.startsWith('x_'));

    // If no selection fields found, return a sample of the raw XML for debugging
    const showRaw = url.searchParams.get("raw") === "1";

    // Search for specific fields in the raw XML
    function extractFieldInfo(fieldName: string) {
      const regex = new RegExp(`<name>${fieldName}<\\/name>\\s*<value>\\s*<struct>([\\s\\S]*?)<\\/struct>`, 'm');
      const match = fieldsText.match(regex);
      if (!match) return null;

      const content = match[1];
      const typeMatch = content.match(/<name>type<\/name>\s*<value>\s*<string>([^<]*)<\/string>/);
      const labelMatch = content.match(/<name>string<\/name>\s*<value>\s*<string>([^<]*)<\/string>/);
      const selMatch = content.match(/<name>selection<\/name>\s*<value>([\s\S]*?)<\/value>/);

      // Parse selection options
      let options: Array<[string, string]> = [];
      if (selMatch) {
        const optRegex = /<value><string>([^<]*)<\/string><\/value>\s*<value><string>([^<]*)<\/string><\/value>/g;
        let optMatch;
        while ((optMatch = optRegex.exec(selMatch[1])) !== null) {
          options.push([optMatch[1], optMatch[2]]);
        }
      }

      return {
        type: typeMatch ? typeMatch[1] : 'unknown',
        label: labelMatch ? labelMatch[1] : 'unknown',
        options,
        rawContent: content.substring(0, 1500),
      };
    }

    const bodyStyleInfo = extractFieldInfo('x_body_style');
    const modelInfo = extractFieldInfo('x_model');
    const statusInfo = extractFieldInfo('x_status');
    const transmissionInfo = extractFieldInfo('x_transmission_type');
    const vehicleSourceInfo = extractFieldInfo('x_vehicle_source');
    const titleStatusInfo = extractFieldInfo('x_title_status');

    // Also look for any x_ field names in the response
    const xFieldNames: string[] = [];
    const xFieldRegex = /<name>(x_[^<]+)<\/name>/g;
    let xMatch;
    while ((xMatch = xFieldRegex.exec(fieldsText)) !== null) {
      if (!xFieldNames.includes(xMatch[1])) {
        xFieldNames.push(xMatch[1]);
      }
    }

    return json({
      success: true,
      model,
      uid,
      totalSelectionFields: selectionFields.length,
      customSelectionFields: customFields.length,
      selectionFields: filtered.length > 0 ? filtered : customFields,
      allCustomFields: customFields,
      xFieldsFound: xFieldNames.sort(),
      rawLength: fieldsText.length,
      fieldInfo: {
        x_body_style: bodyStyleInfo,
        x_model: modelInfo,
        x_status: statusInfo,
        x_transmission_type: transmissionInfo,
        x_vehicle_source: vehicleSourceInfo,
        x_title_status: titleStatusInfo,
      },
      // Show first 2000 chars of raw if requested
      rawSample: showRaw ? fieldsText.substring(0, 2000) : undefined,
    });
  } catch (error) {
    console.error("Error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed" },
      { status: 500 }
    );
  }
}
