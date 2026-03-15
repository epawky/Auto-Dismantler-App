# AI Listing Generation Pipeline - Internal Engineering Note

> **Step 33** of the Wilmek Inventory system build.

## What This Pipeline Does

The AI listing generation pipeline produces **draft listing copy** for used auto parts using structured facts. It is designed with hard guardrails to ensure:

1. **Canonical titles are deterministic and locked** - built from Odoo fields via title templates
2. **AI only generates secondary copy** - subtitles, bullet points, descriptions, buyer notes
3. **All claims are fact-based** - no invented fitment, testing status, or specifications
4. **Human review is part of the workflow** - drafts can be approved, rejected, or superseded

## Core Principle: Title is Locked

The canonical listing title is **never** generated or modified by AI.

```
Odoo Form Fields → Title Template → Canonical Title → AI Receives as Input → AI Returns Unchanged
```

The title is:
- Built deterministically from Odoo fields using `mini.listing.title.template`
- Passed to the AI as a locked input
- Validated post-generation to ensure it wasn't modified
- If modified, the draft is automatically **rejected**

## Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                         API Request                                  │
│  POST /api/internal/listings/generate                               │
│  { odooUsedPartId, vinFacts?, fitmentFacts? }                       │
└─────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    Load Projection + Mapping                         │
│  UsedPartProjection contains normalized Odoo data                   │
│  UsedPartMapping tracks Shopify link status                         │
└─────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    Build Facts Payload                               │
│  - Identity (part ID, name, code)                                   │
│  - Canonical Title (LOCKED)                                         │
│  - Donor Vehicle (year, model, platform)                            │
│  - VIN-Decoded Facts (if provided)                                  │
│  - Fitment (from DB or provided)                                    │
│  - Condition (grade, tested status, defects)                        │
│  - Pricing                                                          │
│  - Publish Rules                                                    │
└─────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    AI Generation                                     │
│  OpenAI-compatible chat completion                                  │
│  System prompt enforces guardrails                                  │
│  JSON-only output required                                          │
└─────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    Post-Generation Validation                        │
│  - Title unchanged? ✓                                               │
│  - No "tested" claims if untested? ✓                                │
│  - No broad fitment if no fitment data? ✓                           │
│  - No "complete hardware" if missing? ✓                             │
│  - Valid JSON structure? ✓                                          │
└─────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    Determine Status + Flags                          │
│  Status: validated | needs_review | rejected                        │
│  Flags: missing_fitment, untested_part, significant_defects, etc.   │
└─────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    Persist AiListingDraft                            │
│  Store all generated content                                        │
│  Store validation results                                           │
│  Store review flags                                                 │
│  Link to projection                                                 │
└─────────────────────────────────────────────────────────────────────┘
```

## Key Components

### Facts Payload (`app/lib/listing-facts.ts`)

The facts payload is the **single source of truth** for AI generation:

| Section | Purpose |
|---------|---------|
| `canonicalTitle` | Locked title - must be returned unchanged |
| `identity` | Part identification (ID, ref, name, code) |
| `donorVehicle` | Source vehicle details |
| `vinDecodedFacts` | Normalized VIN data (optional) |
| `fitment` | Compatibility data from DB |
| `condition` | Grade, tested status, defects |
| `pricing` | Price candidates |
| `publishRules` | Channel and blockers |

### AI Provider (`app/lib/ai.ts`)

- OpenAI-compatible chat completions
- System prompt enforces all guardrails
- JSON-only output format
- Temperature 0.3 for consistency

### Guardrails (`app/lib/listing-guardrails.ts`)

Post-generation validation rules:

| Rule | Validation |
|------|------------|
| Title Lock | `canonicalTitle` must equal projection title exactly |
| Tested Claims | No "tested/working" if `isTested === false` |
| Fitment Claims | No broad compatibility if no fitment data |
| Hardware Claims | No "complete hardware" if missing hardware notes exist |
| Structure | Valid JSON, array types, required fields |

### Review Flags

Flags that may require human review:

| Flag | Blocking | Reason |
|------|----------|--------|
| `ai_validation_failed` | Yes | Validation errors found |
| `publish_blockers` | Yes | Part has publish blockers |
| `missing_fitment` | No | No fitment data available |
| `missing_images` | No | No primary image |
| `untested_part` | No | Part not tested |
| `significant_defects` | No | Defect notes present |
| `missing_hardware` | No | Hardware notes present |
| `poor_condition` | No | Grade C or D |

### Draft Status Flow

```
draft → validated → approved → (ready for publish)
     ↘ needs_review → approved/rejected
     ↘ rejected

