import { createHash, randomUUID } from "node:crypto";
import { chmodSync } from "node:fs";
import {
  isInventoryItem,
  isMediaRevisionManifest,
  mediaAssetKinds,
  type InventoryItem,
  type MediaAssetEvidence,
  type MediaRevisionManifest,
  type PublishCheck,
  type QualityFinding,
} from "@avirasphere/contracts";
import type {
  IngestionRunErrorCode,
  IngestionRunEvent,
  IngestionRunOutcome,
  IngestionRunRepositoryQuery,
  ReconciliationStatus,
  ShadowInventoryRepository,
  ShadowSnapshot,
  WorkflowEvent,
  WorkflowEventRepositoryQuery,
  WorkflowEventType,
} from "@avirasphere/shadow-service";
import {
  ingestionRunErrorCodes,
  ingestionRunOrders,
  ingestionRunOutcomes,
} from "@avirasphere/shadow-service";
import Database from "better-sqlite3";

export type { WorkflowEvent, WorkflowEventType } from "@avirasphere/shadow-service";

const currentSchemaVersion = 7;
const tenantPattern = /^[a-z0-9][a-z0-9-]{1,62}$/;
const ingestionIdentifierPattern = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,199}$/;

interface SnapshotRow {
  readonly payload_json: string;
}

interface CurrentRow {
  readonly source_cursor: string;
  readonly payload_sha256: string;
}

interface HistoryCursorRow {
  readonly payload_sha256: string;
}

interface ProjectionRow {
  readonly item_id: string;
  readonly stock_number: string;
  readonly vin: string;
  readonly year: number;
  readonly make: string;
  readonly model: string;
  readonly trim: string;
  readonly color: string;
  readonly state: InventoryItem["state"];
  readonly sync_health: InventoryItem["syncHealth"];
  readonly assignee: string | null;
  readonly updated_label: string;
  readonly progress: number;
  readonly frame_count: number;
  readonly quality_score: number | null;
  readonly current_revision: number | null;
  readonly public_variant: InventoryItem["publicVariant"];
}

interface FindingProjectionRow {
  readonly item_id: string;
  readonly code: string;
  readonly label: string;
  readonly severity: QualityFinding["severity"];
  readonly detail: string;
}

interface PublishCheckProjectionRow {
  readonly item_id: string;
  readonly check_id: string;
  readonly label: string;
  readonly passed: 0 | 1;
  readonly detail: string;
}

interface MediaManifestRow {
  readonly tenant_id: string;
  readonly manifest_id: string;
  readonly item_id: string;
  readonly schema_version: 1;
  readonly revision_number: number | null;
  readonly status: MediaRevisionManifest["status"];
  readonly public_variant: MediaRevisionManifest["publicVariant"];
  readonly source_immutable: 1;
  readonly observed_at: string;
}

interface MediaAssetRow {
  readonly tenant_id: string;
  readonly manifest_id: string;
  readonly asset_id: string;
  readonly kind: MediaAssetEvidence["kind"];
  readonly status: MediaAssetEvidence["status"];
  readonly asset_count: number;
  readonly width: number | null;
  readonly height: number | null;
  readonly delivery_class: "procedural_fixture";
}

export interface SnapshotHistoryEntry {
  readonly id: string;
  readonly tenantId: string;
  readonly sourceId: string;
  readonly sourceCursor: string;
  readonly observedAt: string;
  readonly payloadSha256: string;
  readonly importedAt: string;
}

export interface ShadowAuditEvent {
  readonly id: string;
  readonly tenantId: string;
  readonly eventType: "shadow_snapshot_imported";
  readonly occurredAt: string;
  readonly actor: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface SnapshotImportResult {
  readonly status: "imported" | "unchanged";
  readonly tenantId: string;
  readonly sourceCursor: string;
  readonly payloadSha256: string;
}

export interface MediaManifestImportResult {
  readonly imported: number;
  readonly unchanged: number;
  readonly current: number;
}

export interface IngestionRunRecordInput {
  readonly tenantId: string;
  readonly adapterId: string;
  readonly sourceId: string;
  readonly sourceCursor: string | null;
  readonly outcome: IngestionRunOutcome;
  readonly reconciliationStatus: ReconciliationStatus | null;
  readonly recordCount: number | null;
  readonly issueCount: number | null;
  readonly errorCode: IngestionRunErrorCode | null;
}

export interface SuccessfulIngestionContext {
  readonly adapterId: string;
  readonly sourceId: string;
  readonly reconciliationStatus: ReconciliationStatus;
  readonly recordCount: number;
  readonly issueCount: number;
}

export class SnapshotCursorConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SnapshotCursorConflictError";
  }
}

export class SnapshotReplayError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SnapshotReplayError";
  }
}

export class InventoryIdentityMutationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InventoryIdentityMutationError";
  }
}

export class MediaManifestConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MediaManifestConflictError";
  }
}

function parseSnapshot(payload: string): ShadowSnapshot {
  const value: unknown = JSON.parse(payload);
  if (
    typeof value !== "object" ||
    value === null ||
    !tenantPattern.test(String(Reflect.get(value, "tenantId"))) ||
    typeof Reflect.get(value, "sourceId") !== "string" ||
    typeof Reflect.get(value, "cursor") !== "string" ||
    typeof Reflect.get(value, "observedAt") !== "string" ||
    !Array.isArray(Reflect.get(value, "items")) ||
    !(Reflect.get(value, "items") as unknown[]).every(isInventoryItem)
  ) {
    throw new Error("Stored shadow snapshot failed its runtime contract");
  }
  return value as ShadowSnapshot;
}

function assertValidSnapshot(snapshot: ShadowSnapshot): void {
  if (!tenantPattern.test(snapshot.tenantId)) {
    throw new Error("Shadow snapshot tenant has an invalid format");
  }
  if (!snapshot.sourceId.trim() || !snapshot.cursor.trim()) {
    throw new Error("Shadow snapshot source and cursor are required");
  }
  if (Number.isNaN(Date.parse(snapshot.observedAt))) {
    throw new Error("Shadow snapshot observedAt must be an ISO-compatible timestamp");
  }
  if (!snapshot.items.every(isInventoryItem)) {
    throw new Error("Shadow snapshot contains an invalid inventory record");
  }
  if (new Set(snapshot.items.map((item) => item.id)).size !== snapshot.items.length) {
    throw new Error("Shadow snapshot contains duplicate internal item IDs");
  }
}

