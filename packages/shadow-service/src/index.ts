import {
  filterInventory,
  inventoryStates,
  isInventoryItem,
  isMediaRevisionManifest,
  type InventoryItem,
  type InventoryState,
  type MediaRevisionManifest,
  type QueueFilter,
} from "@avirasphere/contracts";

export const readRoles = ["viewer", "operator", "auditor"] as const;
export type ReadRole = (typeof readRoles)[number];

export interface ReadPrincipal {
  readonly tenantId: string;
  readonly role: ReadRole;
  readonly subject: string;
}

export interface ShadowSnapshot {
  readonly tenantId: string;
  readonly sourceId: string;
  readonly cursor: string;
  readonly observedAt: string;
  readonly items: readonly InventoryItem[];
}

export type WorkflowEventType =
  | "inventory_observed"
  | "workflow_state_observed"
  | "sync_health_observed"
  | "inventory_missing_from_snapshot";

export interface WorkflowEvent {
  readonly id: string;
  readonly tenantId: string;
  readonly itemId: string;
  readonly eventType: WorkflowEventType;
  readonly fromValue: string | null;
  readonly toValue: string | null;
  readonly sourceCursor: string;
  readonly occurredAt: string;
  readonly actor: string;
}

export interface WorkflowEventListRequest {
  readonly itemId?: string;
  readonly cursor?: string;
  readonly limit?: number;
}

export interface WorkflowEventListResult {
  readonly tenantId: string;
  readonly mode: "shadow";
  readonly writesEnabled: false;
  readonly events: readonly WorkflowEvent[];
  readonly nextCursor: string | null;
}

export interface WorkflowEventRepositoryQuery {
  readonly itemId?: string;
  readonly after?: Readonly<{ occurredAt: string; id: string }>;
  readonly limit?: number;
}

export const ingestionRunOutcomes = [
  "imported",
  "unchanged",
  "blocked",
  "rejected",
  "failed",
  "cancelled",
] as const;
export type IngestionRunOutcome = (typeof ingestionRunOutcomes)[number];

export const ingestionRunErrorCodes = [
  "reconciliation_blocked",
  "source_boundary_rejected",
  "source_read_failed",
  "snapshot_import_failed",
  "cancelled",
] as const;
export type IngestionRunErrorCode = (typeof ingestionRunErrorCodes)[number];
export const ingestionRunOrders = ["asc", "desc"] as const;
export type IngestionRunOrder = (typeof ingestionRunOrders)[number];

export interface IngestionRunEvent {
  readonly id: string;
  readonly tenantId: string;
  readonly adapterId: string;
  readonly sourceId: string;
  readonly sourceCursor: string | null;
  readonly outcome: IngestionRunOutcome;
  readonly reconciliationStatus: ReconciliationStatus | null;
  readonly recordCount: number | null;
  readonly issueCount: number | null;
  readonly errorCode: IngestionRunErrorCode | null;
  readonly occurredAt: string;
}

export interface IngestionRunRepositoryQuery {
  readonly outcome?: IngestionRunOutcome;
  readonly order?: IngestionRunOrder;
  readonly after?: Readonly<{ occurredAt: string; id: string }>;
  readonly limit?: number;
}

export interface IngestionRunListRequest {
  readonly outcome?: IngestionRunOutcome;
  readonly order?: IngestionRunOrder;
  readonly cursor?: string;
  readonly limit?: number;
}

export interface IngestionRunListResult {
  readonly tenantId: string;
  readonly mode: "shadow";
  readonly writesEnabled: false;
  readonly runs: readonly IngestionRunEvent[];
  readonly nextCursor: string | null;
}

export interface MediaManifestListResult {
  readonly tenantId: string;
  readonly mode: "shadow";
  readonly writesEnabled: false;
  readonly manifests: readonly MediaRevisionManifest[];
}

export interface InventoryListRequest {
  readonly filter: QueueFilter;
  readonly query: string;
}

