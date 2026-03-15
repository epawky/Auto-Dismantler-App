import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { topic, shop, payload } = await authenticate.webhook(request);

  console.log(`Received ${topic} webhook from ${shop}`);

  switch (topic) {
    case "APP_UNINSTALLED":
      // Clean up shop data when app is uninstalled
      await prisma.session.deleteMany({ where: { shop } });
      await prisma.odooSettings.deleteMany({ where: { shop } });
      break;

    case "PRODUCTS_UPDATE":
      // Handle product updates - could trigger Odoo sync
      console.log("Product updated:", payload);
      break;

    case "INVENTORY_LEVELS_UPDATE":
      // Handle inventory level changes
      console.log("Inventory updated:", payload);
      // Could trigger sync to Odoo here
      break;

    default:
      console.log(`Unhandled webhook topic: ${topic}`);
  }

  return new Response(null, { status: 200 });
};
