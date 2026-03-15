/**
 * Create platform templates for dismantling
 *
 * Templates define the standard parts list for each MINI platform:
 * - R50/R52/R53 (Gen 1: 2002-2006)
 * - R55/R56/R57/R58/R59 (Gen 2: 2007-2013)
 * - F54/F55/F56/F57/F60 (Gen 3: 2014+)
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

// Platform templates with their standard parts
const PLATFORM_TEMPLATES = [
  {
    name: 'R50/R52/R53 (Gen 1 - 2002-2006)',
    platform: 'R50/R52/R53',
    description: 'First generation MINI Cooper, Cooper S, and Convertible',
    parts: [
      // Drivetrain - High Value
      { name: 'Engine Assembly', category: 'drivetrain', priority: 1, expected_value: 1500, harvest_time_minutes: 180 },
      { name: 'Supercharger (R53 Only)', category: 'drivetrain', priority: 1, expected_value: 800, harvest_time_minutes: 60 },
      { name: 'Transmission (Manual)', category: 'drivetrain', priority: 1, expected_value: 600, harvest_time_minutes: 120 },
      { name: 'Transmission (CVT/Auto)', category: 'drivetrain', priority: 2, expected_value: 400, harvest_time_minutes: 120 },
      { name: 'ECU/DME', category: 'electrical', priority: 1, expected_value: 350, harvest_time_minutes: 30 },
      { name: 'EWS Module', category: 'electrical', priority: 2, expected_value: 150, harvest_time_minutes: 20 },

      // Cooling System
      { name: 'Radiator', category: 'drivetrain', priority: 2, expected_value: 120, harvest_time_minutes: 45 },
      { name: 'Intercooler (R53)', category: 'drivetrain', priority: 2, expected_value: 200, harvest_time_minutes: 30 },
      { name: 'Water Pump', category: 'drivetrain', priority: 3, expected_value: 80, harvest_time_minutes: 20 },

      // Electrical
      { name: 'Alternator', category: 'electrical', priority: 2, expected_value: 120, harvest_time_minutes: 30 },
      { name: 'Starter Motor', category: 'electrical', priority: 2, expected_value: 100, harvest_time_minutes: 25 },
      { name: 'Instrument Cluster', category: 'electrical', priority: 2, expected_value: 200, harvest_time_minutes: 20 },
      { name: 'Window Regulators (each)', category: 'electrical', priority: 3, expected_value: 80, harvest_time_minutes: 30 },

      // Suspension/Chassis
      { name: 'Front Subframe Assembly', category: 'suspension', priority: 2, expected_value: 250, harvest_time_minutes: 90 },
      { name: 'Rear Subframe Assembly', category: 'suspension', priority: 2, expected_value: 200, harvest_time_minutes: 75 },
      { name: 'Control Arms (set)', category: 'suspension', priority: 3, expected_value: 150, harvest_time_minutes: 45 },
      { name: 'Struts/Shocks (set)', category: 'suspension', priority: 3, expected_value: 120, harvest_time_minutes: 40 },
      { name: 'Steering Rack', category: 'suspension', priority: 2, expected_value: 180, harvest_time_minutes: 60 },

      // Body Panels
      { name: 'Hood/Bonnet', category: 'exterior', priority: 3, expected_value: 200, harvest_time_minutes: 20 },
      { name: 'Front Doors (pair)', category: 'exterior', priority: 3, expected_value: 300, harvest_time_minutes: 40 },
      { name: 'Rear Hatch', category: 'exterior', priority: 3, expected_value: 150, harvest_time_minutes: 25 },
      { name: 'Front Fenders (pair)', category: 'exterior', priority: 3, expected_value: 200, harvest_time_minutes: 30 },
      { name: 'Front Bumper', category: 'exterior', priority: 3, expected_value: 150, harvest_time_minutes: 20 },
      { name: 'Rear Bumper', category: 'exterior', priority: 3, expected_value: 120, harvest_time_minutes: 20 },

      // Lighting
      { name: 'Headlights (pair)', category: 'exterior', priority: 2, expected_value: 250, harvest_time_minutes: 25 },
      { name: 'Taillights (pair)', category: 'exterior', priority: 3, expected_value: 150, harvest_time_minutes: 20 },

      // Interior
      { name: 'Seats (front pair)', category: 'interior', priority: 2, expected_value: 300, harvest_time_minutes: 40 },
      { name: 'Rear Seat', category: 'interior', priority: 3, expected_value: 100, harvest_time_minutes: 20 },
      { name: 'Steering Wheel', category: 'interior', priority: 2, expected_value: 150, harvest_time_minutes: 15 },
      { name: 'Center Console', category: 'interior', priority: 3, expected_value: 80, harvest_time_minutes: 30 },
      { name: 'Dashboard', category: 'interior', priority: 3, expected_value: 200, harvest_time_minutes: 90 },
      { name: 'Door Cards (set)', category: 'interior', priority: 3, expected_value: 120, harvest_time_minutes: 40 },
    ],
  },
  {
    name: 'R55/R56/R57/R58/R59 (Gen 2 - 2007-2013)',
    platform: 'R55/R56/R57/R58/R59',
    description: 'Second generation MINI - Clubman, Hardtop, Convertible, Coupe, Roadster',
    parts: [
      // Drivetrain - High Value
      { name: 'N12/N14 Engine Assembly', category: 'drivetrain', priority: 1, expected_value: 1800, harvest_time_minutes: 180 },
      { name: 'N16/N18 Engine Assembly', category: 'drivetrain', priority: 1, expected_value: 2200, harvest_time_minutes: 180 },
      { name: 'Turbocharger (N14/N18)', category: 'drivetrain', priority: 1, expected_value: 600, harvest_time_minutes: 60 },
      { name: 'Transmission (6-speed Manual)', category: 'drivetrain', priority: 1, expected_value: 700, harvest_time_minutes: 120 },
      { name: 'Transmission (Automatic)', category: 'drivetrain', priority: 2, expected_value: 500, harvest_time_minutes: 120 },
      { name: 'High Pressure Fuel Pump', category: 'drivetrain', priority: 1, expected_value: 400, harvest_time_minutes: 45 },
      { name: 'ECU/DME', category: 'electrical', priority: 1, expected_value: 400, harvest_time_minutes: 30 },
      { name: 'CAS Module', category: 'electrical', priority: 2, expected_value: 200, harvest_time_minutes: 25 },

      // Cooling System
      { name: 'Radiator', category: 'drivetrain', priority: 2, expected_value: 150, harvest_time_minutes: 45 },
      { name: 'Intercooler', category: 'drivetrain', priority: 2, expected_value: 250, harvest_time_minutes: 35 },
      { name: 'Electric Water Pump', category: 'drivetrain', priority: 2, expected_value: 180, harvest_time_minutes: 30 },
      { name: 'Thermostat Housing', category: 'drivetrain', priority: 3, expected_value: 120, harvest_time_minutes: 25 },

      // Electrical
      { name: 'Alternator', category: 'electrical', priority: 2, expected_value: 140, harvest_time_minutes: 30 },
      { name: 'Starter Motor', category: 'electrical', priority: 2, expected_value: 120, harvest_time_minutes: 25 },
      { name: 'Instrument Cluster', category: 'electrical', priority: 2, expected_value: 250, harvest_time_minutes: 20 },
      { name: 'Window Regulators (each)', category: 'electrical', priority: 3, expected_value: 90, harvest_time_minutes: 30 },
      { name: 'HVAC Blower Motor', category: 'electrical', priority: 3, expected_value: 80, harvest_time_minutes: 45 },

      // Suspension/Chassis
      { name: 'Front Subframe Assembly', category: 'suspension', priority: 2, expected_value: 300, harvest_time_minutes: 90 },
      { name: 'Rear Subframe Assembly', category: 'suspension', priority: 2, expected_value: 250, harvest_time_minutes: 75 },
      { name: 'Control Arms (set)', category: 'suspension', priority: 3, expected_value: 180, harvest_time_minutes: 45 },
      { name: 'Struts/Shocks (set)', category: 'suspension', priority: 3, expected_value: 150, harvest_time_minutes: 40 },
      { name: 'Electric Power Steering Rack', category: 'suspension', priority: 2, expected_value: 350, harvest_time_minutes: 60 },

      // Body Panels
      { name: 'Hood/Bonnet', category: 'exterior', priority: 3, expected_value: 250, harvest_time_minutes: 20 },
      { name: 'Front Doors (pair)', category: 'exterior', priority: 3, expected_value: 350, harvest_time_minutes: 40 },
      { name: 'Rear Hatch', category: 'exterior', priority: 3, expected_value: 180, harvest_time_minutes: 25 },
      { name: 'Clubman Barn Doors (R55)', category: 'exterior', priority: 2, expected_value: 400, harvest_time_minutes: 35 },
      { name: 'Front Fenders (pair)', category: 'exterior', priority: 3, expected_value: 240, harvest_time_minutes: 30 },
      { name: 'Front Bumper', category: 'exterior', priority: 3, expected_value: 180, harvest_time_minutes: 20 },
      { name: 'Rear Bumper', category: 'exterior', priority: 3, expected_value: 150, harvest_time_minutes: 20 },

      // Lighting
      { name: 'Headlights (pair)', category: 'exterior', priority: 2, expected_value: 350, harvest_time_minutes: 25 },
      { name: 'Xenon Headlights (pair)', category: 'exterior', priority: 1, expected_value: 600, harvest_time_minutes: 30 },
      { name: 'Taillights (pair)', category: 'exterior', priority: 3, expected_value: 180, harvest_time_minutes: 20 },

      // Interior
      { name: 'Seats (front pair)', category: 'interior', priority: 2, expected_value: 350, harvest_time_minutes: 40 },
      { name: 'Heated Seats (front pair)', category: 'interior', priority: 2, expected_value: 450, harvest_time_minutes: 45 },
      { name: 'Rear Seat', category: 'interior', priority: 3, expected_value: 120, harvest_time_minutes: 20 },
      { name: 'Steering Wheel (multifunction)', category: 'interior', priority: 2, expected_value: 200, harvest_time_minutes: 15 },
      { name: 'Center Console', category: 'interior', priority: 3, expected_value: 100, harvest_time_minutes: 30 },
      { name: 'Dashboard', category: 'interior', priority: 3, expected_value: 250, harvest_time_minutes: 90 },
      { name: 'Door Cards (set)', category: 'interior', priority: 3, expected_value: 150, harvest_time_minutes: 40 },
      { name: 'Speedometer Ring/Tacho', category: 'interior', priority: 3, expected_value: 80, harvest_time_minutes: 20 },
    ],
  },
  {
    name: 'F54/F55/F56/F57/F60 (Gen 3 - 2014+)',
    platform: 'F54/F55/F56/F57/F60',
    description: 'Third generation MINI - Clubman, 5-door, 3-door, Convertible, Countryman',
    parts: [
      // Drivetrain - High Value
      { name: 'B38 (3-cyl) Engine Assembly', category: 'drivetrain', priority: 1, expected_value: 2000, harvest_time_minutes: 180 },
      { name: 'B46/B48 (4-cyl) Engine Assembly', category: 'drivetrain', priority: 1, expected_value: 2800, harvest_time_minutes: 180 },
      { name: 'JCW Engine Assembly', category: 'drivetrain', priority: 1, expected_value: 3500, harvest_time_minutes: 200 },
      { name: 'Turbocharger', category: 'drivetrain', priority: 1, expected_value: 700, harvest_time_minutes: 60 },
      { name: 'Transmission (6-speed Manual)', category: 'drivetrain', priority: 1, expected_value: 800, harvest_time_minutes: 120 },
      { name: 'Transmission (7-speed DCT)', category: 'drivetrain', priority: 1, expected_value: 1200, harvest_time_minutes: 120 },
      { name: 'Transmission (8-speed Auto)', category: 'drivetrain', priority: 2, expected_value: 900, harvest_time_minutes: 120 },
      { name: 'ALL4 Transfer Case (F60)', category: 'drivetrain', priority: 1, expected_value: 600, harvest_time_minutes: 90 },
      { name: 'High Pressure Fuel Pump', category: 'drivetrain', priority: 1, expected_value: 450, harvest_time_minutes: 45 },
      { name: 'ECU/DME', category: 'electrical', priority: 1, expected_value: 500, harvest_time_minutes: 30 },
      { name: 'BDC Module', category: 'electrical', priority: 2, expected_value: 300, harvest_time_minutes: 30 },

      // Cooling System
      { name: 'Radiator', category: 'drivetrain', priority: 2, expected_value: 180, harvest_time_minutes: 45 },
      { name: 'Intercooler', category: 'drivetrain', priority: 2, expected_value: 300, harvest_time_minutes: 35 },
      { name: 'Electric Water Pump', category: 'drivetrain', priority: 2, expected_value: 220, harvest_time_minutes: 30 },

      // Electrical
      { name: 'Alternator', category: 'electrical', priority: 2, expected_value: 160, harvest_time_minutes: 30 },
      { name: 'Starter Motor', category: 'electrical', priority: 2, expected_value: 140, harvest_time_minutes: 25 },
      { name: 'Digital Instrument Cluster', category: 'electrical', priority: 2, expected_value: 400, harvest_time_minutes: 25 },
      { name: 'iDrive Head Unit', category: 'electrical', priority: 2, expected_value: 500, harvest_time_minutes: 30 },
      { name: 'Navigation System', category: 'electrical', priority: 2, expected_value: 350, harvest_time_minutes: 25 },
      { name: 'Harman Kardon Speakers (set)', category: 'electrical', priority: 3, expected_value: 300, harvest_time_minutes: 60 },
      { name: 'Window Regulators (each)', category: 'electrical', priority: 3, expected_value: 100, harvest_time_minutes: 30 },

      // Suspension/Chassis
      { name: 'Front Subframe Assembly', category: 'suspension', priority: 2, expected_value: 350, harvest_time_minutes: 90 },
      { name: 'Rear Subframe Assembly', category: 'suspension', priority: 2, expected_value: 300, harvest_time_minutes: 75 },
      { name: 'Control Arms (set)', category: 'suspension', priority: 3, expected_value: 200, harvest_time_minutes: 45 },
      { name: 'Adaptive Suspension (set)', category: 'suspension', priority: 2, expected_value: 400, harvest_time_minutes: 50 },
      { name: 'Electric Power Steering Rack', category: 'suspension', priority: 2, expected_value: 400, harvest_time_minutes: 60 },

      // Body Panels
      { name: 'Hood/Bonnet (Aluminum)', category: 'exterior', priority: 3, expected_value: 300, harvest_time_minutes: 20 },
      { name: 'Front Doors (pair)', category: 'exterior', priority: 3, expected_value: 400, harvest_time_minutes: 40 },
      { name: 'Rear Doors (F55/F54/F60)', category: 'exterior', priority: 3, expected_value: 350, harvest_time_minutes: 35 },
      { name: 'Rear Hatch', category: 'exterior', priority: 3, expected_value: 220, harvest_time_minutes: 25 },
      { name: 'Clubman Split Doors (F54)', category: 'exterior', priority: 2, expected_value: 500, harvest_time_minutes: 40 },
      { name: 'Front Fenders (pair)', category: 'exterior', priority: 3, expected_value: 280, harvest_time_minutes: 30 },
      { name: 'Front Bumper', category: 'exterior', priority: 3, expected_value: 220, harvest_time_minutes: 20 },
      { name: 'JCW Bumpers (pair)', category: 'exterior', priority: 2, expected_value: 450, harvest_time_minutes: 25 },
      { name: 'Rear Bumper', category: 'exterior', priority: 3, expected_value: 180, harvest_time_minutes: 20 },

      // Lighting
      { name: 'LED Headlights (pair)', category: 'exterior', priority: 1, expected_value: 800, harvest_time_minutes: 30 },
      { name: 'Adaptive LED Headlights (pair)', category: 'exterior', priority: 1, expected_value: 1200, harvest_time_minutes: 35 },
      { name: 'Union Jack Taillights (pair)', category: 'exterior', priority: 2, expected_value: 400, harvest_time_minutes: 20 },
      { name: 'Standard Taillights (pair)', category: 'exterior', priority: 3, expected_value: 220, harvest_time_minutes: 20 },

      // Interior
      { name: 'Seats (front pair)', category: 'interior', priority: 2, expected_value: 400, harvest_time_minutes: 40 },
      { name: 'Heated/Cooled Seats (pair)', category: 'interior', priority: 2, expected_value: 600, harvest_time_minutes: 50 },
      { name: 'JCW Sport Seats (pair)', category: 'interior', priority: 1, expected_value: 800, harvest_time_minutes: 45 },
      { name: 'Rear Seat', category: 'interior', priority: 3, expected_value: 150, harvest_time_minutes: 20 },
      { name: 'Steering Wheel (multifunction)', category: 'interior', priority: 2, expected_value: 250, harvest_time_minutes: 15 },
      { name: 'JCW Steering Wheel', category: 'interior', priority: 2, expected_value: 350, harvest_time_minutes: 15 },
      { name: 'Center Console', category: 'interior', priority: 3, expected_value: 120, harvest_time_minutes: 30 },
      { name: 'Dashboard', category: 'interior', priority: 3, expected_value: 300, harvest_time_minutes: 90 },
      { name: 'Door Cards (set)', category: 'interior', priority: 3, expected_value: 180, harvest_time_minutes: 40 },
      { name: 'Ambient Lighting Kit', category: 'interior', priority: 3, expected_value: 150, harvest_time_minutes: 45 },
      { name: 'Piano Black Interior Trim', category: 'interior', priority: 3, expected_value: 200, harvest_time_minutes: 30 },
    ],
  },
];

async function main() {
  console.log('Creating platform templates for dismantling...\n');

  // Auth
  const authRes = await fetch(`${config.url}/xmlrpc/2/common`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/xml' },
    body: buildXmlRpcRequest('authenticate', [config.db, config.username, config.apiKey, {}]),
  });
  const uid = parseInt((await authRes.text()).match(/<int>(\d+)<\/int>/)?.[1] || '0');
  if (!uid) { console.log('Auth failed'); return; }
  console.log(`Authenticated as UID: ${uid}`);

  for (const template of PLATFORM_TEMPLATES) {
    console.log(`\n=== Creating template: ${template.name} ===`);

    // Create template
    const templateId = await execute(uid, 'x_dismantle_template', 'create', [{
      x_name: template.name,
      x_description: template.description,
      x_active: true,
    }]);

    console.log(`  Template created (ID: ${templateId})`);

    // Create template items
    let itemCount = 0;
    let sequence = 10;
    for (const part of template.parts) {
      // Map priority number to selection value
      const priorityMap: Record<number, string> = { 1: 'high', 2: 'medium', 3: 'low' };

      // Map category to valid selection (body -> exterior, as that's what body panels are)
      const categoryMap: Record<string, string> = {
        'body': 'exterior',
        'drivetrain': 'drivetrain',
        'electrical': 'electrical',
        'interior': 'interior',
        'suspension': 'suspension',
        'cooling': 'cooling',
        'exhaust': 'exhaust',
        'fuel': 'fuel',
        'engine': 'engine',
      };

      await execute(uid, 'x_dismantle_template_item', 'create', [{
        x_template_id: templateId,
        x_part_name: part.name,
        x_part_category: categoryMap[part.category] || 'other',
        x_priority: priorityMap[part.priority] || 'medium',
        x_default_value: part.expected_value,
        x_sequence: sequence,
      }]);
      itemCount++;
      sequence += 10;
    }

    console.log(`  Created ${itemCount} template items`);

    // Calculate totals
    const totalValue = template.parts.reduce((sum, p) => sum + p.expected_value, 0);
    const totalTime = template.parts.reduce((sum, p) => sum + p.harvest_time_minutes, 0);
    const totalHours = Math.floor(totalTime / 60);
    const remainingMinutes = totalTime % 60;

    console.log(`  Total expected value: $${totalValue.toLocaleString()}`);
    console.log(`  Total harvest time: ${totalHours}h ${remainingMinutes}m`);
  }

  console.log('\n=== Platform Templates Created ===');
  console.log(`\nTotal templates: ${PLATFORM_TEMPLATES.length}`);
  console.log('Templates available:');
  for (const t of PLATFORM_TEMPLATES) {
    console.log(`  - ${t.name}: ${t.parts.length} parts`);
  }
}

main().catch(console.error);
