# VIN Decoder Integration + Vehicle Normalization - Internal Engineering Note

> **Step 34** of the Wilmek Inventory system build.

## What This Module Does

The VIN decoder integration provides:

1. **Cached VIN Decoding** - Decode VINs via external providers (default: NHTSA) with automatic caching
2. **MINI Vehicle Normalization** - Map decoded vehicle data to canonical MINI structure with platform codes
3. **Facts Integration** - Output normalized facts for AI listing generation

## Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                         API Request                                  │
│  POST /api/internal/vin/decode                                      │
│  { vin: "WMWMF7C54ATZ12345" }                                       │
└─────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    Check Cache                                       │
│  VinDecodeRecord by tenantId + shopId + vinHash                     │
│  If valid cached record exists → return immediately                  │
└─────────────────────────────────────────────────────────────────────┘
                                │ (cache miss)
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    VIN Provider Decode                               │
│  NHTSA vPIC API (free, no key required)                             │
│  Returns raw JSON payload                                            │
└─────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    Normalize Payload                                 │
│  Extract: make, model, year, trim, engine, body style, etc.         │
│  Provider-agnostic intermediate format                               │
└─────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    MINI Normalization                                │
│  Check if MINI → Map to canonical structure                         │
│  Determine platform code (R50, R53, F56, etc.)                      │
│  Normalize model, trim, engine, body style                          │
└─────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    Persist VinDecodeRecord                           │
│  Store raw + normalized payloads                                    │
│  Store canonical MINI fields                                        │
│  Set cache TTL (default 90 days)                                    │
└─────────────────────────────────────────────────────────────────────┘
```

## MINI Platform Codes

The system maps model years and body styles to official MINI platform codes:

### First Generation (R-series)

| Code | Name | Years | Body Styles |
|------|------|-------|-------------|
| R50 | Hardtop (One/Cooper) | 2002-2006 | Hardtop |
| R52 | Convertible | 2004-2008 | Convertible |
| R53 | Hardtop S/JCW | 2002-2006 | Hardtop |

### Second Generation (R-series)

| Code | Name | Years | Body Styles |
|------|------|-------|-------------|
| R55 | Clubman | 2007-2014 | Clubman |
| R56 | Hardtop | 2007-2013 | Hardtop |
| R57 | Convertible | 2009-2015 | Convertible |
| R58 | Coupe | 2011-2015 | Coupe |
| R59 | Roadster | 2012-2015 | Roadster |
| R60 | Countryman | 2010-2016 | Countryman |
| R61 | Paceman | 2013-2016 | Paceman |

### Third Generation (F-series)

| Code | Name | Years | Body Styles |
|------|------|-------|-------------|
| F54 | Clubman | 2015-present | Clubman |
| F55 | Hardtop 4-Door | 2014-present | Hardtop 4 Door |
| F56 | Hardtop 2-Door | 2014-present | Hardtop |
| F57 | Convertible | 2016-present | Convertible |
| F60 | Countryman | 2017-present | Countryman |

## Key Components

### VIN Provider (`app/lib/vin.ts`)

Provider wrapper that abstracts VIN decoding:

```typescript
// Decode a single VIN
const result = await decodeVin("WMWMF7C54ATZ12345");

// Result contains:
// - success: boolean
// - provider: "nhtsa"
// - rawPayload: original API response
// - normalizedPayload: extracted fields in common format
```

**Supported Providers:**
- `nhtsa` (default) - Free NHTSA vPIC API, no API key required
- Future: `carmd`, `vincario`, etc.

### Vehicle Normalization (`app/lib/vehicle-normalization.ts`)

MINI-specific normalization logic:

```typescript
import { normalizeToCanonicalMini } from "./vehicle-normalization";

const canonical = normalizeToCanonicalMini(normalizedPayload);
// Returns:
// {
//   make: "MINI",
//   model: "Cooper S",
//   trim: "Base",
//   engine: "1.6L 4-cyl Turbo",
//   bodyStyle: "Hardtop",
//   drivetrain: "FWD",
//   transmission: "Manual 6-speed",
//   generation: "R56",
//   modelYear: 2010
// }
```

**Normalization Features:**
- Model aliases: "JCW" → "John Cooper Works" → "JCW"
- Body style aliases: "Hatchback" → "Hardtop"
- Trim aliases: "john cooper works" → "JCW"
- Engine normalization with displacement and forced induction
- Platform code determination by year + body style + model

### VIN Sync (`app/lib/vin-sync.ts`)

Orchestration layer for decoding, caching, and persistence:

```typescript
import { decodeAndCacheVin } from "./vin-sync";

const result = await decodeAndCacheVin({
  tenantId: "default-tenant",
  shopId: "default-shop",
  vin: "WMWMF7C54ATZ12345",
  forceRefresh: false,
});

// Result contains:
// - success: boolean
// - record: VinDecodeRecord (Prisma model)
// - canonical: CanonicalMiniVehicle
// - fromCache: boolean
```

## API Routes

### Decode VIN

```http
POST /api/internal/vin/decode
Content-Type: application/json

