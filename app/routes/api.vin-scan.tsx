/**
 * API Route for VIN OCR Scanning using Claude Vision
 *
 * POST /api/vin-scan - Extract VIN from an image using Claude's vision API
 *
 * Request body: { image: "data:image/..." } (base64 encoded image)
 * Response: { vin: "...", confidence: 0.95 } or { error: "..." }
 */

import { json, type ActionFunctionArgs } from "@remix-run/node";

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || "";
const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";

interface ClaudeMessage {
  role: "user" | "assistant";
  content: Array<{
    type: "text" | "image";
    text?: string;
    source?: {
      type: "base64";
      media_type: string;
      data: string;
    };
  }>;
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, { status: 405 });
  }

  if (!ANTHROPIC_API_KEY) {
    return json(
      { error: "Anthropic API key not configured. Set ANTHROPIC_API_KEY environment variable." },
      { status: 500 }
    );
  }

  try {
    const body = await request.json();
    const { image } = body;

    if (!image) {
      return json({ error: "No image provided" }, { status: 400 });
    }

    // Parse base64 image
    let mediaType = "image/jpeg";
    let imageData = image;

    // Handle data URL format
    if (image.startsWith("data:")) {
      const match = image.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        mediaType = match[1];
        imageData = match[2];
      } else {
        return json({ error: "Invalid image format" }, { status: 400 });
      }
    }

    // Call Claude API with vision
    const response = await fetch(ANTHROPIC_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-20250514",
        max_tokens: 256,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64",
                  media_type: mediaType,
                  data: imageData,
                },
              },
              {
                type: "text",
                text: `Look at this image and extract the Vehicle Identification Number (VIN).

A VIN is a 17-character code that uniquely identifies a vehicle. It contains letters and numbers but never uses I, O, or Q.

If you find a VIN, respond with ONLY the VIN in this exact JSON format:
{"vin": "WBSPH9C50GWK35274", "confidence": 0.95}

The confidence should be a number between 0 and 1 indicating how certain you are.

If you cannot find a VIN or the image is unclear, respond with:
{"vin": null, "error": "Brief reason why VIN could not be extracted"}

Important: Only output valid JSON, no other text.`,
              },
            ],
          },
        ],
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Claude API error:", response.status, errorText);
      return json(
        { error: `Claude API error: ${response.status}` },
        { status: 500 }
      );
    }

    const result = await response.json();

    // Extract the text response
    const textContent = result.content?.find((c: any) => c.type === "text");
    if (!textContent?.text) {
      return json({ error: "No response from Claude" }, { status: 500 });
    }

    // Parse the JSON response
    try {
      const parsed = JSON.parse(textContent.text.trim());

      if (parsed.error) {
        return json({ error: parsed.error }, { status: 400 });
      }

      if (parsed.vin) {
        // Validate VIN format
        const vin = parsed.vin.toUpperCase().replace(/[^A-HJ-NPR-Z0-9]/g, "");

        if (vin.length === 17) {
          return json({
            vin,
            confidence: parsed.confidence || 0.8,
            raw: parsed.vin,
          });
        } else if (vin.length >= 11) {
          // Partial VIN (older vehicles or partial read)
          return json({
            vin,
            confidence: (parsed.confidence || 0.8) * 0.7, // Lower confidence for partial
            raw: parsed.vin,
            partial: true,
          });
        }
      }

      return json({ error: "Could not extract valid VIN from image" }, { status: 400 });
    } catch (parseErr) {
      console.error("Failed to parse Claude response:", textContent.text);
      // Try to extract VIN from free-form text
      const vinMatch = textContent.text.match(/[A-HJ-NPR-Z0-9]{17}/i);
      if (vinMatch) {
        return json({
          vin: vinMatch[0].toUpperCase(),
          confidence: 0.6,
          raw: vinMatch[0],
        });
      }
      return json({ error: "Could not parse VIN from response" }, { status: 500 });
    }
  } catch (error) {
    console.error("VIN scan error:", error);
    return json(
      { error: error instanceof Error ? error.message : "Failed to process image" },
      { status: 500 }
    );
  }
}

// GET handler for health check
export async function loader() {
  return json({
    status: "ok",
    hasApiKey: !!ANTHROPIC_API_KEY,
  });
}
