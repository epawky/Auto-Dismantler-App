/**
 * Create Odoo menu and views for Vehicle Inspection model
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
  console.log('Creating Odoo menu and views for Vehicle Inspection...\n');

  // Auth
  const authRes = await fetch(`${config.url}/xmlrpc/2/common`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('authenticate', [config.db, config.username, config.apiKey, {}]),
  });
  const uid = parseInt((await authRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  if (!uid) { console.log('Auth failed'); return; }
  console.log(`Authenticated as UID: ${uid}`);

  // Get model ID
  const modelRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.model', 'search',
      [[['model', '=', 'x_vehicle_inspection']]],
      { limit: 1 },
    ]),
  });
  const modelId = parseInt((await modelRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  if (!modelId) { console.log('Model not found'); return; }
  console.log(`Found model x_vehicle_inspection (ID: ${modelId})`);

  // Get Fleet menu ID to add as submenu
  const fleetMenuRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.ui.menu', 'search',
      [[['name', '=', 'Fleet']]],
      { limit: 1 },
    ]),
  });
  const fleetMenuId = parseInt((await fleetMenuRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  console.log(`Found Fleet menu (ID: ${fleetMenuId})`);

  // 1. Create Tree View
  console.log('\nCreating views...');

  const treeView = {
    name: 'x_vehicle_inspection.tree',
    model: 'x_vehicle_inspection',
    type: 'tree',
    arch: `<?xml version="1.0"?>
<tree string="Vehicle Inspections">
  <field name="x_name"/>
  <field name="x_vehicle_id"/>
  <field name="x_date"/>
  <field name="x_inspector"/>
  <field name="x_overall_condition"/>
  <field name="x_drivable"/>
  <field name="x_engine_runs"/>
</tree>`,
  };

  const treeRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.ui.view', 'create',
      [treeView],
    ]),
  });
  const treeViewId = parseInt((await treeRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  console.log(`Created tree view (ID: ${treeViewId})`);

  // 2. Create Form View
  const formView = {
    name: 'x_vehicle_inspection.form',
    model: 'x_vehicle_inspection',
    type: 'form',
    arch: `<?xml version="1.0"?>
<form string="Vehicle Inspection">
  <sheet>
    <group>
      <group string="Inspection Info">
        <field name="x_name"/>
        <field name="x_vehicle_id"/>
        <field name="x_date"/>
        <field name="x_inspector"/>
      </group>
      <group string="Overall Condition">
        <field name="x_overall_condition"/>
        <field name="x_drivable"/>
        <field name="x_airbags_deployed"/>
        <field name="x_water_damage"/>
        <field name="x_frame_damage"/>
        <field name="x_fire_damage"/>
      </group>
    </group>
    <notebook>
      <page string="Engine / Drivetrain">
        <group>
          <group>
            <field name="x_engine_runs"/>
            <field name="x_engine_noise"/>
            <field name="x_engine_condition"/>
          </group>
          <group>
            <field name="x_turbo_present"/>
            <field name="x_turbo_condition"/>
            <field name="x_transmission_condition"/>
          </group>
        </group>
      </page>
      <page string="Exterior">
        <group>
          <group string="Front">
            <field name="x_hood_condition"/>
            <field name="x_front_bumper_condition"/>
            <field name="x_fender_fl"/>
            <field name="x_fender_fr"/>
          </group>
          <group string="Doors">
            <field name="x_door_fl"/>
            <field name="x_door_fr"/>
            <field name="x_door_rl"/>
            <field name="x_door_rr"/>
          </group>
          <group string="Rear">
            <field name="x_rear_bumper_condition"/>
            <field name="x_quarter_rl"/>
            <field name="x_quarter_rr"/>
            <field name="x_trunk"/>
          </group>
          <group string="Top / Glass">
            <field name="x_roof"/>
            <field name="x_windshield"/>
            <field name="x_rear_glass"/>
            <field name="x_side_glass"/>
          </group>
        </group>
      </page>
      <page string="Interior">
        <group>
          <group string="Seats">
            <field name="x_seat_fl"/>
            <field name="x_seat_fr"/>
            <field name="x_seat_rear"/>
          </group>
          <group string="Trim">
            <field name="x_dash"/>
            <field name="x_steering_wheel"/>
            <field name="x_center_console"/>
            <field name="x_headliner"/>
            <field name="x_carpet"/>
            <field name="x_door_panels"/>
            <field name="x_radio_present"/>
          </group>
        </group>
      </page>
      <page string="Electronics">
        <group>
          <group>
            <field name="x_ecu_present"/>
            <field name="x_ecu_condition"/>
            <field name="x_cluster"/>
          </group>
          <group>
            <field name="x_infotainment"/>
            <field name="x_hvac"/>
          </group>
        </group>
      </page>
      <page string="Suspension / Wheels">
        <group>
          <group string="Suspension">
            <field name="x_suspension_fl"/>
            <field name="x_suspension_fr"/>
            <field name="x_suspension_rl"/>
            <field name="x_suspension_rr"/>
          </group>
          <group string="Wheels">
            <field name="x_wheel_fl"/>
            <field name="x_wheel_fr"/>
            <field name="x_wheel_rl"/>
            <field name="x_wheel_rr"/>
          </group>
          <group string="Tires">
            <field name="x_tire_fl"/>
            <field name="x_tire_fr"/>
            <field name="x_tire_rl"/>
            <field name="x_tire_rr"/>
          </group>
        </group>
      </page>
      <page string="Notes">
        <field name="x_notes" placeholder="Additional inspection notes..."/>
      </page>
    </notebook>
  </sheet>
</form>`,
  };

  const formRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.ui.view', 'create',
      [formView],
    ]),
  });
  const formViewId = parseInt((await formRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  console.log(`Created form view (ID: ${formViewId})`);

  // 3. Create Search View
  const searchView = {
    name: 'x_vehicle_inspection.search',
    model: 'x_vehicle_inspection',
    type: 'search',
    arch: `<?xml version="1.0"?>
<search string="Search Inspections">
  <field name="x_name"/>
  <field name="x_vehicle_id"/>
  <field name="x_inspector"/>
  <filter string="Drivable" name="drivable" domain="[('x_drivable', '=', True)]"/>
  <filter string="Not Drivable" name="not_drivable" domain="[('x_drivable', '=', False)]"/>
  <filter string="Frame Damage" name="frame_damage" domain="[('x_frame_damage', '=', True)]"/>
  <filter string="Water Damage" name="water_damage" domain="[('x_water_damage', '=', True)]"/>
  <group expand="0" string="Group By">
    <filter string="Vehicle" name="group_vehicle" context="{'group_by': 'x_vehicle_id'}"/>
    <filter string="Inspector" name="group_inspector" context="{'group_by': 'x_inspector'}"/>
    <filter string="Overall Condition" name="group_condition" context="{'group_by': 'x_overall_condition'}"/>
  </group>
</search>`,
  };

  const searchRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.ui.view', 'create',
      [searchView],
    ]),
  });
  const searchViewId = parseInt((await searchRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  console.log(`Created search view (ID: ${searchViewId})`);

  // 4. Create Window Action
  console.log('\nCreating action...');

  const action = {
    name: 'Vehicle Inspections',
    res_model: 'x_vehicle_inspection',
    type: 'ir.actions.act_window',
    view_mode: 'tree,form',
    view_id: treeViewId,
    search_view_id: searchViewId,
    help: `<p class="o_view_nocontent_smiling_face">
      Create your first vehicle inspection
    </p>
    <p>
      Track the condition of donor vehicles with detailed inspections.
    </p>`,
  };

  const actionRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.actions.act_window', 'create',
      [action],
    ]),
  });
  const actionId = parseInt((await actionRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  console.log(`Created window action (ID: ${actionId})`);

  // 5. Create Menu Item under Fleet
  console.log('\nCreating menu...');

  const menu = {
    name: 'Inspections',
    parent_id: fleetMenuId,
    action: `ir.actions.act_window,${actionId}`,
    sequence: 5,
  };

  const menuRes = await fetch(`${config.url}/xmlrpc/2/object`, {
    method: 'POST', headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('execute_kw', [
      config.db, uid, config.apiKey,
      'ir.ui.menu', 'create',
      [menu],
    ]),
  });
  const menuId = parseInt((await menuRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  console.log(`Created menu item (ID: ${menuId})`);

  console.log('\n=== Setup Complete ===');
  console.log('\nGo to Fleet > Inspections in Odoo to access the inspection form.');
  console.log('You may need to refresh Odoo (Ctrl+Shift+R) to see the new menu.');
}

main().catch(console.error);
