/**
 * Test Shopify API connection
 */
import 'dotenv/config';

const config = {
  storeUrl: process.env.SHOPIFY_STORE_URL!,
  accessToken: process.env.SHOPIFY_ADMIN_API_TOKEN!,
  apiVersion: '2024-01',
};

async function main() {
  console.log('Testing Shopify API connection...\n');
  console.log(`Store: ${config.storeUrl}`);
  console.log(`Token: ${config.accessToken?.slice(0, 10)}...`);

  const baseUrl = `https://${config.storeUrl}/admin/api/${config.apiVersion}`;

  // Test 1: Get shop info
  console.log('\n=== Shop Info ===');
  try {
    const response = await fetch(`${baseUrl}/shop.json`, {
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': config.accessToken,
      },
    });

    if (!response.ok) {
      console.log(`Error: ${response.status} ${response.statusText}`);
      const text = await response.text();
      console.log(text);
      return;
    }

    const data = await response.json();
    console.log(`  Name: ${data.shop.name}`);
    console.log(`  Email: ${data.shop.email}`);
    console.log(`  Domain: ${data.shop.domain}`);
    console.log(`  Plan: ${data.shop.plan_name}`);
  } catch (e) {
    console.log(`  Error: ${e}`);
  }

  // Test 2: Get locations
  console.log('\n=== Inventory Locations ===');
  try {
    const response = await fetch(`${baseUrl}/locations.json`, {
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': config.accessToken,
      },
    });
    const data = await response.json();
    for (const loc of data.locations || []) {
      console.log(`  ${loc.id}: ${loc.name} (${loc.active ? 'active' : 'inactive'})`);
    }
  } catch (e) {
    console.log(`  Error: ${e}`);
  }

  // Test 3: Get product count
  console.log('\n=== Products ===');
  try {
    const response = await fetch(`${baseUrl}/products/count.json`, {
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': config.accessToken,
      },
    });
    const data = await response.json();
    console.log(`  Total products: ${data.count}`);
  } catch (e) {
    console.log(`  Error: ${e}`);
  }

  console.log('\n=== Connection Successful ===');
}

main().catch(console.error);
