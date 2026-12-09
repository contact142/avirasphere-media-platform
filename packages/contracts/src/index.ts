export const inventoryStates = [
  "capture_needed",
  "uploading",
  "processing",
  "review_required",
  "ready",
  "live",
  "failed",
  "sold",
  "archived",
] as const;

export type InventoryState = (typeof inventoryStates)[number];
export type SyncHealth = "healthy" | "stale" | "conflict";
export type SpinVariant = "original" | "processed";
export type QualitySeverity = "pass" | "notice" | "blocker";

export const mediaRevisionStatuses = [
  "draft",
  "validating",
  "ready",
  "published",
  "superseded",
  "rejected",
] as const;
export type MediaRevisionStatus = (typeof mediaRevisionStatuses)[number];

export const mediaAssetKinds = [
  "original_frame_set",
  "processed_frame_set",
  "poster",
  "still_gallery",
] as const;
export type MediaAssetKind = (typeof mediaAssetKinds)[number];

export const mediaAssetStatuses = ["missing", "pending", "ready", "failed"] as const;
export type MediaAssetStatus = (typeof mediaAssetStatuses)[number];

export interface MediaAssetEvidence {
  readonly id: string;
  readonly kind: MediaAssetKind;
  readonly status: MediaAssetStatus;
  readonly assetCount: number;
  readonly width: number | null;
  readonly height: number | null;
  readonly deliveryClass: "procedural_fixture";
}

export interface MediaRevisionManifest {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly tenantId: string;
  readonly itemId: string;
  readonly revision: number | null;
  readonly status: MediaRevisionStatus;
  readonly publicVariant: SpinVariant;
  readonly sourceImmutable: true;
  readonly assets: readonly MediaAssetEvidence[];
  readonly observedAt: string;
}

export interface QualityFinding {
  readonly code: string;
  readonly label: string;
  readonly severity: QualitySeverity;
  readonly detail: string;
}

export interface PublishCheck {
  readonly id: string;
  readonly label: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface InventoryItem {
  readonly id: string;
  readonly stockNumber: string;
  readonly vin: string;
  readonly year: number;
  readonly make: string;
  readonly model: string;
  readonly trim: string;
  readonly color: string;
  readonly state: InventoryState;
  readonly syncHealth: SyncHealth;
  readonly assignee: string | null;
  readonly updatedLabel: string;
  readonly progress: number;
  readonly frameCount: number;
  readonly qualityScore: number | null;
  readonly currentRevision: number | null;
  readonly publicVariant: SpinVariant;
  readonly findings: readonly QualityFinding[];
  readonly publishChecks: readonly PublishCheck[];
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

function isBoundedString(value: unknown, maximumLength: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maximumLength;
}

function hasExactKeys(value: Readonly<Record<string, unknown>>, keys: readonly string[]): boolean {
  const actual = Object.keys(value);
  const expected = new Set(keys);
  return actual.length === expected.size && actual.every((key) => expected.has(key));
}

export function isMediaAssetEvidence(value: unknown): value is MediaAssetEvidence {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "id",
      "kind",
      "status",
      "assetCount",
      "width",
      "height",
      "deliveryClass",
    ])
  ) {
    return false;
  }
  const dimensionsValid =
    (value.width === null && value.height === null) ||
    (typeof value.width === "number" &&
      Number.isInteger(value.width) &&
      value.width > 0 &&
      value.width <= 32_768 &&
      typeof value.height === "number" &&
      Number.isInteger(value.height) &&
      value.height > 0 &&
      value.height <= 32_768);
  const countValid =
    typeof value.assetCount === "number" &&
    Number.isInteger(value.assetCount) &&
    value.assetCount >= 0 &&
    value.assetCount <= 10_000;
  return (
    isBoundedString(value.id, 128) &&
    /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(value.id) &&
    mediaAssetKinds.includes(value.kind as MediaAssetKind) &&
    mediaAssetStatuses.includes(value.status as MediaAssetStatus) &&
    countValid &&
    dimensionsValid &&
    value.deliveryClass === "procedural_fixture" &&
    (value.status === "missing" ? Number(value.assetCount) === 0 : true) &&
    (value.status === "ready" ? Number(value.assetCount) > 0 && value.width !== null : true)
  );
}

