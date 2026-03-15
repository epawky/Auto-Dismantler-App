/**
 * Set up Odoo sequence for Donor Vehicle IDs
 *
 * Creates: MINI/2026/00001 format with yearly subsequences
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
  console.log('Setting up Donor Vehicle ID sequence in Odoo...\n');

  // Auth
  const authRes = await fetch(`${config.url}/xmlrpc/2/common`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('authenticate', [config.db, config.username, config.apiKey, {}]),
  });
  const uid = parseInt((await authRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  if (!uid) { console.log('Auth failed'); return; }
  console.log(`Authenticated as UID: ${uid}`);

  // Check if sequence already exists
  const searchRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.sequence', 'search',
      [[['code', '=', 'donor.vehicle']]],
      { limit: 1 },
    ]),
  });
  const searchText = await searchRes.text();

  if (searchText.includes('<int>')) {
    console.log('Sequence "donor.vehicle" already exists');
  } else {
    // Create the sequence
    const sequence = {
      name: 'Donor Vehicle',
      code: 'donor.vehicle',
      prefix: 'MINI/%(range_year)s/',
      padding: 5,
      use_date_range: true,
      company_id: false,  // Available to all companies
    };

    const createRes = await fetch(`${config.url}/xmlrpc/2/object`, {
      method: 'POST', headers: { 'Content-Type': 'application/xml' },
      body: buildXmlRpcRequest('execute_kw', [
        config.db, uid, config.apiKey,
        'ir.sequence', 'create',
        [sequence],
      ]),
    });
    const createText = await createRes.text();
    const seqIdMatch = createText.match(/<int>(\d+)<\/int>/);

    if (seqIdMatch) {
      console.log(`Created sequence "donor.vehicle" (ID: ${seqIdMatch[1]})`);
      console.log('  Format: MINI/%(range_year)s/XXXXX');
      console.log('  Example: MINI/2026/00001');
    } else {
      console.log('Failed to create sequence:', createText);
    }
  }

  // Now update x_donor_vehicle_id to be computed from sequence
  // First, get the model ID
  const modelRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.model', 'search',
      [[['model', '=', 'fleet.vehicle']]],
      { limit: 1 },
    ]),
  });
  const modelText = await modelRes.text();
  const modelIdMatch = modelText.match(/<int>(\d+)<\/int>/);
  const modelId = modelIdMatch ? parseInt(modelIdMatch[1]) : null;

  if (!modelId) {
    console.log('Could not find fleet.vehicle model');
    return;
  }

  // Check if x_display_name field exists, if not create it
  const displayFieldRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.model.fields', 'search',
      [[['model', '=', 'fleet.vehicle'], ['name', '=', 'x_display_name']]],
      { limit: 1 },
    ]),
  });
  const displayFieldText = await displayFieldRes.text();

  if (!displayFieldText.includes('<int>')) {
    // Create display name field
    const displayField = {
      name: 'x_display_name',
      field_description: 'Display Name',
      ttype: 'char',
      model_id: modelId,
      help: 'Human-readable vehicle description (e.g., 2009 MINI Cooper S | R56 | Chili Red)',
    };

    const createFieldRes = await fetch(`${config.url}/xmlrpc/2/object`, {
      method: 'POST', headers: { 'Content-Type': 'application/xml' },
      body: buildXmlRpcRequest('execute_kw', [
        config.db, uid, config.apiKey,
        'ir.model.fields', 'create',
        [displayField],
      ]),
    });
    const createFieldText = await createFieldRes.text();
    const fieldIdMatch = createFieldText.match(/<int>(\d+)<\/int>/);

    if (fieldIdMatch) {
      console.log(`\nCreated field "x_display_name" (ID: ${fieldIdMatch[1]})`);
      console.log('  Format: {Year} MINI {Model} | {Platform} | {Color}');
      console.log('  Example: 2009 MINI Cooper S | R56 | Chili Red');
    }
  } else {
    console.log('\nField "x_display_name" already exists');
  }

  console.log('\n=== Setup Complete ===');
  console.log('\nTo use the sequence when creating vehicles, call:');
  console.log("  env['ir.sequence'].next_by_code('donor.vehicle')");
  console.log('\nThis will return: MINI/2026/00001, MINI/2026/00002, etc.');
  console.log('\nNote: To make x_donor_vehicle_id auto-populate on create,');
  console.log('you\'ll need to add a server action or customize the model in Odoo Studio.');
}

main().catch(console.error);
