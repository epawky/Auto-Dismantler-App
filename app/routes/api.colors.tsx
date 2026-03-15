/**
 * API Route for Mini Cooper Colors
 *
 * GET /api/colors - Get all colors, optionally filtered by type
 * GET /api/colors?type=exterior - Get exterior colors only
 * GET /api/colors?type=interior - Get interior colors only
 */

import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { prisma } from "../db.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const colorType = url.searchParams.get("type"); // "exterior" or "interior"

  try {
    const where = colorType ? { colorType } : {};

    const colors = await prisma.miniColor.findMany({
      where,
      orderBy: [{ colorType: "asc" }, { name: "asc" }],
      select: {
        id: true,
        code: true,
        name: true,
        colorType: true,
        hexCode: true,
        isMetallic: true,
        yearStart: true,
        yearEnd: true,
      },
    });

    // Group by type for easier frontend consumption
    const exterior = colors.filter((c) => c.colorType === "exterior");
    const interior = colors.filter((c) => c.colorType === "interior");

    return json({
      success: true,
      data: {
        colors,
        exterior,
        interior,
        counts: {
          total: colors.length,
          exterior: exterior.length,
          interior: interior.length,
        },
      },
    });
  } catch (error) {
    console.error("Error fetching colors:", error);
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Failed to fetch colors",
      },
      { status: 500 }
    );
  }
}
