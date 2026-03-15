/**
 * AI Provider Wrapper
 *
 * Minimal abstraction for AI listing generation.
 * Currently supports OpenAI-compatible chat completions.
 */

import {
  aiGenerationEnabled,
  aiProvider,
  aiModel,
  aiPromptVersion,
  getAiApiKey,
  isAiConfigured,
} from "./env";

// =============================================================================
// Types
// =============================================================================

export interface AiListingGenerationInput {
  canonicalTitle: string;
  identity: {
    odooUsedPartId: number;
    odooUsedPartRef: string;
    partName: string;
    partCode?: string;
    conditionGrade?: string;
    serialNumber?: string;
  };
  donorVehicle: {
    year?: number;
    model?: string;
    trim?: string;
    engine?: string;
    color?: string;
    platformCode?: string;
    side?: string;
  };
  vinDecodedFacts?: {
    make?: string;
    model?: string;
    year?: number;
    engine?: string;
    transmission?: string;
    drivetrain?: string;
    bodyStyle?: string;
  };
  fitment: {
    hasFitment: boolean;
    fitmentCount: number;
    fitmentRows: Array<{
      platformCode: string;
      yearStart: number;
      yearEnd: number;
      engine?: string;
      notes?: string;
    }>;
  };
  condition: {
    grade?: string;
    isTested: boolean;
    testingSummary?: string;
    defectNotes?: string;
    missingHardwareNotes?: string;
    conditionSummary?: string;
  };
  pricing: {
    estimatedPrice?: number;
    publishedPrice?: number;
    actualPrice?: number;
  };
  publishRules: {
    channel: string;
    blockers: string[];
    isReadyToPublish: boolean;
  };
}

export interface AiListingGenerationRawOutput {
  canonicalTitle: string;
  subtitle?: string;
  bulletPoints?: string[];
  conditionSummary?: string;
  buyerNotes?: string;
  fitmentSummary?: string;
  descriptionHtml?: string;
  warnings?: string[];
}

export interface AiListingGenerationResult {
  output: AiListingGenerationRawOutput;
  provider: string;
  model: string;
  promptVersion: string;
  rawResponse: unknown;
}

// =============================================================================
// System Prompt
// =============================================================================

const SYSTEM_PROMPT = `You are a professional automotive parts listing copywriter for a salvage yard. Your job is to generate clear, accurate, and professional listing copy for used auto parts.

CRITICAL RULES:
1. The "canonicalTitle" field is LOCKED and must be returned EXACTLY as provided. Do not modify it in any way.
2. Do NOT invent or assume fitment compatibility beyond what is explicitly provided in the fitment facts.
3. Do NOT claim parts are "tested" or "working" unless isTested is true in the condition facts.
4. Do NOT claim "complete with hardware" or similar if missingHardwareNotes indicates missing items.
5. Do NOT invent specifications, part numbers, or compatibility not present in the input facts.
6. Base ALL claims on the structured facts provided.

OUTPUT FORMAT:
You must respond with valid JSON only. No markdown, no explanations, just the JSON object.

The JSON must have this structure:
{
  "canonicalTitle": "exact title from input - DO NOT MODIFY",
  "subtitle": "optional short subtitle highlighting key features",
  "bulletPoints": ["array of 3-5 key selling points"],
  "conditionSummary": "brief condition description based on facts",
  "buyerNotes": "important notes for buyers, caveats, shipping info",
  "fitmentSummary": "compatibility statement based ONLY on provided fitment data",
  "descriptionHtml": "<p>HTML formatted description</p>",
  "warnings": ["any warnings or caveats about the listing"]
}`;

// =============================================================================
// AI Generation
// =============================================================================

export class AiGenerationError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = "AiGenerationError";
  }
}

function buildUserPrompt(input: AiListingGenerationInput): string {
  return `Generate listing copy for this used auto part. Remember: the canonicalTitle is LOCKED and must be returned unchanged.

FACTS PAYLOAD:
${JSON.stringify(input, null, 2)}

Generate the JSON response now.`;
}

async function callOpenAiCompatible(
  input: AiListingGenerationInput
): Promise<AiListingGenerationResult> {
  const apiKey = getAiApiKey();
  if (!apiKey) {
    throw new AiGenerationError(
      "AI API key not configured",
      "API_KEY_MISSING"
    );
  }

  const baseUrl =
    aiProvider.toLowerCase() === "anthropic"
      ? "https://api.anthropic.com/v1"
      : "https://api.openai.com/v1";

  const endpoint = `${baseUrl}/chat/completions`;

  const requestBody = {
    model: aiModel,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(input) },
    ],
    temperature: 0.3,
    max_tokens: 2000,
    response_format: { type: "json_object" },
  };

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new AiGenerationError(
      `AI API request failed: ${response.status}`,
      "API_REQUEST_FAILED",
      { status: response.status, body: errorText }
    );
  }

  const responseData = await response.json();

  const content = responseData.choices?.[0]?.message?.content;
  if (!content) {
    throw new AiGenerationError(
      "AI response missing content",
      "RESPONSE_MISSING_CONTENT",
      responseData
    );
  }

  let parsedOutput: AiListingGenerationRawOutput;
  try {
    parsedOutput = JSON.parse(content);
  } catch (parseError) {
    throw new AiGenerationError(
      "Failed to parse AI JSON response",
      "JSON_PARSE_ERROR",
      { content, parseError }
    );
  }

  return {
    output: parsedOutput,
    provider: aiProvider,
    model: aiModel,
    promptVersion: aiPromptVersion,
    rawResponse: responseData,
  };
}

/**
 * Generate listing draft using configured AI provider
 */
export async function generateListingDraftWithAi(
  input: AiListingGenerationInput
): Promise<AiListingGenerationResult> {
  if (!aiGenerationEnabled) {
    throw new AiGenerationError(
      "AI generation is disabled",
      "AI_DISABLED"
    );
  }

  if (!isAiConfigured()) {
    throw new AiGenerationError(
      "AI is not properly configured",
      "AI_NOT_CONFIGURED"
    );
  }

  switch (aiProvider.toLowerCase()) {
    case "openai":
    case "anthropic":
      return callOpenAiCompatible(input);
    default:
      return callOpenAiCompatible(input);
  }
}

/**
 * Check if AI generation is available
 */
export function isAiGenerationAvailable(): boolean {
  return aiGenerationEnabled && isAiConfigured();
}
