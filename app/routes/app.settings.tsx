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
  TextField,
  FormLayout,
  Banner,
  Divider,
  InlineStack,
  Badge,
} from "@shopify/polaris";
import { useState, useCallback } from "react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { createOdooClient } from "../services/odoo.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);

  const odooSettings = await prisma.odooSettings.findUnique({
    where: { shop: session.shop },
  });

  return json({
    shop: session.shop,
    odooSettings: odooSettings
      ? {
          odooUrl: odooSettings.odooUrl,
          odooDb: odooSettings.odooDb,
          odooUser: odooSettings.odooUser,
          isActive: odooSettings.isActive,
          // Don't expose API key
        }
      : null,
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const formData = await request.formData();
  const action = formData.get("_action");

  if (action === "saveOdoo") {
    const odooUrl = formData.get("odooUrl") as string;
    const odooDb = formData.get("odooDb") as string;
    const odooUser = formData.get("odooUser") as string;
    const odooApiKey = formData.get("odooApiKey") as string;

    // Validate required fields
    if (!odooUrl || !odooDb || !odooUser || !odooApiKey) {
      return json({ error: "All fields are required" }, { status: 400 });
    }

    // Test connection before saving
    try {
      const client = await createOdooClient({
        odooUrl,
        odooDb,
        odooUser,
        odooApiKey,
      });
      await client.testConnection();
    } catch (error) {
      return json(
        {
          error: `Connection failed: ${
            error instanceof Error ? error.message : "Unknown error"
          }`,
        },
        { status: 400 }
      );
    }

    // Save or update settings
    await prisma.odooSettings.upsert({
      where: { shop: session.shop },
      update: {
        odooUrl,
        odooDb,
        odooUser,
        odooApiKey,
        isActive: true,
      },
      create: {
        shop: session.shop,
        odooUrl,
        odooDb,
        odooUser,
        odooApiKey,
        isActive: true,
      },
    });

    return json({ success: true, message: "Odoo settings saved successfully" });
  }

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

  if (action === "disconnect") {
    await prisma.odooSettings.update({
      where: { shop: session.shop },
      data: { isActive: false },
    });

    return json({ success: true, message: "Odoo disconnected" });
  }

  return json({ error: "Unknown action" }, { status: 400 });
};

export default function Settings() {
  const { shop, odooSettings } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const submit = useSubmit();
  const navigation = useNavigation();

  const isSubmitting = navigation.state === "submitting";

  const [odooUrl, setOdooUrl] = useState(odooSettings?.odooUrl || "");
  const [odooDb, setOdooDb] = useState(odooSettings?.odooDb || "");
  const [odooUser, setOdooUser] = useState(odooSettings?.odooUser || "");
  const [odooApiKey, setOdooApiKey] = useState("");

  const handleOdooUrlChange = useCallback((value: string) => setOdooUrl(value), []);
  const handleOdooDbChange = useCallback((value: string) => setOdooDb(value), []);
  const handleOdooUserChange = useCallback((value: string) => setOdooUser(value), []);
  const handleOdooApiKeyChange = useCallback((value: string) => setOdooApiKey(value), []);

  const handleSave = () => {
    const formData = new FormData();
    formData.set("_action", "saveOdoo");
    formData.set("odooUrl", odooUrl);
    formData.set("odooDb", odooDb);
    formData.set("odooUser", odooUser);
    formData.set("odooApiKey", odooApiKey);
    submit(formData, { method: "post" });
  };

  const handleTestConnection = () => {
    const formData = new FormData();
    formData.set("_action", "testConnection");
    submit(formData, { method: "post" });
  };

  return (
    <Page title="Settings">
      <BlockStack gap="500">
        {actionData && "error" in actionData && (
          <Banner tone="critical">
            <p>{actionData.error}</p>
          </Banner>
        )}

        {actionData && "success" in actionData && actionData.success && (
          <Banner tone="success">
            <p>{actionData.message}</p>
          </Banner>
        )}

        <Layout>
          <Layout.AnnotatedSection
            title="Shop Information"
            description="Your Shopify store details"
          >
            <Card>
              <BlockStack gap="300">
                <InlineStack gap="200" align="space-between">
                  <Text as="span" variant="bodyMd">
                    Shop Domain
                  </Text>
                  <Text as="span" variant="bodyMd" fontWeight="semibold">
                    {shop}
                  </Text>
                </InlineStack>
              </BlockStack>
            </Card>
          </Layout.AnnotatedSection>

          <Layout.AnnotatedSection
            title="Odoo Integration"
            description="Connect your Odoo ERP system to sync inventory data between Shopify and Odoo."
          >
            <Card>
              <BlockStack gap="400">
                <InlineStack gap="200" align="space-between">
                  <Text as="h2" variant="headingMd">
                    Connection Status
                  </Text>
                  <Badge tone={odooSettings?.isActive ? "success" : "critical"}>
                    {odooSettings?.isActive ? "Connected" : "Not Connected"}
                  </Badge>
                </InlineStack>

                <Divider />

                <FormLayout>
                  <TextField
                    label="Odoo URL"
                    value={odooUrl}
                    onChange={handleOdooUrlChange}
                    placeholder="https://your-company.odoo.com"
                    helpText="Your Odoo instance URL (e.g., https://mycompany.odoo.com)"
                    autoComplete="off"
                  />

                  <TextField
                    label="Database Name"
                    value={odooDb}
                    onChange={handleOdooDbChange}
                    placeholder="your-database"
                    helpText="The Odoo database name"
                    autoComplete="off"
                  />

                  <TextField
                    label="Username / Email"
                    value={odooUser}
                    onChange={handleOdooUserChange}
                    placeholder="user@example.com"
                    helpText="Your Odoo login email"
                    autoComplete="off"
                  />

                  <TextField
                    label="API Key"
                    value={odooApiKey}
                    onChange={handleOdooApiKeyChange}
                    type="password"
                    placeholder={odooSettings ? "••••••••" : "Enter API key"}
                    helpText="Generate from Odoo: Settings → Users → API Keys"
                    autoComplete="off"
                  />
                </FormLayout>

                <InlineStack gap="300">
                  <Button
                    variant="primary"
                    onClick={handleSave}
                    loading={isSubmitting}
                  >
                    Save Settings
                  </Button>
                  {odooSettings?.isActive && (
                    <Button onClick={handleTestConnection}>
                      Test Connection
                    </Button>
                  )}
                </InlineStack>
              </BlockStack>
            </Card>
          </Layout.AnnotatedSection>

          <Layout.AnnotatedSection
            title="Sync Settings"
            description="Configure how inventory syncs between Shopify and Odoo"
          >
            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">
                  Sync Options
                </Text>
                <Text as="p" tone="subdued">
                  Additional sync configuration options coming soon:
                </Text>
                <BlockStack gap="100">
                  <Text as="p">• Automatic sync scheduling</Text>
                  <Text as="p">• Field mapping customization</Text>
                  <Text as="p">• Conflict resolution rules</Text>
                  <Text as="p">• Webhook notifications</Text>
                </BlockStack>
              </BlockStack>
            </Card>
          </Layout.AnnotatedSection>
        </Layout>
      </BlockStack>
    </Page>
  );
}
