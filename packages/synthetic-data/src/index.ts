import type {
  InventoryItem,
  MediaAssetEvidence,
  MediaRevisionManifest,
  MediaRevisionStatus,
  PublishCheck,
  QualityFinding,
} from "@avirasphere/contracts";

export const syntheticTenantId = "dykes-synthetic";
export const syntheticSourceId = "fixture-inventory-v1";
export const syntheticSourceCursor = "synthetic-2026-07-14-r1";
export const syntheticObservedAt = "2026-07-14T08:00:00.000Z";

const readyChecks: readonly PublishCheck[] = [
  { id: "source", label: "Source retained", passed: true, detail: "Original upload is immutable" },
  { id: "frames", label: "Frame set verified", passed: true, detail: "64 of 64 frames ready" },
  { id: "poster", label: "Fallback ready", passed: true, detail: "Poster and still gallery available" },
  { id: "manifest", label: "Manifest safe", passed: true, detail: "No private fields detected" },
  { id: "delivery", label: "VDP adapter healthy", passed: true, detail: "Shadow response validated" },
];

const passingFindings: readonly QualityFinding[] = [
  { code: "loop_ok", label: "Loop closure", severity: "pass", detail: "1.4° seam variance" },
  { code: "coverage_ok", label: "Orbit coverage", severity: "pass", detail: "No angular gaps" },
  { code: "exposure_ok", label: "Exposure", severity: "pass", detail: "Consistent across selected frames" },
];

export const inventoryFixtures: readonly InventoryItem[] = [
  {
    id: "fixture-escalade",
    stockNumber: "SYN-26001",
    vin: "TEST0000000000001",
    year: 2026,
    make: "Cadillac",
    model: "Escalade",
    trim: "Platinum",
    color: "Midnight metallic",
    state: "review_required",
    syncHealth: "healthy",
    assignee: "Casey",
    updatedLabel: "12m ago",
    progress: 100,
    frameCount: 64,
    qualityScore: 96,
    currentRevision: 2,
    publicVariant: "processed",
    findings: [
      ...passingFindings,
      { code: "reflection", label: "Body reflection", severity: "notice", detail: "Review frames 17–21" },
    ],
    publishChecks: readyChecks,
  },
  {
    id: "fixture-f150",
    stockNumber: "SYN-26002",
    vin: "TEST0000000000002",
    year: 2025,
    make: "Ford",
    model: "F-150",
    trim: "Lariat",
    color: "Carbonized gray",
    state: "processing",
    syncHealth: "healthy",
    assignee: "Jordan",
    updatedLabel: "2m ago",
    progress: 68,
    frameCount: 64,
    qualityScore: null,
    currentRevision: null,
    publicVariant: "original",
    findings: [],
    publishChecks: [],
  },
  {
    id: "fixture-tahoe",
    stockNumber: "SYN-26003",
    vin: "TEST0000000000003",
    year: 2025,
    make: "Chevrolet",
    model: "Tahoe",
    trim: "High Country",
    color: "Iridescent pearl",
    state: "live",
    syncHealth: "healthy",
    assignee: "Casey",
    updatedLabel: "1h ago",
    progress: 100,
    frameCount: 64,
    qualityScore: 98,
    currentRevision: 4,
    publicVariant: "processed",
    findings: passingFindings,
    publishChecks: readyChecks,
  },
  {
    id: "fixture-camry",
    stockNumber: "SYN-26004",
    vin: "TEST0000000000004",
    year: 2026,
    make: "Toyota",
    model: "Camry",
    trim: "XSE",
    color: "Ocean gem",
    state: "capture_needed",
    syncHealth: "healthy",
    assignee: null,
    updatedLabel: "3h ago",
    progress: 0,
    frameCount: 0,
    qualityScore: null,
    currentRevision: null,
    publicVariant: "original",
    findings: [],
    publishChecks: [],
  },
  {
    id: "fixture-wrangler",
    stockNumber: "SYN-26005",
    vin: "TEST0000000000005",
    year: 2025,
    make: "Jeep",
    model: "Wrangler",
    trim: "Rubicon",
    color: "Anvil",
    state: "uploading",
    syncHealth: "stale",
    assignee: "Morgan",
    updatedLabel: "18m ago",
    progress: 42,
    frameCount: 0,
    qualityScore: null,
    currentRevision: null,
    publicVariant: "original",
    findings: [],
    publishChecks: [],
  },
  {
    id: "fixture-rav4",
    stockNumber: "SYN-26006",
    vin: "TEST0000000000006",
    year: 2025,
    make: "Toyota",
    model: "RAV4",
    trim: "Limited",
    color: "Blueprint",
    state: "failed",
    syncHealth: "healthy",
    assignee: "Jordan",
    updatedLabel: "27m ago",
    progress: 31,
    frameCount: 18,
    qualityScore: 54,
    currentRevision: null,
    publicVariant: "original",
    findings: [
      { code: "upload_corrupt", label: "Upload interrupted", severity: "blocker", detail: "Source segment 3 failed checksum" },
      { code: "coverage_gap", label: "Orbit incomplete", severity: "blocker", detail: "82° gap detected" },
    ],
    publishChecks: [
      { id: "source", label: "Source retained", passed: false, detail: "Upload incomplete" },
      { id: "frames", label: "Frame set verified", passed: false, detail: "18 of 64 available" },
    ],
  },
  {
    id: "fixture-sierra",
    stockNumber: "SYN-26007",
    vin: "TEST0000000000007",
    year: 2026,
    make: "GMC",
    model: "Sierra 1500",
    trim: "Denali",
    color: "Onyx black",
    state: "ready",
    syncHealth: "healthy",
    assignee: "Morgan",
    updatedLabel: "38m ago",
    progress: 100,
    frameCount: 64,
    qualityScore: 94,
    currentRevision: 1,
    publicVariant: "processed",
    findings: passingFindings,
    publishChecks: readyChecks,
  },
  {
    id: "fixture-charger",
    stockNumber: "SYN-26008",
    vin: "TEST0000000000008",
    year: 2024,
    make: "Dodge",
    model: "Charger",
    trim: "Daytona",
    color: "Red oxide",
    state: "sold",
    syncHealth: "healthy",
    assignee: "Casey",
    updatedLabel: "Yesterday",
    progress: 100,
    frameCount: 64,
    qualityScore: 92,
    currentRevision: 3,
    publicVariant: "processed",
    findings: passingFindings,
    publishChecks: readyChecks,
  },
  {
    id: "fixture-atlas",
    stockNumber: "SYN-26009",
    vin: "TEST0000000000009",
    year: 2025,
    make: "Volkswagen",
    model: "Atlas",
    trim: "SEL Premium",
    color: "Avocado green",
    state: "review_required",
    syncHealth: "conflict",
    assignee: "Jordan",
    updatedLabel: "9m ago",
    progress: 100,
    frameCount: 64,
    qualityScore: 88,
    currentRevision: 1,
    publicVariant: "original",
    findings: [
      ...passingFindings,
      { code: "identity_conflict", label: "Inventory identity", severity: "blocker", detail: "Stock/VIN source conflict requires review" },
    ],
    publishChecks: [
      ...readyChecks.slice(0, 4),
      { id: "delivery", label: "VDP adapter healthy", passed: false, detail: "Blocked by identity conflict" },
    ],
  },
];

