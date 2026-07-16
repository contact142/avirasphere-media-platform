import type { InventoryItem, MediaRevisionManifest } from "@avirasphere/contracts";
import {
  reconcileSnapshot,
  verifyShadowReadSet,
  type IngestionRunEvent,
  type ReconciliationReport,
  type ShadowReadSetIssueCode,
  type ShadowSnapshot,
} from "@avirasphere/shadow-service";
import {
  inventoryFixtures,
  syntheticMediaManifests,
  syntheticObservedAt,
  syntheticSourceCursor,
  syntheticSourceId,
  syntheticTenantId,
} from "@avirasphere/synthetic-data";

export type InventorySourceMode = "local-fixture" | "shadow-api";

export interface InventoryData {
  readonly mode: InventorySourceMode;
  readonly tenantId: string;
  readonly sourceId: string;
  readonly sourceCursor: string;
  readonly observedAt: string;
  readonly writesEnabled: false;
  readonly items: readonly InventoryItem[];
  readonly reconciliation: ReconciliationReport;
  readonly latestIngestionRun: IngestionRunEvent | null;
  readonly mediaManifests: readonly MediaRevisionManifest[];
}

export interface InventorySource {
  readonly mode: InventorySourceMode;
  readonly initialData: InventoryData | null;
  load(): Promise<InventoryData>;
  refresh(): Promise<InventoryData>;
}

const readSetErrorMessages: Readonly<Record<ShadowReadSetIssueCode, string>> = {
  inventory_contract_invalid: "Shadow inventory response failed its runtime contract",
  reconciliation_contract_invalid: "Shadow reconciliation response failed its runtime contract",
  ingestion_contract_invalid: "Shadow ingestion-run response failed its runtime contract",
  media_contract_invalid: "Shadow media-manifest response failed its runtime contract",
  tenant_mismatch: "Shadow response tenant scopes do not match",
  source_mismatch: "Shadow inventory and reconciliation sources do not match",
  cursor_mismatch: "Shadow inventory and reconciliation cursors do not match",
  observation_mismatch: "Shadow inventory and reconciliation observations do not match",
  record_count_mismatch: "Shadow inventory and reconciliation record counts do not match",
  successful_ingestion_mismatch: "Latest successful ingestion run does not match the current inventory cursor",
  media_inventory_mismatch: "Shadow media manifests do not match the current inventory revisions",
};

const localSnapshot: ShadowSnapshot = {
  tenantId: syntheticTenantId,
  sourceId: syntheticSourceId,
  cursor: syntheticSourceCursor,
  observedAt: syntheticObservedAt,
  items: inventoryFixtures,
};

const localReconciliation = reconcileSnapshot(localSnapshot);

const localData: InventoryData = {
  mode: "local-fixture",
  tenantId: syntheticTenantId,
  sourceId: syntheticSourceId,
  sourceCursor: syntheticSourceCursor,
  observedAt: syntheticObservedAt,
  writesEnabled: false,
  items: inventoryFixtures,
  reconciliation: localReconciliation,
  latestIngestionRun: {
    id: "00000000-0000-4000-8000-000000000001",
    tenantId: syntheticTenantId,
    adapterId: "synthetic-fixture-adapter",
    sourceId: syntheticSourceId,
    sourceCursor: syntheticSourceCursor,
    outcome: "imported",
    reconciliationStatus: localReconciliation.status,
    recordCount: localReconciliation.recordCount,
    issueCount: localReconciliation.issues.length,
    errorCode: null,
    occurredAt: syntheticObservedAt,
  },
  mediaManifests: syntheticMediaManifests,
};

export class LocalFixtureInventorySource implements InventorySource {
  readonly mode = "local-fixture" as const;
  readonly initialData = localData;

  async load(): Promise<InventoryData> {
    return localData;
  }

  async refresh(): Promise<InventoryData> {
    return localData;
  }
}

export class HttpShadowInventorySource implements InventorySource {
  readonly mode = "shadow-api" as const;
  readonly initialData = null;
  readonly #baseUrl: string;
  #cached: InventoryData | null = null;
  #inFlight: Promise<InventoryData> | null = null;

  constructor(baseUrl = "") {
    this.#baseUrl = baseUrl.replace(/\/$/, "");
  }

  load(): Promise<InventoryData> {
    if (this.#cached) return Promise.resolve(this.#cached);
    if (this.#inFlight) return this.#inFlight;

    this.#inFlight = this.#read().then((data) => {
      this.#cached = data;
      return data;
    }).finally(() => {
      this.#inFlight = null;
    });
    return this.#inFlight;
  }

  refresh(): Promise<InventoryData> {
    this.#cached = null;
    return this.load();
  }

  async #read(): Promise<InventoryData> {
    const tenant = encodeURIComponent(syntheticTenantId);
    const [
      inventoryResponse,
      reconciliationResponse,
      ingestionRunsResponse,
      mediaManifestsResponse,
    ] = await Promise.all([
      fetch(`${this.#baseUrl}/api/v1/tenants/${tenant}/inventory?filter=all`),
      fetch(`${this.#baseUrl}/api/v1/tenants/${tenant}/reconciliation`),
      fetch(`${this.#baseUrl}/api/v1/tenants/${tenant}/ingestion-runs?order=desc&limit=1`),
      fetch(`${this.#baseUrl}/api/v1/tenants/${tenant}/media-manifests`),
    ]);

    if (
      !inventoryResponse.ok ||
      !reconciliationResponse.ok ||
      !ingestionRunsResponse.ok ||
      !mediaManifestsResponse.ok
    ) {
      throw new Error(
        `Shadow API read failed (${inventoryResponse.status}/${reconciliationResponse.status}/${ingestionRunsResponse.status}/${mediaManifestsResponse.status})`,
      );
    }

    const verification = verifyShadowReadSet({
      inventory: await inventoryResponse.json(),
      reconciliation: await reconciliationResponse.json(),
      ingestionRuns: await ingestionRunsResponse.json(),
      mediaManifests: await mediaManifestsResponse.json(),
    }, syntheticTenantId);
    if (!verification.ok) throw new Error(readSetErrorMessages[verification.code]);

    const {
      inventory,
      reconciliation,
      latestIngestionRun,
      mediaManifests,
    } = verification;

    return {
      mode: "shadow-api",
      tenantId: inventory.tenantId,
      sourceId: inventory.sourceId,
      sourceCursor: inventory.sourceCursor,
      observedAt: inventory.observedAt,
      writesEnabled: false,
      items: inventory.items,
      reconciliation,
      latestIngestionRun,
      mediaManifests: mediaManifests.manifests,
    };
  }
}

export function createInventorySource(): InventorySource {
  if (import.meta.env.VITE_SHADOW_API_ENABLED === "true") {
    return new HttpShadowInventorySource(import.meta.env.VITE_SHADOW_API_BASE_URL ?? "");
  }
  return new LocalFixtureInventorySource();
}