export function isMediaRevisionManifest(value: unknown): value is MediaRevisionManifest {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "schemaVersion",
      "id",
      "tenantId",
      "itemId",
      "revision",
      "status",
      "publicVariant",
      "sourceImmutable",
      "assets",
      "observedAt",
    ]) ||
    !Array.isArray(value.assets)
  ) {
    return false;
  }
  const assets = value.assets;
  if (assets.length !== mediaAssetKinds.length || !assets.every(isMediaAssetEvidence)) {
    return false;
  }
  const assetsValid =
    new Set(assets.map((asset) => asset.id)).size === assets.length &&
    new Set(assets.map((asset) => asset.kind)).size === mediaAssetKinds.length &&
    mediaAssetKinds.every((kind) => assets.some((asset) => asset.kind === kind));
  return (
    value.schemaVersion === 1 &&
    isBoundedString(value.id, 128) &&
    /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(value.id) &&
    isBoundedString(value.tenantId, 63) &&
    /^[a-z0-9][a-z0-9-]{1,62}$/.test(value.tenantId) &&
    isBoundedString(value.itemId, 128) &&
    /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(value.itemId) &&
    (value.revision === null ||
      (typeof value.revision === "number" &&
        Number.isInteger(value.revision) &&
        value.revision >= 1)) &&
    mediaRevisionStatuses.includes(value.status as MediaRevisionStatus) &&
    ["original", "processed"].includes(String(value.publicVariant)) &&
    value.sourceImmutable === true &&
    assetsValid &&
    typeof value.observedAt === "string" &&
    !Number.isNaN(Date.parse(value.observedAt)) &&
    (!["published", "superseded"].includes(String(value.status)) || value.revision !== null)
  );
}

export const mediaPreviewModes = ["spin", "gallery", "poster", "unavailable"] as const;
export type MediaPreviewMode = (typeof mediaPreviewModes)[number];
export type ReadyMediaAsset = MediaAssetEvidence & { readonly status: "ready" };

export function mediaAssetForKind(
  manifest: MediaRevisionManifest,
  kind: MediaAssetKind,
): MediaAssetEvidence | null {
  return manifest.assets.find((asset) => asset.kind === kind) ?? null;
}

export function mediaAssetForVariant(
  manifest: MediaRevisionManifest,
  variant: SpinVariant,
): MediaAssetEvidence | null {
  return mediaAssetForKind(manifest, `${variant}_frame_set`);
}

export function isReadyMediaAsset(
  asset: MediaAssetEvidence | null | undefined,
): asset is ReadyMediaAsset {
  return asset?.status === "ready" && asset.assetCount > 0;
}

export function selectMediaPreviewMode(manifest: MediaRevisionManifest): MediaPreviewMode {
  if (isReadyMediaAsset(mediaAssetForVariant(manifest, manifest.publicVariant))) return "spin";
  if (isReadyMediaAsset(mediaAssetForKind(manifest, "still_gallery"))) return "gallery";
  if (isReadyMediaAsset(mediaAssetForKind(manifest, "poster"))) return "poster";
  return "unavailable";
}