{
  "vin": "WMWMF7C54ATZ12345",
  "forceRefresh": false
}
```

Response:
```json
{
  "success": true,
  "data": {
    "vin": "WMWMF7C54ATZ12345",
    "fromCache": false,
    "record": {
      "id": "clx...",
      "vin": "WMWMF7C54ATZ12345",
      "decodeStatus": "success",
      "canonicalMake": "MINI",
      "canonicalModel": "Cooper S",
      "canonicalGeneration": "R56",
      "modelYear": 2010,
      "provider": "nhtsa",
      "decodedAt": "2024-01-15T12:00:00Z"
    },
    "canonical": {
      "make": "MINI",
      "model": "Cooper S",
      "generation": "R56",
      "modelYear": 2010,
      ...
    }
  }
}
```

### Batch Decode

```http
POST /api/internal/vin/decode
Content-Type: application/json

{
  "vins": [
    "WMWMF7C54ATZ12345",
    "WMWZS3C5XEWP12345"
  ],
  "forceRefresh": false
}
```

### Get Cached VIN

```http
GET /api/internal/vin/WMWMF7C54ATZ12345
```

### Decode Single VIN (POST)

```http
POST /api/internal/vin/WMWMF7C54ATZ12345
Content-Type: application/json

{
  "forceRefresh": true
}
```

## Environment Configuration

```env
VIN_DECODER_ENABLED=true
VIN_DECODER_PROVIDER=nhtsa
VIN_DECODER_API_KEY=           # Not required for NHTSA
VIN_DECODER_CACHE_TTL_DAYS=90
```

VIN decoding is **disabled by default**. Routes return appropriate errors when:
- `VIN_DECODER_ENABLED` is false
- Provider is not configured
- API key is missing (for providers that require one)

## Database Schema

### VinDecodeRecord

```prisma
model VinDecodeRecord {
  id                    String          @id @default(cuid())

  // Tenant/Shop scope
  tenantId              String
  shopId                String

  // VIN identification
  vin                   String
  vinHash               String          // SHA-256 for indexing

  // Provider metadata
  provider              String
  providerVersion       String?

  // Decode status
  decodeStatus          VinDecodeStatus
  errorMessage          String?

  // Raw and normalized payloads
  rawPayloadJson        Json?
  normalizedPayloadJson Json?

  // Canonical MINI fields
  canonicalMake         String?
  canonicalModel        String?
  canonicalTrim         String?
  canonicalEngine       String?
  canonicalBodyStyle    String?
  canonicalDrivetrain   String?
  canonicalTransmission String?
  canonicalGeneration   String?
  modelYear             Int?

  // Cache management
  checksum              String?
  decodedAt             DateTime?
  lastUsedAt            DateTime?

  @@unique([tenantId, shopId, vinHash])
}
```

## Integration with Listing Generation

The VIN decoder output can be passed to the AI listing generation pipeline:

```typescript
import { vinRecordToFacts } from "./vin-sync";

// Get VIN record
const vinRecord = await getCachedVinRecord({ tenantId, shopId, vin });

// Convert to facts format for AI generation
const vinFacts = vinRecordToFacts(vinRecord);

// Pass to listing generation
const result = await generateAiListingDraft({
  tenantId,
  shopId,
  projection,
  mapping,
  vinFacts,  // ← VIN-decoded facts
});
```

## What This Step Does NOT Do

- ❌ Does NOT auto-decode VINs on part import
- ❌ Does NOT update Odoo with decoded data
- ❌ Does NOT validate VIN check digits (relies on provider)
- ❌ Does NOT support non-MINI vehicles (returns partial status)
- ❌ Does NOT background process VIN decodes

---

## Do Not Do This

### ❌ Do NOT hardcode platform codes

```typescript
// WRONG - hardcoded logic
if (year >= 2007 && year <= 2013) {
  return "R56";
}

// RIGHT - use platform definitions
const platform = determinePlatformCode(modelYear, bodyStyle, model);
```

### ❌ Do NOT skip cache validation

```typescript
// WRONG - using stale cache
const record = await getCachedVinRecord(params);
return record; // Could be expired!

// RIGHT - validate cache TTL
const record = await getCachedVinRecord(params);
if (record && isCacheValid(record)) {
  return record;
}
// Re-decode if expired
```

### ❌ Do NOT trust raw provider output directly

```typescript
// WRONG - using raw values
const model = rawPayload.Results.find(r => r.Variable === "Model")?.Value;

// RIGHT - normalize through pipeline
const normalized = normalizeNhtsaResponse(rawPayload.Results);
const canonical = normalizeToCanonicalMini(normalized);
```

### ❌ Do NOT bypass tenant/shop scoping

```typescript
// WRONG - global cache lookup
const record = await prisma.vinDecodeRecord.findFirst({
  where: { vin },
});

// RIGHT - scoped lookup
const record = await getCachedVinRecord({
  tenantId,
  shopId,
  vin,
});
```

---

## Files Added/Modified

| File | Type | Purpose |
|------|------|---------|
| `prisma/schema.prisma` | Modified | Added VinDecodeRecord model, VinDecodeStatus enum |
| `app/lib/env.ts` | Modified | Added VIN decoder configuration |
| `app/lib/vin.ts` | Created | VIN provider wrapper |
| `app/lib/vehicle-normalization.ts` | Created | MINI normalization logic |
| `app/lib/vin-sync.ts` | Created | Orchestration and caching |
| `app/api/internal/vin/decode/route.ts` | Created | Decode endpoint |
| `app/api/internal/vin/[vin]/route.ts` | Created | Single VIN endpoint |

---

*Step 34 Complete - Ready for Step 35: Webhook Handlers for Shopify Product/Inventory Updates*
