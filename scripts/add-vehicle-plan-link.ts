/**
 * Add x_dismantle_plan_id field to fleet.vehicle
 *
 * This creates a many2one link from vehicle to its dismantling plan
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

async function main() {
  console.log('Adding x_dismantle_plan_id field to fleet.vehicle...\n');

  // Auth
  const authRes = await fetch(`${config.url}/xmlrpc/2/common`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('authenticate', [config.db, config.username, config.apiKey, {}]),
  });
  const uid = parseInt((await authRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  if (!uid) { console.log('Auth failed'); return; }
  console.log(`Authenticated as UID: ${uid}`);

  // Get fleet.vehicle model ID
  const vehicleModelId = await execute(uid, 'ir.model', 'search', [[['model', '=', 'fleet.vehicle']]], { limit: 1 });
  console.log(`Fleet vehicle model ID: ${vehicleModelId}`);

  // Get x_dismantle_plan model ID (for relation)
  const planModelId = await execute(uid, 'ir.model', 'search', [[['model', '=', 'x_dismantle_plan']]], { limit: 1 });
  console.log(`Dismantle plan model ID: ${planModelId}`);

  if (!planModelId) {
    console.log('Error: x_dismantle_plan model not found. Run setup-odoo-dismantling.ts first.');
    return;
  }

  // Check if field already exists
  const existingField = await execute(uid, 'ir.model.fields', 'search', [
    [['model_id', '=', vehicleModelId], ['name', '=', 'x_dismantle_plan_id']]
  ], { limit: 1 });

  if (existingField) {
    console.log('Field x_dismantle_plan_id already exists on fleet.vehicle');
    return;
  }

  // Create the field
  console.log('\nCreating x_dismantle_plan_id field...');
  await execute(uid, 'ir.model.fields', 'create', [{
    name: 'x_dismantle_plan_id',
    field_description: 'Dismantling Plan',
    model_id: vehicleModelId,
    ttype: 'many2one',
    relation: 'x_dismantle_plan',
    on_delete: 'set null',
  }]);
  console.log('  Created x_dismantle_plan_id field');

  // Also add x_dismantle_plan_status computed field for quick status display
  console.log('\nCreating x_dismantle_plan_status field...');
  try {
    await execute(uid, 'ir.model.fields', 'create', [{
      name: 'x_dismantle_plan_status',
      field_description: 'Plan Status',
      model_id: vehicleModelId,
      ttype: 'char',
      related: 'x_dismantle_plan_id.x_status',
      readonly: true,
      store: false,
    }]);
    console.log('  Created x_dismantle_plan_status related field');
  } catch (e) {
    console.log('  Could not create related field (may need to be done manually)');
  }

  console.log('\n=== Done ===');
  console.log('\nFields added to fleet.vehicle:');
  console.log('  - x_dismantle_plan_id (many2one → x_dismantle_plan)');
  console.log('  - x_dismantle_plan_status (related to plan status)');
}

main().catch(console.error);