superseded (when new draft created)
```

## API Routes

### Generate Draft

```http
POST /api/internal/listings/generate
Content-Type: application/json

{
  "odooUsedPartId": 123,
  "vinFacts": { ... },      // optional
  "fitmentFacts": [ ... ],  // optional
  "forceNewDraft": false    // optional
}
```

### Get Listing Details

```http
GET /api/internal/listings/[odooUsedPartId]
```

Returns projection, mapping, and latest AI draft.

### Actions

```http
POST /api/internal/listings/[odooUsedPartId]
Content-Type: application/json

{ "action": "generate" }
{ "action": "approve_draft", "draftId": "..." }
{ "action": "reject_draft", "draftId": "...", "reason": "..." }
```

## Environment Configuration

```env
AI_GENERATION_ENABLED=true
AI_PROVIDER=openai
AI_MODEL=gpt-4o-mini
AI_LISTING_PROMPT_VERSION=1.0.0
OPENAI_API_KEY=sk-...
```

AI generation is **disabled by default**. Routes fail gracefully when:
- `AI_GENERATION_ENABLED` is false
- API key is missing
- Provider is not configured

## What This Step Does NOT Do

- ❌ Does NOT publish to Shopify
- ❌ Does NOT run background workers
- ❌ Does NOT auto-approve drafts
- ❌ Does NOT modify the canonical title
- ❌ Does NOT invent fitment data
- ❌ Does NOT store generated content as the source of truth

---

## Do Not Do This

### ❌ Do NOT let AI rewrite the canonical title

```typescript
// WRONG - AI modifies title
const title = aiOutput.canonicalTitle; // Could be different!

// RIGHT - Always use projection title
const title = projection.title; // Deterministic, locked
```

### ❌ Do NOT let AI infer unsupported fitment

```typescript
// WRONG - AI invents compatibility
"fits all 2002-2008 MINI Cooper models"

// RIGHT - Only claim what's in fitment data
"Fits 2006 MINI Cooper S (R53)" // Based on donor vehicle only
```

### ❌ Do NOT auto-approve drafts with failed validation

```typescript
// WRONG - Ignoring validation
if (draft) {
  await approveAiListingDraft(draft.id);
}

// RIGHT - Check validation first
if (validation.valid && !shouldRequireHumanReview(validation)) {
  // Can auto-approve
} else {
  // Needs human review
}
```

### ❌ Do NOT publish directly from raw AI output

```typescript
// WRONG - Using AI output as source of truth
await shopify.updateProduct({
  title: aiOutput.canonicalTitle,  // Could be wrong!
  description: aiOutput.descriptionHtml,
});

// RIGHT - Use projection + approved draft
await shopify.updateProduct({
  title: projection.title,  // Deterministic
  description: approvedDraft.generatedDescriptionHtml,
});
```

### ❌ Do NOT treat AI copy as the source of truth

The source of truth is:
- **Odoo** for part data, condition, pricing
- **Title template** for canonical title
- **Internal DB** for fitment
- **VIN decoder** for vehicle normalization

AI copy is **derived content** that requires human approval.

---

## Files Added/Modified

| File | Type | Purpose |
|------|------|---------|
| `prisma/schema.prisma` | Modified | Added AiListingDraft model, AI fields on projection |
| `app/lib/env.ts` | Created | Environment config with AI settings |
| `app/lib/ai.ts` | Created | AI provider wrapper |
| `app/lib/listing-facts.ts` | Created | Facts payload builder |
| `app/lib/listing-guardrails.ts` | Created | Validation and review flags |
| `app/lib/listing-generation.ts` | Created | Orchestration layer |
| `app/api/internal/listings/generate/route.ts` | Created | Generate endpoint |
| `app/api/internal/listings/[odooUsedPartId]/route.ts` | Created | Single listing endpoint |

---

*Step 33 Complete - Ready for Step 34: VIN Decoder Integration + Vehicle Normalization*
