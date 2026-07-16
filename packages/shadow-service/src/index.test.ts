import type { InventoryItem } from "@avirasphere/contracts";
import { inventoryFixtures, syntheticMediaManifests } from "@avirasphere/synthetic-data";
import { describe, expect, it } from "vitest";
import {
  InMemoryShadowInventoryRepository,
  ShadowInventoryService,
  isIngestionRunListResult,
  isInventoryListResult,
  isMediaManifestListResult,
  isReconciliationReport,
  reconcileSnapshot,
  verifyShadowReadSet,
  type ReadPrincipal,
  type ShadowSnapshot,
  type IngestionRunEvent,
  type WorkflowEvent,
} from "./index";

const snapshot: ShadowSnapshot = {
  tenantId: "dykes-synthetic",
  sourceId: "fixture-v1",
  cursor: "cursor-1",
  observedAt: "2026-07-14T08:00:00.000Z",
  items: inventoryFixtures,
};

const principal: ReadPrincipal = {
  tenantId: snapshot.tenantId,
  role: "operator",
  subject: "local-test",
};

const workflowEvents: readonly WorkflowEvent[] = inventoryFixtures.map((item, index) => ({
  id: `fixture-observation-${String(index + 1).padStart(2, "0")}`,
  tenantId: snapshot.tenantId,
  itemId: item.id,
  eventType: "inventory_observed",
  fromValue: null,
  toValue: item.state,
  sourceCursor: snapshot.cursor,
  occurredAt: snapshot.observedAt,
  actor: "synthetic-bootstrap",
}));

const ingestionRuns: readonly IngestionRunEvent[] = [
  {
    id: "fixture-run-01",
    tenantId: snapshot.tenantId,
    adapterId: "fixture-adapter",
    sourceId: snapshot.sourceId,
    sourceCursor: snapshot.cursor,
    outcome: "blocked",
    reconciliationStatus: "blocked",
    recordCount: 9,
    issueCount: 2,
    errorCode: "reconciliation_blocked",
    occurredAt: "2026-07-14T08:01:00.000Z",
  },
  {
    id: "fixture-run-02",
    tenantId: snapshot.tenantId,
    adapterId: "fixture-adapter",
    sourceId: snapshot.sourceId,
    sourceCursor: snapshot.cursor,
    outcome: "imported",
    reconciliationStatus: "blocked",
    recordCount: 9,
    issueCount: 2,
    errorCode: null,
    occurredAt: "2026-07-14T08:02:00.000Z",
  },
  {
    id: "fixture-run-03",
    tenantId: snapshot.tenantId,
    adapterId: "fixture-adapter",
    sourceId: snapshot.sourceId,
    sourceCursor: snapshot.cursor,
    outcome: "unchanged",
    reconciliationStatus: "blocked",
    recordCount: 9,
    issueCount: 2,
    errorCode: null,
    occurredAt: "2026-07-14T08:03:00.000Z",
  },
];

function serviceFor(currentSnapshot: ShadowSnapshot = snapshot) {
  return new ShadowInventoryService(
    new InMemoryShadowInventoryRepository(
      [currentSnapshot],
      workflowEvents,
      ingestionRuns,
      syntheticMediaManifests,
    ),
  );
}

