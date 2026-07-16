import type {
  IngestionRunRecordInput,
  SnapshotImportResult,
  SuccessfulIngestionContext,
} from "@avirasphere/shadow-persistence";
import {
  reconcileSnapshot,
  type ReconciliationReport,
  type ShadowSnapshot,
} from "@avirasphere/shadow-service";

interface ShadowIngestionRepository {
  importSnapshot(
    snapshot: ShadowSnapshot,
    actor?: string,
    ingestion?: SuccessfulIngestionContext,
  ): SnapshotImportResult;
  recordIngestionRun(input: IngestionRunRecordInput): unknown;
}

const tenantPattern = /^[a-z0-9][a-z0-9-]{1,62}$/;
const identifierPattern = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,199}$/;

export interface ReadOnlyShadowSourceAdapter {
  readonly adapterId: string;
  readonly sourceId: string;
  readonly mode: "read_only";
  readSnapshot(signal?: AbortSignal): Promise<ShadowSnapshot>;
}

export interface ShadowImportPolicy {
  readonly expectedTenantId: string;
  readonly allowBlockedSnapshot?: boolean;
}

export interface ShadowIngestionResult {
  readonly adapterId: string;
  readonly import: SnapshotImportResult;
  readonly reconciliation: ReconciliationReport;
}

export class SourceBoundaryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SourceBoundaryError";
  }
}

export class BlockedSnapshotError extends Error {
  constructor(readonly reconciliation: ReconciliationReport) {
    super("The source snapshot is blocked by reconciliation policy");
    this.name = "BlockedSnapshotError";
  }
}

export class StaticShadowSourceAdapter implements ReadOnlyShadowSourceAdapter {
  readonly mode = "read_only" as const;

  constructor(
    readonly adapterId: string,
    readonly sourceId: string,
    private readonly snapshot: ShadowSnapshot,
  ) {
    if (!adapterId.trim() || !sourceId.trim()) {
      throw new SourceBoundaryError("Source adapter ID and source ID are required");
    }
  }

  async readSnapshot(signal?: AbortSignal): Promise<ShadowSnapshot> {
    signal?.throwIfAborted();
    return this.snapshot;
  }
}

export async function ingestReadOnlySnapshot(
  adapter: ReadOnlyShadowSourceAdapter,
  repository: ShadowIngestionRepository,
  policy: ShadowImportPolicy,
  signal?: AbortSignal,
): Promise<ShadowIngestionResult> {
  if (!tenantPattern.test(policy.expectedTenantId)) {
    throw new SourceBoundaryError("Configured shadow tenant has an invalid format");
  }
  if (
    adapter.mode !== "read_only" ||
    !identifierPattern.test(adapter.adapterId) ||
    !identifierPattern.test(adapter.sourceId)
  ) {
    throw new SourceBoundaryError("Only read-only source adapters can enter the shadow pipeline");
  }

  const recordWithoutEvidence = (
    outcome: "rejected" | "failed" | "cancelled",
    errorCode: "source_boundary_rejected" | "source_read_failed" | "cancelled",
  ): void => {
    repository.recordIngestionRun({
      tenantId: policy.expectedTenantId,
      adapterId: adapter.adapterId,
      sourceId: adapter.sourceId,
      sourceCursor: null,
      outcome,
      reconciliationStatus: null,
      recordCount: null,
      issueCount: null,
      errorCode,
    });
  };

  let snapshot: ShadowSnapshot;
  try {
    signal?.throwIfAborted();
    snapshot = await adapter.readSnapshot(signal);
    signal?.throwIfAborted();
  } catch (error) {
    if (signal?.aborted === true) {
      recordWithoutEvidence("cancelled", "cancelled");
    } else {
      recordWithoutEvidence("failed", "source_read_failed");
    }
    throw error;
  }

  if (snapshot.sourceId !== adapter.sourceId) {
    recordWithoutEvidence("rejected", "source_boundary_rejected");
    throw new SourceBoundaryError("Adapter source ID does not match the snapshot provenance");
  }
  if (snapshot.tenantId !== policy.expectedTenantId) {
    recordWithoutEvidence("rejected", "source_boundary_rejected");
    throw new SourceBoundaryError("Source snapshot tenant does not match the configured tenant boundary");
  }

  const reconciliation = reconcileSnapshot(snapshot);
  const evidence = {
    tenantId: snapshot.tenantId,
    adapterId: adapter.adapterId,
    sourceId: adapter.sourceId,
    sourceCursor: snapshot.cursor,
    reconciliationStatus: reconciliation.status,
    recordCount: reconciliation.recordCount,
    issueCount: reconciliation.issues.length,
  } as const;
  if (reconciliation.status === "blocked" && policy.allowBlockedSnapshot !== true) {
    repository.recordIngestionRun({
      ...evidence,
      outcome: "blocked",
      errorCode: "reconciliation_blocked",
    });
    throw new BlockedSnapshotError(reconciliation);
  }

  let imported: SnapshotImportResult;
  try {
    imported = repository.importSnapshot(snapshot, `adapter:${adapter.adapterId}`, {
      adapterId: adapter.adapterId,
      sourceId: adapter.sourceId,
      reconciliationStatus: reconciliation.status,
      recordCount: reconciliation.recordCount,
      issueCount: reconciliation.issues.length,
    });
  } catch (error) {
    repository.recordIngestionRun({
      ...evidence,
      outcome: "failed",
      errorCode: "snapshot_import_failed",
    });
    throw error;
  }
  return {
    adapterId: adapter.adapterId,
    import: imported,
    reconciliation,
  };
}
