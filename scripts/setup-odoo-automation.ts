/**
 * Create Odoo server action to auto-assign Donor Vehicle ID on creation
 */
import 'dotenv/config';

const config = {
  url: process.env.ODOO_URL!,
  db: process.env.ODOO_DB!,
  username: process.env.ODOO_USER!,
  apiKey: process.env.ODOO_API_KEY!,
};

function escapeXml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function valueToXmlInner(value: any): string {
  if (value === null || value === undefined) return '<boolean>0</boolean>';
  if (typeof value === 'string') return `<string>${escapeXml(value)}</string>`;
  if (typeof value === 'number') return Number.isInteger(value) ? `<int>${value}</int>` : `<double>${value}</double>`;
  if (typeof value === 'boolean') return `<boolean>${value ? 1 : 0}</boolean>`;
  if (Array.isArray(value)) {
    const items = value.map((v) => `<value>${valueToXmlInner(v)}</value>`).join('');
    return `<array><data>${items}</data></array>`;
  }
  if (typeof value === 'object') {
    const members = Object.entries(value).map(([k, v]) => `<member><name>${k}</name><value>${valueToXmlInner(v)}</value></member>`).join('');
    return `<struct>${members}</struct>`;
  }
  return `<string>${value}</string>`;
}

function valueToXml(value: any): string {
  if (Array.isArray(value)) {
    const items = value.map((v) => `<value>${valueToXmlInner(v)}</value>`).join('');
    return `<param><value><array><data>${items}</data></array></value></param>`;
  }
  if (typeof value === 'object' && value !== null) {
    const members = Object.entries(value).map(([k, v]) => `<member><name>${k}</name><value>${valueToXmlInner(v)}</value></member>`).join('');
    return `<param><value><struct>${members}</struct></value></param>`;
  }
  if (typeof value === 'string') return `<param><value><string>${escapeXml(value)}</string></value></param>`;
  if (typeof value === 'number') return `<param><value><int>${value}</int></value></param>`;
  if (typeof value === 'boolean') return `<param><value><boolean>${value ? 1 : 0}</boolean></value></param>`;
  return `<param><value><boolean>0</boolean></value></param>`;
}

function buildXmlRpcRequest(method: string, params: any[]): string {
  return `<?xml version="1.0"?><methodCall><methodName>${method}</methodName><params>${params.map(p => valueToXml(p)).join('')}</params></methodCall>`;
}

