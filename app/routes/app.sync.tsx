import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData, useActionData, useSubmit, useNavigation } from "@remix-run/react";
import {
  Page,
  Layout,
  Card,
  Text,
  BlockStack,
  Button,
  Banner,
  ProgressBar,
  DataTable,
  Badge,
  InlineStack,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { createOdooClient } from "../services/odoo.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);

  // Get Odoo settings
  const odooSettings = await prisma.odooSettings.findUnique({
    where: { shop: session.shop },
  });

  // Get recent sync history
  const recentSyncs = await prisma.inventorySync.findMany({
    orderBy: { lastSyncedAt: "desc" },
    take: 20,
  });

  // Get Shopify product count
  const response = await admin.graphql(`
    query {
      products(first: 1) {
        edges {
          node {
            id
          }
        }
      }
      productsCount {
        count
      }
    }
  `);

  const data = await response.json();
  const productCount = data.data?.productsCount?.count || 0;

  return json({
    hasOdooConfig: !!odooSettings,
    odooUrl: odooSettings?.odooUrl || "",
    productCount,
    recentSyncs,
    lastSyncTime: recentSyncs[0]?.lastSyncedAt || null,
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();
  const action = formData.get("_action");

  if (action === "testConnection") {
    const odooSettings = await prisma.odooSettings.findUnique({
      where: { shop: session.shop },
    });

    if (!odooSettings) {
      return json({ error: "No Odoo configuration found" }, { status: 400 });
    }

    try {
      const client = await createOdooClient(odooSettings);
      const result = await client.testConnection();
      return json(result);
    } catch (error) {
      return json({
        success: false,
        message: error instanceof Error ? error.message : "Connection failed",
      });
    }
  }

  if (action === "syncInventory") {
    const odooSettings = await prisma.odooSettings.findUnique({
      where: { shop: session.shop },
    });

    if (!odooSettings) {
      return json({ error: "No Odoo configuration found" }, { status: 400 });
    }

    try {
      // Fetch all products from Shopify
      const response = await admin.graphql(`
        query {
          products(first: 100) {
            edges {
              node {
                id
                title
                variants(first: 50) {
                  edges {
                    node {
                      id
                      sku
                      inventoryQuantity
                    }
                  }
                }
              }
            }
          }
        }
      `);

      const data = await response.json();
      const products = data.data?.products?.edges || [];

      // Sync with Odoo
      const client = await createOdooClient(odooSettings);
      const result = await client.syncProducts(products);

      // Save sync records
      for (const detail of result.details) {
        await prisma.inventorySync.create({
          data: {
            shopifyProductId: detail.shopifyId,
            odooProductId: detail.odooId?.toString(),
            syncStatus: detail.action,
            errorMessage: detail.message,
          },
        });
      }

      return json({
        success: result.success,
        message: `Synced ${result.synced} products`,
        details: result.details,
        errors: result.errors,
      });
    } catch (error) {
      return json({
        success: false,
        message: error instanceof Error ? error.message : "Sync failed",
      });
    }
  }

  return json({ error: "Unknown action" }, { status: 400 });
};

export default function Sync() {
  const { hasOdooConfig, odooUrl, productCount, recentSyncs, lastSyncTime } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const submit = useSubmit();
  const navigation = useNavigation();

  const isSyncing = navigation.state === "submitting";

  const handleTestConnection = () => {
    const formData = new FormData();
    formData.set("_action", "testConnection");
    submit(formData, { method: "post" });
  };

  const handleSync = () => {
    const formData = new FormData();
    formData.set("_action", "syncInventory");
    submit(formData, { method: "post" });
  };

  const syncHistoryRows = recentSyncs.map((sync: any) => [
    sync.shopifyProductId.split("/").pop() || sync.shopifyProductId,
    sync.odooProductId || "-",
    <Badge
      key={sync.id}
      tone={
        sync.syncStatus === "updated"
          ? "success"
          : sync.syncStatus === "error"
          ? "critical"
          : "info"
      }
    >
      {sync.syncStatus}
    </Badge>,
    new Date(sync.lastSyncedAt).toLocaleString(),
    sync.errorMessage || "-",
  ]);

  return (
    <Page
      title="Sync with Odoo"
      primaryAction={
        <Button
          variant="primary"
          onClick={handleSync}
          loading={isSyncing}
          disabled={!hasOdooConfig}
        >
          {isSyncing ? "Syncing..." : "Start Sync"}
        </Button>
      }
    >
      <BlockStack gap="500">
        {!hasOdooConfig && (
          <Banner tone="warning">
            <p>
              Odoo is not configured. Please go to{" "}
              <a href="/app/settings">Settings</a> to set up your Odoo
              connection.
            </p>
          </Banner>
        )}

        {actionData && "success" in actionData && (
          <Banner tone={actionData.success ? "success" : "critical"}>
            <p>{actionData.message}</p>
          </Banner>
        )}

        <Layout>
          <Layout.Section>
            <Card>
              <BlockStack gap="400">
                <Text as="h2" variant="headingMd">
                  Sync Status
                </Text>
                <InlineStack gap="400">
                  <BlockStack gap="100">
                    <Text as="span" variant="bodyMd" tone="subdued">
                      Shopify Products
                    </Text>
                    <Text as="span" variant="headingLg">
                      {productCount}
                    </Text>
                  </BlockStack>
                  <BlockStack gap="100">
                    <Text as="span" variant="bodyMd" tone="subdued">
                      Odoo Connection
                    </Text>
                    <Badge tone={hasOdooConfig ? "success" : "critical"}>
                      {hasOdooConfig ? "Configured" : "Not Configured"}
                    </Badge>
                  </BlockStack>
                  <BlockStack gap="100">
                    <Text as="span" variant="bodyMd" tone="subdued">
                      Last Sync
                    </Text>
                    <Text as="span" variant="bodyMd">
                      {lastSyncTime
                        ? new Date(lastSyncTime).toLocaleString()
                        : "Never"}
                    </Text>
                  </BlockStack>
                </InlineStack>

                {isSyncing && (
                  <BlockStack gap="200">
                    <Text as="p">Syncing inventory data...</Text>
                    <ProgressBar progress={50} />
                  </BlockStack>
                )}
              </BlockStack>
            </Card>
          </Layout.Section>

          <Layout.Section variant="oneThird">
            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">
                  Quick Actions
                </Text>
                <Button onClick={handleTestConnection} disabled={!hasOdooConfig}>
                  Test Odoo Connection
                </Button>
                <Button url="/app/settings">Configure Odoo</Button>
              </BlockStack>
            </Card>
          </Layout.Section>
        </Layout>

        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">
              Sync History
            </Text>
            {recentSyncs.length > 0 ? (
              <DataTable
                columnContentTypes={["text", "text", "text", "text", "text"]}
                headings={[
                  "Shopify ID",
                  "Odoo ID",
                  "Status",
                  "Synced At",
                  "Message",
                ]}
                rows={syncHistoryRows}
              />
            ) : (
              <Text as="p" tone="subdued">
                No sync history yet. Start a sync to see results here.
              </Text>
            )}
          </BlockStack>
        </Card>
      </BlockStack>
    </Page>
  );
}