export interface InventoryListResult {
  readonly tenantId: string;
  readonly sourceId: string;
  readonly sourceCursor: string;
  readonly observedAt: string;
  readonly mode: "shadow";
  readonly writesEnabled: false;
  readonly total: number;
  readonly matched: number;
  readonly items: readonly InventoryItem[];
}

export type ReconciliationStatus = "healthy" | "degraded" | "blocked";
export const reconciliationIssueCodes = [
  "duplicate_stock",
  "duplicate_vin",
  "invalid_identity",
  "source_conflict",
  "stale_source",
] as const;
export type ReconciliationIssueCode = (typeof reconciliationIssueCodes)[number];

export interface ReconciliationIssue {
  readonly code: ReconciliationIssueCode;
  readonly severity: "warning" | "blocker";
  readonly itemIds: readonly string[];
  readonly detail: string;
}

export interface ReconciliationReport {
  readonly tenantId: string;
  readonly sourceId: string;
  readonly sourceCursor: string;
  readonly observedAt: string;
  readonly mode: "shadow";
  readonly writesEnabled: false;
  readonly status: ReconciliationStatus;
  readonly recordCount: number;
  readonly activeCount: number;
  readonly staleCount: number;
  readonly conflictCount: number;
  readonly qualityBlockerCount: number;
  readonly countsByState: Readonly<Record<InventoryState, number>>;
  readonly issues: readonly ReconciliationIssue[];
}

const runtimeTenantPattern = /^[a-z0-9][a-z0-9-]{1,62}$/;
const runtimeItemPattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
const runtimeIngestionIdentifierPattern = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,199}$/;

function isRuntimeRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isRuntimeString(value: unknown, maximumLength: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maximumLength;
}

export function isInventoryListResult(value: unknown): value is InventoryListResult {
  if (!isRuntimeRecord(value) || !Array.isArray(value.items)) return false;
  return (
    isRuntimeString(value.tenantId, 63) && runtimeTenantPattern.test(value.tenantId) &&
    isRuntimeString(value.sourceId, 200) &&
    isRuntimeString(value.sourceCursor, 512) &&
    typeof value.observedAt === "string" && !Number.isNaN(Date.parse(value.observedAt)) &&
    value.mode === "shadow" &&
    value.writesEnabled === false &&
    isNonNegativeInteger(value.total) &&
    isNonNegativeInteger(value.matched) &&
    value.total >= value.matched &&
    value.matched === value.items.length &&
    value.items.every(isInventoryItem)
  );
}

export function isReconciliationReport(value: unknown): value is ReconciliationReport {
  if (
    !isRuntimeRecord(value) ||
    !isRuntimeRecord(value.countsByState) ||
    !Array.isArray(value.issues)
  ) {
    return false;
  }
  const countsByState = value.countsByState;
  const issues = value.issues;
  const countsAreValid =
    Object.keys(countsByState).every((state) =>
      inventoryStates.includes(state as InventoryState),
    ) &&
    inventoryStates.every((state) => isNonNegativeInteger(countsByState[state]));
  const issuesAreValid = issues.length <= 1_000 && issues.every((issue) =>
    isRuntimeRecord(issue) &&
    reconciliationIssueCodes.includes(issue.code as ReconciliationIssueCode) &&
    ["warning", "blocker"].includes(String(issue.severity)) &&
    Array.isArray(issue.itemIds) &&
    issue.itemIds.length > 0 &&
    issue.itemIds.length <= 1_000 &&
    issue.itemIds.every((itemId) => typeof itemId === "string" && runtimeItemPattern.test(itemId)) &&
    isRuntimeString(issue.detail, 1_000),
  );
  if (!countsAreValid || !issuesAreValid) return false;

  const recordCount = value.recordCount;
  const activeCount = value.activeCount;
  const staleCount = value.staleCount;
  const conflictCount = value.conflictCount;
  const qualityBlockerCount = value.qualityBlockerCount;
  if (
    !isNonNegativeInteger(recordCount) ||
    !isNonNegativeInteger(activeCount) || activeCount > recordCount ||
    !isNonNegativeInteger(staleCount) || staleCount > recordCount ||
    !isNonNegativeInteger(conflictCount) || conflictCount > recordCount ||
    !isNonNegativeInteger(qualityBlockerCount) || qualityBlockerCount > recordCount ||
    inventoryStates.reduce((sum, state) => sum + Number(countsByState[state]), 0) !== recordCount
  ) {
    return false;
  }
  const expectedStatus: ReconciliationStatus = issues.some(
    (issue) => isRuntimeRecord(issue) && issue.severity === "blocker",
  )
    ? "blocked"
    : staleCount > 0
      ? "degraded"
      : "healthy";

  return (
    isRuntimeString(value.tenantId, 63) && runtimeTenantPattern.test(value.tenantId) &&
    isRuntimeString(value.sourceId, 200) &&
    isRuntimeString(value.sourceCursor, 512) &&
    typeof value.observedAt === "string" && !Number.isNaN(Date.parse(value.observedAt)) &&
    value.mode === "shadow" &&
    value.writesEnabled === false &&
    value.status === expectedStatus
  );
}