function assertValidIngestionRun(input: IngestionRunRecordInput): void {
  if (!tenantPattern.test(input.tenantId)) {
    throw new Error("Ingestion run tenant has an invalid format");
  }
  if (
    !ingestionIdentifierPattern.test(input.adapterId) ||
    !ingestionIdentifierPattern.test(input.sourceId)
  ) {
    throw new Error("Ingestion run adapter or source ID has an invalid format");
  }
  if (
    input.sourceCursor !== null &&
    (!input.sourceCursor.trim() || input.sourceCursor.length > 512 || /[\u0000-\u001f\u007f]/.test(input.sourceCursor))
  ) {
    throw new Error("Ingestion run source cursor has an invalid format");
  }
  if (
    !ingestionRunOutcomes.includes(input.outcome) ||
    (input.reconciliationStatus !== null &&
      !["healthy", "degraded", "blocked"].includes(input.reconciliationStatus)) ||
    (input.errorCode !== null && !ingestionRunErrorCodes.includes(input.errorCode))
  ) {
    throw new Error("Ingestion run classification is invalid");
  }
  for (const count of [input.recordCount, input.issueCount]) {
    if (count !== null && (!Number.isInteger(count) || count < 0)) {
      throw new Error("Ingestion run counts must be non-negative integers");
    }
  }

  const hasEvidence =
    input.sourceCursor !== null &&
    input.reconciliationStatus !== null &&
    input.recordCount !== null &&
    input.issueCount !== null;
  const hasNoEvidence =
    input.sourceCursor === null &&
    input.reconciliationStatus === null &&
    input.recordCount === null &&
    input.issueCount === null;
  const classificationIsValid =
    (["imported", "unchanged"].includes(input.outcome) && hasEvidence && input.errorCode === null) ||
    (input.outcome === "blocked" &&
      hasEvidence &&
      input.reconciliationStatus === "blocked" &&
      input.errorCode === "reconciliation_blocked") ||
    (input.outcome === "rejected" && hasNoEvidence && input.errorCode === "source_boundary_rejected") ||
    (input.outcome === "cancelled" && hasNoEvidence && input.errorCode === "cancelled") ||
    (input.outcome === "failed" &&
      ((hasNoEvidence && input.errorCode === "source_read_failed") ||
        (hasEvidence && input.errorCode === "snapshot_import_failed")));
  if (!classificationIsValid) {
    throw new Error("Ingestion run evidence contradicts its outcome");
  }
}

function payloadHash(payload: string): string {
  return createHash("sha256").update(payload).digest("hex");
}

function canonicalMediaManifest(manifest: MediaRevisionManifest): MediaRevisionManifest {
  const assets = [...manifest.assets]
    .sort(
      (left, right) =>
        mediaAssetKinds.indexOf(left.kind) - mediaAssetKinds.indexOf(right.kind) ||
        left.id.localeCompare(right.id),
    )
    .map((asset) => ({
      id: asset.id,
      kind: asset.kind,
      status: asset.status,
      assetCount: asset.assetCount,
      width: asset.width,
      height: asset.height,
      deliveryClass: asset.deliveryClass,
    }));
  return {
    schemaVersion: 1,
    id: manifest.id,
    tenantId: manifest.tenantId,
    itemId: manifest.itemId,
    revision: manifest.revision,
    status: manifest.status,
    publicVariant: manifest.publicVariant,
    sourceImmutable: true,
    assets,
    observedAt: manifest.observedAt,
  };
}

export class SqliteShadowInventoryRepository implements ShadowInventoryRepository {
  readonly #database: Database.Database;
  readonly #filename: string | null;
  readonly #now: () => string;

  constructor(filename: string, now: () => string = () => new Date().toISOString()) {
    this.#filename = filename === ":memory:" ? null : filename;
    this.#database = new Database(filename);
    this.#now = now;
    try {
      this.#secureDatabaseFiles();
      this.#database.pragma("foreign_keys = ON");
      this.#database.pragma("busy_timeout = 5000");
      if (filename !== ":memory:") this.#database.pragma("journal_mode = WAL");
      this.#migrate();
      this.#verifyIntegrity();
      this.#secureDatabaseFiles();
    } catch (error) {
      try {
        this.#secureDatabaseFiles();
      } catch {
        // Preserve the initialization failure while still attempting to close the database.
      }
      this.#database.close();
      throw error;
    }
  }

  get schemaVersion(): number {
    const row = this.#database
      .prepare("SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations")
      .get() as { readonly version: number };
    return row.version;
  }

  async getSnapshot(tenantId: string): Promise<ShadowSnapshot | null> {
    const row = this.#database
      .prepare("SELECT payload_json FROM shadow_snapshots WHERE tenant_id = ?")
      .get(tenantId) as SnapshotRow | undefined;
    return row ? parseSnapshot(row.payload_json) : null;
  }

