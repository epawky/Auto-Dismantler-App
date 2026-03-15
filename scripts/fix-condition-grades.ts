/**
 * Fix condition grading to be consistent across models
 *
 * Standard grades:
 * A - Excellent (like new, minimal wear)
 * B - Good (normal wear, fully functional)
 * C - Fair (visible wear, functional with minor issues)
 * D - Core Only (for rebuild/remanufacturing)
 * X - Scrap (parts only, not sellable as unit)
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

async function execute(uid: number, model: string, method: string, args: any[], kwargs: any = {}): Promise<any> {
  const response = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey, model, method, args, kwargs,
    ]),
  });
  const text = await response.text();

  if (text.includes('<fault>')) {
    const faultMatch = text.match(/<string>([^<]+)<\/string>/);
    throw new Error(`Odoo error: ${faultMatch ? faultMatch[1] : 'Unknown'}`);
  }

  const intMatch = text.match(/<int>(\d+)<\/int>/);
  if (intMatch) return parseInt(intMatch[1], 10);

  if (text.includes('<boolean>1</boolean>') || text.includes('True')) return true;

  return text;
}

// Standard condition selection - consistent across all models
const CONDITION_SELECTION = '[("A","A - Excellent"),("B","B - Good"),("C","C - Fair"),("D","D - Core Only"),("X","X - Scrap")]';

async function main() {
  console.log('Fixing condition grades across models...\n');

  // Auth
  const authRes = await fetch(`${config.url}/xmlrpc/2/common`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('authenticate', [config.db, config.username, config.apiKey, {}]),
  });
  const uid = parseInt((await authRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  if (!uid) { console.log('Auth failed'); return; }
  console.log(`Authenticated as UID: ${uid}`);

  // Fields to update
  const fieldsToUpdate = [
    { model: 'x_dismantle_item', field: 'x_expected_condition' },
    { model: 'x_dismantle_item', field: 'x_actual_condition' },
    { model: 'x_inventory_part', field: 'x_condition' },
  ];

  for (const { model, field } of fieldsToUpdate) {
    console.log(`\nUpdating ${model}.${field}...`);

    // Find the field
    const fieldRes = await fetch(`${config.url}/xmlrpc/2/object`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/xml' },
      body: buildXmlRpcRequest('execute_kw', [
        config.db, uid, config.apiKey,
        'ir.model.fields', 'search',
        [[['model', '=', model], ['name', '=', field]]],
        { limit: 1 },
      ]),
    });
    const fieldText = await fieldRes.text();
    const fieldId = parseInt(fieldText.match(/<int>(\d+)<\/int>/)?.[1] || '0');

    if (fieldId) {
      await execute(uid, 'ir.model.fields', 'write', [[fieldId], {
        selection: CONDITION_SELECTION,
      }]);
      console.log(`  Updated (ID: ${fieldId})`);
    } else {
      console.log(`  Field not found`);
    }
  }

  console.log('\n=== Condition Grades Updated ===');
  console.log('\nStandard grades:');
  console.log('  A - Excellent (like new, minimal wear)');
  console.log('  B - Good (normal wear, fully functional)');
  console.log('  C - Fair (visible wear, functional with minor issues)');
  console.log('  D - Core Only (for rebuild/remanufacturing)');
  console.log('  X - Scrap (parts only, not sellable as unit)');
}

main().catch(console.error);