async function main() {
  console.log('Creating Odoo automation for Donor Vehicle ID...\n');

  // Auth
  const authRes = await fetch(`${config.url}/xmlrpc/2/common`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('authenticate', [config.db, config.username, config.apiKey, {}]),
  });
  const uid = parseInt((await authRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  if (!uid) { console.log('Auth failed'); return; }
  console.log(`Authenticated as UID: ${uid}`);

  // Get fleet.vehicle model ID
  const modelRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.model', 'search_read',
      [[['model', '=', 'fleet.vehicle']]],
      { fields: ['id'], limit: 1 },
    ]),
  });
  const modelText = await modelRes.text();
  const modelIdMatch = modelText.match(/<name>id<\/name>\s*<value><int>(\d+)<\/int>/);
  const modelId = modelIdMatch ? parseInt(modelIdMatch[1]) : null;

  if (!modelId) {
    console.log('Could not find fleet.vehicle model');
    return;
  }
  console.log(`Found fleet.vehicle model (ID: ${modelId})`);

  // Get x_donor_vehicle_id field ID
  const fieldRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.model.fields', 'search_read',
      [[['model', '=', 'fleet.vehicle'], ['name', '=', 'x_donor_vehicle_id']]],
      { fields: ['id'], limit: 1 },
    ]),
  });
  const fieldText = await fieldRes.text();
  const fieldIdMatch = fieldText.match(/<name>id<\/name>\s*<value><int>(\d+)<\/int>/);
  const fieldId = fieldIdMatch ? parseInt(fieldIdMatch[1]) : null;

  if (!fieldId) {
    console.log('Could not find x_donor_vehicle_id field');
    return;
  }
  console.log(`Found x_donor_vehicle_id field (ID: ${fieldId})`);

  // Check if automation already exists
  const checkRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'base.automation', 'search',
      [[['name', '=', 'Auto-assign Donor Vehicle ID']]],
      { limit: 1 },
    ]),
  });
  const checkText = await checkRes.text();

  if (checkText.includes('<int>')) {
    console.log('Automation "Auto-assign Donor Vehicle ID" already exists');
    return;
  }

  // Create the server action first
  const serverAction = {
    name: 'Assign Donor Vehicle ID',
    model_id: modelId,
    state: 'code',
    code: `
for record in records:
    if not record.x_donor_vehicle_id:
        record.x_donor_vehicle_id = env['ir.sequence'].next_by_code('donor.vehicle')
`,
  };

  const actionRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.actions.server', 'create',
      [serverAction],
    ]),
  });
  const actionText = await actionRes.text();
  const actionIdMatch = actionText.match(/<int>(\d+)<\/int>/);

  if (!actionIdMatch) {
    console.log('Failed to create server action:', actionText);
    return;
  }
  const actionId = parseInt(actionIdMatch[1]);
  console.log(`Created server action (ID: ${actionId})`);

  // Create the automation (triggered on create)
  const automation = {
    name: 'Auto-assign Donor Vehicle ID',
    model_id: modelId,
    trigger: 'on_create',
    action_server_ids: [[6, 0, [actionId]]],  // Link to server action
    active: true,
  };

  const autoRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'base.automation', 'create',
      [automation],
    ]),
  });
  const autoText = await autoRes.text();
  const autoIdMatch = autoText.match(/<int>(\d+)<\/int>/);

  if (autoIdMatch) {
    console.log(`Created automation (ID: ${autoIdMatch[1]})`);
  } else {
    console.log('Failed to create automation:', autoText);
    return;
  }

  // Now create a second automation for display name
  console.log('\nCreating display name automation...');

  const displayAction = {
    name: 'Generate Display Name',
    model_id: modelId,
    state: 'code',
    code: `
for record in records:
    parts = []
    if record.x_year:
        parts.append(str(record.x_year))
    parts.append('MINI')

    # Get model label
    model_map = {
        'cooper': 'Cooper',
        'cooper_s': 'Cooper S',
        'cooper_se': 'Cooper SE',
        'jcw': 'John Cooper Works',
        'one': 'One',
        'countryman': 'Countryman',
        'clubman': 'Clubman',
        'paceman': 'Paceman',
        'coupe': 'Coupe',
        'roadster': 'Roadster',
    }
    if record.x_model:
        parts.append(model_map.get(record.x_model, record.x_model))

    display = ' '.join(parts)

    # Add platform
    if record.x_platform_code:
        display += ' | ' + record.x_platform_code

    # Add color
    if record.x_exterior_color:
        display += ' | ' + record.x_exterior_color

    record.x_display_name = display
`,
  };

  const displayActionRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.actions.server', 'create',
      [displayAction],
    ]),
  });
  const displayActionText = await displayActionRes.text();
  const displayActionIdMatch = displayActionText.match(/<int>(\d+)<\/int>/);

  if (!displayActionIdMatch) {
    console.log('Failed to create display name action:', displayActionText);
    return;
  }
  const displayActionId = parseInt(displayActionIdMatch[1]);
  console.log(`Created display name server action (ID: ${displayActionId})`);

  // Create automation for on_create_or_write
  const displayAuto = {
    name: 'Auto-generate Display Name',
    model_id: modelId,
    trigger: 'on_create_or_write',
    action_server_ids: [[6, 0, [displayActionId]]],
    active: true,
  };

  const displayAutoRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'base.automation', 'create',
      [displayAuto],
    ]),
  });
  const displayAutoText = await displayAutoRes.text();
  const displayAutoIdMatch = displayAutoText.match(/<int>(\d+)<\/int>/);

  if (displayAutoIdMatch) {
    console.log(`Created display name automation (ID: ${displayAutoIdMatch[1]})`);
  } else {
    console.log('Failed to create display name automation:', displayAutoText);
  }

  console.log('\n=== Setup Complete ===');
  console.log('\nAutomations created:');
  console.log('1. Auto-assign Donor Vehicle ID (on create)');
  console.log('   → Assigns MINI/2026/00001 format ID');
  console.log('2. Auto-generate Display Name (on create/write)');
  console.log('   → Generates "2009 MINI Cooper S | R56 | Chili Red" format');
  console.log('\nTest by creating a new vehicle in Fleet!');
}

main().catch(console.error);
