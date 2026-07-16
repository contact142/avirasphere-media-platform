// @vitest-environment node

import { SqliteShadowInventoryRepository } from "@avirasphere/shadow-persistence";
import type { ShadowSnapshot } from "@avirasphere/shadow-service";
import {
  inventoryFixtures,
  syntheticObservedAt,
  syntheticSourceCursor,
  syntheticSourceId,
  syntheticTenantId,
} from "@avirasphere/synthetic-data";
import { describe, expect, it } from "vitest";
import {
  BlockedSnapshotError,
  SourceBoundaryError,
  StaticShadowSourceAdapter,
  ingestReadOnlySnapshot,
} from "./index";

const snapshot: ShadowSnapshot = {
  tenantId: syntheticTenantId,
  sourceId: syntheticSourceId,
  cursor: syntheticSourceCursor,
  observedAt: syntheticObservedAt,
  items: inventoryFixtures,
};

function adapterFor(value: ShadowSnapshot = snapshot) {
  return new StaticShadowSourceAdapter("synthetic-fixture-adapter", syntheticSourceId, value);
}

describe("read-only source ingestion", () => {
  it("fails closed on a blocked snapshot by default", async () => {
    const repository = new SqliteShadowInventoryRepository(":memory:");

    await expect(
      ingestReadOnlySnapshot(adapterFor(), repository, { expectedTenantId: syntheticTenantId }),
    ).rejects.toBeInstanceOf(BlockedSnapshotError);
    expect(repository.history(syntheticTenantId)).toHaveLength(0);
    expect(repository.ingestionRuns(syntheticTenantId)).toEqual([
      expect.objectContaining({
        outcome: "blocked",
        reconciliationStatus: "blocked",
        errorCode: "reconciliation_blocked",
        recordCount: 9,
      }),
    ]);
    repository.close();
  });

  it("imports a deliberately reviewable blocked fixture only with explicit policy", async () => {
    const repository = new SqliteShadowInventoryRepository(":memory:");
    const policy = { expectedTenantId: syntheticTenantId, allowBlockedSnapshot: true };

    const first = await ingestReadOnlySnapshot(adapterFor(), repository, policy);
    const second = await ingestReadOnlySnapshot(adapterFor(), repository, policy);

    expect(first).toMatchObject({
      adapterId: "synthetic-fixture-adapter",
      import: { status: "imported" },
      reconciliation: { status: "blocked", writesEnabled: false },
    });
    expect(second.import.status).toBe("unchanged");
    expect(repository.history(syntheticTenantId)).toHaveLength(1);
    expect(repository.auditEvents(syntheticTenantId)[0].actor).toBe(
      "adapter:synthetic-fixture-adapter",
    );
    expect(repository.ingestionRuns(syntheticTenantId).map((run) => run.outcome)).toEqual([
      "imported",
      "unchanged",
    ]);
    repository.close();
  });

  it("rejects adapter source and tenant boundary mismatches", async () => {
    const repository = new SqliteShadowInventoryRepository(":memory:");
    const sourceMismatch = new StaticShadowSourceAdapter(
      "mismatch",
      "different-source",
      snapshot,
    );
    const tenantMismatch = adapterFor({ ...snapshot, tenantId: "another-tenant" });

    await expect(
      ingestReadOnlySnapshot(sourceMismatch, repository, {
        expectedTenantId: syntheticTenantId,
        allowBlockedSnapshot: true,
      }),
    ).rejects.toBeInstanceOf(SourceBoundaryError);
    await expect(
      ingestReadOnlySnapshot(tenantMismatch, repository, {
        expectedTenantId: syntheticTenantId,
        allowBlockedSnapshot: true,
      }),
    ).rejects.toBeInstanceOf(SourceBoundaryError);
    expect(repository.ingestionRuns(syntheticTenantId).map((run) => run.outcome)).toEqual([
      "rejected",
      "rejected",
    ]);
    repository.close();
  });

  it("honors cancellation before persistence", async () => {
    const repository = new SqliteShadowInventoryRepository(":memory:");
    const controller = new AbortController();
    controller.abort(new Error("cancelled"));

    await expect(
      ingestReadOnlySnapshot(
        adapterFor(),
        repository,
        { expectedTenantId: syntheticTenantId, allowBlockedSnapshot: true },
        controller.signal,
      ),
    ).rejects.toThrow(/cancelled/i);
    expect(repository.history(syntheticTenantId)).toHaveLength(0);
    expect(repository.ingestionRuns(syntheticTenantId)).toEqual([
      expect.objectContaining({ outcome: "cancelled", errorCode: "cancelled" }),
    ]);
    repository.close();
  });

  it("records a categorical source failure without persisting raw exception text", async () => {
    const repository = new SqliteShadowInventoryRepository(":memory:");
    const failingAdapter = {
      adapterId: "synthetic-failing-adapter",
      sourceId: syntheticSourceId,
      mode: "read_only" as const,
      async readSnapshot(): Promise<ShadowSnapshot> {
        throw new Error("private upstream detail must not enter storage");
      },
    };

    await expect(
      ingestReadOnlySnapshot(failingAdapter, repository, { expectedTenantId: syntheticTenantId }),
    ).rejects.toThrow(/private upstream detail/i);
    const runs = repository.ingestionRuns(syntheticTenantId);
    expect(runs).toEqual([
      expect.objectContaining({
        outcome: "failed",
        errorCode: "source_read_failed",
        sourceCursor: null,
      }),
    ]);
    expect(JSON.stringify(runs)).not.toContain("private upstream detail");
    repository.close();
  });

  it("records a classified import failure while preserving the previous snapshot", async () => {
    const repository = new SqliteShadowInventoryRepository(":memory:");
    repository.importSnapshot(snapshot);
    const conflicting: ShadowSnapshot = {
      ...snapshot,
      items: [{ ...snapshot.items[0], color: "Conflicting value" }, ...snapshot.items.slice(1)],
    };

    await expect(
      ingestReadOnlySnapshot(adapterFor(conflicting), repository, {
        expectedTenantId: syntheticTenantId,
        allowBlockedSnapshot: true,
      }),
    ).rejects.toThrow(/two different payloads/i);
    expect(repository.ingestionRuns(syntheticTenantId)).toEqual([
      expect.objectContaining({
        outcome: "failed",
        errorCode: "snapshot_import_failed",
        sourceCursor: syntheticSourceCursor,
      }),
    ]);
    await expect(repository.getSnapshot(syntheticTenantId)).resolves.toEqual(snapshot);
    repository.close();
  });
});
