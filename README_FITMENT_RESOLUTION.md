# Fitment Resolution Service - Internal Engineering Note

> **Step 35** of the Wilmek Inventory system build.

## What This Module Does

The fitment resolution service provides:

1. **Internal Fitment Storage** - Canonical fitment rows stored in app-side DB
2. **Resolution Engine** - Ranks, validates, and summarizes fitment for listings
3. **Listing-Safe Summaries** - Produces factual compatibility text for AI generation
4. **Publish Guardrails** - Blocks or flags ambiguous/missing fitment

## Core Principle: Internal DB is Authoritative

Fitment data for listing and publish readiness comes from your **internal fitment records**, not from:

- AI-generated prose
- Raw VIN decoder strings
- Unverified external sources

```
┌─────────────────────────────────────────────────────────────────────┐
│                    Source of Truth Hierarchy                         │
├─────────────────────────────────────────────────────────────────────┤
│  1. UsedPartFitmentRecord (internal DB)  →  AUTHORITATIVE           │
│  2. Odoo fitment fields                   →  Import source           │
│  3. VIN decode canonical vehicle          →  Enrichment only         │
│  4. AI listing generation                 →  Never invents fitment   │
└─────────────────────────────────────────────────────────────────────┘
```

## Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                         API Request                                  │
│  POST /api/internal/fitment/resolve                                 │
│  { odooUsedPartId: 123, applyToProjection: true }                   │
└─────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    Load Fitment Context                              │
│  - UsedPartProjection                                               │
│  - UsedPartFitmentRecord[] from DB                                  │
│  - Optional VIN decode for cross-reference                          │
└─────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    Rank Fitment Records                              │
│  Priority: primary > verified > exact > platformCode > year         │
└─────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    Detect Issues                                     │
│  - Missing fitment                                                  │
│  - Missing platform code                                            │
│  - Ambiguous (multiple broad rows, no primary)                      │
│  - Unverified records                                               │
│  - VIN/fitment mismatch                                             │
└─────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    Build Summary                                     │
│  Listing-safe text from ranked records                              │
│  Examples:                                                          │
│  - "Fits R56 2007–2010 Cooper S models with N14 engine."            │
│  - "Fits select F56 2014–2018 Cooper models."                       │
└─────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    Return Resolution Result                          │
│  status, summary, records, warnings, publishBlockers                │
└─────────────────────────────────────────────────────────────────────┘
```

## Resolution Status Meanings

| Status | Meaning | Listing Impact |
|--------|---------|----------------|
| `resolved` | Valid fitment with verified records | Can use for listing |
| `partial` | Fitment exists but unverified or incomplete | May need review |
| `missing` | No fitment records found | Blocks publish |
| `ambiguous` | Multiple conflicting or unclear records | Blocks publish |

## Key Components

### Fitment Records (`app/lib/fitment.ts`)

Persistence and utility functions for fitment data:

```typescript
// List fitment records for a part
const records = await listUsedPartFitmentRecords({
  tenantId,
  shopId,
  odooUsedPartId,
});

// Replace all fitment records
await replaceUsedPartFitmentRecords({
  tenantId,
  shopId,
  odooUsedPartId,
  records: [
    {
      platformCode: "R56",
      yearFrom: 2007,
      yearTo: 2010,
      model: "Cooper S",
      engine: "N14",
      isPrimary: true,
      isVerified: true,
      isExact: true,
    },
  ],
});
```

### Resolution Engine (`app/lib/fitment-resolution.ts`)

Orchestration for fitment resolution:

```typescript
// Resolve fitment
const result = await resolveFitmentForUsedPart({
  tenantId,
  shopId,
  odooUsedPartId,
  canonicalVehicleFacts: { generation: "R56" }, // optional VIN context
});

// Result includes:
// - status: "resolved" | "partial" | "missing" | "ambiguous"
// - summary: "Fits R56 2007–2010 Cooper S..."
// - records: FitmentRecordDto[]
// - warnings: FitmentResolutionWarning[]
// - canUseForListing: boolean
// - requiresHumanReview: boolean
```

### Listing Integration (`app/lib/listing-facts.ts`)

Resolved fitment flows into listing fact payloads:

```typescript
const factPayload = buildListingFactPayload({
  projection,
  mapping,
  vinFacts,
  resolvedFitment: result, // ← From resolution
});

// factPayload.resolvedFitment contains:
// - status
// - summary
// - records
// - warnings
// - canUseForListing
```

### Guardrails (`app/lib/listing-guardrails.ts`)

Fitment issues become publish blockers:

| Flag | Blocking | Reason |
|------|----------|--------|
| `missing_fitment` | Yes | No fitment data available |
| `ambiguous_fitment` | Yes | Fitment is unclear/conflicting |
| `partial_fitment` | No | Fitment is incomplete |
| `unverified_fitment` | No | Records not verified |
| `missing_platform` | Yes | Records missing platform code |
| `vin_fitment_mismatch` | No | VIN doesn't match fitment |

## API Routes

### Resolve Fitment

```http
POST /api/internal/fitment/resolve
Content-Type: application/json

