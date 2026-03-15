# Human Review and Approval Workflow - Internal Engineering Note

> **Step 36** of the Wilmek Inventory system build.

## What This Module Does

The review workflow provides:

1. **Unified Review Queue** - Single place for all items needing human attention
2. **Decision History** - Full audit trail of review actions
3. **Publish Gating** - Nothing publishes without explicit approval
4. **Snapshot-Based Deduplication** - Prevents duplicate review items for same state

## Core Principle: Explicit Approval Required

No AI-generated content or fitment data publishes automatically. Human review is required when:

- AI draft validation fails
- Guardrail flags are raised
- Fitment is ambiguous or missing
- Publish blockers exist

```
┌─────────────────────────────────────────────────────────────────────┐
│                     Review Workflow Flow                             │
├─────────────────────────────────────────────────────────────────────┤
│  1. AI Generation / Fitment Resolution triggers review              │
│  2. ReviewItem created with snapshot checksum                        │
│  3. Reviewer sees item in queue                                      │
│  4. Reviewer makes decision (approve, reject, request_changes)       │
│  5. Decision recorded, projection updated                            │
│  6. Only approved items eligible for publish                         │
└─────────────────────────────────────────────────────────────────────┘
```

## Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                    AI Draft Generation                               │
│  generateAiListingDraft() → validation                              │
└─────────────────────────────────────────────────────────────────────┘
                                │
                      (needs review?)
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    createOrUpdateReviewItem()                        │
│  - Derives reasons from guardrails, fitment, publish blockers       │
│  - Builds snapshot with checksum                                    │
│  - Deduplicates using checksum                                      │
│  - Creates or updates ReviewItem                                    │
└─────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    Review Queue (API)                                │
│  GET /api/internal/review-items                                     │
│  - Filter by status, type, priority                                 │
│  - Pagination support                                               │
└─────────────────────────────────────────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    Review Actions                                    │
│  POST /api/internal/review-items/{id}/decision                      │
│  - approve: Mark approved for publish                               │
│  - reject: Block from publish                                       │
│  - request_changes: Return for edits                                │
│  - override_blockers: Approve despite blockers                      │
│  - reopen: Return to pending                                        │
└─────────────────────────────────────────────────────────────────────┘
```

## Review Item Status Meanings

| Status | Meaning | Publish Eligibility |
|--------|---------|---------------------|
| `pending` | Awaiting review | No |
| `in_review` | Currently being reviewed | No |
| `approved` | Approved for publish | Yes |
| `rejected` | Rejected, will not publish | No |
| `changes_requested` | Needs edits before re-review | No |
| `superseded` | Replaced by newer review item | No |

## Decision Types

| Decision | Effect |
|----------|--------|
| `approve` | Sets status to approved, enables publish |
| `reject` | Sets status to rejected, blocks publish |
| `request_changes` | Sets status to changes_requested |
| `override_blockers` | Approves despite existing blockers |
| `reopen` | Returns to pending status |

## Key Components

### Review Orchestration (`app/lib/review.ts`)

Core functions for review workflow:

```typescript
// Create or update review item
const result = await createOrUpdateReviewItem({
  tenantId,
  shopId,
  odooUsedPartId,
  projection,
  aiDraft,
  fitmentResult,
  triggerSource: "ai_generation",
});

// List review items
const { items, total } = await listReviewItems({
  tenantId,
  shopId,
  status: ["pending", "in_review"],
  type: ["listing"],
  limit: 50,
});

// Record decision
const { reviewItem, decision } = await recordReviewDecision({
  tenantId,
  shopId,
  reviewItemId,
  decision: "approve",
  reviewedBy: "user@example.com",
  reviewerNotes: "Looks good",
});
```

### Review Reason Derivation

Reasons are automatically derived from:

```typescript
// From AI draft guardrail flags
"guardrail_missing_description"
"guardrail_condition_mismatch"
"guardrail_title_too_long"

