/**
 * Set up smart buttons on vehicle form for dismantling
 *
 * Adds buttons to quickly access:
 * - Dismantling Plans for this vehicle
 * - Harvested Parts count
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
  console.log('Setting up smart buttons on vehicle form...\n');

  // Auth
  const authRes = await fetch(`${config.url}/xmlrpc/2/common`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('authenticate', [config.db, config.username, config.apiKey, {}]),
  });
  const uid = parseInt((await authRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  if (!uid) { console.log('Auth failed'); return; }
  console.log(`Authenticated as UID: ${uid}`);

  // Get plan model ID for action
  const planModelId = await execute(uid, 'ir.model', 'search', [[['model', '=', 'x_dismantle_plan']]], { limit: 1 });
  console.log(`Plan model ID: ${planModelId}`);

  // ==================== 1. Create action for dismantling plans button ====================
  console.log('\n=== Creating action for Dismantling Plans button ===');

  const planButtonActionId = await execute(uid, 'ir.actions.act_window', 'create', [{
    name: 'Dismantling Plans',
    res_model: 'x_dismantle_plan',
    type: 'ir.actions.act_window',
    view_mode: 'list,form',
    domain: "[('x_vehicle_id', '=', active_id)]",
    context: "{'default_x_vehicle_id': active_id}",
  }]);
  console.log(`  Created plan button action (ID: ${planButtonActionId})`);

  // ==================== 2. Create action for harvested items button ====================
  console.log('\n=== Creating action for Harvested Items button ===');

  const harvestButtonActionId = await execute(uid, 'ir.actions.act_window', 'create', [{
    name: 'Harvested Parts',
    res_model: 'x_dismantle_item',
    type: 'ir.actions.act_window',
    view_mode: 'list,form',
    domain: "[('x_plan_id.x_vehicle_id', '=', active_id), ('x_harvest_status', '=', 'harvested')]",
  }]);
  console.log(`  Created harvest button action (ID: ${harvestButtonActionId})`);

  // ==================== 3. Create action for inspections button ====================
  console.log('\n=== Creating action for Inspections button ===');

  const inspectionButtonActionId = await execute(uid, 'ir.actions.act_window', 'create', [{
    name: 'Inspections',
    res_model: 'x_vehicle_inspection',
    type: 'ir.actions.act_window',
    view_mode: 'list,form',
    domain: "[('x_vehicle_id', '=', active_id)]",
    context: "{'default_x_vehicle_id': active_id}",
  }]);
  console.log(`  Created inspection button action (ID: ${inspectionButtonActionId})`);

  // ==================== 4. Extend vehicle form view with buttons ====================
  console.log('\n=== Creating extended vehicle form view ===');

  // Create an inherited view that adds smart buttons
  const viewArch = `<?xml version="1.0"?>
<form position="inside">
  <xpath expr="//div[hasclass('oe_button_box')]" position="inside">
    <button name="${planButtonActionId}" type="action" class="oe_stat_button" icon="fa-wrench">
      <field name="x_dismantle_plan_count" widget="statinfo" string="Plans"/>
    </button>
    <button name="${harvestButtonActionId}" type="action" class="oe_stat_button" icon="fa-cubes">
      <field name="x_harvested_parts_count" widget="statinfo" string="Harvested"/>
    </button>
    <button name="${inspectionButtonActionId}" type="action" class="oe_stat_button" icon="fa-search">
      <field name="x_inspection_count" widget="statinfo" string="Inspections"/>
    </button>
  </xpath>
</form>`;

  // Get the main vehicle form view
  const vehicleViewRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.ui.view', 'search',
      [[['model', '=', 'fleet.vehicle'], ['type', '=', 'form']]],
      { limit: 1, order: 'priority' },
    ]),
  });
  const vehicleViewText = await vehicleViewRes.text();
  const vehicleViewId = parseInt(vehicleViewText.match(/<int>(\d+)<\/int>/)?.[1] || '0');

  if (vehicleViewId) {
    console.log(`  Found vehicle form view (ID: ${vehicleViewId})`);

    // Create inherited view
    const inheritedViewId = await execute(uid, 'ir.ui.view', 'create', [{
      name: 'fleet.vehicle.form.dismantling.buttons',
      model: 'fleet.vehicle',
      type: 'form',
      inherit_id: vehicleViewId,
      priority: 20,
      arch: viewArch,
    }]);
    console.log(`  Created inherited view with smart buttons (ID: ${inheritedViewId})`);
  } else {
    console.log('  Could not find vehicle form view');
  }

  console.log('\n=== Smart Buttons Setup Complete ===');
  console.log('\nButtons added to vehicle form:');
  console.log('  - Plans: Shows dismantling plans for this vehicle');
  console.log('  - Harvested: Shows harvested parts count');
  console.log('  - Inspections: Shows inspection count');
  console.log('\nNote: Refresh Odoo to see the changes.');
}

main().catch(console.error);