{
  "odooUsedPartId": 123,
  "applyToProjection": true,
  "canonicalVehicleFacts": {
    "generation": "R56",
    "year": 2009
  }
}
```

Response:
```json
{
  "success": true,
  "data": {
    "action": "resolve_and_apply",
    "projection": {
      "hasFitment": true,
      "fitmentSummary": "Fits R56 2007–2010 Cooper S models.",
      "fitmentResolutionStatus": "resolved",
      "fitmentResolvedAt": "2024-01-15T12:00:00Z"
    },
    "resolution": {
      "status": "resolved",
      "summary": "Fits R56 2007–2010 Cooper S models.",
      "recordCount": 1,
      "verifiedCount": 1,
      "canUseForListing": true,
      "requiresHumanReview": false
    },
    "warnings": [],
    "publishBlockers": []
  }
}
```

### Get Fitment Records

```http
GET /api/internal/fitment/123
```

### Replace Fitment Records

```http
POST /api/internal/fitment/123
Content-Type: application/json

{
  "action": "replace_fitment_records",
  "records": [
    {
      "platformCode": "R56",
      "yearFrom": 2007,
      "yearTo": 2010,
      "model": "Cooper S",
      "engine": "N14",
      "isPrimary": true,
      "isVerified": true,
      "isExact": true
    }
  ],
  "resolveAfter": true
}
```

### Resolve and Apply

```http
POST /api/internal/fitment/123
Content-Type: application/json

{
  "action": "resolve_and_apply"
}
```

## VIN Decode Cross-Reference

VIN decode data can:

- Help identify donor vehicle platform
- Flag mismatches between VIN and fitment records
- Suggest likely compatible platforms for review

VIN decode **cannot**:

- Override explicit fitment records
- Silently expand compatibility claims
- Be used as final compatibility truth

## What This Step Does NOT Do

- ❌ Does NOT auto-import fitment from external sources
- ❌ Does NOT generate fitment from AI
- ❌ Does NOT publish to Shopify
- ❌ Does NOT provide customer-facing compatibility search
- ❌ Does NOT modify Odoo fitment data

---

## Do Not Do This

### ❌ Do NOT generate fitment from AI text

```typescript
// WRONG - AI invents compatibility
const fitment = aiOutput.fitmentSuggestions;

// RIGHT - Use internal DB records
const result = await resolveFitmentForUsedPart(params);
```

### ❌ Do NOT trust raw VIN decode as final compatibility truth

```typescript
// WRONG - VIN decode as source of truth
const compatible = vinRecord.canonicalGeneration === partPlatform;

// RIGHT - VIN enriches but DB records are authoritative
const result = await resolveFitmentForUsedPart({
  ...params,
  canonicalVehicleFacts: { generation: vinRecord.canonicalGeneration },
});
// Result includes vin_fitment_mismatch warning if needed
```

### ❌ Do NOT publish broad compatibility when resolution is ambiguous

```typescript
// WRONG - Publishing with ambiguous status
if (result.status === "ambiguous") {
  await publishToShopify(part); // Could misrepresent compatibility!
}

// RIGHT - Block publish on ambiguous
if (result.status === "ambiguous" || !result.canUseForListing) {
  // Requires human review
  return { blocked: true, reason: "fitment_requires_review" };
}
```

### ❌ Do NOT silently discard conflicting fitment rows

```typescript
// WRONG - Ignoring conflicts
const primary = records.find(r => r.isPrimary);
return { fitment: [primary] }; // Lost other records!

// RIGHT - Surface conflicts for review
const result = await resolveFitmentForUsedPart(params);
// result.warnings includes "inconsistent_fitment" if applicable
```

### ❌ Do NOT bypass tenant/shop scoping

```typescript
// WRONG - Global lookup
const records = await prisma.usedPartFitmentRecord.findMany({
  where: { odooUsedPartId },
});

// RIGHT - Scoped lookup
const records = await listUsedPartFitmentRecords({
  tenantId,
  shopId,
  odooUsedPartId,
});
```

---

## Database Schema

### UsedPartFitmentRecord

```prisma
model UsedPartFitmentRecord {
  id                    String              @id @default(cuid())
  tenantId              String
  shopId                String
  odooUsedPartId        Int
  usedPartProjectionId  String?

  // Fitment specification
  platformCode          String
  yearFrom              Int?
  yearTo                Int?
  model                 String?
  trim                  String?
  engine                String?
  side                  String?

  // Notes
  fitmentNotes          String?
  exclusionNotes        String?
  publicFitmentNotes    String?

  // Flags
  isExact               Boolean             @default(false)
  isVerified            Boolean             @default(false)
  isPrimary             Boolean             @default(false)

  // Source tracking
  source                FitmentRecordSource @default(odoo)
  checksum              String?

  @@index([tenantId])
  @@index([shopId])
  @@index([odooUsedPartId])
  @@index([platformCode])
  @@index([isPrimary])
  @@index([isVerified])
}
```

### UsedPartProjection (Fitment Fields)

```prisma
// Added to UsedPartProjection:
fitmentSummary            String?
fitmentWarningsJson       Json?
fitmentResolutionStatus   String?   // resolved, partial, missing, ambiguous
fitmentResolvedAt         DateTime?
```

---

## Files Added/Modified

| File | Type | Purpose |
|------|------|---------|
| `prisma/schema.prisma` | Modified | Added UsedPartFitmentRecord, fitment fields on projection |
| `app/lib/fitment.ts` | Created | Fitment types and persistence helpers |
| `app/lib/fitment-resolution.ts` | Created | Resolution engine |
| `app/lib/listing-facts.ts` | Modified | Added resolved fitment to fact payload |
| `app/lib/listing-guardrails.ts` | Modified | Added fitment guardrail flags |
| `app/api/internal/fitment/resolve/route.ts` | Created | Resolve endpoint |
| `app/api/internal/fitment/[odooUsedPartId]/route.ts` | Created | Per-part fitment management |

---

*Step 35 Complete - Ready for Step 36: Human Review and Approval Workflow*