// From fitment resolution
"fitment_missing"
"fitment_ambiguous"
"fitment_unverified"
"fitment_vin_mismatch"

// From AI draft status
"ai_validation_failed"
"ai_needs_review"

// Publish blockers
"publish_blocked_missing_fitment"
"publish_blocked_ambiguous_fitment"
```

### Snapshot Checksums

Each review item has a checksum based on its underlying data:

```typescript
// Checksum includes:
// - AI draft status, flags, errors
// - Fitment resolution status, warnings
// - Projection key fields

const snapshot = buildReviewSnapshot({ projection, aiDraft, fitmentResult });
const checksum = computeReviewSnapshotChecksum(snapshot);
```

If the checksum matches an existing pending review item, no duplicate is created.

## API Routes

### List Review Items

```http
GET /api/internal/review-items?status=pending,in_review&type=listing&limit=50
```

Response:
```json
{
  "success": true,
  "data": {
    "items": [
      {
        "id": "clx...",
        "odooUsedPartId": 123,
        "type": "listing",
        "status": "pending",
        "priority": "medium",
        "reasons": ["guardrail_missing_description", "fitment_unverified"],
        "publishBlockers": ["missing_description"],
        "assignedTo": null,
        "createdAt": "2024-01-15T12:00:00Z"
      }
    ],
    "total": 42,
    "limit": 50,
    "offset": 0,
    "hasMore": false
  }
}
```

### Get Review Item Details

```http
GET /api/internal/review-items/{reviewItemId}
```

Response includes:
- Review item with snapshot and reasons
- Related projection
- AI draft (if any)
- Fitment records
- Decision history

### Assign Reviewer

```http
POST /api/internal/review-items/{reviewItemId}
Content-Type: application/json

{
  "action": "assign",
  "assignedTo": "reviewer@example.com"
}
```

### Start Review

```http
POST /api/internal/review-items/{reviewItemId}
Content-Type: application/json

{
  "action": "start_review",
  "reviewedBy": "reviewer@example.com"
}
```

### Record Decision

```http
POST /api/internal/review-items/{reviewItemId}/decision
Content-Type: application/json

{
  "decision": "approve",
  "reviewedBy": "reviewer@example.com",
  "reviewerNotes": "Verified fitment against catalog"
}
```

Request changes:
```json
{
  "decision": "request_changes",
  "reviewedBy": "reviewer@example.com",
  "changesRequested": [
    "Fix typo in title",
    "Add missing fitment year range"
  ]
}
```

Override blockers:
```json
{
  "decision": "override_blockers",
  "reviewedBy": "reviewer@example.com",
  "overriddenBlockers": ["missing_fitment"],
  "reviewerNotes": "Part is universal, fitment N/A"
}
```

## Integration Points

### AI Draft Generation

After draft creation:
```typescript
if (needsReview || !validation.isValid) {
  await createOrUpdateReviewItem({
    tenantId,
    shopId,
    odooUsedPartId: projection.odooUsedPartId,
    projection,
    aiDraft: draft,
    fitmentResult: null,
    triggerSource: "ai_generation",
  });
}
```

### Fitment Resolution

After resolution:
```typescript
if (result.requiresHumanReview || result.status === "ambiguous") {
  await createOrUpdateReviewItem({
    tenantId,
    shopId,
    odooUsedPartId,
    projection,
    aiDraft: null,
    fitmentResult: result,
    triggerSource: "fitment_resolution",
  });
}
```

## Database Schema

### ReviewItem

```prisma
model ReviewItem {
  id                    String              @id @default(cuid())
  tenantId              String
  shopId                String
  odooUsedPartId        Int
  usedPartProjectionId  String?

  type                  ReviewType          @default(listing)
  status                ReviewItemStatus    @default(pending)
  priority              ReviewPriority      @default(medium)

  reasonsJson           Json?               // Array of reason codes
  publishBlockersJson   Json?               // Array of blocker codes
  snapshotJson          Json?               // State snapshot for dedup
  snapshotChecksum      String?             // SHA-256 of snapshot

  assignedTo            String?
  reviewStartedAt       DateTime?
  reviewCompletedAt     DateTime?

  aiListingDraftId      String?
  supersededByItemId    String?
  supersededAt          DateTime?

  createdAt             DateTime            @default(now())
  updatedAt             DateTime            @updatedAt

  @@index([tenantId, shopId, status])
  @@index([odooUsedPartId])
  @@index([status])
  @@index([priority])
  @@index([snapshotChecksum])
}
```

### ReviewDecision

```prisma
model ReviewDecision {
  id                    String              @id @default(cuid())
  reviewItemId          String

  decision              ReviewDecisionType
  reviewerNotes         String?
  changesRequestedJson  Json?
  overriddenBlockersJson Json?

  snapshotBeforeJson    Json?
  snapshotAfterJson     Json?

  reviewedBy            String
  createdAt             DateTime            @default(now())

  reviewItem            ReviewItem          @relation(fields: [reviewItemId])

  @@index([reviewItemId])
  @@index([reviewedBy])
}
```

## What This Step Does NOT Do

- Does NOT publish to Shopify
- Does NOT provide a full review UI
- Does NOT implement user authentication/roles
- Does NOT run background workers
- Does NOT send notifications

---

## Do Not Do This

### Do NOT auto-approve for publish

```typescript
// WRONG - Auto-approving
if (validation.isValid) {
  await prisma.usedPartProjection.update({
    where: { id: projection.id },
    data: { reviewApprovedForPublish: true }, // Never auto-approve!
  });
}

