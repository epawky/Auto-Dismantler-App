# Sync Hardening Layer - Internal Engineering Note

> **Step 31** of the Wilmek Inventory system build.

## What This Layer Adds

The sync hardening layer provides **safety rails and auditability** for the Odoo → Shopify sync pipeline. It ensures:

1. **No silent conflicts** - All ambiguous states are explicitly detected and recorded
2. **Idempotent operations** - Duplicate requests are safely handled
3. **Full audit trail** - Every sync attempt is logged with checksums and outcomes
4. **Explicit state transitions** - Publish preparation is separated from actual publishing
5. **Retry-safe design** - Operations can be safely retried without data corruption

## Key Concepts

### Projection vs Mapping vs Sync Event vs Sync Run vs Sync Attempt

| Concept | Purpose | Scope | Lifecycle |
|---------|---------|-------|-----------|
| **UsedPartProjection** | Shopify-ready snapshot of Odoo data | Single used part | Updated on each Odoo sync, versioned with checksum |
| **UsedPartMapping** | Links Odoo ID ↔ Shopify ID, tracks sync state | Single used part | Created once, updated on sync success/conflict |
| **UsedPartSyncEvent** | Webhook or trigger event for a single part | Single used part | Created on webhook receipt, processed once |
| **SyncRun** | Batch-level execution record | Multiple parts | One per batch refresh or publish batch |
| **SyncAttempt** | Item-level outcome within a run | Single part | One per item per operation within a run |

### Data Flow

```
Odoo Webhook
     │
     ▼
UsedPartSyncEvent (queued)
     │
     ▼
┌────────────────────┐
│  Projection Layer  │
│  (Step 30)         │
└────────────────────┘
     │
     ▼
UsedPartProjection (Shopify-ready data)
     │
     ▼
┌────────────────────┐
│  Hardening Layer   │◄── SyncRun (batch audit)
│  (Step 31)         │◄── SyncAttempt (item audit)
└────────────────────┘
     │
     ▼
UsedPartMapping (conflict state, checksums)
     │
     ▼
[Publish Payload Ready - NOT SENT]
     │
     ▼ (Future Step)
Shopify API
```

## Idempotency Keys

Idempotency keys ensure that duplicate operations are safely handled. Keys are SHA-256 hashes built from deterministic inputs:

### Key Types

| Key Type | Components | Purpose |
|----------|------------|---------|
| Projection Refresh | `tenantId + shopId + odooUsedPartId + sourceChecksum` | Prevent duplicate projections for same data |
| Publish Prepare | `tenantId + shopId + projectionId + contentChecksum` | Prevent duplicate publish preparations |
| Publish Mutation | `projectionId + contentChecksum + operationType` | Ensure Shopify mutations are idempotent |
| Sync Run | `tenantId + shopId + runType + timestamp + batchId` | Track batch executions |
| Sync Attempt | `syncRunId + entityType + entityKey + operation + checksum` | Track individual item outcomes |

### Usage Pattern

```typescript
import { buildProjectionRefreshIdempotencyKey } from "../lib/idempotency";

const key = buildProjectionRefreshIdempotencyKey({
  tenantId: "tenant-123",
  shopId: "shop-456",
  odooUsedPartId: 789,
  sourceChecksum: "abc123...",
});

// Check if already processed
const existing = await getAttemptByIdempotencyKey(key);
if (existing?.status === "success") {
  return existing; // Return cached result
}
```

## Conflict Detection

Conflicts are **explicitly detected** before any sync operation. The system never silently resolves ambiguous states.

### Conflict Codes

| Code | Blocking | Meaning |
|------|----------|---------|
| `NONE` | No | No conflict |
| `MISSING_PROJECTION` | Yes | No projection exists for this part |
| `MISSING_USED_PART_MAPPING` | Yes | No mapping record exists |
| `NOT_READY_TO_PUBLISH` | Yes | Projection has publish blockers |
| `ARCHIVED_PROJECTION` | Yes | Part sold/scrapped in Odoo |
| `FAILED_PROJECTION` | Yes | Projection failed, needs review |
| `STALE_PROJECTION` | Yes | Superseded by newer version |
| `CHECKSUM_MISMATCH` | No | Content changed since last sync |
| `MISSING_SHOPIFY_LINK` | Yes | No Shopify product linked |
| `SHOPIFY_LINK_EXISTS` | Yes | Can't create - product exists |
| `DELETED_IN_ODOO` | Yes | Part deleted upstream |
| `DELETED_IN_SHOPIFY` | Yes | Product deleted in Shopify |

### Detection Flow

```typescript
import { detectUsedPartMappingConflict } from "../lib/conflicts";

const conflict = detectUsedPartMappingConflict({
  mapping,
  projection,
  requireShopifyLink: false,
  operation: "prepare",
});

if (conflict.blocking) {
  // Record conflict, do not proceed
  await markUsedPartMappingConflict({
    mappingId: mapping.id,
    conflictCode: conflict.code,
    conflictMessage: conflict.message,
  });
  return { ok: false, conflict };
}
```

## Publish Preparation (Without Publishing)

The `prepareUsedPartForPublish()` function validates and assembles everything needed to publish to Shopify **without actually calling the Shopify API**.