export function isIngestionRunEvent(value: unknown): value is IngestionRunEvent {
  if (!isRuntimeRecord(value)) return false;
  const allowedKeys = new Set([
    "id",
    "tenantId",
    "adapterId",
    "sourceId",
    "sourceCursor",
    "outcome",
    "reconciliationStatus",
    "recordCount",
    "issueCount",
    "errorCode",
    "occurredAt",
  ]);
  if (Object.keys(value).length !== allowedKeys.size || Object.keys(value).some((key) => !allowedKeys.has(key))) {
    return false;
  }
  if (
    !isRuntimeString(value.id, 200) ||
    !isRuntimeString(value.tenantId, 63) ||
    !runtimeTenantPattern.test(value.tenantId) ||
    !isRuntimeString(value.adapterId, 200) ||
    !runtimeIngestionIdentifierPattern.test(value.adapterId) ||
    !isRuntimeString(value.sourceId, 200) ||
    !runtimeIngestionIdentifierPattern.test(value.sourceId) ||
    !ingestionRunOutcomes.includes(value.outcome as IngestionRunOutcome) ||
    (value.errorCode !== null &&
      !ingestionRunErrorCodes.includes(value.errorCode as IngestionRunErrorCode)) ||
    typeof value.occurredAt !== "string" ||
    Number.isNaN(Date.parse(value.occurredAt))
  ) {
    return false;
  }
  const hasEvidence =
    isRuntimeString(value.sourceCursor, 512) &&
    ["healthy", "degraded", "blocked"].includes(String(value.reconciliationStatus)) &&
    isNonNegativeInteger(value.recordCount) &&
    isNonNegativeInteger(value.issueCount);
  const hasNoEvidence =
    value.sourceCursor === null &&
    value.reconciliationStatus === null &&
    value.recordCount === null &&
    value.issueCount === null;
  return (
    (["imported", "unchanged"].includes(String(value.outcome)) &&
      hasEvidence &&
      value.errorCode === null) ||
    (value.outcome === "blocked" &&
      hasEvidence &&
      value.reconciliationStatus === "blocked" &&
      value.errorCode === "reconciliation_blocked") ||
    (value.outcome === "rejected" &&
      hasNoEvidence &&
      value.errorCode === "source_boundary_rejected") ||
    (value.outcome === "cancelled" && hasNoEvidence && value.errorCode === "cancelled") ||
    (value.outcome === "failed" &&
      ((hasNoEvidence && value.errorCode === "source_read_failed") ||
        (hasEvidence && value.errorCode === "snapshot_import_failed")))
  );
}

export function isIngestionRunListResult(value: unknown): value is IngestionRunListResult {
  if (!isRuntimeRecord(value) || !Array.isArray(value.runs)) return false;
  const allowedKeys = new Set(["tenantId", "mode", "writesEnabled", "runs", "nextCursor"]);
  return (
    Object.keys(value).length === allowedKeys.size &&
    Object.keys(value).every((key) => allowedKeys.has(key)) &&
    isRuntimeString(value.tenantId, 63) &&
    runtimeTenantPattern.test(value.tenantId) &&
    value.mode === "shadow" &&
    value.writesEnabled === false &&
    value.runs.length <= 100 &&
    value.runs.every(
      (run) => isIngestionRunEvent(run) && run.tenantId === value.tenantId,
    ) &&
    (value.nextCursor === null ||
      (typeof value.nextCursor === "string" &&
        value.nextCursor.length <= 512 &&
        /^[A-Za-z0-9_-]+$/.test(value.nextCursor)))
  );
}