export function isInventoryItem(value: unknown): value is InventoryItem {
  if (!isRecord(value)) return false;

  const findingsValid = Array.isArray(value.findings) && value.findings.length <= 100 && value.findings.every((finding) =>
    isRecord(finding) &&
    isBoundedString(finding.code, 80) &&
    isBoundedString(finding.label, 160) &&
    isBoundedString(finding.detail, 1_000) &&
    ["pass", "notice", "blocker"].includes(String(finding.severity)),
  ) && new Set(value.findings.map((finding) => isRecord(finding) ? finding.code : null)).size === value.findings.length;
  const publishChecksValid = Array.isArray(value.publishChecks) && value.publishChecks.length <= 100 && value.publishChecks.every((check) =>
    isRecord(check) &&
    isBoundedString(check.id, 80) &&
    isBoundedString(check.label, 160) &&
    typeof check.passed === "boolean" &&
    isBoundedString(check.detail, 1_000),
  ) && new Set(value.publishChecks.map((check) => isRecord(check) ? check.id : null)).size === value.publishChecks.length;

  return (
    isBoundedString(value.id, 128) && /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(value.id) &&
    isBoundedString(value.stockNumber, 64) &&
    isBoundedString(value.vin, 64) &&
    typeof value.year === "number" && Number.isInteger(value.year) && value.year >= 1886 && value.year <= 2200 &&
    isBoundedString(value.make, 120) &&
    isBoundedString(value.model, 120) &&
    isBoundedString(value.trim, 160) &&
    isBoundedString(value.color, 120) &&
    inventoryStates.includes(value.state as InventoryState) &&
    ["healthy", "stale", "conflict"].includes(String(value.syncHealth)) &&
    (value.assignee === null || isBoundedString(value.assignee, 120)) &&
    isBoundedString(value.updatedLabel, 160) &&
    typeof value.progress === "number" && Number.isFinite(value.progress) && value.progress >= 0 && value.progress <= 100 &&
    typeof value.frameCount === "number" && Number.isInteger(value.frameCount) && value.frameCount >= 0 && value.frameCount <= 10_000 &&
    isNullableNumber(value.qualityScore) && (value.qualityScore === null || (value.qualityScore >= 0 && value.qualityScore <= 100)) &&
    (value.currentRevision === null || (
      typeof value.currentRevision === "number" &&
      Number.isInteger(value.currentRevision) &&
      value.currentRevision >= 1
    )) &&
    ["original", "processed"].includes(String(value.publicVariant)) &&
    findingsValid &&
    publishChecksValid
  );
}

export const queueFilters = [
  "all",
  "capture",
  "in_progress",
  "review",
  "ready",
  "live",
  "issues",
] as const;

export type QueueFilter = (typeof queueFilters)[number];

export function isQueueFilter(value: string): value is QueueFilter {
  return queueFilters.some((filter) => filter === value);
}

export const stateLabels: Record<InventoryState, string> = {
  capture_needed: "Needs capture",
  uploading: "Uploading",
  processing: "Processing",
  review_required: "Review required",
  ready: "Ready",
  live: "Live",
  failed: "Needs attention",
  sold: "Sold",
  archived: "Archived",
};

const queueStates: Record<QueueFilter, readonly InventoryState[]> = {
  all: inventoryStates,
  capture: ["capture_needed"],
  in_progress: ["uploading", "processing"],
  review: ["review_required"],
  ready: ["ready"],
  live: ["live"],
  issues: [],
};

function matchesQueue(item: InventoryItem, filter: QueueFilter): boolean {
  if (filter === "issues") {
    return (
      item.state === "failed" ||
      item.syncHealth === "conflict" ||
      item.findings.some((finding) => finding.severity === "blocker")
    );
  }
  return queueStates[filter].includes(item.state);
}

export function vehicleName(item: InventoryItem): string {
  return `${item.year} ${item.make} ${item.model} ${item.trim}`;
}

export function filterInventory(
  items: readonly InventoryItem[],
  filter: QueueFilter,
  query: string,
): InventoryItem[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();

  return items.filter((item) => {
    if (!matchesQueue(item, filter)) return false;
    if (!normalizedQuery) return true;

    return [
      item.stockNumber,
      item.vin,
      item.make,
      item.model,
      item.trim,
      item.color,
      item.assignee ?? "",
    ].some((value) => value.toLocaleLowerCase().includes(normalizedQuery));
  });
}

export function countQueue(items: readonly InventoryItem[], filter: QueueFilter): number {
  return items.filter((item) => matchesQueue(item, filter)).length;
}

export function canPublish(item: InventoryItem): boolean {
  return (
    (item.state === "ready" || item.state === "review_required") &&
    item.publishChecks.length > 0 &&
    item.publishChecks.every((check) => check.passed) &&
    item.findings.every((finding) => finding.severity !== "blocker")
  );
}

export function nextAction(item: InventoryItem): string {
  const actions: Record<InventoryState, string> = {
    capture_needed: "Assign capture",
    uploading: "View upload",
    processing: "View processing",
    review_required: "Review spin",
    ready: "Review readiness",
    live: "View live revision",
    failed: "Resolve issue",
    sold: "Review retirement",
    archived: "View history",
  };

  return actions[item.state];
}

export * from "./accountPartner.js";
