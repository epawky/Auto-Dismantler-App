/**
 * Set up automation for dismantling plan generation
 *
 * When vehicle status changes to "dismantling":
 * 1. Create a dismantling plan linked to the vehicle
 * 2. Copy items from the appropriate platform template
 * 3. Set expected conditions based on inspection data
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
  console.log('Setting up dismantling plan automation...\n');

  // Auth
  const authRes = await fetch(`${config.url}/xmlrpc/2/common`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('authenticate', [config.db, config.username, config.apiKey, {}]),
  });
  const uid = parseInt((await authRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  if (!uid) { console.log('Auth failed'); return; }
  console.log(`Authenticated as UID: ${uid}`);

  // Get model IDs
  const vehicleModelId = await execute(uid, 'ir.model', 'search', [[['model', '=', 'fleet.vehicle']]], { limit: 1 });
  const planModelId = await execute(uid, 'ir.model', 'search', [[['model', '=', 'x_dismantle_plan']]], { limit: 1 });
  const itemModelId = await execute(uid, 'ir.model', 'search', [[['model', '=', 'x_dismantle_item']]], { limit: 1 });

  console.log(`Vehicle model ID: ${vehicleModelId}`);
  console.log(`Plan model ID: ${planModelId}`);
  console.log(`Item model ID: ${itemModelId}`);

  // ==================== 1. Create Server Action for Plan Generation ====================
  console.log('\n=== Creating plan generation server action ===');

  const planGenerationCode = `
# Triggered when vehicle status changes to "dismantling"
for record in records:
    # Only create plan if status is dismantling and no plan exists
    if record.x_status == 'dismantling':
        existing_plans = env['x_dismantle_plan'].search([
            ('x_vehicle_id', '=', record.id),
            ('x_status', 'not in', ['cancelled'])
        ])

        if not existing_plans:
            # Get the latest inspection for this vehicle
            inspection = env['x_vehicle_inspection'].search([
                ('x_vehicle_id', '=', record.id)
            ], order='id desc', limit=1)

            # Generate plan reference
            plan_ref = env['ir.sequence'].next_by_code('dismantle.plan') or 'DIS/NEW'

            # Create the plan
            plan = env['x_dismantle_plan'].create({
                'x_name': plan_ref,
                'x_vehicle_id': record.id,
                'x_platform_code': record.x_platform or '',
                'x_inspection_id': inspection.id if inspection else False,
                'x_status': 'draft',
                'x_created_date': fields.Date.today(),
                'x_items_total': 0,
                'x_items_harvested': 0,
                'x_items_pending': 0,
                'x_total_expected_value': 0,
            })

            # Find matching template based on platform
            template = False
            if record.x_platform:
                platform = record.x_platform
                # Match R50/R52/R53
                if platform in ['R50', 'R52', 'R53']:
                    template = env['x_dismantle_template'].search([
                        ('x_name', 'ilike', 'R50'),
                        ('x_active', '=', True)
                    ], limit=1)
                # Match R55-R61
                elif platform in ['R55', 'R56', 'R57', 'R58', 'R59', 'R60', 'R61']:
                    template = env['x_dismantle_template'].search([
                        ('x_name', 'ilike', 'R55'),
                        ('x_active', '=', True)
                    ], limit=1)
                # Match F54-F60
                elif platform in ['F54', 'F55', 'F56', 'F57', 'F60']:
                    template = env['x_dismantle_template'].search([
                        ('x_name', 'ilike', 'F54'),
                        ('x_active', '=', True)
                    ], limit=1)

            # Copy template items to plan
            total_value = 0
            item_count = 0

            if template:
                plan.write({'x_template_id': template.id})

                for tmpl_item in template.x_item_ids:
                    # Create the dismantling item
                    env['x_dismantle_item'].create({
                        'x_plan_id': plan.id,
                        'x_part_category': tmpl_item.x_part_category,
                        'x_part_name': tmpl_item.x_part_name,
                        'x_priority': tmpl_item.x_priority,
                        'x_expected_value': tmpl_item.x_default_value or 0,
                        'x_harvest_status': 'pending',
                        'x_sequence': tmpl_item.x_sequence,
                    })
                    total_value += tmpl_item.x_default_value or 0
                    item_count += 1

            # Update plan totals
            plan.write({
                'x_items_total': item_count,
                'x_items_pending': item_count,
                'x_total_expected_value': total_value,
            })

            # Update vehicle counts
            record.write({
                'x_dismantle_plan_count': (record.x_dismantle_plan_count or 0) + 1,
                'x_expected_total_value': total_value,
            })
`;

  const actionId = await execute(uid, 'ir.actions.server', 'create', [{
    name: 'Generate Dismantling Plan',
    model_id: vehicleModelId,
    state: 'code',
    code: planGenerationCode,
  }]);
  console.log(`  Created server action (ID: ${actionId})`);

  // ==================== 2. Create Automation Trigger ====================
  console.log('\n=== Creating automation trigger ===');

  const automationId = await execute(uid, 'base.automation', 'create', [{
    name: 'Auto-Generate Dismantling Plan',
    model_id: vehicleModelId,
    trigger: 'on_write',
    trigger_field_ids: [[6, 0, []]], // Will be set to x_status field
    filter_pre_domain: '[["x_status", "!=", "dismantling"]]',
    filter_domain: '[["x_status", "=", "dismantling"]]',
    action_server_ids: [[6, 0, [actionId]]],
    active: true,
  }]);
  console.log(`  Created automation (ID: ${automationId})`);

  // ==================== 3. Create Harvest Action ====================
  console.log('\n=== Creating harvest tracking server action ===');

  const harvestCode = `
# Triggered when item harvest_status changes to "harvested"
for record in records:
    if record.x_harvest_status == 'harvested' and record.x_plan_id:
        plan = record.x_plan_id
        vehicle = plan.x_vehicle_id

        # Set harvest date and user if not set
        if not record.x_harvest_date:
            record.write({
                'x_harvest_date': fields.Datetime.now(),
                'x_harvested_by': env.user.id,
            })

        # Update plan counts
        harvested_items = env['x_dismantle_item'].search_count([
            ('x_plan_id', '=', plan.id),
            ('x_harvest_status', '=', 'harvested')
        ])
        pending_items = env['x_dismantle_item'].search_count([
            ('x_plan_id', '=', plan.id),
            ('x_harvest_status', '=', 'pending')
        ])

        # Calculate harvested value
        harvested_value = sum(env['x_dismantle_item'].search([
            ('x_plan_id', '=', plan.id),
            ('x_harvest_status', '=', 'harvested')
        ]).mapped(lambda i: i.x_actual_value or i.x_expected_value or 0))

        plan.write({
            'x_items_harvested': harvested_items,
            'x_items_pending': pending_items,
            'x_total_harvested_value': harvested_value,
        })

        # Update vehicle totals
        if vehicle:
            vehicle.write({
                'x_harvested_parts_count': harvested_items,
                'x_harvested_total_value': harvested_value,
            })

        # Auto-complete plan if all items are done
        if pending_items == 0:
            non_pending = env['x_dismantle_item'].search_count([
                ('x_plan_id', '=', plan.id),
                ('x_harvest_status', 'in', ['harvested', 'skipped', 'damaged'])
            ])
            if non_pending == plan.x_items_total:
                plan.write({
                    'x_status': 'completed',
                    'x_end_date': fields.Date.today(),
                })
`;

  const harvestActionId = await execute(uid, 'ir.actions.server', 'create', [{
    name: 'Track Harvest Progress',
    model_id: itemModelId,
    state: 'code',
    code: harvestCode,
  }]);
  console.log(`  Created harvest tracking action (ID: ${harvestActionId})`);

  // Create harvest automation
  const harvestAutomationId = await execute(uid, 'base.automation', 'create', [{
    name: 'Track Harvest Progress',
    model_id: itemModelId,
    trigger: 'on_write',
    filter_domain: '[["x_harvest_status", "in", ["harvested", "skipped", "damaged"]]]',
    action_server_ids: [[6, 0, [harvestActionId]]],
    active: true,
  }]);
  console.log(`  Created harvest automation (ID: ${harvestAutomationId})`);

  // ==================== 4. Create Plan Start Action ====================
  console.log('\n=== Creating plan start action ===');

  const planStartCode = `
# When plan status changes to in_progress, set start date
for record in records:
    if record.x_status == 'in_progress' and not record.x_start_date:
        record.write({
            'x_start_date': fields.Date.today(),
        })
`;

  const planStartActionId = await execute(uid, 'ir.actions.server', 'create', [{
    name: 'Set Plan Start Date',
    model_id: planModelId,
    state: 'code',
    code: planStartCode,
  }]);
  console.log(`  Created plan start action (ID: ${planStartActionId})`);

  const planStartAutomationId = await execute(uid, 'base.automation', 'create', [{
    name: 'Set Plan Start Date',
    model_id: planModelId,
    trigger: 'on_write',
    filter_pre_domain: '[["x_status", "!=", "in_progress"]]',
    filter_domain: '[["x_status", "=", "in_progress"]]',
    action_server_ids: [[6, 0, [planStartActionId]]],
    active: true,
  }]);
  console.log(`  Created plan start automation (ID: ${planStartAutomationId})`);

  console.log('\n=== Automation Setup Complete ===');
  console.log('\nAutomations created:');
  console.log('  1. Auto-Generate Dismantling Plan - when vehicle status → dismantling');
  console.log('  2. Track Harvest Progress - when item harvest_status changes');
  console.log('  3. Set Plan Start Date - when plan status → in_progress');
  console.log('\nWorkflow:');
  console.log('  1. Vehicle moves to "dismantling" status');
  console.log('  2. Plan auto-generated with items from matching template');
  console.log('  3. Plan started → start_date set');
  console.log('  4. Items harvested → counts updated, vehicle totals updated');
  console.log('  5. All items done → plan auto-completed');
}

main().catch(console.error);