export function isMediaManifestListResult(value: unknown): value is MediaManifestListResult {
  if (!isRuntimeRecord(value) || !Array.isArray(value.manifests)) return false;
  const allowedKeys = new Set(["tenantId", "mode", "writesEnabled", "manifests"]);
  return (
    Object.keys(value).length === allowedKeys.size &&
    Object.keys(value).every((key) => allowedKeys.has(key)) &&
    isRuntimeString(value.tenantId, 63) &&
    runtimeTenantPattern.test(value.tenantId) &&
    value.mode === "shadow" &&
    value.writesEnabled === false &&
    value.manifests.length <= 10_000 &&
    value.manifests.every(
      (manifest) => isMediaRevisionManifest(manifest) && manifest.tenantId === value.tenantId,
    ) &&
    new Set(value.manifests.map((manifest) => manifest.id)).size === value.manifests.length &&
    new Set(value.manifests.map((manifest) => manifest.itemId)).size === value.manifests.length
  );
}

export const shadowReadSetIssueCodes = [
  "inventory_contract_invalid",
  "reconciliation_contract_invalid",
  "ingestion_contract_invalid",
  "media_contract_invalid",
  "tenant_mismatch",
  "source_mismatch",
  "cursor_mismatch",
  "observation_mismatch",
  "record_count_mismatch",
  "successful_ingestion_mismatch",
  "media_inventory_mismatch",
] as const;
export type ShadowReadSetIssueCode = (typeof shadowReadSetIssueCodes)[number];

export interface ShadowReadSetInput {
  readonly inventory: unknown;
  readonly reconciliation: unknown;
  readonly ingestionRuns: unknown;
  readonly mediaManifests: unknown;
}

export type ShadowReadSetVerification =
  | Readonly<{
      ok: true;
      inventory: InventoryListResult;
      reconciliation: ReconciliationReport;
      ingestionRuns: IngestionRunListResult;
      mediaManifests: MediaManifestListResult;
      latestIngestionRun: IngestionRunEvent | null;
    }>
  | Readonly<{
      ok: false;
      code: ShadowReadSetIssueCode;
    }>;

/**
 * Verifies the complete current shadow-read candidate before any consumer replaces
 * previously trusted state. The result is categorical so callers never need to
 * preserve or surface rejected payloads.
 */
