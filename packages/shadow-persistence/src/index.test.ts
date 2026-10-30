// @vitest-environment node

import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ShadowSnapshot } from "@avirasphere/shadow-service";
import {
  inventoryFixtures,
  syntheticMediaManifests,
  syntheticObservedAt,
  syntheticSourceCursor,
  syntheticSourceId,
  syntheticTenantId,
} from "@avirasphere/synthetic-data";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import {
  InventoryIdentityMutationError,
  MediaManifestConflictError,
  SnapshotCursorConflictError,
  SnapshotReplayError,
  SqliteShadowInventoryRepository,
} from "./index";

const snapshot: ShadowSnapshot = {
  tenantId: syntheticTenantId,
  sourceId: syntheticSourceId,
  cursor: syntheticSourceCursor,
  observedAt: syntheticObservedAt,
  items: inventoryFixtures,
};
const expectedMediaManifests = [...syntheticMediaManifests].sort(
  (left, right) => left.itemId.localeCompare(right.itemId) || left.id.localeCompare(right.id),
);

const tempDirectories: string[] = [];

afterEach(() => {
  for (const directory of tempDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("SqliteShadowInventoryRepository", () => {
  it("migrates, imports once, and appends immutable audit and observation events", async () => {
    const repository = new SqliteShadowInventoryRepository(
      ":memory:",
      () => "2026-07-14T10:00:00.000Z",
    );

    expect(repository.schemaVersion).toBe(7);
    expect(repository.importSnapshot(snapshot)).toMatchObject({ status: "imported" });
    expect(repository.importSnapshot(snapshot)).toMatchObject({ status: "unchanged" });
    expect(repository.history(syntheticTenantId)).toHaveLength(1);
    expect(repository.auditEvents(syntheticTenantId)).toHaveLength(1);
    expect(repository.workflowEvents(syntheticTenantId)).toHaveLength(9);
    expect(repository.workflowEvents(syntheticTenantId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          itemId: inventoryFixtures[0].id,
          eventType: "inventory_observed",
          fromValue: null,
          toValue: inventoryFixtures[0].state,
          sourceCursor: syntheticSourceCursor,
          actor: "synthetic-bootstrap",
        }),
      ]),
    );
    expect(repository.auditEvents(syntheticTenantId)[0]).toMatchObject({
      eventType: "shadow_snapshot_imported",
      actor: "synthetic-bootstrap",
      payload: { itemCount: 9, writesEnabled: false },
    });
    await expect(repository.getSnapshot(syntheticTenantId)).resolves.toEqual(snapshot);
    expect(repository.inventoryProjection(syntheticTenantId)).toEqual(inventoryFixtures);
    repository.close();
  });

  it("stores validated current media evidence with immutable revision identities", () => {
    const repository = new SqliteShadowInventoryRepository(
      ":memory:",
      () => "2026-07-14T10:00:00.000Z",
    );
    repository.importSnapshot(snapshot);

    expect(repository.importMediaManifests(syntheticMediaManifests)).toEqual({
      imported: syntheticMediaManifests.length,
      unchanged: 0,
      current: syntheticMediaManifests.length,
    });
    expect(repository.importMediaManifests(syntheticMediaManifests)).toEqual({
      imported: 0,
      unchanged: syntheticMediaManifests.length,
      current: syntheticMediaManifests.length,
    });
    expect(repository.mediaManifests(syntheticTenantId)).toEqual(expectedMediaManifests);

    const conflicting = {
      ...syntheticMediaManifests[0],
      status: syntheticMediaManifests[0].status === "rejected" ? "draft" : "rejected",
    } as const;
    expect(() => repository.importMediaManifests([conflicting])).toThrow(
      MediaManifestConflictError,
    );
    expect(repository.mediaManifests(syntheticTenantId)).toEqual(expectedMediaManifests);
    repository.close();
  });

  it("rejects a cursor that changes its payload and preserves the current snapshot", async () => {
    const repository = new SqliteShadowInventoryRepository(":memory:");
    repository.importSnapshot(snapshot);
    const conflicting: ShadowSnapshot = {
      ...snapshot,
      items: [{ ...snapshot.items[0], color: "Conflicting value" }, ...snapshot.items.slice(1)],
    };

    expect(() => repository.importSnapshot(conflicting)).toThrow(SnapshotCursorConflictError);
    await expect(repository.getSnapshot(syntheticTenantId)).resolves.toEqual(snapshot);
    expect(repository.inventoryProjection(syntheticTenantId)).toEqual(inventoryFixtures);
    expect(repository.history(syntheticTenantId)).toHaveLength(1);
    expect(repository.workflowEvents(syntheticTenantId)).toHaveLength(9);
    repository.close();
  });

  it("rejects replay of a superseded cursor", () => {
    const repository = new SqliteShadowInventoryRepository(":memory:");
    repository.importSnapshot(snapshot);
    repository.importSnapshot({ ...snapshot, cursor: "synthetic-r2" });

    expect(() => repository.importSnapshot(snapshot)).toThrow(SnapshotReplayError);
    expect(repository.history(syntheticTenantId).map((entry) => entry.sourceCursor)).toEqual([
      syntheticSourceCursor,
      "synthetic-r2",
    ]);
    expect(repository.workflowEvents(syntheticTenantId)).toHaveLength(9);
    repository.close();
  });

  it("keeps history and audit order stable when imports share a timestamp", () => {
    const frozenAt = "2026-07-14T12:00:00.000Z";
    const repository = new SqliteShadowInventoryRepository(":memory:", () => frozenAt);
    const cursors = [syntheticSourceCursor, ...Array.from({ length: 24 }, (_, index) => `synthetic-r${index + 2}`)];
    for (const cursor of cursors) repository.importSnapshot({ ...snapshot, cursor });

    expect(repository.history(syntheticTenantId).map((entry) => entry.sourceCursor)).toEqual(cursors);
    expect(
      repository.auditEvents(syntheticTenantId).map((event) => event.payload.sourceCursor),
    ).toEqual(cursors);
    repository.close();
  });

  it("atomically replaces the normalized projection for a new cursor", () => {
    const repository = new SqliteShadowInventoryRepository(":memory:");
    repository.importSnapshot(snapshot);
    const nextSnapshot: ShadowSnapshot = {
      ...snapshot,
      cursor: "synthetic-r2",
      items: [{ ...snapshot.items[0], color: "Updated synthetic color" }, ...snapshot.items.slice(1)],
    };
    repository.importSnapshot(nextSnapshot);

    expect(repository.inventoryProjection(syntheticTenantId)[0].color).toBe(
      "Updated synthetic color",
    );
    expect(repository.history(syntheticTenantId)).toHaveLength(2);
    expect(repository.workflowEvents(syntheticTenantId)).toHaveLength(9);
    repository.close();
  });

  it("records observed workflow and sync-health changes without mutating them", () => {
    const repository = new SqliteShadowInventoryRepository(":memory:");
    repository.importSnapshot(snapshot);
    const changedItem = {
      ...snapshot.items[0],
      state: "ready" as const,
      syncHealth: "stale" as const,
    };
    repository.importSnapshot({
      ...snapshot,
      cursor: "synthetic-r2",
      items: [changedItem, ...snapshot.items.slice(1)],
    }, "source-observer");

    expect(
      repository.workflowEvents(syntheticTenantId).filter(
        (event) => event.sourceCursor === "synthetic-r2",
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          itemId: changedItem.id,
          eventType: "workflow_state_observed",
          fromValue: snapshot.items[0].state,
          toValue: "ready",
          actor: "source-observer",
        }),
        expect.objectContaining({
          itemId: changedItem.id,
          eventType: "sync_health_observed",
          fromValue: snapshot.items[0].syncHealth,
          toValue: "stale",
          actor: "source-observer",
        }),
      ]),
    );
    expect(
      repository.workflowEvents(syntheticTenantId).filter(
        (event) => event.sourceCursor === "synthetic-r2",
      ),
    ).toHaveLength(2);
    expect(repository.inventoryProjection(syntheticTenantId)[0]).toMatchObject(changedItem);
    repository.close();
  });

  it("applies item, cursor-boundary, and page limits inside the event repository", () => {
    const repository = new SqliteShadowInventoryRepository(":memory:");
    repository.importSnapshot(snapshot);
    const first = repository.workflowEvents(syntheticTenantId, { limit: 2 });
    const boundary = first.at(-1)!;
    const second = repository.workflowEvents(syntheticTenantId, {
      after: { occurredAt: boundary.occurredAt, id: boundary.id },
      limit: 2,
    });
    const filtered = repository.workflowEvents(syntheticTenantId, {
      itemId: inventoryFixtures[0].id,
      limit: 2,
    });

    expect(first).toHaveLength(2);
    expect(second).toHaveLength(2);
    expect(second.map((event) => event.id)).not.toEqual(first.map((event) => event.id));
    expect(filtered).toHaveLength(1);
    expect(filtered[0].itemId).toBe(inventoryFixtures[0].id);
    repository.close();
  });

  it("stores only classified ingestion outcomes and applies paging in SQLite", () => {
    let tick = 0;
    const repository = new SqliteShadowInventoryRepository(
      ":memory:",
      () => new Date(Date.UTC(2026, 6, 14, 10, 0, tick++)).toISOString(),
    );
    const base = {
      tenantId: syntheticTenantId,
      adapterId: "synthetic-fixture-adapter",
      sourceId: syntheticSourceId,
      sourceCursor: null,
      reconciliationStatus: null,
      recordCount: null,
      issueCount: null,
    } as const;
    repository.recordIngestionRun({
      ...base,
      outcome: "rejected",
      errorCode: "source_boundary_rejected",
    });
    repository.recordIngestionRun({
      ...base,
      outcome: "cancelled",
      errorCode: "cancelled",
    });
    repository.recordIngestionRun({
      ...base,
      outcome: "failed",
      errorCode: "source_read_failed",
    });

    const first = repository.ingestionRuns(syntheticTenantId, { limit: 1 });
    const second = repository.ingestionRuns(syntheticTenantId, {
      after: { occurredAt: first[0].occurredAt, id: first[0].id },
      limit: 1,
    });
    const failed = repository.ingestionRuns(syntheticTenantId, { outcome: "failed" });
    const latest = repository.ingestionRuns(syntheticTenantId, { order: "desc", limit: 1 });

    expect(first.map((run) => run.outcome)).toEqual(["rejected"]);
    expect(second.map((run) => run.outcome)).toEqual(["cancelled"]);
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({
      errorCode: "source_read_failed",
      sourceCursor: null,
      reconciliationStatus: null,
    });
    expect(failed[0]).not.toHaveProperty("detail");
    expect(latest.map((run) => run.outcome)).toEqual(["failed"]);
    repository.close();
  });

  it("rejects implicit stock or VIN mutation for an existing internal item ID", async () => {
    const repository = new SqliteShadowInventoryRepository(":memory:");
    repository.importSnapshot(snapshot);
    const identityMutation: ShadowSnapshot = {
      ...snapshot,
      cursor: "synthetic-r2",
      items: [
        { ...snapshot.items[0], stockNumber: "SYN-99999" },
        ...snapshot.items.slice(1),
      ],
    };

    expect(() => repository.importSnapshot(identityMutation)).toThrow(
      InventoryIdentityMutationError,
    );
    await expect(repository.getSnapshot(syntheticTenantId)).resolves.toEqual(snapshot);
    expect(repository.inventoryProjection(syntheticTenantId)).toEqual(inventoryFixtures);
    expect(repository.history(syntheticTenantId)).toHaveLength(1);
    expect(repository.workflowEvents(syntheticTenantId)).toHaveLength(9);
    repository.close();
  });

  it("observes a missing item without synthesizing a sold transition", async () => {
    const repository = new SqliteShadowInventoryRepository(":memory:");
    repository.importSnapshot(snapshot);
    const missingItem = snapshot.items.at(-1)!;
    const nextSnapshot: ShadowSnapshot = {
      ...snapshot,
      cursor: "synthetic-r2",
      items: snapshot.items.slice(0, -1),
    };
    repository.importSnapshot(nextSnapshot, "source-observer");

    expect(repository.workflowEvents(syntheticTenantId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          itemId: missingItem.id,
          eventType: "inventory_missing_from_snapshot",
          fromValue: missingItem.state,
          toValue: null,
          sourceCursor: "synthetic-r2",
        }),
      ]),
    );
    expect(repository.inventoryProjection(syntheticTenantId)).toHaveLength(8);
    expect(repository.inventoryProjection(syntheticTenantId)).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: missingItem.id, state: "sold" })]),
    );
    await expect(repository.getSnapshot(syntheticTenantId)).resolves.toEqual(nextSnapshot);
    repository.close();
  });

  it("survives process-shaped close and reopen without losing provenance", async () => {
    const directory = mkdtempSync(join(tmpdir(), "avirasphere-shadow-"));
    tempDirectories.push(directory);
    const filename = join(directory, "shadow.sqlite");
    const first = new SqliteShadowInventoryRepository(filename);
    first.importSnapshot(snapshot, "durability-test");
    first.importMediaManifests(syntheticMediaManifests);
    for (const storageFile of [filename, `${filename}-wal`, `${filename}-shm`]) {
      expect(existsSync(storageFile)).toBe(true);
      expect(statSync(storageFile).mode & 0o777).toBe(0o600);
    }
    first.close();

    const reopened = new SqliteShadowInventoryRepository(filename);
    await expect(reopened.getSnapshot(syntheticTenantId)).resolves.toEqual(snapshot);
    expect(reopened.history(syntheticTenantId)[0]).toMatchObject({
      sourceCursor: syntheticSourceCursor,
    });
    expect(reopened.auditEvents(syntheticTenantId)[0]).toMatchObject({ actor: "durability-test" });
    expect(reopened.inventoryProjection(syntheticTenantId)).toEqual(inventoryFixtures);
    expect(reopened.workflowEvents(syntheticTenantId)).toHaveLength(9);
    expect(reopened.workflowEvents(syntheticTenantId)[0]).toMatchObject({
      eventType: "inventory_observed",
      actor: "durability-test",
    });
    expect(reopened.mediaManifests(syntheticTenantId)).toEqual(expectedMediaManifests);
    reopened.close();
  });

  it("reads normalized findings and publish checks independently of legacy JSON copies", () => {
    const directory = mkdtempSync(join(tmpdir(), "avirasphere-shadow-normalized-evidence-"));
    tempDirectories.push(directory);
    const filename = join(directory, "shadow.sqlite");
    const repository = new SqliteShadowInventoryRepository(filename);
    repository.importSnapshot(snapshot);
    repository.close();

    const database = new Database(filename);
    database
      .prepare(`
        UPDATE inventory_projection
        SET findings_json = '[]', publish_checks_json = '[]'
        WHERE tenant_id = ?
      `)
      .run(syntheticTenantId);
    database.close();

    const reopened = new SqliteShadowInventoryRepository(filename);
    expect(reopened.inventoryProjection(syntheticTenantId)).toEqual(inventoryFixtures);
    reopened.close();
  });

  it("enforces history, audit, workflow, and ingestion immutability inside SQLite", () => {
    const directory = mkdtempSync(join(tmpdir(), "avirasphere-shadow-immutable-"));
    tempDirectories.push(directory);
    const filename = join(directory, "shadow.sqlite");
    const repository = new SqliteShadowInventoryRepository(filename);
    repository.importSnapshot(snapshot);
    repository.importMediaManifests(syntheticMediaManifests);
    repository.recordIngestionRun({
      tenantId: syntheticTenantId,
      adapterId: "synthetic-fixture-adapter",
      sourceId: syntheticSourceId,
      sourceCursor: null,
      outcome: "cancelled",
      reconciliationStatus: null,
      recordCount: null,
      issueCount: null,
      errorCode: "cancelled",
    });
    repository.close();

    const database = new Database(filename);
    for (const [table, identityColumn] of [
      ["shadow_snapshot_history", "id"],
      ["shadow_audit_events", "id"],
      ["workflow_events", "id"],
      ["ingestion_run_events", "id"],
      ["media_revision_manifests", "manifest_id"],
      ["media_asset_evidence", "asset_id"],
    ]) {
      expect(() =>
        database.exec(`UPDATE ${table} SET ${identityColumn} = ${identityColumn}`),
      ).toThrow(/immutable/i);
      expect(() => database.exec(`DELETE FROM ${table}`)).toThrow(/immutable/i);
    }
    database.close();

    const verified = new SqliteShadowInventoryRepository(filename);
    expect(verified.history(syntheticTenantId)).toHaveLength(1);
    expect(verified.auditEvents(syntheticTenantId)).toHaveLength(1);
    expect(verified.workflowEvents(syntheticTenantId)).toHaveLength(9);
    expect(verified.ingestionRuns(syntheticTenantId)).toHaveLength(1);
    expect(verified.mediaManifests(syntheticTenantId)).toEqual(expectedMediaManifests);
    verified.close();
  });

  it("fails closed at startup when SQLite foreign-key integrity is broken", () => {
    const directory = mkdtempSync(join(tmpdir(), "avirasphere-shadow-corrupt-"));
    tempDirectories.push(directory);
    const filename = join(directory, "shadow.sqlite");
    const repository = new SqliteShadowInventoryRepository(filename);
    repository.importSnapshot(snapshot);
    repository.close();

    const corrupted = new Database(filename);
    corrupted.pragma("foreign_keys = OFF");
    corrupted.prepare("DELETE FROM shadow_snapshots WHERE tenant_id = ?").run(syntheticTenantId);
    corrupted.close();

    expect(() => new SqliteShadowInventoryRepository(filename)).toThrow(/foreign_key_check/i);
  });

  it("upgrades a schema-v2-shaped database through v7 and backfills observation provenance", () => {
    const directory = mkdtempSync(join(tmpdir(), "avirasphere-shadow-v2-"));
    tempDirectories.push(directory);
    const filename = join(directory, "shadow.sqlite");
    const initial = new SqliteShadowInventoryRepository(filename);
    initial.importSnapshot(snapshot, "pre-v3-import");
    initial.close();

    const v2Database = new Database(filename);
    v2Database.transaction(() => {
      v2Database.exec(`
        DROP TRIGGER media_revision_manifests_prevent_update;
        DROP TRIGGER media_revision_manifests_prevent_delete;
        DROP TRIGGER media_asset_evidence_prevent_update;
        DROP TRIGGER media_asset_evidence_prevent_delete;
        DROP TABLE current_media_manifests;
        DROP TABLE media_asset_evidence;
        DROP TABLE media_revision_manifests;
        DROP TRIGGER ingestion_run_events_prevent_update;
        DROP TRIGGER ingestion_run_events_prevent_delete;
        DROP TABLE ingestion_run_events;
        DROP TABLE inventory_quality_findings;
        DROP TABLE inventory_publish_checks;
        DROP TRIGGER shadow_snapshot_history_prevent_update;
        DROP TRIGGER shadow_snapshot_history_prevent_delete;
        DROP TRIGGER shadow_audit_events_prevent_update;
        DROP TRIGGER shadow_audit_events_prevent_delete;
        DROP TRIGGER workflow_events_prevent_update;
        DROP TRIGGER workflow_events_prevent_delete;
        DROP INDEX workflow_events_tenant_item_occurred;
        DROP INDEX workflow_events_tenant_occurred;
        DROP TABLE workflow_events;
        DELETE FROM schema_migrations WHERE version IN (3, 4, 5, 6, 7);
      `);
    })();
    v2Database.close();

    const upgraded = new SqliteShadowInventoryRepository(filename);
    expect(upgraded.schemaVersion).toBe(7);
    expect(upgraded.inventoryProjection(syntheticTenantId)).toEqual(inventoryFixtures);
    expect(upgraded.workflowEvents(syntheticTenantId)).toHaveLength(9);
    expect(upgraded.workflowEvents(syntheticTenantId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          itemId: inventoryFixtures[0].id,
          eventType: "inventory_observed",
          fromValue: null,
          toValue: inventoryFixtures[0].state,
          sourceCursor: syntheticSourceCursor,
          actor: "migration:v3",
        }),
      ]),
    );
    upgraded.close();
  });
});
