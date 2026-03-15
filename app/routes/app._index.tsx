import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";
import {
  Page,
  Layout,
  Card,
  Text,
  BlockStack,
  InlineGrid,
  Box,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin } = await authenticate.admin(request);

  // Fetch inventory summary from Shopify
  const response = await admin.graphql(`
    query {
      products(first: 10) {
        edges {
          node {
            id
            title
            totalInventory
          }
        }
      }
      locations(first: 5) {
        edges {
          node {
            id
            name
          }
        }
      }
    }
  `);

  const data = await response.json();

  return json({
    products: data.data?.products?.edges || [],
    locations: data.data?.locations?.edges || [],
  });
};

export default function Index() {
  const { products, locations } = useLoaderData<typeof loader>();

  const totalInventory = products.reduce(
    (sum: number, p: any) => sum + (p.node.totalInventory || 0),
    0
  );

  return (
    <Page title="Auto Dismantler Dashboard">
      <BlockStack gap="500">
        <InlineGrid gap="400" columns={3}>
          <Card>
            <BlockStack gap="200">
              <Text as="h2" variant="headingMd">
                Total Products
              </Text>
              <Text as="p" variant="headingLg">
                {products.length}
              </Text>
            </BlockStack>
          </Card>
          <Card>
            <BlockStack gap="200">
              <Text as="h2" variant="headingMd">
                Total Inventory
              </Text>
              <Text as="p" variant="headingLg">
                {totalInventory}
              </Text>
            </BlockStack>
          </Card>
          <Card>
            <BlockStack gap="200">
              <Text as="h2" variant="headingMd">
                Locations
              </Text>
              <Text as="p" variant="headingLg">
                {locations.length}
              </Text>
            </BlockStack>
          </Card>
        </InlineGrid>

        <Layout>
          <Layout.Section>
            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">
                  Recent Products
                </Text>
                {products.map((product: any) => (
                  <Box key={product.node.id} padding="200">
                    <InlineGrid columns={2}>
                      <Text as="span">{product.node.title}</Text>
                      <Text as="span" alignment="end">
                        Stock: {product.node.totalInventory}
                      </Text>
                    </InlineGrid>
                  </Box>
                ))}
              </BlockStack>
            </Card>
          </Layout.Section>

          <Layout.Section variant="oneThird">
            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">
                  Quick Actions
                </Text>
                <Text as="p">
                  • Sync inventory with Odoo
                </Text>
                <Text as="p">
                  • View low stock alerts
                </Text>
                <Text as="p">
                  • Export inventory report
                </Text>
              </BlockStack>
            </Card>
          </Layout.Section>
        </Layout>
      </BlockStack>
    </Page>
  );
}