export function verifyShadowReadSet(
  input: ShadowReadSetInput,
  expectedTenantId?: string,
): ShadowReadSetVerification {
  if (!isInventoryListResult(input.inventory)) {
    return { ok: false, code: "inventory_contract_invalid" };
  }
  if (!isReconciliationReport(input.reconciliation)) {
    return { ok: false, code: "reconciliation_contract_invalid" };
  }
  if (!isIngestionRunListResult(input.ingestionRuns)) {
    return { ok: false, code: "ingestion_contract_invalid" };
  }
  if (!isMediaManifestListResult(input.mediaManifests)) {
    return { ok: false, code: "media_contract_invalid" };
  }

  const { inventory, reconciliation, ingestionRuns, mediaManifests } = input;
  const tenantIds = new Set([
    inventory.tenantId,
    reconciliation.tenantId,
    ingestionRuns.tenantId,
    mediaManifests.tenantId,
  ]);
  if (
    tenantIds.size !== 1 ||
    (expectedTenantId !== undefined && inventory.tenantId !== expectedTenantId)
  ) {
    return { ok: false, code: "tenant_mismatch" };
  }
  if (inventory.sourceId !== reconciliation.sourceId) {
    return { ok: false, code: "source_mismatch" };
  }
  if (inventory.sourceCursor !== reconciliation.sourceCursor) {
    return { ok: false, code: "cursor_mismatch" };
  }
  if (inventory.observedAt !== reconciliation.observedAt) {
    return { ok: false, code: "observation_mismatch" };
  }
  if (
    inventory.total !== inventory.items.length ||
    inventory.matched !== inventory.total ||
    reconciliation.recordCount !== inventory.items.length ||
    new Set(inventory.items.map((item) => item.id)).size !== inventory.items.length
  ) {
    return { ok: false, code: "record_count_mismatch" };
  }
  if (ingestionRuns.runs.length > 1) {
    return { ok: false, code: "successful_ingestion_mismatch" };
  }

  const latestIngestionRun = ingestionRuns.runs[0] ?? null;
  if (
    latestIngestionRun !== null &&
    (latestIngestionRun.outcome === "imported" || latestIngestionRun.outcome === "unchanged") &&
    (
      latestIngestionRun.sourceId !== inventory.sourceId ||
      latestIngestionRun.sourceCursor !== inventory.sourceCursor ||
      latestIngestionRun.reconciliationStatus !== reconciliation.status ||
      latestIngestionRun.recordCount !== inventory.items.length ||
      latestIngestionRun.issueCount !== reconciliation.issues.length
    )
  ) {
    return { ok: false, code: "successful_ingestion_mismatch" };
  }

  const manifestsByItem = new Map(
    mediaManifests.manifests.map((manifest) => [manifest.itemId, manifest]),
  );
  if (
    mediaManifests.manifests.length !== inventory.items.length ||
    inventory.items.some((item) => {
      const manifest = manifestsByItem.get(item.id);
      return (
        manifest === undefined ||
        manifest.revision !== item.currentRevision ||
        manifest.publicVariant !== item.publicVariant
      );
    })
  ) {
    return { ok: false, code: "media_inventory_mismatch" };
  }

  return {
    ok: true,
    inventory,
    reconciliation,
    ingestionRuns,
    mediaManifests,
    latestIngestionRun,
  };
}

export interface ShadowInventoryRepository {
  getSnapshot(tenantId: string): Promise<ShadowSnapshot | null>;
  workflowEvents(
    tenantId: string,
    query?: WorkflowEventRepositoryQuery,
  ): readonly WorkflowEvent[];
  ingestionRuns(
    tenantId: string,
    query?: IngestionRunRepositoryQuery,
  ): readonly IngestionRunEvent[];
  mediaManifests(tenantId: string): readonly MediaRevisionManifest[];
}

export class ShadowServiceError extends Error {
  constructor(
    readonly code: "invalid_request" | "tenant_scope_mismatch" | "snapshot_not_found" | "item_not_found",
    readonly status: 400 | 403 | 404,
    message: string,
  ) {
    super(message);
    this.name = "ShadowServiceError";
  }
}

export class InMemoryShadowInventoryRepository implements ShadowInventoryRepository {
  readonly #snapshots: ReadonlyMap<string, ShadowSnapshot>;
  readonly #workflowEvents: readonly WorkflowEvent[];
  readonly #ingestionRuns: readonly IngestionRunEvent[];
  readonly #mediaManifests: readonly MediaRevisionManifest[];

