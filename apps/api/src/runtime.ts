import {
  InMemoryShadowInventoryRepository,
  ShadowInventoryService,
  reconcileSnapshot,
  type IngestionRunEvent,
  type ShadowSnapshot,
  type WorkflowEvent,
} from "@avirasphere/shadow-service";
import {
  inventoryFixtures,
  syntheticMediaManifests,
  syntheticObservedAt,
  syntheticSourceCursor,
  syntheticSourceId,
  syntheticTenantId,
} from "@avirasphere/synthetic-data";

export function createSyntheticShadowService(): ShadowInventoryService {
  const snapshot = createSyntheticSnapshot();
  const workflowEvents: readonly WorkflowEvent[] = snapshot.items.map((item, index) => ({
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
  const reconciliation = reconcileSnapshot(snapshot);
  const ingestionRuns: readonly IngestionRunEvent[] = [{
    id: "00000000-0000-4000-8000-000000000001",
    tenantId: snapshot.tenantId,
    adapterId: "synthetic-fixture-adapter",
    sourceId: snapshot.sourceId,
    sourceCursor: snapshot.cursor,
    outcome: "imported",
    reconciliationStatus: reconciliation.status,
    recordCount: reconciliation.recordCount,
    issueCount: reconciliation.issues.length,
    errorCode: null,
    occurredAt: snapshot.observedAt,
  }];
  return new ShadowInventoryService(
    new InMemoryShadowInventoryRepository(
      [snapshot],
      workflowEvents,
      ingestionRuns,
      syntheticMediaManifests,
    ),
  );
}

export function createSyntheticSnapshot(): ShadowSnapshot {
  return {
    tenantId: syntheticTenantId,
    sourceId: syntheticSourceId,
    cursor: syntheticSourceCursor,
    observedAt: syntheticObservedAt,
    items: inventoryFixtures,
  };
}