// RIGHT - Always require explicit human decision
const { reviewItem } = await recordReviewDecision({
  reviewItemId,
  decision: "approve",
  reviewedBy: "human@example.com",
});
```

### Do NOT bypass review for "good" AI output

```typescript
// WRONG - Skipping review for validated drafts
if (validation.isValid && validation.reviewFlags.length === 0) {
  // Skip review creation - this is wrong!
  return { draft, skipReview: true };
}

// RIGHT - Still create review item for tracking
await createOrUpdateReviewItem({
  ...params,
  triggerSource: "ai_generation",
});
```

### Do NOT let review decisions modify source data

```typescript
// WRONG - Decision changes projection fields
await prisma.usedPartProjection.update({
  where: { id: projectionId },
  data: {
    title: newTitle, // Review doesn't edit source!
    platformCode: newPlatform,
  },
});

// RIGHT - Decision only updates review status
await prisma.usedPartProjection.update({
  where: { id: projectionId },
  data: {
    reviewStatus: "approved",
    reviewApprovedForPublish: true,
  },
});
```

### Do NOT create duplicate review items

```typescript
// WRONG - Always creating new review item
await prisma.reviewItem.create({
  data: { ... },
});

// RIGHT - Check checksum first
const existing = await prisma.reviewItem.findFirst({
  where: {
    odooUsedPartId,
    snapshotChecksum,
    status: { in: ["pending", "in_review"] },
  },
});
if (!existing) {
  await prisma.reviewItem.create({ data: { ... } });
}
```

---

## Files Added/Modified

| File | Type | Purpose |
|------|------|---------|
| `prisma/schema.prisma` | Modified | Added ReviewItem, ReviewDecision, review fields |
| `app/lib/review.ts` | Created | Review orchestration layer |
| `app/lib/listing-generation.ts` | Modified | Integrated review creation |
| `app/lib/fitment-resolution.ts` | Modified | Integrated review creation |
| `app/api/internal/review-items/route.ts` | Created | List review items |
| `app/api/internal/review-items/[reviewItemId]/route.ts` | Created | Get/action review item |
| `app/api/internal/review-items/[reviewItemId]/decision/route.ts` | Created | Record decisions |

---

*Step 36 Complete - Ready for Step 37: Shopify Product Sync Preparation*
