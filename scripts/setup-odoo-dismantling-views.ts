/**
 * Create views and menus for dismantling system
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

  return text;
}

async function main() {
  console.log('Creating dismantling views and menus...\n');

  // Auth
  const authRes = await fetch(`${config.url}/xmlrpc/2/common`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('authenticate', [config.db, config.username, config.apiKey, {}]),
  });
  const uid = parseInt((await authRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  if (!uid) { console.log('Auth failed'); return; }
  console.log(`Authenticated as UID: ${uid}`);

  // Get Fleet menu ID
  const fleetMenuId = await execute(uid, 'ir.ui.menu', 'search', [[['name', '=', 'Fleet']]], { limit: 1 });
  console.log(`Fleet menu ID: ${fleetMenuId}`);

  // Create actions and menus
  console.log('\nCreating actions and menus...');

  // Plans action
  const planActionId = await execute(uid, 'ir.actions.act_window', 'create', [{
    name: 'Dismantling Plans',
    res_model: 'x_dismantle_plan',
    type: 'ir.actions.act_window',
    view_mode: 'list,form',
  }]);
  console.log(`  Created Plans action (ID: ${planActionId})`);

  // Templates action
  const templateActionId = await execute(uid, 'ir.actions.act_window', 'create', [{
    name: 'Dismantling Templates',
    res_model: 'x_dismantle_template',
    type: 'ir.actions.act_window',
    view_mode: 'list,form',
  }]);
  console.log(`  Created Templates action (ID: ${templateActionId})`);

  // Items action
  const itemActionId = await execute(uid, 'ir.actions.act_window', 'create', [{
    name: 'All Dismantling Items',
    res_model: 'x_dismantle_item',
    type: 'ir.actions.act_window',
    view_mode: 'list,form',
  }]);
  console.log(`  Created Items action (ID: ${itemActionId})`);

  // Create menus
  await execute(uid, 'ir.ui.menu', 'create', [{
    name: 'Dismantling Plans',
    parent_id: fleetMenuId,
    action: `ir.actions.act_window,${planActionId}`,
    sequence: 10,
  }]);
  console.log('  Created Dismantling Plans menu');

  await execute(uid, 'ir.ui.menu', 'create', [{
    name: 'Dismantling Items',
    parent_id: fleetMenuId,
    action: `ir.actions.act_window,${itemActionId}`,
    sequence: 11,
  }]);
  console.log('  Created Dismantling Items menu');

  await execute(uid, 'ir.ui.menu', 'create', [{
    name: 'Dismantling Templates',
    parent_id: fleetMenuId,
    action: `ir.actions.act_window,${templateActionId}`,
    sequence: 50,
  }]);
  console.log('  Created Dismantling Templates menu');

  console.log('\n=== Done ===');
  console.log('\nMenus added to Fleet:');
  console.log('  - Dismantling Plans');
  console.log('  - Dismantling Items');
  console.log('  - Dismantling Templates');
}

main().catch(console.error);