  constructor(
    snapshots: readonly ShadowSnapshot[],
    workflowEvents: readonly WorkflowEvent[] = [],
    ingestionRuns: readonly IngestionRunEvent[] = [],
    mediaManifests: readonly MediaRevisionManifest[] = [],
  ) {
    const byTenant = new Map<string, ShadowSnapshot>();
    for (const snapshot of snapshots) {
      if (byTenant.has(snapshot.tenantId)) {
        throw new Error(`Duplicate shadow snapshot for tenant ${snapshot.tenantId}`);
      }
      byTenant.set(snapshot.tenantId, snapshot);
    }
    this.#snapshots = byTenant;
    this.#workflowEvents = [...workflowEvents].sort((left, right) =>
      left.occurredAt.localeCompare(right.occurredAt) || left.id.localeCompare(right.id),
    );
    this.#ingestionRuns = [...ingestionRuns].sort((left, right) =>
      left.occurredAt.localeCompare(right.occurredAt) || left.id.localeCompare(right.id),
    );
    this.#mediaManifests = [...mediaManifests].sort((left, right) =>
      left.itemId.localeCompare(right.itemId) || left.id.localeCompare(right.id),
    );
  }

  async getSnapshot(tenantId: string): Promise<ShadowSnapshot | null> {
    return this.#snapshots.get(tenantId) ?? null;
  }

  workflowEvents(
    tenantId: string,
    query: WorkflowEventRepositoryQuery = {},
  ): readonly WorkflowEvent[] {
    const events = this.#workflowEvents
      .filter((event) => event.tenantId === tenantId)
      .filter((event) => query.itemId === undefined || event.itemId === query.itemId)
      .filter((event) =>
        query.after === undefined ||
        event.occurredAt > query.after.occurredAt ||
        (event.occurredAt === query.after.occurredAt && event.id > query.after.id),
      );
    return query.limit === undefined ? events : events.slice(0, query.limit);
  }

  ingestionRuns(
    tenantId: string,
    query: IngestionRunRepositoryQuery = {},
  ): readonly IngestionRunEvent[] {
    const descending = query.order === "desc";
    const runs = this.#ingestionRuns
      .filter((run) => run.tenantId === tenantId)
      .filter((run) => query.outcome === undefined || run.outcome === query.outcome)
      .filter((run) =>
        query.after === undefined ||
        (descending
          ? run.occurredAt < query.after.occurredAt ||
            (run.occurredAt === query.after.occurredAt && run.id < query.after.id)
          : run.occurredAt > query.after.occurredAt ||
            (run.occurredAt === query.after.occurredAt && run.id > query.after.id)),
      );
    const ordered = descending ? [...runs].reverse() : runs;
    return query.limit === undefined ? ordered : ordered.slice(0, query.limit);
  }

  mediaManifests(tenantId: string): readonly MediaRevisionManifest[] {
    return this.#mediaManifests.filter((manifest) => manifest.tenantId === tenantId);
  }
}

const itemPattern = runtimeItemPattern;

