# Projection Layer – Shopify Listing Preparation

This layer transforms Odoo `mini.used.part` records into normalized projection
records suitable for Shopify publishing. It acts as a staging area where parts
are validated, enriched, and prepared before being pushed to Shopify.

## Architecture Overview

```
┌─────────────────┐     ┌───────────────────────┐     ┌─────────────────┐
│                 │     │                       │     │                 │
│  Odoo           │────▶│  UsedPartProjection   │────▶│  Shopify        │
│  mini.used.part │     │  (Prisma/Postgres)    │     │  Products API   │
│                 │     │                       │     │                 │
└─────────────────┘     └───────────────────────┘     └─────────────────┘
        │                         │
        │                         │
        ▼                         ▼
   [Source of Truth]       [Staging/Validation]
   - Part identity          - Content normalization
   - Condition              - Blocker detection
   - Pricing                - Change tracking
   - Listing content        - Shopify references
```

## Key Components

### 1. Prisma Schema (`prisma/schema.prisma`)

**UsedPartProjection** – Main projection record:
- Links to Odoo via `odooUsedPartId` (unique)
- Links to Shopify via `shopifyProductId`, `shopifyVariantId`
- Stores normalized listing content (title, description, bullet points)
- Tracks sync status and blockers
- Uses checksums for change detection

**UsedPartSyncEvent** – Audit log for sync operations

### 2. Odoo Client (`app/services/odoo-used-part.server.ts`)

Extends `OdooFleetClient` with `mini.used.part` operations:

```typescript
import { createOdooUsedPartClient } from "./odoo-used-part.server";

const client = createOdooUsedPartClient();

// List parts ready for sync
const result = await client.listSyncCandidates({
  limit: 50,
  platformCode: "R56",
});

// Get full part details
const part = await client.getUsedPart(123);

// Update publish reference after Shopify sync
await client.markAsListed(123, "gid://shopify/Product/456");
```

### 3. Projection Builder (`app/services/projections.server.ts`)

Transforms Odoo records into projection data:

```typescript
import { buildProjection, computePublishBlockers, resolvePrice } from "./projections.server";

// Build full projection
const result = buildProjection({
  odooPart: odooRecord,
  donorInfo: { donorRef: "MINI/2026/00042", donorVin: "..." },
  imageUrls: { primary: "https://...", additional: [] },
});

// Result contains:
// - data: Prisma.UsedPartProjectionCreateInput
// - blockers: PublishBlocker[]
// - isReady: boolean
// - checksums: { content, price, image }
```

**Blocker Types:**
| Code | Description |
|------|-------------|
| `NO_PHOTO` | Missing primary image |
| `NO_LISTING_COPY` | Missing title/description |
| `NO_FITMENT` | Missing fitment data |
| `NOT_SALEABLE` | Part marked not saleable |
| `SOLD` | Part already sold |
| `SCRAPPED` | Part scrapped |
| `NO_PRODUCT` | No product_id in Odoo |
| `NO_PRICE` | No price set |
| `DRAFT_STATE` | Still in draft state |
| `NEEDS_REVIEW` | Flagged for review |

**Pricing Resolution:**
The system evaluates multiple price candidates and selects the best:
1. `published_price` (highest confidence)
2. `estimated_sale_price` (medium confidence)
3. `cost_value * 2` (fallback markup)

### 4. Sync Orchestration (`app/services/used-part-sync.server.ts`)

Manages the sync workflow:

```typescript
import {
  projectUsedPart,
  syncBatch,
  syncReadyToPublish,
  syncRecent,
  getProjectionStats,
} from "./used-part-sync.server";

// Project a single part
const result = await projectUsedPart(123);

// Batch sync
const batchResult = await syncBatch({
  batchSize: 50,
  maxRecords: 500,
  forceUpdate: false,
});

// Sync only ready parts
const readyResult = await syncReadyToPublish();

// Sync recently modified (incremental)
const recentResult = await syncRecent(1); // last 1 day

// Get statistics
const stats = await getProjectionStats();
// Returns: { total, byStatus, byBlocker, recentlyProjected, readyToPublish }
```

## API Routes

### `GET /api/projections`
List projections with filters.

**Query Parameters:**
- `status` – Filter by sync status
- `blocker` – Filter by blocker code
- `platformCode` – Filter by platform
- `limit` / `offset` – Pagination
- `stats=true` – Include statistics