### What It Does

1. ✅ Loads projection and mapping
2. ✅ Detects conflicts
3. ✅ Builds publish payload (title, price, images, etc.)
4. ✅ Determines operation type (create vs update)
5. ✅ Creates audit trail (SyncAttempt)
6. ❌ Does NOT call Shopify
7. ❌ Does NOT mark as published

### Return Value

```typescript
interface PreparePublishResult {
  ok: boolean;
  attemptId?: string;
  conflict?: SyncConflictResult;
  payload?: {
    projectionId: string;
    mappingId: string;
    title: string;
    price: number;
    operationType: "create" | "update";
    contentChecksum: string;
    shopifyProductId?: string; // For updates
    // ... other fields needed for Shopify mutation
  };
  error?: string;
}
```

### Usage

```typescript
const result = await prepareUsedPartForPublish({
  tenantId: "tenant-123",
  shopId: "shop-456",
  odooUsedPartId: 789,
  requireExistingShopifyLink: false,
  createSyncAttempt: true,
});

if (result.ok && result.payload) {
  // Payload is ready - actual Shopify publish happens in future step
  console.log(`Ready to ${result.payload.operationType}: ${result.payload.title}`);
}
```

## What This Enables Next

With the hardening layer in place, future steps can safely:

1. **Step 32+**: Implement actual Shopify publish mutations
   - Call `prepareUsedPartForPublish()` first
   - Use the payload to call Shopify GraphQL
   - Update mapping with Shopify IDs on success
   - Mark SyncAttempt as success/error

2. **Queue Workers**: Process sync events asynchronously
   - Use idempotency keys to handle duplicates
   - Use SyncRun to batch operations
   - Use SyncAttempt to track each item

3. **Retry Logic**: Safely retry failed operations
   - Query failed attempts: `status = 'error'`
   - Re-run with same idempotency key
   - System handles deduplication

4. **Monitoring Dashboard**: Display sync health
   - Query SyncRun for batch statistics
   - Query SyncAttempt for error details
   - Query UsedPartMapping for conflict states

## API Routes

### Collection: `/api/internal/projections/used-parts`

| Method | Action | Description |
|--------|--------|-------------|
| GET | List | List projections with optional filters, mappings, stats |
| POST | `refresh_batch` | Batch refresh projections from Odoo |
| POST | `prepare_publish_batch` | Batch prepare for publishing |
| POST | `stats` | Get projection statistics |

### Single: `/api/internal/projections/used-parts/[odooUsedPartId]`

| Method | Action | Description |
|--------|--------|-------------|
| GET | - | Get projection, mapping, conflict, readiness |
| POST | `refresh_projection` | Refresh single projection |
| POST | `prepare_publish` | Prepare single item for publishing |
| POST | `get_conflict_summary` | Get detailed conflict analysis |

---

## Do Not Do This

### ❌ Do NOT silently skip conflicts

```typescript
// WRONG - silently ignores conflict
if (hasConflict) {
  return; // Silent failure
}

// RIGHT - explicitly record and return conflict
if (conflict.blocking) {
  await markUsedPartMappingConflict({ ... });
  return { ok: false, conflict };
}
```

### ❌ Do NOT assume Shopify state

```typescript
// WRONG - assumes product exists
await shopify.updateProduct(productId, data);

// RIGHT - detect operation type from mapping
const operationType = mapping.shopifyProductId ? "update" : "create";
```

### ❌ Do NOT generate random idempotency keys

```typescript
// WRONG - random key defeats idempotency
const key = crypto.randomUUID();

// RIGHT - deterministic key from content
const key = buildProjectionRefreshIdempotencyKey({
  tenantId, shopId, odooUsedPartId, sourceChecksum
});
```

### ❌ Do NOT call Shopify API in this layer

```typescript
// WRONG - this layer is about preparation
await shopify.createProduct(payload);

// RIGHT - return payload for future step
return { ok: true, payload };
```

### ❌ Do NOT update mapping checksums without actual sync

```typescript
// WRONG - pretending sync happened
mapping.lastPublishedChecksum = projection.contentChecksum;

// RIGHT - only update on actual Shopify confirmation
// (This happens in future publish step)
```

### ❌ Do NOT process the same event twice without checking

```typescript
// WRONG - no idempotency check
await processEvent(event);

// RIGHT - check idempotency first
const existing = await getAttemptByIdempotencyKey(key);
if (existing?.status === "success") {
  return existing; // Already processed
}
```

---

## Files Added/Modified

| File | Type | Purpose |
|------|------|---------|
| `prisma/schema.prisma` | Modified | Added SyncRun, SyncAttempt, UsedPartMapping |
| `app/lib/idempotency.ts` | New | Idempotency key generation |
| `app/lib/conflicts.ts` | New | Conflict detection rules |
| `app/lib/sync-audit.ts` | New | Audit trail helpers |
| `app/services/used-part-sync.server.ts` | Modified | Hardened sync operations |
| `app/api/internal/projections/used-parts/route.ts` | New | Collection API |
| `app/api/internal/projections/used-parts/[odooUsedPartId]/route.ts` | New | Single item API |

---

*Step 31 Complete - Ready for Step 32: Shopify Publish Mutations*