function timelineCursor(event: Readonly<{ occurredAt: string; id: string }>): string {
  return btoa(encodeURIComponent(JSON.stringify([event.occurredAt, event.id])))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

function parseTimelineCursor(cursor: string, resource: string): readonly [string, string] {
  if (cursor.length > 512 || !/^[A-Za-z0-9_-]+$/.test(cursor)) {
    throw new ShadowServiceError("invalid_request", 400, `${resource} cursor is invalid`);
  }
  try {
    const base64 = cursor.replaceAll("-", "+").replaceAll("_", "/");
    const padding = "=".repeat((4 - (base64.length % 4)) % 4);
    const decoded: unknown = JSON.parse(decodeURIComponent(atob(base64 + padding)));
    if (
      !Array.isArray(decoded) ||
      decoded.length !== 2 ||
      typeof decoded[0] !== "string" ||
      Number.isNaN(Date.parse(decoded[0])) ||
      typeof decoded[1] !== "string" ||
      !decoded[1]
    ) {
      throw new Error("invalid cursor payload");
    }
    return [decoded[0], decoded[1]];
  } catch {
    throw new ShadowServiceError("invalid_request", 400, `${resource} cursor is invalid`);
  }
}

function normalized(value: string): string {
  return value.trim().toLocaleUpperCase();
}

function duplicateIssues(
  items: readonly InventoryItem[],
  key: (item: InventoryItem) => string,
  code: "duplicate_stock" | "duplicate_vin",
  label: string,
): ReconciliationIssue[] {
  const grouped = new Map<string, string[]>();
  for (const item of items) {
    const value = normalized(key(item));
    if (!value) continue;
    grouped.set(value, [...(grouped.get(value) ?? []), item.id]);
  }

  return [...grouped.values()]
    .filter((itemIds) => itemIds.length > 1)
    .map((itemIds) => ({
      code,
      severity: "blocker" as const,
      itemIds,
      detail: `${itemIds.length} records share one normalized ${label}`,
    }));
}

export function reconcileSnapshot(snapshot: ShadowSnapshot): ReconciliationReport {
  const countsByState = Object.fromEntries(
    inventoryStates.map((state) => [state, 0]),
  ) as Record<InventoryState, number>;
  const issues: ReconciliationIssue[] = [];

  for (const item of snapshot.items) {
    countsByState[item.state] += 1;

    if (!normalized(item.stockNumber) || normalized(item.vin).length !== 17) {
      issues.push({
        code: "invalid_identity",
        severity: "blocker",
        itemIds: [item.id],
        detail: "A record is missing a stock number or a valid 17-character VIN boundary",
      });
    }

    if (item.syncHealth === "conflict") {
      issues.push({
        code: "source_conflict",
        severity: "blocker",
        itemIds: [item.id],
        detail: "The source adapter reported an unresolved identity conflict",
      });
    } else if (item.syncHealth === "stale") {
      issues.push({
        code: "stale_source",
        severity: "warning",
        itemIds: [item.id],
        detail: "The source adapter has not confirmed this record within its freshness window",
      });
    }
  }

  issues.push(
    ...duplicateIssues(snapshot.items, (item) => item.stockNumber, "duplicate_stock", "stock number"),
    ...duplicateIssues(snapshot.items, (item) => item.vin, "duplicate_vin", "VIN"),
  );

  const blockerCount = issues.filter((issue) => issue.severity === "blocker").length;
  const staleCount = snapshot.items.filter((item) => item.syncHealth === "stale").length;
  const conflictCount = snapshot.items.filter((item) => item.syncHealth === "conflict").length;
  const qualityBlockerCount = snapshot.items.filter((item) =>
    item.findings.some((finding) => finding.severity === "blocker"),
  ).length;

  return {
    tenantId: snapshot.tenantId,
    sourceId: snapshot.sourceId,
    sourceCursor: snapshot.cursor,
    observedAt: snapshot.observedAt,
    mode: "shadow",
    writesEnabled: false,
    status: blockerCount > 0 ? "blocked" : staleCount > 0 ? "degraded" : "healthy",
    recordCount: snapshot.items.length,
    activeCount: snapshot.items.filter((item) => !["sold", "archived"].includes(item.state)).length,
    staleCount,
    conflictCount,
    qualityBlockerCount,
    countsByState,
    issues,
  };
}

function assertTenantScope(principal: ReadPrincipal, tenantId: string): void {
  if (principal.tenantId !== tenantId) {
    throw new ShadowServiceError(
      "tenant_scope_mismatch",
      403,
      "The authenticated tenant does not match the requested tenant",
    );
  }
}

export class ShadowInventoryService {
  constructor(private readonly repository: ShadowInventoryRepository) {}

  async listInventory(
    principal: ReadPrincipal,
    tenantId: string,
    request: InventoryListRequest,
  ): Promise<InventoryListResult> {
    const snapshot = await this.#loadSnapshot(principal, tenantId);
    if (request.query.length > 120) {
      throw new ShadowServiceError("invalid_request", 400, "Inventory search is limited to 120 characters");
    }
    const items = filterInventory(snapshot.items, request.filter, request.query);

    return {
      tenantId,
      sourceId: snapshot.sourceId,
      sourceCursor: snapshot.cursor,
      observedAt: snapshot.observedAt,
      mode: "shadow",
      writesEnabled: false,
      total: snapshot.items.length,
      matched: items.length,
      items,
    };
  }

  async getInventoryItem(
    principal: ReadPrincipal,
    tenantId: string,
    itemId: string,
  ): Promise<InventoryItem> {
    const snapshot = await this.#loadSnapshot(principal, tenantId);
    const item = snapshot.items.find((candidate) => candidate.id === itemId);
    if (!item) {
      throw new ShadowServiceError("item_not_found", 404, "Inventory item was not found in this shadow snapshot");
    }
    return item;
  }

  async getReconciliation(
    principal: ReadPrincipal,
    tenantId: string,
  ): Promise<ReconciliationReport> {
    return reconcileSnapshot(await this.#loadSnapshot(principal, tenantId));
  }

  async listWorkflowEvents(
    principal: ReadPrincipal,
    tenantId: string,
    request: WorkflowEventListRequest,
  ): Promise<WorkflowEventListResult> {
    await this.#loadSnapshot(principal, tenantId);
    const limit = request.limit ?? 50;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new ShadowServiceError(
        "invalid_request",
        400,
        "Workflow event page size must be an integer from 1 through 100",
      );
    }
    if (request.itemId !== undefined && !itemPattern.test(request.itemId)) {
      throw new ShadowServiceError("invalid_request", 400, "Workflow event item filter is invalid");
    }

    const after = request.cursor === undefined
      ? undefined
      : parseTimelineCursor(request.cursor, "Workflow event");
    const page = this.repository.workflowEvents(tenantId, {
      itemId: request.itemId,
      after: after === undefined ? undefined : { occurredAt: after[0], id: after[1] },
      limit: limit + 1,
    });
    const events = page.slice(0, limit);

    return {
      tenantId,
      mode: "shadow",
      writesEnabled: false,
      events,
      nextCursor: page.length > limit ? timelineCursor(events.at(-1)!) : null,
    };
  }

  async listIngestionRuns(
    principal: ReadPrincipal,
    tenantId: string,
    request: IngestionRunListRequest,
  ): Promise<IngestionRunListResult> {
    assertTenantScope(principal, tenantId);
    const limit = request.limit ?? 50;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new ShadowServiceError(
        "invalid_request",
        400,
        "Ingestion run page size must be an integer from 1 through 100",
      );
    }
    if (
      request.outcome !== undefined &&
      !ingestionRunOutcomes.includes(request.outcome)
    ) {
      throw new ShadowServiceError("invalid_request", 400, "Ingestion run outcome is invalid");
    }
    if (request.order !== undefined && !ingestionRunOrders.includes(request.order)) {
      throw new ShadowServiceError("invalid_request", 400, "Ingestion run order is invalid");
    }

    const after = request.cursor === undefined
      ? undefined
      : parseTimelineCursor(request.cursor, "Ingestion run");
    const page = this.repository.ingestionRuns(tenantId, {
      outcome: request.outcome,
      order: request.order,
      after: after === undefined ? undefined : { occurredAt: after[0], id: after[1] },
      limit: limit + 1,
    });
    const runs = page.slice(0, limit);

    return {
      tenantId,
      mode: "shadow",
      writesEnabled: false,
      runs,
      nextCursor: page.length > limit ? timelineCursor(runs.at(-1)!) : null,
    };
  }

  async listMediaManifests(
    principal: ReadPrincipal,
    tenantId: string,
  ): Promise<MediaManifestListResult> {
    const snapshot = await this.#loadSnapshot(principal, tenantId);
    const itemsById = new Map(snapshot.items.map((item) => [item.id, item]));
    const manifests = this.repository.mediaManifests(tenantId);
    if (
      manifests.length !== snapshot.items.length ||
      manifests.some(
        (manifest) => {
          const item = itemsById.get(manifest.itemId);
          return (
            !isMediaRevisionManifest(manifest) ||
            manifest.tenantId !== tenantId ||
            item === undefined ||
            manifest.revision !== item.currentRevision ||
            manifest.publicVariant !== item.publicVariant
          );
        },
      ) ||
      new Set(manifests.map((manifest) => manifest.itemId)).size !== manifests.length
    ) {
      throw new Error("Media manifest repository returned contradictory tenant or item evidence");
    }
    return {
      tenantId,
      mode: "shadow",
      writesEnabled: false,
      manifests,
    };
  }

  async #loadSnapshot(principal: ReadPrincipal, tenantId: string): Promise<ShadowSnapshot> {
    assertTenantScope(principal, tenantId);
    const snapshot = await this.repository.getSnapshot(tenantId);
    if (!snapshot) {
      throw new ShadowServiceError("snapshot_not_found", 404, "No shadow snapshot exists for this tenant");
    }
    return snapshot;
  }
}
