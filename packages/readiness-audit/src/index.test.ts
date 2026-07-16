import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SqliteShadowInventoryRepository } from "@avirasphere/shadow-persistence";
import {
  InMemoryShadowInventoryRepository,
  ShadowInventoryService,
  reconcileSnapshot,
  type IngestionRunEvent,
  type ReadPrincipal,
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
import { runReadinessAudit, type ReadinessAuditOptions } from "./index";

const temporaryDirectories: string[] = [];
const fixedNow = () => new Date("2026-07-14T12:00:00.000Z");
const fixedTimestamp = () => fixedNow().toISOString();

afterEach(() => {
  vi.restoreAllMocks();
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

interface Fixture {
  readonly directory: string;
  readonly databasePath: string;
  readonly tokenPath: string;
  readonly openApiPath: string;
  readonly distPath: string;
  readonly token: string;
  readonly options: ReadinessAuditOptions;
  readonly fetchImpl: typeof fetch;
  readonly methods: string[];
}

async function createFixture(): Promise<Fixture> {
  const directory = mkdtempSync(join(tmpdir(), "avirasphere-readiness-"));
  temporaryDirectories.push(directory);
  const databasePath = join(directory, "shadow.sqlite");
  const tokenPath = join(directory, "dev-read-token");
  const openApiPath = join(directory, "openapi.json");
  const distPath = join(directory, "dist");
  const token = "a".repeat(64);
  mkdirSync(join(distPath, "assets"), { recursive: true });
  writeFileSync(join(distPath, "index.html"), "<main>Avirasphere</main>", { mode: 0o600 });
  writeFileSync(join(distPath, "assets", "app.js"), "console.info('synthetic');", { mode: 0o600 });
  writeFileSync(join(distPath, "assets", "app.css"), "body{color:#fff}", { mode: 0o600 });
  writeFileSync(tokenPath, token, { mode: 0o600 });
  copyFileSync(resolve("apps/api/openapi.json"), openApiPath);

  const snapshot: ShadowSnapshot = {
    tenantId: syntheticTenantId,
    sourceId: syntheticSourceId,
    cursor: syntheticSourceCursor,
    observedAt: syntheticObservedAt,
    items: inventoryFixtures,
  };
  const reconciliation = reconcileSnapshot(snapshot);
  const repository = new SqliteShadowInventoryRepository(databasePath, fixedTimestamp);
  repository.importSnapshot(snapshot, "readiness-test", {
    adapterId: "synthetic-fixture-adapter",
    sourceId: snapshot.sourceId,
    reconciliationStatus: reconciliation.status,
    recordCount: reconciliation.recordCount,
    issueCount: reconciliation.issues.length,
  });
  repository.importMediaManifests(syntheticMediaManifests);
  repository.close();

  const ingestionRun: IngestionRunEvent = {
    id: "readiness-run-01",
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
  };
  const service = new ShadowInventoryService(new InMemoryShadowInventoryRepository(
    [snapshot],
    [],
    [ingestionRun],
    syntheticMediaManifests,
  ));
  const principal: ReadPrincipal = {
    tenantId: snapshot.tenantId,
    role: "auditor",
    subject: "readiness-test",
  };
  const inventory = await service.listInventory(principal, snapshot.tenantId, {
    filter: "all",
    query: "",
  });
  const mediaManifests = await service.listMediaManifests(principal, snapshot.tenantId);
  const ingestionRuns = await service.listIngestionRuns(principal, snapshot.tenantId, {
    order: "desc",
    limit: 1,
  });
  const bodies = new Map<string, unknown>([
    ["/api/healthz", {
      service: "avirasphere-shadow-api",
      status: "ok",
      mode: "synthetic-shadow",
      writesEnabled: false,
    }],
    [`/api/v1/tenants/${syntheticTenantId}/inventory`, inventory],
    [`/api/v1/tenants/${syntheticTenantId}/reconciliation`, reconciliation],
    [`/api/v1/tenants/${syntheticTenantId}/ingestion-runs`, ingestionRuns],
    [`/api/v1/tenants/${syntheticTenantId}/media-manifests`, mediaManifests],
  ]);
  const methods: string[] = [];
  const responseHeaders = {
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
    "x-avirasphere-mode": "synthetic-shadow",
    "x-avirasphere-writes-enabled": "false",
    "x-content-type-options": "nosniff",
  };
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    const method = init?.method ?? "GET";
    methods.push(method);
    expect(url.hostname).toBe("127.0.0.1");
    if (url.pathname !== "/api/healthz") {
      expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${token}`);
    }
    if (method === "HEAD") return new Response(null, { status: 200, headers: responseHeaders });
    const body = bodies.get(url.pathname);
    return new Response(JSON.stringify(body), {
      status: body === undefined ? 404 : 200,
      headers: { ...responseHeaders, "content-type": "application/json" },
    });
  }) as typeof fetch;
  const options: ReadinessAuditOptions = {
    rootDir: directory,
    databasePath,
    tokenPath,
    openApiPath,
    distPath,
    apiBaseUrl: "http://127.0.0.1:5174",
    tenantId: syntheticTenantId,
    fetchImpl,
    now: fixedNow,
  };
  return {
    directory,
    databasePath,
    tokenPath,
    openApiPath,
    distPath,
    token,
    options,
    fetchImpl,
    methods,
  };
}

describe("read-only readiness audit", () => {
  it("confirms the local synthetic boundary without printing a credential or changing SQLite", async () => {
    const fixture = await createFixture();
    const databaseModifiedAt = statSync(fixture.databasePath).mtimeMs;

    const report = await runReadinessAudit(fixture.options);

    expect(report).toMatchObject({
      schemaVersion: 1,
      generatedAt: "2026-07-14T12:00:00.000Z",
      auditMode: "local-synthetic-read-only",
      readOnly: true,
      deploymentAllowed: false,
      localReadiness: "ready",
    });
    expect(report.facts.every((fact) => fact.status === "pass")).toBe(true);
    expect(report.facts).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "sqlite_read_only_open", evidence: expect.stringContaining("query_only=1") }),
      expect.objectContaining({ id: "live_api_read_set", evidence: expect.stringContaining("manifests=9") }),
      expect.objectContaining({ id: "production_build_secret_scan", evidence: expect.stringContaining("matches=0") }),
    ]));
    expect(report.remainingLiveRisks.map((risk) => risk.id)).toContain("production_identity_absent");
    expect(report.remainingLiveRisks.map((risk) => risk.id)).toContain("current_reconciliation_not_healthy");
    expect(report.operatorActionsBeforeDeployment.length).toBeGreaterThanOrEqual(6);
    expect(JSON.stringify(report)).not.toContain(fixture.token);
    expect(fixture.methods).toHaveLength(10);
    expect(new Set(fixture.methods)).toEqual(new Set(["GET", "HEAD"]));
    expect(statSync(fixture.databasePath).mtimeMs).toBe(databaseModifiedAt);
  });

  it("does not heal loose token permissions or attempt authenticated reads", async () => {
    const fixture = await createFixture();
    chmodSync(fixture.tokenPath, 0o644);
    const fetchImpl = vi.fn(async () => {
      throw new Error("fetch must not be called");
    }) as unknown as typeof fetch;

    const report = await runReadinessAudit({
      ...fixture.options,
      fetchImpl,
    });

    expect(report.localReadiness).toBe("blocked");
    expect(report.facts).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "local_read_token", status: "fail", evidence: expect.stringContaining("644") }),
      expect.objectContaining({ id: "live_api_transport", status: "not_run" }),
    ]));
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(statSync(fixture.tokenPath).mode & 0o777).toBe(0o644);
    expect(readFileSync(fixture.tokenPath, "utf8")).toBe(fixture.token);
  });

  it("blocks public media-schema drift and keeps a static-only audit explicitly partial", async () => {
    const fixture = await createFixture();
    const openApi = JSON.parse(readFileSync(fixture.openApiPath, "utf8")) as {
      components: { schemas: { MediaAssetEvidence: { properties: Record<string, unknown> } } };
    };
    openApi.components.schemas.MediaAssetEvidence.properties.objectKey = { type: "string" };
    writeFileSync(fixture.openApiPath, JSON.stringify(openApi));

    const blocked = await runReadinessAudit({ ...fixture.options, checkLiveApi: false });
    expect(blocked.localReadiness).toBe("blocked");
    expect(blocked.facts).toContainEqual(expect.objectContaining({
      id: "openapi_media_privacy",
      status: "fail",
    }));

    delete openApi.components.schemas.MediaAssetEvidence.properties.objectKey;
    writeFileSync(fixture.openApiPath, JSON.stringify(openApi));
    const partial = await runReadinessAudit({ ...fixture.options, checkLiveApi: false });
    expect(partial.localReadiness).toBe("partial");
    expect(partial.facts).toContainEqual(expect.objectContaining({
      id: "live_api_transport",
      status: "not_run",
    }));
  });

  it("refuses a non-loopback audit target before sending any request", async () => {
    const fixture = await createFixture();
    const fetchImpl = vi.fn(async () => {
      throw new Error("network must not be called");
    }) as unknown as typeof fetch;

    const report = await runReadinessAudit({
      ...fixture.options,
      apiBaseUrl: "https://example.com",
      fetchImpl,
    });

    expect(report.localReadiness).toBe("blocked");
    expect(report.facts).toContainEqual(expect.objectContaining({
      id: "live_api_transport",
      status: "fail",
      evidence: expect.stringContaining("loopback"),
    }));
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
