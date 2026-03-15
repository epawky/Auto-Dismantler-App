# Shopify Publish Execution - Internal Engineering Note

> **Step 37** of the Wilmek Inventory system build.

## What This Module Does

The publish execution layer provides:

1. **Review-Gated Publishing** - Only approved items can publish to Shopify
2. **Deterministic Payloads** - Titles and content built from approved sources
3. **Idempotent Execution** - Stable keys prevent duplicate operations
4. **Full Audit Trail** - Every publish/archive attempt is recorded
5. **Explicit State Management** - Create/update/archive paths are distinct

## Core Principle: No Auto-Publish

Publishing to Shopify requires:

- Review-approved projection
- No blocking publish blockers
- Valid canonical title
- Approved pricing
- Successful payload build

```
┌─────────────────────────────────────────────────────────────────────┐
│                     Publish Gating Chain                             │
├─────────────────────────────────────────────────────────────────────┤
│  1. projection.reviewApprovedForPublish = true                      │
│  2. projection.publishBlockers = [] (no blocking items)             │
│  3. Canonical title exists                                          │
│  4. Price candidate exists                                          │
│  5. Payload builds without errors                                   │
│  6. Shopify context available                                       │
└─────────────────────────────────────────────────────────────────────┘
```

## Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                    API Request                                       │
│  POST /api/internal/publish/prepare                                 │
│  POST /api/internal/publish/execute                                 │
│  POST /api/internal/publish/archive                                 │
└─────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    Payload Preparation                               │
│  prepareUsedPartPublishPayload()                                    │
│  - Load projection, mapping, AI draft, review item                  │
│  - Validate gating requirements                                     │
│  - Build deterministic payload                                      │
│  - Return blockers/warnings if not ready                            │
└─────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    Publish Execution                                 │
│  executeUsedPartPublish()                                           │
│  - Create execution record                                          │
│  - Call Shopify Admin API                                           │
│  - Update mapping with remote IDs                                   │
│  - Update projection sync status                                    │
│  - Record success/error                                             │
└─────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    State Updates                                     │
│  UsedPartMapping:                                                   │
│    - shopifyProductId, variantId, inventoryItemId                   │
│    - isPublished = true                                             │
│    - publishState = "published"                                     │
│    - lastPublishedAt = now                                          │
│    - lastPublishedChecksum = sourceChecksum                         │
└─────────────────────────────────────────────────────────────────────┘
```

## Canonical Title Preservation

The canonical title from Odoo/projection is **NEVER** modified:

```typescript
// In buildShopifyUsedPartPublishPayload:
const canonicalTitle = projection.title;

// Title is passed directly to Shopify
const payload: ShopifyPublishPayload = {
  title: canonicalTitle,  // Never altered
  // ...
};
```

AI-generated content contributes:
- Description HTML
- Bullet points
- Condition summary
- Fitment summary
- Buyer notes

But **NOT** the title.

## Key Components

### Shopify Admin Wrapper (`app/lib/shopify-admin.ts`)

Low-level Shopify GraphQL API access:

```typescript
// Get admin context
const context = await getShopifyAdminContext(shopId);

// Create product
const result = await createShopifyUsedPartListing(context, payload);

// Update product
const result = await updateShopifyUsedPartListing(context, updatePayload);

// Archive product
const result = await archiveShopifyUsedPartListing(context, { productId });
```

### Payload Builders (`app/lib/publish-payloads.ts`)

Deterministic payload construction:

```typescript
// Prepare without executing
const result = await prepareUsedPartPublishPayload({
  tenantId,
  shopId,
  odooUsedPartId,
});

if (result.ready) {
  // result.payload contains ShopifyPublishPayload
  // result.action is "create" or "update"
}

if (!result.ready) {
  // result.blockers explains why
}
```

### Publish Execution (`app/lib/publish-execution.ts`)

Orchestration with audit trail:

```typescript
// Single item publish
const result = await executeUsedPartPublish({
  tenantId,
  shopId,
  odooUsedPartId,
  actor: "user@example.com",
});

// Batch publish
const batchResult = await executePublishBatch({
  tenantId,
  shopId,
  onlyApproved: true,
  pageSize: 50,
  actor: "batch-job",
});

// Archive
const archiveResult = await executeUsedPartArchive({
  tenantId,
  shopId,
  odooUsedPartId,
});
```

## API Routes

### Prepare Publish

```http
POST /api/internal/publish/prepare
Content-Type: application/json

{
  "odooUsedPartId": 123
}
```

Response (ready):
```json
{
  "success": true,
  "data": {
    "ready": true,
    "action": "create",
    "blockers": [],
    "warnings": ["missing_photos"],
    "payload": {
      "sourceChecksum": "abc123...",
      "metadata": {
        "odooUsedPartId": 123,
        "projectionId": "clx...",
        "canonicalTitle": "R56 Cooper S Supercharger"
      },
      "payloadPreview": {
        "title": "R56 Cooper S Supercharger",
        "status": "ACTIVE"
      }
    }
  }
}
```

Response (not ready):
```json
{
  "success": true,
  "data": {
    "ready": false,
    "action": "create",
    "blockers": ["review_not_approved", "missing_price"],
    "warnings": []
  }
}
```

### Execute Publish (Single)

```http
POST /api/internal/publish/execute
Content-Type: application/json

