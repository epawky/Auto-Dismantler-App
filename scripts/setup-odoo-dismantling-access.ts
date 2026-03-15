/**
 * Set up access rights for dismantling models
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
  if (text.includes('<boolean>0</boolean>') || text.includes('False')) return false;

  return text;
}

const MODELS = [
  'x_dismantle_template',
  'x_dismantle_template_item',
  'x_dismantle_plan',
  'x_dismantle_item',
];

async function main() {
  console.log('Setting up access rights for dismantling models...\n');

  // Auth
  const authRes = await fetch(`${config.url}/xmlrpc/2/common`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('authenticate', [config.db, config.username, config.apiKey, {}]),
  });
  const uid = parseInt((await authRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  if (!uid) { console.log('Auth failed'); return; }
  console.log(`Authenticated as UID: ${uid}`);

  // Get the base.group_user group ID (Internal User - all employees have this)
  const groupRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'res.groups', 'search',
      [[['name', '=', 'Internal User']]],
      { limit: 1 },
    ]),
  });
  const groupText = await groupRes.text();
  const groupId = parseInt(groupText.match(/<int>(\d+)<\/int>/)?.[1] || '0');
  console.log(`Internal User group ID: ${groupId}`);

  for (const modelName of MODELS) {
    console.log(`\n=== Setting up access for ${modelName} ===`);

    // Get model ID
    const modelRes = await fetch(`${config.url}/xmlrpc/2/object`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/xml' },
      body: buildXmlRpcRequest('execute_kw', [
        config.db, uid, config.apiKey,
        'ir.model', 'search',
        [[['model', '=', modelName]]],
        { limit: 1 },
      ]),
    });
    const modelText = await modelRes.text();
    const modelId = parseInt(modelText.match(/<int>(\d+)<\/int>/)?.[1] || '0');

    if (!modelId) {
      console.log(`  Model ${modelName} not found, skipping...`);
      continue;
    }

    console.log(`  Model ID: ${modelId}`);

    // Check if access rights already exist
    const existingRes = await fetch(`${config.url}/xmlrpc/2/object`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/xml' },
      body: buildXmlRpcRequest('execute_kw', [
        config.db, uid, config.apiKey,
        'ir.model.access', 'search',
        [[['model_id', '=', modelId]]],
        { limit: 1 },
      ]),
    });
    const existingText = await existingRes.text();

    if (existingText.includes('<int>')) {
      console.log(`  Access rights already exist, updating...`);

      // Get the ID and update
      const existingId = parseInt(existingText.match(/<int>(\d+)<\/int>/)?.[1] || '0');
      await execute(uid, 'ir.model.access', 'write', [[existingId], {
        perm_read: true,
        perm_write: true,
        perm_create: true,
        perm_unlink: true,
      }]);
      console.log(`  Updated access rights (ID: ${existingId})`);
    } else {
      // Create new access rights
      const accessId = await execute(uid, 'ir.model.access', 'create', [{
        name: `access_${modelName}_user`,
        model_id: modelId,
        group_id: groupId || false, // false = everyone can access
        perm_read: true,
        perm_write: true,
        perm_create: true,
        perm_unlink: true,
      }]);
      console.log(`  Created access rights (ID: ${accessId})`);
    }
  }

  console.log('\n=== Access Rights Setup Complete ===');
  console.log('All internal users now have full access to dismantling models.');
}

main().catch(console.error);