**Response:**
```json
{
  "success": true,
  "data": {
    "items": [...],
    "pagination": { "total": 150, "limit": 50, "offset": 0, "hasMore": true },
    "stats": { ... }
  }
}
```

### `POST /api/projections`
Trigger batch operations.

**Operations:**
- `sync` – Full batch sync
- `syncReady` – Sync ready-to-publish parts
- `syncRecent` – Sync recently modified
- `archive` – Archive sold/scrapped parts
- `cleanup` – Remove stale projections
- `stats` – Get statistics

```bash
curl -X POST /api/projections \
  -H "Content-Type: application/json" \
  -d '{"operation": "syncReady", "options": {"maxRecords": 100}}'
```

### `GET /api/projections/:id`
Get projection details.

**Query Parameters:**
- `events=true` – Include sync event history

### `POST /api/projections/:id`
Operations on a single projection.

**Operations:**
- `refresh` – Re-fetch from Odoo
- `archive` – Mark as archived
- `markReady` – Force mark as ready
- `clearShopify` – Clear Shopify references

### `POST /api/projections/preview`
Preview a projection without saving.

```bash
curl -X POST /api/projections/preview \
  -H "Content-Type: application/json" \
  -d '{"odooId": 123}'
```

### `GET /api/projections/by-odoo/:odooId`
Look up projection by Odoo ID.

### `POST /api/projections/by-odoo/:odooId`
Create/update projection from Odoo ID.

```bash
# Preview only
curl -X POST /api/projections/by-odoo/123 \
  -H "Content-Type: application/json" \
  -d '{"preview": true}'

# Create/update
curl -X POST /api/projections/by-odoo/123 \
  -H "Content-Type: application/json" \
  -d '{"forceUpdate": true}'
```

## Sync Status Workflow

```
                    ┌──────────────────┐
                    │                  │
                    ▼                  │
   ┌─────────┐   ┌─────────┐    ┌──────────┐
   │ pending │──▶│  ready  │───▶│  synced  │
   └─────────┘   └─────────┘    └──────────┘
        │             │               │
        │             │               │
        ▼             ▼               ▼
   ┌─────────┐   ┌─────────┐    ┌──────────┐
   │ blocked │   │ failed  │    │ archived │
   └─────────┘   └─────────┘    └──────────┘
```

| Status | Description |
|--------|-------------|
| `pending` | New projection, never synced |
| `ready` | All blockers resolved, ready for Shopify |
| `blocked` | Has blockers preventing publish |
| `synced` | Successfully published to Shopify |
| `failed` | Last sync attempt failed |
| `archived` | Part sold/scrapped, no longer active |

## Change Detection

Projections use SHA-256 checksums to detect changes:

- **contentChecksum** – Listing content (title, description, etc.)
- **priceChecksum** – Pricing fields
- **imageChecksum** – Image presence/URLs

When syncing, if checksums match, the projection is skipped unless
`forceUpdate: true` is specified.

## Usage Example

```typescript
// 1. Initial sync to populate projections
await syncBatch({ maxRecords: 1000 });

// 2. Daily incremental sync
await syncRecent(1);

// 3. Check what's ready to publish
const { items } = await getProjectionsByStatus("ready");

// 4. After Shopify publish, update projection
await prisma.usedPartProjection.update({
  where: { id: projection.id },
  data: {
    shopifyProductId: "gid://shopify/Product/123",
    syncStatus: "synced",
    lastSyncAt: new Date(),
  },
});

// 5. Cleanup
await archiveSoldParts();
await cleanupStaleProjections(90);
```

## Database Migrations

After updating the schema, run:

```bash
npx prisma migrate dev --name add_projection_layer
```

## Environment Variables

The projection layer uses the same Odoo credentials as the fleet client:

```env
ODOO_URL=https://your-odoo.com
ODOO_DB=your-db
ODOO_USER=api-user
ODOO_API_KEY=your-api-key
```

## Next Steps

This projection layer prepares data for Shopify. The next step is implementing
the Shopify publishing service that:

1. Reads ready projections
2. Creates/updates Shopify products
3. Uploads images
4. Updates projection with Shopify references
5. Handles errors and retries

See `README_SHOPIFY_SYNC.md` (future) for the publishing implementation.