{
  "mode": "single",
  "odooUsedPartId": 123
}
```

Response:
```json
{
  "success": true,
  "data": {
    "mode": "single",
    "result": {
      "success": true,
      "action": "create",
      "odooUsedPartId": 123,
      "executionRecordId": "clx...",
      "shopifyProductId": "gid://shopify/Product/123456",
      "shopifyVariantId": "gid://shopify/ProductVariant/789"
    }
  }
}
```

### Execute Publish (Batch)

```http
POST /api/internal/publish/execute
Content-Type: application/json

{
  "mode": "batch",
  "onlyApproved": true,
  "page": 1,
  "pageSize": 50
}
```

Response:
```json
{
  "success": true,
  "data": {
    "mode": "batch",
    "syncRunId": "clx...",
    "summary": {
      "total": 50,
      "published": 42,
      "updated": 5,
      "conflicts": 1,
      "errors": 2,
      "skipped": 0
    }
  }
}
```

### Archive

```http
POST /api/internal/publish/archive
Content-Type: application/json

{
  "odooUsedPartId": 123
}
```

Response:
```json
{
  "success": true,
  "data": {
    "success": true,
    "odooUsedPartId": 123,
    "shopifyProductId": "gid://shopify/Product/123456"
  }
}
```

## Database Schema

### PublishExecutionRecord

```prisma
model PublishExecutionRecord {
  id                    String                  @id @default(cuid())
  tenantId              String
  shopId                String
  odooUsedPartId        Int
  usedPartProjectionId  String?
  usedPartMappingId     String?
  aiListingDraftId      String?
  reviewItemId          String?
  syncRunId             String?
  syncAttemptId         String?

  action                PublishAction           // create, update, archive
  status                PublishExecutionStatus  // pending, success, error, skipped, conflict
  idempotencyKey        String
  sourceChecksum        String?

  payloadJson           Json?
  resultJson            Json?
  errorMessage          String?

  shopifyProductId      String?
  shopifyVariantId      String?
  shopifyInventoryItemId String?

  executedAt            DateTime
  finishedAt            DateTime?

  @@index([odooUsedPartId])
  @@index([action])
  @@index([status])
  @@index([idempotencyKey])
}
```

### UsedPartMapping (Updated Fields)

```prisma
// Added fields:
isPublished             Boolean         @default(false)
publishState            String?         // draft, published, archived, error
lastPublishedAt         DateTime?
lastArchivedAt          DateTime?
lastPublishError        String?
shopifyLocationId       String?
```

## Environment Configuration

```env
# Enable Shopify publishing
SHOPIFY_PUBLISH_ENABLED=true

# Shopify Admin API version
SHOPIFY_ADMIN_API_VERSION=2024-10
```

## What This Step Does NOT Do

- Does NOT publish without approved review state
- Does NOT run background workers for batch publish
- Does NOT build storefront UI
- Does NOT handle billing
- Does NOT manage inventory sync beyond initial quantity
- Does NOT handle image uploads (separate concern)

---

## Do Not Do This

### Do NOT publish without approved review state

```typescript
// WRONG - Skipping review check
const result = await executeUsedPartPublish({
  tenantId,
  shopId,
  odooUsedPartId,
  skipReviewCheck: true,  // This would bypass review
});

// RIGHT - Always check review state
const prep = await prepareUsedPartPublishPayload(params);
if (!prep.ready) {
  // Handle blockers, don't force publish
}
```

### Do NOT mark published on payload prep alone

```typescript
// WRONG - Marking success before Shopify call
await prisma.usedPartMapping.update({
  where: { id: mappingId },
  data: { isPublished: true },  // Too early!
});

// RIGHT - Only update after successful Shopify response
const result = await createShopifyUsedPartListing(context, payload);
if (result.success) {
  await updateMappingAfterPublish({
    mappingId,
    shopifyProductId: result.productId,
    // ...
  });
}
```

### Do NOT overwrite canonical title with AI output

```typescript
// WRONG - Using AI title
const payload = {
  title: aiDraft.generatedTitle,  // Never do this
};

// RIGHT - Always use projection canonical title
const payload = {
  title: projection.title,  // Canonical, never altered
};
```

### Do NOT ignore idempotency keys

```typescript
// WRONG - Creating execution without idempotency
await prisma.publishExecutionRecord.create({
  data: {
    // Missing idempotencyKey
  },
});

// RIGHT - Always include stable idempotency key
const idempotencyKey = buildPublishIdempotencyKey({
  odooUsedPartId,
  action,
  sourceChecksum,
});
await createPublishExecutionRecord({
  idempotencyKey,
  // ...
});
```

### Do NOT collapse create/update/archive into one path

```typescript
// WRONG - Single "sync" function that guesses action
async function syncToShopify(params) {
  // Vague logic that might create, update, or archive
}

// RIGHT - Explicit distinct functions
await executeUsedPartPublish(params);  // Decides create vs update internally
await executeUsedPartArchive(params);  // Explicit archive
```

---

## Files Added/Modified

| File | Type | Purpose |
|------|------|---------|
| `prisma/schema.prisma` | Modified | Added PublishExecutionRecord, updated UsedPartMapping |
| `app/lib/env.ts` | Modified | Added Shopify publish configuration |
| `app/lib/shopify-admin.ts` | Created | Shopify Admin API wrapper |
| `app/lib/publish-payloads.ts` | Created | Deterministic payload builders |
| `app/lib/publish-execution.ts` | Created | Publish orchestration with audit |
| `app/api/internal/publish/prepare/route.ts` | Created | Prepare endpoint |
| `app/api/internal/publish/execute/route.ts` | Created | Execute endpoint |
| `app/api/internal/publish/archive/route.ts` | Created | Archive endpoint |

---

*Step 37 Complete - Ready for Step 38: Odoo Gateway Wiring / Retry Workers*
