import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData, useSubmit } from "@remix-run/react";
import {
  Page,
  Layout,
  Card,
  DataTable,
  Text,
  BlockStack,
  Button,
  TextField,
  InlineStack,
  Badge,
} from "@shopify/polaris";
import { useState, useCallback } from "react";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin } = await authenticate.admin(request);

  const response = await admin.graphql(`
    query {
      products(first: 50) {
        edges {
          node {
            id
            title
            handle
            status
            totalInventory
            variants(first: 10) {
              edges {
                node {
                  id
                  title
                  sku
                  inventoryQuantity
                  inventoryItem {
                    id
                  }
                }
              }
            }
          }
        }
      }
      locations(first: 10) {
        edges {
          node {
            id
            name
            isActive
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

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const formData = await request.formData();
  const action = formData.get("_action");

  if (action === "updateInventory") {
    const inventoryItemId = formData.get("inventoryItemId") as string;
    const locationId = formData.get("locationId") as string;
    const quantity = parseInt(formData.get("quantity") as string, 10);

    await admin.graphql(`
      mutation inventoryAdjustQuantities($input: InventoryAdjustQuantitiesInput!) {
        inventoryAdjustQuantities(input: $input) {
          userErrors {
            field
            message
          }
          inventoryAdjustmentGroup {
            reason
          }
        }
      }
    `, {
      variables: {
        input: {
          reason: "correction",
          name: "available",
          changes: [{
            inventoryItemId,
            locationId,
            delta: quantity,
          }],
        },
      },
    });

    return json({ success: true });
  }

  return json({ error: "Unknown action" }, { status: 400 });
};

export default function Inventory() {
  const { products, locations } = useLoaderData<typeof loader>();
  const submit = useSubmit();
  const [searchQuery, setSearchQuery] = useState("");

  const handleSearchChange = useCallback(
    (value: string) => setSearchQuery(value),
    []
  );

  const filteredProducts = products.filter((product: any) =>
    product.node.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
    product.node.variants.edges.some((v: any) =>
      v.node.sku?.toLowerCase().includes(searchQuery.toLowerCase())
    )
  );

  const rows = filteredProducts.flatMap((product: any) =>
    product.node.variants.edges.map((variant: any) => [
      product.node.title,
      variant.node.title !== "Default Title" ? variant.node.title : "-",
      variant.node.sku || "-",
      variant.node.inventoryQuantity,
      <Badge
        key={variant.node.id}
        tone={
          variant.node.inventoryQuantity > 10
            ? "success"
            : variant.node.inventoryQuantity > 0
            ? "warning"
            : "critical"
        }
      >
        {variant.node.inventoryQuantity > 10
          ? "In Stock"
          : variant.node.inventoryQuantity > 0
          ? "Low Stock"
          : "Out of Stock"}
      </Badge>,
    ])
  );

  return (
    <Page
      title="Inventory Management"
      primaryAction={
        <Button variant="primary" onClick={() => {}}>
          Sync with Odoo
        </Button>
      }
    >
      <BlockStack gap="500">
        <Card>
          <BlockStack gap="300">
            <InlineStack gap="300" align="space-between">
              <div style={{ width: "300px" }}>
                <TextField
                  label=""
                  placeholder="Search products or SKU..."
                  value={searchQuery}
                  onChange={handleSearchChange}
                  autoComplete="off"
                />
              </div>
              <Text as="p" variant="bodyMd">
                Showing {filteredProducts.length} of {products.length} products
              </Text>
            </InlineStack>
          </BlockStack>
        </Card>

        <Card>
          <DataTable
            columnContentTypes={["text", "text", "text", "numeric", "text"]}
            headings={["Product", "Variant", "SKU", "Quantity", "Status"]}
            rows={rows}
            hoverable
            pagination={{
              hasNext: false,
              hasPrevious: false,
            }}
          />
        </Card>

        <Layout>
          <Layout.Section variant="oneThird">
            <Card>
              <BlockStack gap="200">
                <Text as="h2" variant="headingMd">
                  Locations
                </Text>
                {locations.map((location: any) => (
                  <InlineStack key={location.node.id} gap="200" align="space-between">
                    <Text as="span">{location.node.name}</Text>
                    <Badge tone={location.node.isActive ? "success" : "info"}>
                      {location.node.isActive ? "Active" : "Inactive"}
                    </Badge>
                  </InlineStack>
                ))}
              </BlockStack>
            </Card>
          </Layout.Section>
        </Layout>
      </BlockStack>
    </Page>
  );
}