function mediaRevisionStatus(item: InventoryItem): MediaRevisionStatus {
  if (item.state === "live") return "published";
  if (["sold", "archived"].includes(item.state)) return "superseded";
  if (item.state === "ready") return "ready";
  if (["processing", "review_required"].includes(item.state)) return "validating";
  if (item.state === "failed") return "rejected";
  return "draft";
}

function syntheticMediaAssets(item: InventoryItem): readonly MediaAssetEvidence[] {
  const dimensions = item.frameCount > 0 ? { width: 1280, height: 720 } : { width: null, height: null };
  const originalStatus = item.state === "failed"
    ? "failed" as const
    : item.frameCount > 0
      ? "ready" as const
      : item.state === "uploading"
        ? "pending" as const
        : "missing" as const;
  const processedStatus = item.state === "failed"
    ? "failed" as const
    : item.progress === 100 && item.frameCount > 0
      ? "ready" as const
      : ["uploading", "processing"].includes(item.state)
        ? "pending" as const
        : "missing" as const;
  const fallbackReady = item.publishChecks.some((check) => check.id === "poster" && check.passed);
  const fallbackStatus = fallbackReady
    ? "ready" as const
    : item.state === "failed"
      ? "failed" as const
      : ["uploading", "processing"].includes(item.state)
        ? "pending" as const
        : "missing" as const;
  return [
    {
      id: `${item.id}-original-frames`,
      kind: "original_frame_set",
      status: originalStatus,
      assetCount: item.frameCount,
      ...dimensions,
      deliveryClass: "procedural_fixture",
    },
    {
      id: `${item.id}-processed-frames`,
      kind: "processed_frame_set",
      status: processedStatus,
      assetCount: processedStatus === "ready" ? item.frameCount : 0,
      width: processedStatus === "ready" ? 1280 : null,
      height: processedStatus === "ready" ? 720 : null,
      deliveryClass: "procedural_fixture",
    },
    {
      id: `${item.id}-poster`,
      kind: "poster",
      status: fallbackStatus,
      assetCount: fallbackReady ? 1 : 0,
      width: fallbackReady ? 1280 : null,
      height: fallbackReady ? 720 : null,
      deliveryClass: "procedural_fixture",
    },
    {
      id: `${item.id}-stills`,
      kind: "still_gallery",
      status: fallbackStatus,
      assetCount: fallbackReady ? 6 : 0,
      width: fallbackReady ? 1280 : null,
      height: fallbackReady ? 720 : null,
      deliveryClass: "procedural_fixture",
    },
  ];
}

export const syntheticMediaManifests: readonly MediaRevisionManifest[] = inventoryFixtures.map(
  (item) => ({
    schemaVersion: 1,
    id: `${item.id}-${item.currentRevision === null ? "draft" : `r${item.currentRevision}`}`,
    tenantId: syntheticTenantId,
    itemId: item.id,
    revision: item.currentRevision,
    status: mediaRevisionStatus(item),
    publicVariant: item.publicVariant,
    sourceImmutable: true,
    assets: syntheticMediaAssets(item),
    observedAt: syntheticObservedAt,
  }),
);