describe("ShadowInventoryService", () => {
  it("returns a tenant-scoped filtered snapshot with writes explicitly disabled", async () => {
    const result = await serviceFor().listInventory(principal, snapshot.tenantId, {
      filter: "review",
      query: "",
    });

    expect(result.items).toHaveLength(2);
    expect(result.items.every((item) => item.state === "review_required")).toBe(true);
    expect(result.total).toBe(9);
    expect(result.writesEnabled).toBe(false);
    expect(result.sourceCursor).toBe("cursor-1");
  });

  it("blocks cross-tenant reads before consulting a snapshot", async () => {
    await expect(
      serviceFor().listInventory(principal, "another-tenant", { filter: "all", query: "" }),
    ).rejects.toMatchObject({
      code: "tenant_scope_mismatch",
      status: 403,
    });
  });

  it("reports stale and conflicting source records without changing inventory", async () => {
    const report = await serviceFor().getReconciliation(principal, snapshot.tenantId);

    expect(report.status).toBe("blocked");
    expect(report.staleCount).toBe(1);
    expect(report.conflictCount).toBe(1);
    expect(report.qualityBlockerCount).toBe(2);
    expect(report.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(["stale_source", "source_conflict"]),
    );
    expect(report.writesEnabled).toBe(false);
  });

  it("returns strict tenant-scoped current media manifest evidence", async () => {
    const result = await serviceFor().listMediaManifests(principal, snapshot.tenantId);

    expect(result).toMatchObject({
      tenantId: snapshot.tenantId,
      mode: "shadow",
      writesEnabled: false,
    });
    expect(result.manifests).toHaveLength(inventoryFixtures.length);
    expect(result.manifests.find((manifest) => manifest.itemId === "fixture-tahoe")).toMatchObject({
      revision: 4,
      status: "published",
      sourceImmutable: true,
    });
    expect(isMediaManifestListResult(result)).toBe(true);

    await expect(
      serviceFor().listMediaManifests(principal, "another-tenant"),
    ).rejects.toMatchObject({ code: "tenant_scope_mismatch", status: 403 });
  });

  it("fails closed when current media evidence contradicts inventory revision", async () => {
    const contradictory = syntheticMediaManifests.map((manifest, index) =>
      index === 0
        ? { ...manifest, revision: (manifest.revision ?? 0) + 1 }
        : manifest,
    );
    const service = new ShadowInventoryService(
      new InMemoryShadowInventoryRepository(
        [snapshot],
        workflowEvents,
        ingestionRuns,
        contradictory,
      ),
    );

    await expect(service.listMediaManifests(principal, snapshot.tenantId)).rejects.toThrow(
      /contradictory tenant or item evidence/i,
    );
  });

  it("detects duplicate stock and VIN identities", () => {
    const duplicate: InventoryItem = {
      ...inventoryFixtures[0],
      id: "fixture-duplicate",
    };
    const report = reconcileSnapshot({ ...snapshot, items: [...inventoryFixtures, duplicate] });

    expect(report.status).toBe("blocked");
    expect(report.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(["duplicate_stock", "duplicate_vin"]),
    );
  });

  it("rejects unbounded search input", async () => {
    await expect(
      serviceFor().listInventory(principal, snapshot.tenantId, {
        filter: "all",
        query: "x".repeat(121),
      }),
    ).rejects.toMatchObject({
      code: "invalid_request",
      status: 400,
    });
  });

  it("paginates and filters tenant-scoped workflow observations", async () => {
    const service = serviceFor();
    const first = await service.listWorkflowEvents(principal, snapshot.tenantId, { limit: 2 });

    expect(first).toMatchObject({
      tenantId: snapshot.tenantId,
      mode: "shadow",
      writesEnabled: false,
    });
    expect(first.events.map((event) => event.id)).toEqual([
      "fixture-observation-01",
      "fixture-observation-02",
    ]);
    expect(first.nextCursor).toEqual(expect.any(String));

    const second = await service.listWorkflowEvents(principal, snapshot.tenantId, {
      limit: 2,
      cursor: first.nextCursor!,
    });
    expect(second.events.map((event) => event.id)).toEqual([
      "fixture-observation-03",
      "fixture-observation-04",
    ]);

    const filtered = await service.listWorkflowEvents(principal, snapshot.tenantId, {
      itemId: inventoryFixtures[0].id,
    });
    expect(filtered.events).toHaveLength(1);
    expect(filtered.events[0].itemId).toBe(inventoryFixtures[0].id);
  });

  it("rejects malformed workflow pagination and cross-tenant event reads", async () => {
    await expect(
      serviceFor().listWorkflowEvents(principal, snapshot.tenantId, { cursor: "not-a-cursor" }),
    ).rejects.toMatchObject({ code: "invalid_request", status: 400 });
    await expect(
      serviceFor().listWorkflowEvents(principal, snapshot.tenantId, { limit: 101 }),
    ).rejects.toMatchObject({ code: "invalid_request", status: 400 });
    await expect(
      serviceFor().listWorkflowEvents(principal, "another-tenant", {}),
    ).rejects.toMatchObject({ code: "tenant_scope_mismatch", status: 403 });
  });

  it("paginates and filters redacted tenant-scoped ingestion runs", async () => {
    const service = serviceFor();
    const first = await service.listIngestionRuns(principal, snapshot.tenantId, { limit: 2 });

    expect(first).toMatchObject({
      tenantId: snapshot.tenantId,
      mode: "shadow",
      writesEnabled: false,
    });
    expect(first.runs.map((run) => run.id)).toEqual(["fixture-run-01", "fixture-run-02"]);
    expect(first.nextCursor).toEqual(expect.any(String));

    const second = await service.listIngestionRuns(principal, snapshot.tenantId, {
      cursor: first.nextCursor!,
      limit: 2,
    });
    expect(second.runs.map((run) => run.id)).toEqual(["fixture-run-03"]);
    expect(second.nextCursor).toBeNull();

    const blocked = await service.listIngestionRuns(principal, snapshot.tenantId, {
      outcome: "blocked",
    });
    expect(blocked.runs.map((run) => run.id)).toEqual(["fixture-run-01"]);

    const latest = await service.listIngestionRuns(principal, snapshot.tenantId, {
      order: "desc",
      limit: 1,
    });
    expect(latest.runs.map((run) => run.id)).toEqual(["fixture-run-03"]);
  });

  it("rejects malformed ingestion-run pagination, outcome filters, and tenant scope", async () => {
    await expect(
      serviceFor().listIngestionRuns(principal, snapshot.tenantId, { cursor: "not-a-cursor" }),
    ).rejects.toMatchObject({ code: "invalid_request", status: 400 });
    await expect(
      serviceFor().listIngestionRuns(principal, snapshot.tenantId, { limit: 101 }),
    ).rejects.toMatchObject({ code: "invalid_request", status: 400 });
    await expect(
      serviceFor().listIngestionRuns(principal, snapshot.tenantId, {
        outcome: "unknown" as never,
      }),
    ).rejects.toMatchObject({ code: "invalid_request", status: 400 });
    await expect(
      serviceFor().listIngestionRuns(principal, snapshot.tenantId, {
        order: "unknown" as never,
      }),
    ).rejects.toMatchObject({ code: "invalid_request", status: 400 });
    await expect(
      serviceFor().listIngestionRuns(principal, "another-tenant", {}),
    ).rejects.toMatchObject({ code: "tenant_scope_mismatch", status: 403 });
  });

  it("validates complete network read envelopes and rejects contradictory evidence", async () => {
    const service = serviceFor();
    const inventory = await service.listInventory(principal, snapshot.tenantId, {
      filter: "all",
      query: "",
    });
    const reconciliation = await service.getReconciliation(principal, snapshot.tenantId);
    const runs = await service.listIngestionRuns(principal, snapshot.tenantId, {});
    const manifests = await service.listMediaManifests(principal, snapshot.tenantId);

    expect(isInventoryListResult(inventory)).toBe(true);
    expect(isReconciliationReport(reconciliation)).toBe(true);
    expect(isIngestionRunListResult(runs)).toBe(true);
    expect(isMediaManifestListResult(manifests)).toBe(true);
    expect(isInventoryListResult({ ...inventory, matched: inventory.matched - 1 })).toBe(false);
    expect(isReconciliationReport({ ...reconciliation, status: "healthy" })).toBe(false);
    expect(isReconciliationReport({
      ...reconciliation,
      countsByState: { ...reconciliation.countsByState, ready: 999 },
    })).toBe(false);
    expect(isReconciliationReport({
      ...reconciliation,
      issues: [{ code: "unknown", severity: "blocker", itemIds: [], detail: "" }],
    })).toBe(false);
    expect(isIngestionRunListResult({
      ...runs,
      runs: [{ ...runs.runs[0], detail: "raw upstream failure" }],
    })).toBe(false);
    expect(isIngestionRunListResult({
      ...runs,
      runs: [{ ...runs.runs[0], outcome: "failed", errorCode: null }],
    })).toBe(false);
    expect(isMediaManifestListResult({
      ...manifests,
      manifests: [{ ...manifests.manifests[0], objectKey: "must-not-cross" }],
    })).toBe(false);
  });

  it("verifies one complete current read set with shared fail-closed consistency rules", async () => {
    const service = serviceFor();
    const inventory = await service.listInventory(principal, snapshot.tenantId, {
      filter: "all",
      query: "",
    });
    const reconciliation = await service.getReconciliation(principal, snapshot.tenantId);
    const latestRun = await service.listIngestionRuns(principal, snapshot.tenantId, {
      order: "desc",
      limit: 1,
    });
    const mediaManifests = await service.listMediaManifests(principal, snapshot.tenantId);

    const verified = verifyShadowReadSet({
      inventory,
      reconciliation,
      ingestionRuns: latestRun,
      mediaManifests,
    }, snapshot.tenantId);

    expect(verified).toMatchObject({
      ok: true,
      latestIngestionRun: { id: "fixture-run-03", outcome: "unchanged" },
    });
  });

  it("categorically rejects cross-envelope cursor, ingestion, tenant, and media contradictions", async () => {
    const service = serviceFor();
    const inventory = await service.listInventory(principal, snapshot.tenantId, {
      filter: "all",
      query: "",
    });
    const reconciliation = await service.getReconciliation(principal, snapshot.tenantId);
    const latestRun = await service.listIngestionRuns(principal, snapshot.tenantId, {
      order: "desc",
      limit: 1,
    });
    const mediaManifests = await service.listMediaManifests(principal, snapshot.tenantId);
    const input = { inventory, reconciliation, ingestionRuns: latestRun, mediaManifests };

    expect(verifyShadowReadSet({
      ...input,
      reconciliation: { ...reconciliation, sourceCursor: "different-cursor" },
    })).toEqual({ ok: false, code: "cursor_mismatch" });
    expect(verifyShadowReadSet({
      ...input,
      ingestionRuns: {
        ...latestRun,
        runs: [{ ...latestRun.runs[0], issueCount: 999 }],
      },
    })).toEqual({ ok: false, code: "successful_ingestion_mismatch" });
    expect(verifyShadowReadSet(input, "another-tenant")).toEqual({
      ok: false,
      code: "tenant_mismatch",
    });
    expect(verifyShadowReadSet({
      ...input,
      mediaManifests: {
        ...mediaManifests,
        manifests: [
          { ...mediaManifests.manifests[0], revision: 999 },
          ...mediaManifests.manifests.slice(1),
        ],
      },
    })).toEqual({ ok: false, code: "media_inventory_mismatch" });
  });
});