  inventoryProjection(tenantId: string): readonly InventoryItem[] {
    const rows = this.#database.prepare(`
      SELECT
        item_id, stock_number, vin, year, make, model, trim, color, state, sync_health,
        assignee, updated_label, progress, frame_count, quality_score, current_revision,
        public_variant
      FROM inventory_projection
      WHERE tenant_id = ?
      ORDER BY stock_number, item_id
    `).all(tenantId) as ProjectionRow[];

    const findingRows = this.#database.prepare(`
      SELECT item_id, code, label, severity, detail
      FROM inventory_quality_findings
      WHERE tenant_id = ?
      ORDER BY item_id, position, code
    `).all(tenantId) as FindingProjectionRow[];
    const findingsByItem = new Map<string, QualityFinding[]>();
    for (const row of findingRows) {
      const findings = findingsByItem.get(row.item_id) ?? [];
      findings.push({ code: row.code, label: row.label, severity: row.severity, detail: row.detail });
      findingsByItem.set(row.item_id, findings);
    }

    const checkRows = this.#database.prepare(`
      SELECT item_id, check_id, label, passed, detail
      FROM inventory_publish_checks
      WHERE tenant_id = ?
      ORDER BY item_id, position, check_id
    `).all(tenantId) as PublishCheckProjectionRow[];
    const checksByItem = new Map<string, PublishCheck[]>();
    for (const row of checkRows) {
      const checks = checksByItem.get(row.item_id) ?? [];
      checks.push({ id: row.check_id, label: row.label, passed: row.passed === 1, detail: row.detail });
      checksByItem.set(row.item_id, checks);
    }

    return rows.map((row) => {
      const item: InventoryItem = {
        id: row.item_id,
        stockNumber: row.stock_number,
        vin: row.vin,
        year: row.year,
        make: row.make,
        model: row.model,
        trim: row.trim,
        color: row.color,
        state: row.state,
        syncHealth: row.sync_health,
        assignee: row.assignee,
        updatedLabel: row.updated_label,
        progress: row.progress,
        frameCount: row.frame_count,
        qualityScore: row.quality_score,
        currentRevision: row.current_revision,
        publicVariant: row.public_variant,
        findings: findingsByItem.get(row.item_id) ?? [],
        publishChecks: checksByItem.get(row.item_id) ?? [],
      };
      if (!isInventoryItem(item)) {
        throw new Error("Normalized inventory projection failed its runtime contract");
      }
      return item;
    });
  }

  mediaManifests(tenantId: string): readonly MediaRevisionManifest[] {
    const rows = this.#database.prepare(`
      SELECT
        manifest.tenant_id,
        manifest.manifest_id,
        manifest.item_id,
        manifest.schema_version,
        manifest.revision_number,
        manifest.status,
        manifest.public_variant,
        manifest.source_immutable,
        manifest.observed_at
      FROM current_media_manifests AS current
      JOIN media_revision_manifests AS manifest
        ON manifest.tenant_id = current.tenant_id
        AND manifest.manifest_id = current.manifest_id
      JOIN inventory_projection AS inventory
        ON inventory.tenant_id = current.tenant_id
        AND inventory.item_id = current.item_id
      WHERE current.tenant_id = ?
      ORDER BY manifest.item_id, manifest.manifest_id
    `).all(tenantId) as MediaManifestRow[];
    const assetRows = this.#database.prepare(`
      SELECT
        asset.tenant_id,
        asset.manifest_id,
        asset.asset_id,
        asset.kind,
        asset.status,
        asset.asset_count,
        asset.width,
        asset.height,
        asset.delivery_class
      FROM current_media_manifests AS current
      JOIN inventory_projection AS inventory
        ON inventory.tenant_id = current.tenant_id
        AND inventory.item_id = current.item_id
      JOIN media_asset_evidence AS asset
        ON asset.tenant_id = current.tenant_id
        AND asset.manifest_id = current.manifest_id
      WHERE current.tenant_id = ?
      ORDER BY current.item_id, asset.position, asset.asset_id
    `).all(tenantId) as MediaAssetRow[];
    const assetsByManifest = new Map<string, MediaAssetEvidence[]>();
    for (const row of assetRows) {
      const key = `${row.tenant_id}\u0000${row.manifest_id}`;
      const assets = assetsByManifest.get(key) ?? [];
      assets.push({
        id: row.asset_id,
        kind: row.kind,
        status: row.status,
        assetCount: row.asset_count,
        width: row.width,
        height: row.height,
        deliveryClass: row.delivery_class,
      });
      assetsByManifest.set(key, assets);
    }

    return rows.map((row) => {
      const manifest: MediaRevisionManifest = {
        schemaVersion: row.schema_version,
        id: row.manifest_id,
        tenantId: row.tenant_id,
        itemId: row.item_id,
        revision: row.revision_number,
        status: row.status,
        publicVariant: row.public_variant,
        sourceImmutable: true,
        assets: assetsByManifest.get(`${row.tenant_id}\u0000${row.manifest_id}`) ?? [],
        observedAt: row.observed_at,
      };
      if (!isMediaRevisionManifest(manifest)) {
        throw new Error("Normalized media manifest failed its runtime contract");
      }
      return manifest;
    });
  }

  importMediaManifests(
    manifests: readonly MediaRevisionManifest[],
  ): MediaManifestImportResult {
    const normalized = manifests.map((manifest) => {
      if (!isMediaRevisionManifest(manifest)) {
        throw new Error("Media manifest import contains invalid evidence");
      }
      return canonicalMediaManifest(manifest);
    });
    const identityKeys = normalized.map(
      (manifest) => `${manifest.tenantId}\u0000${manifest.id}`,
    );
    const itemKeys = normalized.map(
      (manifest) => `${manifest.tenantId}\u0000${manifest.itemId}`,
    );
    if (new Set(identityKeys).size !== identityKeys.length) {
      throw new Error("Media manifest import contains duplicate revision identities");
    }
    if (new Set(itemKeys).size !== itemKeys.length) {
      throw new Error("Media manifest import contains multiple current revisions for one item");
    }

    const inventoryByTenant = new Map<string, ReadonlyMap<string, InventoryItem>>();
    for (const manifest of normalized) {
      let inventory = inventoryByTenant.get(manifest.tenantId);
      if (inventory === undefined) {
        inventory = new Map(
          this.inventoryProjection(manifest.tenantId).map((item) => [item.id, item]),
        );
        inventoryByTenant.set(manifest.tenantId, inventory);
      }
      const item = inventory.get(manifest.itemId);
      if (item === undefined) {
        throw new Error("Media manifest item is absent from the normalized inventory projection");
      }
      if (
        manifest.revision !== item.currentRevision ||
        manifest.publicVariant !== item.publicVariant
      ) {
        throw new Error("Media manifest revision contradicts the normalized inventory projection");
      }
    }

    let imported = 0;
    let unchanged = 0;
    const projectedAt = this.#now();
    const persist = this.#database.transaction(() => {
      const findExisting = this.#database.prepare(`
        SELECT payload_sha256
        FROM media_revision_manifests
        WHERE tenant_id = ? AND manifest_id = ?
      `);
      const insertManifest = this.#database.prepare(`
        INSERT INTO media_revision_manifests (
          tenant_id, manifest_id, item_id, schema_version, revision_number, status,
          public_variant, source_immutable, observed_at, payload_sha256, imported_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
      `);
      const insertAsset = this.#database.prepare(`
        INSERT INTO media_asset_evidence (
          tenant_id, manifest_id, asset_id, position, kind, status, asset_count,
          width, height, delivery_class
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const setCurrent = this.#database.prepare(`
        INSERT INTO current_media_manifests (tenant_id, item_id, manifest_id, projected_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT (tenant_id, item_id) DO UPDATE SET
          manifest_id = excluded.manifest_id,
          projected_at = excluded.projected_at
      `);

      for (const manifest of normalized) {
        const payload = JSON.stringify(manifest);
        const sha256 = payloadHash(payload);
        const existing = findExisting.get(manifest.tenantId, manifest.id) as
          | { readonly payload_sha256: string }
          | undefined;
        if (existing !== undefined) {
          if (existing.payload_sha256 !== sha256) {
            throw new MediaManifestConflictError(
              "An immutable media revision identity cannot identify different evidence",
            );
          }
          unchanged += 1;
        } else {
          insertManifest.run(
            manifest.tenantId,
            manifest.id,
            manifest.itemId,
            manifest.schemaVersion,
            manifest.revision,
            manifest.status,
            manifest.publicVariant,
            manifest.observedAt,
            sha256,
            projectedAt,
          );
          for (const [position, asset] of manifest.assets.entries()) {
            insertAsset.run(
              manifest.tenantId,
              manifest.id,
              asset.id,
              position,
              asset.kind,
              asset.status,
              asset.assetCount,
              asset.width,
              asset.height,
              asset.deliveryClass,
            );
          }
          imported += 1;
        }
        setCurrent.run(manifest.tenantId, manifest.itemId, manifest.id, projectedAt);
      }
    });
    try {
      persist();
    } finally {
      this.#secureDatabaseFiles();
    }
    return { imported, unchanged, current: normalized.length };
  }

  importSnapshot(
    snapshot: ShadowSnapshot,
    actor = "synthetic-bootstrap",
    ingestion?: SuccessfulIngestionContext,
  ): SnapshotImportResult {
    assertValidSnapshot(snapshot);
    if (!actor.trim() || actor.length > 120) {
      throw new Error("Snapshot import actor must be present and no longer than 120 characters");
    }
    if (
      ingestion !== undefined &&
      (ingestion.sourceId !== snapshot.sourceId || ingestion.recordCount !== snapshot.items.length)
    ) {
      throw new Error("Successful ingestion context contradicts the source snapshot");
    }

    const successfulRun = ingestion === undefined
      ? null
      : {
          tenantId: snapshot.tenantId,
          adapterId: ingestion.adapterId,
          sourceId: ingestion.sourceId,
          sourceCursor: snapshot.cursor,
          outcome: "imported" as const,
          reconciliationStatus: ingestion.reconciliationStatus,
          recordCount: ingestion.recordCount,
          issueCount: ingestion.issueCount,
          errorCode: null,
        } satisfies IngestionRunRecordInput;
    if (successfulRun !== null) assertValidIngestionRun(successfulRun);

    const payload = JSON.stringify(snapshot);
    const sha256 = payloadHash(payload);
    const current = this.#database
      .prepare("SELECT source_cursor, payload_sha256 FROM shadow_snapshots WHERE tenant_id = ?")
      .get(snapshot.tenantId) as CurrentRow | undefined;

    if (current?.source_cursor === snapshot.cursor) {
      if (current.payload_sha256 !== sha256) {
        throw new SnapshotCursorConflictError(
          "A shadow cursor cannot identify two different payloads",
        );
      }
      if (successfulRun !== null) {
        this.recordIngestionRun({ ...successfulRun, outcome: "unchanged" });
      }
      return {
        status: "unchanged",
        tenantId: snapshot.tenantId,
        sourceCursor: snapshot.cursor,
        payloadSha256: sha256,
      };
    }

    const historical = this.#database
      .prepare("SELECT payload_sha256 FROM shadow_snapshot_history WHERE tenant_id = ? AND source_cursor = ?")
      .all(snapshot.tenantId, snapshot.cursor) as HistoryCursorRow[];
    if (historical.length > 0) {
      if (historical.some((entry) => entry.payload_sha256 !== sha256)) {
        throw new SnapshotCursorConflictError(
          "A historical shadow cursor cannot identify two different payloads",
        );
      }
      throw new SnapshotReplayError("A superseded shadow cursor cannot become current again");
    }

    const previousProjection = this.inventoryProjection(snapshot.tenantId);
    const previousById = new Map(previousProjection.map((item) => [item.id, item]));
    for (const item of snapshot.items) {
      const previous = previousById.get(item.id);
      if (
        previous &&
        (previous.stockNumber !== item.stockNumber || previous.vin !== item.vin)
      ) {
        throw new InventoryIdentityMutationError(
          "An existing internal item ID cannot change its stock number or VIN implicitly",
        );
      }
    }

    const importedAt = this.#now();
    const historyId = randomUUID();
    const auditId = randomUUID();
    const ingestionRunId = successfulRun === null ? null : randomUUID();
    const auditPayload = JSON.stringify({
      sourceId: snapshot.sourceId,
      sourceCursor: snapshot.cursor,
      payloadSha256: sha256,
      itemCount: snapshot.items.length,
      writesEnabled: false,
    });

    const persistImport = this.#database.transaction(() => {
      this.#database.prepare(`
        INSERT INTO shadow_snapshot_history (
          id, tenant_id, source_id, source_cursor, observed_at, payload_sha256, payload_json, imported_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        historyId,
        snapshot.tenantId,
        snapshot.sourceId,
        snapshot.cursor,
        snapshot.observedAt,
        sha256,
        payload,
        importedAt,
      );

      this.#database.prepare(`
        INSERT INTO shadow_snapshots (
          tenant_id, source_id, source_cursor, observed_at, payload_sha256, payload_json, imported_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(tenant_id) DO UPDATE SET
          source_id = excluded.source_id,
          source_cursor = excluded.source_cursor,
          observed_at = excluded.observed_at,
          payload_sha256 = excluded.payload_sha256,
          payload_json = excluded.payload_json,
          imported_at = excluded.imported_at
      `).run(
        snapshot.tenantId,
        snapshot.sourceId,
        snapshot.cursor,
        snapshot.observedAt,
        sha256,
        payload,
        importedAt,
      );

      this.#appendWorkflowEvents(snapshot, previousProjection, importedAt, actor);
      this.#replaceProjection(snapshot, importedAt);

      this.#database.prepare(`
        INSERT INTO shadow_audit_events (
          id, tenant_id, event_type, occurred_at, actor, payload_json
        ) VALUES (?, ?, 'shadow_snapshot_imported', ?, ?, ?)
      `).run(auditId, snapshot.tenantId, importedAt, actor, auditPayload);
      if (successfulRun !== null && ingestionRunId !== null) {
        this.#insertIngestionRun(successfulRun, ingestionRunId, importedAt);
      }
    });
    try {
      persistImport();
    } finally {
      this.#secureDatabaseFiles();
    }

    return {
      status: "imported",
      tenantId: snapshot.tenantId,
      sourceCursor: snapshot.cursor,
      payloadSha256: sha256,
    };
  }

  recordIngestionRun(input: IngestionRunRecordInput): IngestionRunEvent {
    assertValidIngestionRun(input);
    const id = randomUUID();
    const occurredAt = this.#now();
    try {
      this.#insertIngestionRun(input, id, occurredAt);
    } finally {
      this.#secureDatabaseFiles();
    }
    return { id, ...input, occurredAt };
  }

  history(tenantId: string): readonly SnapshotHistoryEntry[] {
    const rows = this.#database.prepare(`
      SELECT id, tenant_id, source_id, source_cursor, observed_at, payload_sha256, imported_at
      FROM shadow_snapshot_history
      WHERE tenant_id = ?
      ORDER BY imported_at, rowid
    `).all(tenantId) as Array<{
      readonly id: string;
      readonly tenant_id: string;
      readonly source_id: string;
      readonly source_cursor: string;
      readonly observed_at: string;
      readonly payload_sha256: string;
      readonly imported_at: string;
    }>;
    return rows.map((row) => ({
      id: row.id,
      tenantId: row.tenant_id,
      sourceId: row.source_id,
      sourceCursor: row.source_cursor,
      observedAt: row.observed_at,
      payloadSha256: row.payload_sha256,
      importedAt: row.imported_at,
    }));
  }

  auditEvents(tenantId: string): readonly ShadowAuditEvent[] {
    const rows = this.#database.prepare(`
      SELECT id, tenant_id, event_type, occurred_at, actor, payload_json
      FROM shadow_audit_events
      WHERE tenant_id = ?
      ORDER BY occurred_at, rowid
    `).all(tenantId) as Array<{
      readonly id: string;
      readonly tenant_id: string;
      readonly event_type: "shadow_snapshot_imported";
      readonly occurred_at: string;
      readonly actor: string;
      readonly payload_json: string;
    }>;
    return rows.map((row) => ({
      id: row.id,
      tenantId: row.tenant_id,
      eventType: row.event_type,
      occurredAt: row.occurred_at,
      actor: row.actor,
      payload: JSON.parse(row.payload_json) as Readonly<Record<string, unknown>>,
    }));
  }

  workflowEvents(
    tenantId: string,
    query: WorkflowEventRepositoryQuery = {},
  ): readonly WorkflowEvent[] {
    if (query.limit !== undefined && (!Number.isInteger(query.limit) || query.limit < 1)) {
      throw new Error("Workflow event repository limit must be a positive integer");
    }
    if (
      query.after !== undefined &&
      (Number.isNaN(Date.parse(query.after.occurredAt)) || !query.after.id)
    ) {
      throw new Error("Workflow event repository boundary is invalid");
    }

    const conditions = ["tenant_id = ?"];
    const parameters: Array<string | number> = [tenantId];
    if (query.itemId !== undefined) {
      conditions.push("item_id = ?");
      parameters.push(query.itemId);
    }
    if (query.after !== undefined) {
      conditions.push("(occurred_at > ? OR (occurred_at = ? AND id > ?))");
      parameters.push(query.after.occurredAt, query.after.occurredAt, query.after.id);
    }
    const limitClause = query.limit === undefined ? "" : "LIMIT ?";
    if (query.limit !== undefined) parameters.push(query.limit);

    const rows = this.#database.prepare(`
      SELECT
        id, tenant_id, item_id, event_type, from_value, to_value,
        source_cursor, occurred_at, actor
      FROM workflow_events
      WHERE ${conditions.join(" AND ")}
      ORDER BY occurred_at, id
      ${limitClause}
    `).all(...parameters) as Array<{
      readonly id: string;
      readonly tenant_id: string;
      readonly item_id: string;
      readonly event_type: WorkflowEventType;
      readonly from_value: string | null;
      readonly to_value: string | null;
      readonly source_cursor: string;
      readonly occurred_at: string;
      readonly actor: string;
    }>;
    return rows.map((row) => ({
      id: row.id,
      tenantId: row.tenant_id,
      itemId: row.item_id,
      eventType: row.event_type,
      fromValue: row.from_value,
      toValue: row.to_value,
      sourceCursor: row.source_cursor,
      occurredAt: row.occurred_at,
      actor: row.actor,
    }));
  }

  ingestionRuns(
    tenantId: string,
    query: IngestionRunRepositoryQuery = {},
  ): readonly IngestionRunEvent[] {
    if (query.limit !== undefined && (!Number.isInteger(query.limit) || query.limit < 1)) {
      throw new Error("Ingestion run repository limit must be a positive integer");
    }
    if (query.outcome !== undefined && !ingestionRunOutcomes.includes(query.outcome)) {
      throw new Error("Ingestion run repository outcome is invalid");
    }
    if (query.order !== undefined && !ingestionRunOrders.includes(query.order)) {
      throw new Error("Ingestion run repository order is invalid");
    }
    if (
      query.after !== undefined &&
      (Number.isNaN(Date.parse(query.after.occurredAt)) || !query.after.id)
    ) {
      throw new Error("Ingestion run repository boundary is invalid");
    }

    const conditions = ["tenant_id = ?"];
    const parameters: Array<string | number> = [tenantId];
    if (query.outcome !== undefined) {
      conditions.push("outcome = ?");
      parameters.push(query.outcome);
    }
    if (query.after !== undefined) {
      const comparator = query.order === "desc" ? "<" : ">";
      conditions.push(`(occurred_at ${comparator} ? OR (occurred_at = ? AND id ${comparator} ?))`);
      parameters.push(query.after.occurredAt, query.after.occurredAt, query.after.id);
    }
    const limitClause = query.limit === undefined ? "" : "LIMIT ?";
    if (query.limit !== undefined) parameters.push(query.limit);
    const orderDirection = query.order === "desc" ? "DESC" : "ASC";

    const rows = this.#database.prepare(`
      SELECT
        id, tenant_id, adapter_id, source_id, source_cursor, outcome,
        reconciliation_status, record_count, issue_count, error_code, occurred_at
      FROM ingestion_run_events
      WHERE ${conditions.join(" AND ")}
      ORDER BY occurred_at ${orderDirection}, id ${orderDirection}
      ${limitClause}
    `).all(...parameters) as Array<{
      readonly id: string;
      readonly tenant_id: string;
      readonly adapter_id: string;
      readonly source_id: string;
      readonly source_cursor: string | null;
      readonly outcome: IngestionRunOutcome;
      readonly reconciliation_status: ReconciliationStatus | null;
      readonly record_count: number | null;
      readonly issue_count: number | null;
      readonly error_code: IngestionRunErrorCode | null;
      readonly occurred_at: string;
    }>;
    return rows.map((row) => ({
      id: row.id,
      tenantId: row.tenant_id,
      adapterId: row.adapter_id,
      sourceId: row.source_id,
      sourceCursor: row.source_cursor,
      outcome: row.outcome,
      reconciliationStatus: row.reconciliation_status,
      recordCount: row.record_count,
      issueCount: row.issue_count,
      errorCode: row.error_code,
      occurredAt: row.occurred_at,
    }));
  }

  close(): void {
    this.#secureDatabaseFiles();
    this.#database.close();
  }

  #secureDatabaseFiles(): void {
    if (this.#filename === null) return;
    for (const filename of [this.#filename, `${this.#filename}-wal`, `${this.#filename}-shm`]) {
      try {
        chmodSync(filename, 0o600);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
  }

  #verifyIntegrity(): void {
    const quickCheck = this.#database.pragma("quick_check", { simple: true }) as string;
    if (quickCheck !== "ok") {
      throw new Error("Shadow database failed SQLite quick_check");
    }
    const foreignKeyViolations = this.#database.pragma("foreign_key_check") as unknown[];
    if (foreignKeyViolations.length > 0) {
      throw new Error("Shadow database failed SQLite foreign_key_check");
    }
  }

  #insertIngestionRun(
    input: IngestionRunRecordInput,
    id: string,
    occurredAt: string,
  ): void {
    this.#database.prepare(`
      INSERT INTO ingestion_run_events (
        id, tenant_id, adapter_id, source_id, source_cursor, outcome,
        reconciliation_status, record_count, issue_count, error_code, occurred_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.tenantId,
      input.adapterId,
      input.sourceId,
      input.sourceCursor,
      input.outcome,
      input.reconciliationStatus,
      input.recordCount,
      input.issueCount,
      input.errorCode,
      occurredAt,
    );
  }

  #appendWorkflowEvents(
    snapshot: ShadowSnapshot,
    previousItems: readonly InventoryItem[],
    occurredAt: string,
    actor: string,
  ): void {
    const insert = this.#database.prepare(`
      INSERT INTO workflow_events (
        id, tenant_id, item_id, event_type, from_value, to_value,
        source_cursor, occurred_at, actor
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const append = (
      itemId: string,
      eventType: WorkflowEventType,
      fromValue: string | null,
      toValue: string | null,
    ): void => {
      insert.run(
        randomUUID(),
        snapshot.tenantId,
        itemId,
        eventType,
        fromValue,
        toValue,
        snapshot.cursor,
        occurredAt,
        actor,
      );
    };

    const previousById = new Map(previousItems.map((item) => [item.id, item]));
    const nextIds = new Set(snapshot.items.map((item) => item.id));
    for (const item of snapshot.items) {
      const previous = previousById.get(item.id);
      if (!previous) {
        append(item.id, "inventory_observed", null, item.state);
        continue;
      }
      if (previous.state !== item.state) {
        append(item.id, "workflow_state_observed", previous.state, item.state);
      }
      if (previous.syncHealth !== item.syncHealth) {
        append(item.id, "sync_health_observed", previous.syncHealth, item.syncHealth);
      }
    }

    for (const previous of previousItems) {
      if (!nextIds.has(previous.id)) {
        append(previous.id, "inventory_missing_from_snapshot", previous.state, null);
      }
    }
  }

  #replaceProjection(
    snapshot: ShadowSnapshot,
    projectedAt: string,
    includeEvidence = true,
  ): void {
    this.#database
      .prepare("DELETE FROM inventory_projection WHERE tenant_id = ?")
      .run(snapshot.tenantId);
    const insert = this.#database.prepare(`
      INSERT INTO inventory_projection (
        tenant_id, item_id, stock_number, vin, year, make, model, trim, color, state,
        sync_health, assignee, updated_label, progress, frame_count, quality_score,
        current_revision, public_variant, findings_json, publish_checks_json,
        source_cursor, observed_at, projected_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      )
    `);
    for (const item of snapshot.items) {
      insert.run(
        snapshot.tenantId,
        item.id,
        item.stockNumber,
        item.vin,
        item.year,
        item.make,
        item.model,
        item.trim,
        item.color,
        item.state,
        item.syncHealth,
        item.assignee,
        item.updatedLabel,
        item.progress,
        item.frameCount,
        item.qualityScore,
        item.currentRevision,
        item.publicVariant,
        JSON.stringify(item.findings),
        JSON.stringify(item.publishChecks),
        snapshot.cursor,
        snapshot.observedAt,
        projectedAt,
      );
    }
    if (includeEvidence) this.#replaceEvidenceProjection(snapshot, projectedAt);
  }

  #replaceEvidenceProjection(snapshot: ShadowSnapshot, projectedAt: string): void {
    this.#database
      .prepare("DELETE FROM inventory_quality_findings WHERE tenant_id = ?")
      .run(snapshot.tenantId);
    this.#database
      .prepare("DELETE FROM inventory_publish_checks WHERE tenant_id = ?")
      .run(snapshot.tenantId);
    const insertFinding = this.#database.prepare(`
      INSERT INTO inventory_quality_findings (
        tenant_id, item_id, code, position, label, severity, detail,
        source_cursor, observed_at, projected_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertCheck = this.#database.prepare(`
      INSERT INTO inventory_publish_checks (
        tenant_id, item_id, check_id, position, label, passed, detail,
        source_cursor, observed_at, projected_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const item of snapshot.items) {
      for (const [position, finding] of item.findings.entries()) {
        insertFinding.run(
          snapshot.tenantId,
          item.id,
          finding.code,
          position,
          finding.label,
          finding.severity,
          finding.detail,
          snapshot.cursor,
          snapshot.observedAt,
          projectedAt,
        );
      }
      for (const [position, check] of item.publishChecks.entries()) {
        insertCheck.run(
          snapshot.tenantId,
          item.id,
          check.id,
          position,
          check.label,
          check.passed ? 1 : 0,
          check.detail,
          snapshot.cursor,
          snapshot.observedAt,
          projectedAt,
        );
      }
    }
  }

  #migrate(): void {
    this.#database.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL
      ) STRICT;
    `);

    const applied = this.#database
      .prepare("SELECT version FROM schema_migrations")
      .all() as Array<{ readonly version: number }>;
    const appliedVersions = new Set(applied.map((row) => row.version));
    if (!appliedVersions.has(1)) {
      this.#database.transaction(() => {
        this.#database.exec(`
          CREATE TABLE shadow_snapshots (
            tenant_id TEXT PRIMARY KEY,
            source_id TEXT NOT NULL,
            source_cursor TEXT NOT NULL,
            observed_at TEXT NOT NULL,
            payload_sha256 TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            imported_at TEXT NOT NULL
          ) STRICT;

          CREATE TABLE shadow_snapshot_history (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            source_id TEXT NOT NULL,
            source_cursor TEXT NOT NULL,
            observed_at TEXT NOT NULL,
            payload_sha256 TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            imported_at TEXT NOT NULL,
            UNIQUE (tenant_id, source_cursor, payload_sha256)
          ) STRICT;

          CREATE INDEX shadow_snapshot_history_tenant_imported
            ON shadow_snapshot_history (tenant_id, imported_at);

          CREATE TABLE shadow_audit_events (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            event_type TEXT NOT NULL CHECK (event_type = 'shadow_snapshot_imported'),
            occurred_at TEXT NOT NULL,
            actor TEXT NOT NULL,
            payload_json TEXT NOT NULL
          ) STRICT;

          CREATE INDEX shadow_audit_events_tenant_occurred
            ON shadow_audit_events (tenant_id, occurred_at);
        `);
        this.#database
          .prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)")
          .run(1, this.#now());
      })();
    }

    if (!appliedVersions.has(2)) {
      this.#database.transaction(() => {
        this.#database.exec(`
          CREATE TABLE inventory_projection (
            tenant_id TEXT NOT NULL,
            item_id TEXT NOT NULL,
            stock_number TEXT NOT NULL,
            vin TEXT NOT NULL,
            year INTEGER NOT NULL,
            make TEXT NOT NULL,
            model TEXT NOT NULL,
            trim TEXT NOT NULL,
            color TEXT NOT NULL,
            state TEXT NOT NULL CHECK (
              state IN ('capture_needed', 'uploading', 'processing', 'review_required', 'ready', 'live', 'failed', 'sold', 'archived')
            ),
            sync_health TEXT NOT NULL CHECK (sync_health IN ('healthy', 'stale', 'conflict')),
            assignee TEXT,
            updated_label TEXT NOT NULL,
            progress REAL NOT NULL,
            frame_count INTEGER NOT NULL,
            quality_score REAL,
            current_revision INTEGER,
            public_variant TEXT NOT NULL CHECK (public_variant IN ('original', 'processed')),
            findings_json TEXT NOT NULL,
            publish_checks_json TEXT NOT NULL,
            source_cursor TEXT NOT NULL,
            observed_at TEXT NOT NULL,
            projected_at TEXT NOT NULL,
            PRIMARY KEY (tenant_id, item_id),
            FOREIGN KEY (tenant_id) REFERENCES shadow_snapshots(tenant_id) ON DELETE CASCADE
          ) STRICT;

          CREATE INDEX inventory_projection_tenant_stock
            ON inventory_projection (tenant_id, stock_number);
          CREATE INDEX inventory_projection_tenant_vin
            ON inventory_projection (tenant_id, vin);
          CREATE INDEX inventory_projection_tenant_state
            ON inventory_projection (tenant_id, state);
        `);

        const existing = this.#database
          .prepare("SELECT payload_json, imported_at FROM shadow_snapshots")
          .all() as Array<{ readonly payload_json: string; readonly imported_at: string }>;
        for (const row of existing) {
          this.#replaceProjection(parseSnapshot(row.payload_json), row.imported_at, false);
        }

        this.#database
          .prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)")
          .run(2, this.#now());
      })();
    }

    if (!appliedVersions.has(3)) {
      this.#database.transaction(() => {
        this.#database.exec(`
          CREATE TABLE workflow_events (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            item_id TEXT NOT NULL,
            event_type TEXT NOT NULL CHECK (
              event_type IN (
                'inventory_observed',
                'workflow_state_observed',
                'sync_health_observed',
                'inventory_missing_from_snapshot'
              )
            ),
            from_value TEXT,
            to_value TEXT,
            source_cursor TEXT NOT NULL,
            occurred_at TEXT NOT NULL,
            actor TEXT NOT NULL
          ) STRICT;

          CREATE INDEX workflow_events_tenant_item_occurred
            ON workflow_events (tenant_id, item_id, occurred_at, id);
          CREATE INDEX workflow_events_tenant_occurred
            ON workflow_events (tenant_id, occurred_at, id);
        `);

        const existing = this.#database.prepare(`
          SELECT tenant_id, item_id, state, source_cursor, projected_at
          FROM inventory_projection
          ORDER BY tenant_id, item_id
        `).all() as Array<{
          readonly tenant_id: string;
          readonly item_id: string;
          readonly state: InventoryItem["state"];
          readonly source_cursor: string;
          readonly projected_at: string;
        }>;
        const insert = this.#database.prepare(`
          INSERT INTO workflow_events (
            id, tenant_id, item_id, event_type, from_value, to_value,
            source_cursor, occurred_at, actor
          ) VALUES (?, ?, ?, 'inventory_observed', NULL, ?, ?, ?, 'migration:v3')
        `);
        for (const row of existing) {
          insert.run(
            randomUUID(),
            row.tenant_id,
            row.item_id,
            row.state,
            row.source_cursor,
            row.projected_at,
          );
        }

        this.#database
          .prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)")
          .run(3, this.#now());
      })();
    }

    if (!appliedVersions.has(4)) {
      this.#database.transaction(() => {
        this.#database.exec(`
          CREATE TRIGGER shadow_snapshot_history_prevent_update
          BEFORE UPDATE ON shadow_snapshot_history
          BEGIN
            SELECT RAISE(ABORT, 'shadow_snapshot_history is immutable');
          END;

          CREATE TRIGGER shadow_snapshot_history_prevent_delete
          BEFORE DELETE ON shadow_snapshot_history
          BEGIN
            SELECT RAISE(ABORT, 'shadow_snapshot_history is immutable');
          END;

          CREATE TRIGGER shadow_audit_events_prevent_update
          BEFORE UPDATE ON shadow_audit_events
          BEGIN
            SELECT RAISE(ABORT, 'shadow_audit_events is immutable');
          END;

          CREATE TRIGGER shadow_audit_events_prevent_delete
          BEFORE DELETE ON shadow_audit_events
          BEGIN
            SELECT RAISE(ABORT, 'shadow_audit_events is immutable');
          END;

          CREATE TRIGGER workflow_events_prevent_update
          BEFORE UPDATE ON workflow_events
          BEGIN
            SELECT RAISE(ABORT, 'workflow_events is immutable');
          END;

          CREATE TRIGGER workflow_events_prevent_delete
          BEFORE DELETE ON workflow_events
          BEGIN
            SELECT RAISE(ABORT, 'workflow_events is immutable');
          END;
        `);

        this.#database
          .prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)")
          .run(4, this.#now());
      })();
    }

    if (!appliedVersions.has(5)) {
      this.#database.transaction(() => {
        this.#database.exec(`
          CREATE TABLE inventory_quality_findings (
            tenant_id TEXT NOT NULL,
            item_id TEXT NOT NULL,
            code TEXT NOT NULL,
            position INTEGER NOT NULL CHECK (position >= 0),
            label TEXT NOT NULL,
            severity TEXT NOT NULL CHECK (severity IN ('pass', 'notice', 'blocker')),
            detail TEXT NOT NULL,
            source_cursor TEXT NOT NULL,
            observed_at TEXT NOT NULL,
            projected_at TEXT NOT NULL,
            PRIMARY KEY (tenant_id, item_id, code),
            FOREIGN KEY (tenant_id, item_id)
              REFERENCES inventory_projection(tenant_id, item_id) ON DELETE CASCADE
          ) STRICT;

          CREATE INDEX inventory_quality_findings_tenant_severity
            ON inventory_quality_findings (tenant_id, severity, item_id);

          CREATE TABLE inventory_publish_checks (
            tenant_id TEXT NOT NULL,
            item_id TEXT NOT NULL,
            check_id TEXT NOT NULL,
            position INTEGER NOT NULL CHECK (position >= 0),
            label TEXT NOT NULL,
            passed INTEGER NOT NULL CHECK (passed IN (0, 1)),
            detail TEXT NOT NULL,
            source_cursor TEXT NOT NULL,
            observed_at TEXT NOT NULL,
            projected_at TEXT NOT NULL,
            PRIMARY KEY (tenant_id, item_id, check_id),
            FOREIGN KEY (tenant_id, item_id)
              REFERENCES inventory_projection(tenant_id, item_id) ON DELETE CASCADE
          ) STRICT;

          CREATE INDEX inventory_publish_checks_tenant_passed
            ON inventory_publish_checks (tenant_id, passed, item_id);
        `);

        const existing = this.#database
          .prepare("SELECT payload_json, imported_at FROM shadow_snapshots")
          .all() as Array<{ readonly payload_json: string; readonly imported_at: string }>;
        for (const row of existing) {
          this.#replaceEvidenceProjection(parseSnapshot(row.payload_json), row.imported_at);
        }

        this.#database
          .prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)")
          .run(5, this.#now());
      })();
    }

    if (!appliedVersions.has(6)) {
      this.#database.transaction(() => {
        this.#database.exec(`
          CREATE TABLE ingestion_run_events (
            id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            adapter_id TEXT NOT NULL,
            source_id TEXT NOT NULL,
            source_cursor TEXT,
            outcome TEXT NOT NULL CHECK (
              outcome IN ('imported', 'unchanged', 'blocked', 'rejected', 'failed', 'cancelled')
            ),
            reconciliation_status TEXT CHECK (
              reconciliation_status IS NULL OR
              reconciliation_status IN ('healthy', 'degraded', 'blocked')
            ),
            record_count INTEGER CHECK (record_count IS NULL OR record_count >= 0),
            issue_count INTEGER CHECK (issue_count IS NULL OR issue_count >= 0),
            error_code TEXT CHECK (
              error_code IS NULL OR
              error_code IN (
                'reconciliation_blocked',
                'source_boundary_rejected',
                'source_read_failed',
                'snapshot_import_failed',
                'cancelled'
              )
            ),
            occurred_at TEXT NOT NULL,
            CHECK (
              (
                source_cursor IS NULL AND reconciliation_status IS NULL AND
                record_count IS NULL AND issue_count IS NULL
              ) OR (
                source_cursor IS NOT NULL AND reconciliation_status IS NOT NULL AND
                record_count IS NOT NULL AND issue_count IS NOT NULL
              )
            ),
            CHECK (
              (outcome IN ('imported', 'unchanged') AND error_code IS NULL AND source_cursor IS NOT NULL) OR
              (outcome = 'blocked' AND error_code = 'reconciliation_blocked' AND reconciliation_status = 'blocked') OR
              (outcome = 'rejected' AND error_code = 'source_boundary_rejected' AND source_cursor IS NULL) OR
              (outcome = 'cancelled' AND error_code = 'cancelled' AND source_cursor IS NULL) OR
              (
                outcome = 'failed' AND (
                  (error_code = 'source_read_failed' AND source_cursor IS NULL) OR
                  (error_code = 'snapshot_import_failed' AND source_cursor IS NOT NULL)
                )
              )
            )
          ) STRICT;

          CREATE INDEX ingestion_run_events_tenant_occurred
            ON ingestion_run_events (tenant_id, occurred_at, id);
          CREATE INDEX ingestion_run_events_tenant_outcome_occurred
            ON ingestion_run_events (tenant_id, outcome, occurred_at, id);

          CREATE TRIGGER ingestion_run_events_prevent_update
          BEFORE UPDATE ON ingestion_run_events
          BEGIN
            SELECT RAISE(ABORT, 'ingestion_run_events is immutable');
          END;

          CREATE TRIGGER ingestion_run_events_prevent_delete
          BEFORE DELETE ON ingestion_run_events
          BEGIN
            SELECT RAISE(ABORT, 'ingestion_run_events is immutable');
          END;
        `);

        this.#database
          .prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)")
          .run(6, this.#now());
      })();
    }

    if (!appliedVersions.has(7)) {
      this.#database.transaction(() => {
        this.#database.exec(`
          CREATE TABLE media_revision_manifests (
            tenant_id TEXT NOT NULL,
            manifest_id TEXT NOT NULL,
            item_id TEXT NOT NULL,
            schema_version INTEGER NOT NULL CHECK (schema_version = 1),
            revision_number INTEGER CHECK (revision_number IS NULL OR revision_number >= 1),
            status TEXT NOT NULL CHECK (
              status IN ('draft', 'validating', 'ready', 'published', 'superseded', 'rejected')
            ),
            public_variant TEXT NOT NULL CHECK (public_variant IN ('original', 'processed')),
            source_immutable INTEGER NOT NULL CHECK (source_immutable = 1),
            observed_at TEXT NOT NULL,
            payload_sha256 TEXT NOT NULL CHECK (length(payload_sha256) = 64),
            imported_at TEXT NOT NULL,
            PRIMARY KEY (tenant_id, manifest_id),
            UNIQUE (tenant_id, item_id, manifest_id),
            CHECK (status NOT IN ('published', 'superseded') OR revision_number IS NOT NULL)
          ) STRICT;

          CREATE INDEX media_revision_manifests_tenant_item_revision
            ON media_revision_manifests (tenant_id, item_id, revision_number, manifest_id);

          CREATE TABLE media_asset_evidence (
            tenant_id TEXT NOT NULL,
            manifest_id TEXT NOT NULL,
            asset_id TEXT NOT NULL,
            position INTEGER NOT NULL CHECK (position >= 0 AND position < 4),
            kind TEXT NOT NULL CHECK (
              kind IN ('original_frame_set', 'processed_frame_set', 'poster', 'still_gallery')
            ),
            status TEXT NOT NULL CHECK (status IN ('missing', 'pending', 'ready', 'failed')),
            asset_count INTEGER NOT NULL CHECK (asset_count >= 0 AND asset_count <= 10000),
            width INTEGER CHECK (width IS NULL OR (width > 0 AND width <= 32768)),
            height INTEGER CHECK (height IS NULL OR (height > 0 AND height <= 32768)),
            delivery_class TEXT NOT NULL CHECK (delivery_class = 'procedural_fixture'),
            PRIMARY KEY (tenant_id, manifest_id, asset_id),
            UNIQUE (tenant_id, manifest_id, kind),
            UNIQUE (tenant_id, manifest_id, position),
            FOREIGN KEY (tenant_id, manifest_id)
              REFERENCES media_revision_manifests(tenant_id, manifest_id) ON DELETE RESTRICT,
            CHECK ((width IS NULL AND height IS NULL) OR (width IS NOT NULL AND height IS NOT NULL)),
            CHECK (status != 'missing' OR asset_count = 0),
            CHECK (status != 'ready' OR (asset_count > 0 AND width IS NOT NULL))
          ) STRICT;

          CREATE TABLE current_media_manifests (
            tenant_id TEXT NOT NULL,
            item_id TEXT NOT NULL,
            manifest_id TEXT NOT NULL,
            projected_at TEXT NOT NULL,
            PRIMARY KEY (tenant_id, item_id),
            FOREIGN KEY (tenant_id, item_id, manifest_id)
              REFERENCES media_revision_manifests(tenant_id, item_id, manifest_id)
              ON DELETE RESTRICT
          ) STRICT;

          CREATE INDEX current_media_manifests_tenant_manifest
            ON current_media_manifests (tenant_id, manifest_id);

          CREATE TRIGGER media_revision_manifests_prevent_update
          BEFORE UPDATE ON media_revision_manifests
          BEGIN
            SELECT RAISE(ABORT, 'media_revision_manifests is immutable');
          END;

          CREATE TRIGGER media_revision_manifests_prevent_delete
          BEFORE DELETE ON media_revision_manifests
          BEGIN
            SELECT RAISE(ABORT, 'media_revision_manifests is immutable');
          END;

          CREATE TRIGGER media_asset_evidence_prevent_update
          BEFORE UPDATE ON media_asset_evidence
          BEGIN
            SELECT RAISE(ABORT, 'media_asset_evidence is immutable');
          END;

          CREATE TRIGGER media_asset_evidence_prevent_delete
          BEFORE DELETE ON media_asset_evidence
          BEGIN
            SELECT RAISE(ABORT, 'media_asset_evidence is immutable');
          END;
        `);

        this.#database
          .prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)")
          .run(7, this.#now());
      })();
    }

    if (this.schemaVersion !== currentSchemaVersion) {
      throw new Error(`Unsupported shadow database schema version ${this.schemaVersion}`);
    }
  }
}
