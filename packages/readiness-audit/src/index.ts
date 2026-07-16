import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  type Dirent,
} from "node:fs";
import { relative, resolve } from "node:path";
import { verifyShadowReadSet } from "@avirasphere/shadow-service";
import Database from "better-sqlite3";

export type ReadinessFactStatus = "pass" | "fail" | "not_run";
export type ReadinessSeverity = "blocker" | "high" | "medium";

export interface ReadinessFact {
  readonly id: string;
  readonly status: ReadinessFactStatus;
  readonly evidence: string;
}

export interface ReadinessRisk {
  readonly id: string;
  readonly severity: ReadinessSeverity;
  readonly detail: string;
}

export interface OperatorAction {
  readonly id: string;
  readonly action: string;
}

export interface ReadinessAuditReport {
  readonly schemaVersion: 1;
  readonly generatedAt: string;
  readonly auditMode: "local-synthetic-read-only";
  readonly readOnly: true;
  readonly deploymentAllowed: false;
  readonly localReadiness: "ready" | "partial" | "blocked";
  readonly facts: readonly ReadinessFact[];
  readonly remainingLiveRisks: readonly ReadinessRisk[];
  readonly operatorActionsBeforeDeployment: readonly OperatorAction[];
}

export interface ReadinessAuditOptions {
  readonly rootDir: string;
  readonly openApiPath: string;
  readonly databasePath: string;
  readonly tokenPath: string;
  readonly distPath: string;
  readonly apiBaseUrl: string;
  readonly tenantId: string;
  readonly checkLiveApi?: boolean;
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => Date;
}

const expectedOpenApiPaths = [
  "/api/healthz",
  "/api/v1/tenants/{tenantId}/inventory",
  "/api/v1/tenants/{tenantId}/inventory/{itemId}",
  "/api/v1/tenants/{tenantId}/media-manifests",
  "/api/v1/tenants/{tenantId}/ingestion-runs",
  "/api/v1/tenants/{tenantId}/workflow-events",
  "/api/v1/tenants/{tenantId}/reconciliation",
] as const;

const expectedTables = [
  "current_media_manifests",
  "ingestion_run_events",
  "inventory_projection",
  "inventory_publish_checks",
  "inventory_quality_findings",
  "media_asset_evidence",
  "media_revision_manifests",
  "schema_migrations",
  "shadow_audit_events",
  "shadow_snapshot_history",
  "shadow_snapshots",
  "workflow_events",
] as const;

const expectedImmutableTriggers = [
  "ingestion_run_events_prevent_delete",
  "ingestion_run_events_prevent_update",
  "media_asset_evidence_prevent_delete",
  "media_asset_evidence_prevent_update",
  "media_revision_manifests_prevent_delete",
  "media_revision_manifests_prevent_update",
  "shadow_audit_events_prevent_delete",
  "shadow_audit_events_prevent_update",
  "shadow_snapshot_history_prevent_delete",
  "shadow_snapshot_history_prevent_update",
  "workflow_events_prevent_delete",
  "workflow_events_prevent_update",
] as const;

const forbiddenMediaPropertyNames = new Set([
  "authorization",
  "bytes",
  "checksum",
  "credential",
  "credentials",
  "objectkey",
  "secret",
  "sha256",
  "storagekey",
  "storageurl",
  "token",
  "uri",
  "url",
]);

const fixedLiveRisks: readonly ReadinessRisk[] = [
  {
    id: "production_identity_absent",
    severity: "blocker",
    detail: "The localhost gateway token is service authentication for the synthetic harness, not a production operator identity or tenant-authorization system.",
  },
  {
    id: "authoritative_dykes_source_absent",
    severity: "blocker",
    detail: "No separately authorized authoritative Dykes inventory source is connected, reconciled, or accepted in a shadow environment.",
  },
  {
    id: "production_media_delivery_absent",
    severity: "blocker",
    detail: "Immutable object storage, derivative jobs, internal integrity evidence, signed delivery, and last-known-good production media are not implemented.",
  },
  {
    id: "production_command_boundary_absent",
    severity: "blocker",
    detail: "Workflow commands, approval-attributed publishing, idempotent dealer write-back, and rollback pointers remain intentionally absent.",
  },
  {
    id: "deployment_controls_absent",
    severity: "blocker",
    detail: "A production host/CDN CSP, trusted TLS boundary, backups, monitoring, rollback rehearsal, and staged acceptance evidence are not configured.",
  },
];

const fixedOperatorActions: readonly OperatorAction[] = [
  {
    id: "design_production_identity",
    action: "Approve and implement the production identity model with tenant-scoped roles, session lifecycle, audit attribution, and negative authorization tests.",
  },
  {
    id: "authorize_dykes_shadow_source",
    action: "Obtain explicit Dykes source-owner authorization, document the authoritative identity mapping, connect only a read-only shadow adapter, and require a healthy reconciliation before promotion.",
  },
  {
    id: "implement_media_service",
    action: "Implement immutable source storage, versioned derivatives, internal integrity metadata, bounded signed delivery, and verified gallery/poster fallback without exposing storage locators in public manifests.",
  },
  {
    id: "implement_command_and_publish_service",
    action: "Implement idempotent workflow commands and immutable public revisions behind configured human approval, attribution, recovery, and rollback gates.",
  },
  {
    id: "stage_and_rehearse_deployment",
    action: "Define the production CSP/TLS/secret/backup/monitoring boundary, deploy first to an isolated stage, run acceptance and rollback rehearsals, then obtain a named operator go/no-go decision.",
  },
];

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sorted(values: readonly string[]): readonly string[] {
  return [...values].sort((left, right) => left.localeCompare(right));
}

function sameStrings(left: readonly string[], right: readonly string[]): boolean {
  const leftSorted = sorted(left);
  const rightSorted = sorted(right);
  return leftSorted.length === rightSorted.length &&
    leftSorted.every((value, index) => value === rightSorted[index]);
}

function displayPath(rootDir: string, filename: string): string {
  const value = relative(rootDir, filename);
  return value && !value.startsWith("..") ? value : filename;
}

function privateMode(filename: string): number | null {
  if (!existsSync(filename)) return null;
  return statSync(filename).mode & 0o777;
}

function modeLabel(mode: number | null): string {
  return mode === null ? "missing" : mode.toString(8).padStart(3, "0");
}

function walkFiles(directory: string): readonly string[] {
  const files: string[] = [];
  const visit = (current: string): void => {
    const entries: readonly Dirent[] = readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      const path = resolve(current, entry.name);
      if (entry.isDirectory()) visit(path);
      else if (entry.isFile()) files.push(path);
    }
  };
  visit(directory);
  return files.sort((left, right) => left.localeCompare(right));
}

function findForbiddenSchemaProperties(value: unknown, result = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const entry of value) findForbiddenSchemaProperties(entry, result);
    return result;
  }
  if (!isRecord(value)) return result;
  const properties = value.properties;
  if (isRecord(properties)) {
    for (const [name, schema] of Object.entries(properties)) {
      if (forbiddenMediaPropertyNames.has(name.toLowerCase())) result.add(name);
      findForbiddenSchemaProperties(schema, result);
    }
  }
  for (const [key, entry] of Object.entries(value)) {
    if (key !== "properties") findForbiddenSchemaProperties(entry, result);
  }
  return result;
}

function localApiUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    const allowedHosts = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
    if (
      url.protocol !== "http:" ||
      !allowedHosts.has(url.hostname) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !["", "/"].includes(url.pathname)
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

function responseHasReadOnlyHeaders(response: Response): boolean {
  return response.headers.get("x-avirasphere-mode") === "synthetic-shadow" &&
    response.headers.get("x-avirasphere-writes-enabled") === "false" &&
    response.headers.get("x-content-type-options") === "nosniff" &&
    response.headers.get("content-security-policy")?.includes("default-src 'none'") === true;
}

interface FactRecorder {
  pass(id: string, evidence: string): void;
  fail(
    id: string,
    evidence: string,
    risk: ReadinessRisk,
    action: OperatorAction,
  ): void;
  notRun(id: string, evidence: string): void;
}

function createRecorder(
  facts: ReadinessFact[],
  risks: ReadinessRisk[],
  actions: OperatorAction[],
): FactRecorder {
  return {
    pass(id, evidence) {
      facts.push({ id, status: "pass", evidence });
    },
    fail(id, evidence, risk, action) {
      facts.push({ id, status: "fail", evidence });
      risks.push(risk);
      actions.push(action);
    },
    notRun(id, evidence) {
      facts.push({ id, status: "not_run", evidence });
    },
  };
}

function uniqueById<T extends { readonly id: string }>(values: readonly T[]): readonly T[] {
  const seen = new Set<string>();
  return values.filter((value) => {
    if (seen.has(value.id)) return false;
    seen.add(value.id);
    return true;
  });
}

function auditOpenApi(options: ReadinessAuditOptions, recorder: FactRecorder): void {
  let document: unknown;
  try {
    document = JSON.parse(readFileSync(options.openApiPath, "utf8")) as unknown;
  } catch {
    recorder.fail(
      "openapi_document",
      `${displayPath(options.rootDir, options.openApiPath)} could not be parsed`,
      { id: "openapi_invalid", severity: "blocker", detail: "The local HTTP contract is missing or invalid." },
      { id: "repair_openapi", action: "Restore a valid apps/api/openapi.json and rerun npm run readiness before any deployment work." },
    );
    return;
  }
  if (!isRecord(document) || !isRecord(document.info) || !isRecord(document.paths)) {
    recorder.fail(
      "openapi_document",
      "OpenAPI root, info, or paths is invalid",
      { id: "openapi_invalid", severity: "blocker", detail: "The local HTTP contract does not have the required structure." },
      { id: "repair_openapi", action: "Repair the OpenAPI root structure and rerun npm run readiness." },
    );
    return;
  }

  const paths = document.paths as Readonly<Record<string, unknown>>;
  const pathNames = Object.keys(paths);
  const versionMatches = document.info.version === "0.4.0";
  const pathsMatch = sameStrings(pathNames, expectedOpenApiPaths);
  if (versionMatches && pathsMatch) {
    recorder.pass("openapi_document", `version=0.4.0; paths=${pathNames.length}`);
  } else {
    recorder.fail(
      "openapi_document",
      `version_match=${String(versionMatches)}; exact_path_set=${String(pathsMatch)}`,
      { id: "openapi_surface_drift", severity: "blocker", detail: "The documented API surface drifted from the reviewed seven-route contract." },
      { id: "reconcile_openapi_surface", action: "Reconcile implementation and OpenAPI to the reviewed seven GET routes, add contract tests, and rerun npm run readiness." },
    );
  }

  const httpMethods = new Set(["get", "put", "post", "delete", "options", "head", "patch", "trace"]);
  const operationMethods = pathNames.flatMap((path) => {
    const pathItem = paths[path];
    return isRecord(pathItem)
      ? Object.keys(pathItem).filter((key) => httpMethods.has(key.toLowerCase())).map((key) => key.toLowerCase())
      : ["invalid"];
  });
  const getOnly = operationMethods.length === pathNames.length &&
    operationMethods.every((method) => method === "get");
  if (getOnly) {
    recorder.pass("openapi_read_only_surface", `documented_operations=${operationMethods.length}; methods=GET`);
  } else {
    recorder.fail(
      "openapi_read_only_surface",
      `documented_operations=${operationMethods.length}; get_only=false`,
      { id: "mutation_contract_present", severity: "blocker", detail: "The OpenAPI document contains a non-GET operation or an invalid path item." },
      { id: "remove_mutation_contract", action: "Remove every mutation operation, restore GET-only contract tests, and rerun npm run readiness." },
    );
  }

  const components = document.components;
  const schemas = isRecord(components) && isRecord(components.schemas) ? components.schemas : null;
  const schemaNames = ["MediaAssetEvidence", "MediaRevisionManifest", "MediaManifestList"];
  const mediaSchemas = schemas === null ? [] : schemaNames.map((name) => schemas[name]);
  const strictSchemas = mediaSchemas.length === schemaNames.length && mediaSchemas.every(
    (schema) => isRecord(schema) && schema.additionalProperties === false,
  );
  const forbidden = mediaSchemas.flatMap((schema) => [...findForbiddenSchemaProperties(schema)]);
  if (strictSchemas && forbidden.length === 0) {
    recorder.pass("openapi_media_privacy", "three strict media schemas; forbidden delivery/storage/credential properties=0");
  } else {
    recorder.fail(
      "openapi_media_privacy",
      `strict_schemas=${String(strictSchemas)}; forbidden_property_count=${forbidden.length}`,
      { id: "media_contract_privacy_drift", severity: "blocker", detail: "Media schemas expose or permit unreviewed delivery, storage, integrity, or credential properties." },
      { id: "repair_media_contract_privacy", action: "Remove forbidden public media fields, restore additionalProperties=false, add regression tests, and rerun npm run readiness." },
    );
  }
}

function auditPrivateFiles(
  options: ReadinessAuditOptions,
  recorder: FactRecorder,
): string | null {
  const databaseFiles = [
    options.databasePath,
    `${options.databasePath}-wal`,
    `${options.databasePath}-shm`,
  ].filter(existsSync);
  const badDatabaseModes = databaseFiles.filter((filename) => privateMode(filename) !== 0o600);
  if (databaseFiles.includes(options.databasePath) && badDatabaseModes.length === 0) {
    recorder.pass("sqlite_file_permissions", `files=${databaseFiles.length}; modes=600`);
  } else {
    recorder.fail(
      "sqlite_file_permissions",
      `database_present=${String(databaseFiles.includes(options.databasePath))}; non_private_files=${badDatabaseModes.length}`,
      { id: "sqlite_file_permissions", severity: "blocker", detail: "The synthetic database or a sidecar is missing or not owner-only." },
      { id: "secure_sqlite_files", action: "Stop the local API, inspect ownership, set var/shadow.sqlite and any -wal/-shm sidecars to mode 600, then rerun npm run readiness." },
    );
  }

  const tokenMode = privateMode(options.tokenPath);
  if (tokenMode !== 0o600) {
    recorder.fail(
      "local_read_token",
      `${displayPath(options.rootDir, options.tokenPath)} mode=${modeLabel(tokenMode)}`,
      { id: "local_token_permissions", severity: "blocker", detail: "The local read token is missing or not owner-only." },
      { id: "regenerate_local_token", action: "Stop local services, remove only the local synthetic var/dev-read-token if ownership is trusted, restart the local API to regenerate it at mode 600, and rerun npm run readiness." },
    );
    return null;
  }
  try {
    const token = readFileSync(options.tokenPath, "utf8").trim();
    if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("invalid");
    recorder.pass("local_read_token", "present; mode=600; format=256-bit hexadecimal; value redacted");
    return token;
  } catch {
    recorder.fail(
      "local_read_token",
      "token content failed the strict redacted format check",
      { id: "local_token_invalid", severity: "blocker", detail: "The local read token cannot authenticate the read-only harness." },
      { id: "regenerate_local_token", action: "Stop local services, replace only the local synthetic token through the existing generator, and rerun npm run readiness." },
    );
    return null;
  }
}

function auditBuild(
  options: ReadinessAuditOptions,
  token: string | null,
  recorder: FactRecorder,
): void {
  if (!existsSync(options.distPath) || !statSync(options.distPath).isDirectory()) {
    recorder.fail(
      "production_build",
      `${displayPath(options.rootDir, options.distPath)} is missing`,
      { id: "production_build_missing", severity: "high", detail: "No current production client bundle is available for inspection." },
      { id: "build_client", action: "Run npm run build, inspect the result, and rerun npm run readiness." },
    );
    recorder.notRun("production_build_secret_scan", "build unavailable");
    return;
  }
  const files = walkFiles(options.distPath);
  const relativeNames = files.map((filename) => displayPath(options.distPath, filename));
  const hasIndex = relativeNames.includes("index.html");
  const hasJavaScript = relativeNames.some((name) => name.endsWith(".js"));
  const hasStyles = relativeNames.some((name) => name.endsWith(".css"));
  const sourceMaps = relativeNames.filter((name) => name.endsWith(".map"));
  if (hasIndex && hasJavaScript && hasStyles && sourceMaps.length === 0) {
    recorder.pass("production_build", `files=${files.length}; source_maps=0; html_js_css=true`);
  } else {
    recorder.fail(
      "production_build",
      `html=${String(hasIndex)}; javascript=${String(hasJavaScript)}; css=${String(hasStyles)}; source_maps=${sourceMaps.length}`,
      { id: "production_build_unsafe", severity: "high", detail: "The client bundle is incomplete or emits source maps." },
      { id: "repair_client_build", action: "Restore the production build inputs, keep sourcemap disabled, run npm run build, and rerun npm run readiness." },
    );
  }
  if (token === null) {
    recorder.notRun("production_build_secret_scan", "token unavailable; no value was read or printed");
    return;
  }
  const containsToken = files.some((filename) => readFileSync(filename).includes(Buffer.from(token, "utf8")));
  if (!containsToken) {
    recorder.pass("production_build_secret_scan", `files_scanned=${files.length}; local_token_matches=0`);
  } else {
    recorder.fail(
      "production_build_secret_scan",
      "local token match detected; value redacted",
      { id: "client_bundle_contains_token", severity: "blocker", detail: "The local gateway credential appears in the client bundle." },
      { id: "remove_bundled_token", action: "Quarantine the bundle, remove client-side credential injection, rotate the local token, rebuild, and rerun npm run readiness." },
    );
  }
}

interface CountRow {
  readonly count: number;
}

interface NameRow {
  readonly name: string;
}

function auditDatabase(options: ReadinessAuditOptions, recorder: FactRecorder): void {
  if (!existsSync(options.databasePath)) {
    recorder.fail(
      "sqlite_read_only_open",
      `${displayPath(options.rootDir, options.databasePath)} is missing`,
      { id: "sqlite_missing", severity: "blocker", detail: "The synthetic shadow database is unavailable." },
      { id: "initialize_synthetic_database", action: "Start the local synthetic API once to initialize its ignored database, stop it cleanly, then rerun npm run readiness." },
    );
    return;
  }

  let database: Database.Database | null = null;
  try {
    database = new Database(options.databasePath, { readonly: true, fileMustExist: true });
    database.pragma("query_only = ON");
    const queryOnly = database.pragma("query_only", { simple: true }) === 1;
    if (queryOnly) recorder.pass("sqlite_read_only_open", "readonly=true; fileMustExist=true; query_only=1");
    else {
      recorder.fail(
        "sqlite_read_only_open",
        "query_only was not enabled",
        { id: "sqlite_not_query_only", severity: "blocker", detail: "The audit connection did not prove its SQLite query-only guard." },
        { id: "repair_auditor_query_only", action: "Do not use this auditor until readonly and query_only guards are restored and tested." },
      );
    }

    const quickCheck = database.pragma("quick_check", { simple: true });
    const foreignKeyFailures = database.pragma("foreign_key_check") as readonly unknown[];
    if (quickCheck === "ok" && foreignKeyFailures.length === 0) {
      recorder.pass("sqlite_integrity", "quick_check=ok; foreign_key_failures=0");
    } else {
      recorder.fail(
        "sqlite_integrity",
        `quick_check_ok=${String(quickCheck === "ok")}; foreign_key_failures=${foreignKeyFailures.length}`,
        { id: "sqlite_integrity_failure", severity: "blocker", detail: "SQLite integrity or referential integrity failed." },
        { id: "quarantine_corrupt_database", action: "Stop local services, preserve the database as evidence, investigate corruption, rebuild only from trusted synthetic sources, and rerun npm run readiness." },
      );
    }

    const schemaVersion = Number(database.prepare(
      "SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations",
    ).pluck().get());
    const tables = (database.prepare(
      "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    ).all() as readonly NameRow[]).map((row) => row.name);
    if (schemaVersion === 7 && sameStrings(tables, expectedTables)) {
      recorder.pass("sqlite_schema", `version=7; tables=${tables.length}`);
    } else {
      recorder.fail(
        "sqlite_schema",
        `version=${schemaVersion}; exact_table_set=${String(sameStrings(tables, expectedTables))}`,
        { id: "sqlite_schema_drift", severity: "blocker", detail: "The local database schema is not the reviewed v7 shape." },
        { id: "reconcile_sqlite_schema", action: "Stop local services, inspect migration history and schema drift, restore tested v7 migrations, and rerun npm run readiness." },
      );
    }

    const triggers = (database.prepare(
      "SELECT name FROM sqlite_schema WHERE type = 'trigger' ORDER BY name",
    ).all() as readonly NameRow[]).map((row) => row.name);
    if (sameStrings(triggers, expectedImmutableTriggers)) {
      recorder.pass("sqlite_immutable_triggers", `exact_trigger_set=true; triggers=${triggers.length}`);
    } else {
      recorder.fail(
        "sqlite_immutable_triggers",
        `exact_trigger_set=false; triggers=${triggers.length}`,
        { id: "immutable_trigger_drift", severity: "blocker", detail: "One or more append-only evidence tables lack the reviewed storage immutability trigger set." },
        { id: "restore_immutable_triggers", action: "Restore all 12 reviewed UPDATE/DELETE rejection triggers through a tested migration and rerun npm run readiness." },
      );
    }

    const mediaColumns = ["media_revision_manifests", "media_asset_evidence", "current_media_manifests"]
      .flatMap((table) => (database!.prepare(`PRAGMA table_info(${table})`).all() as readonly NameRow[])
        .map((row) => row.name.toLowerCase()));
    const forbiddenColumns = mediaColumns.filter((column) =>
      ["object_key", "storage_key", "storage_url", "url", "uri", "bytes", "credential", "secret", "token"]
        .some((name) => column === name || column.startsWith(`${name}_`)),
    );
    if (forbiddenColumns.length === 0) {
      recorder.pass("sqlite_media_privacy", `media_columns=${mediaColumns.length}; forbidden_columns=0`);
    } else {
      recorder.fail(
        "sqlite_media_privacy",
        `forbidden_columns=${forbiddenColumns.length}`,
        { id: "sqlite_media_privacy_drift", severity: "blocker", detail: "Normalized media evidence contains a forbidden storage, delivery, or credential column." },
        { id: "remove_forbidden_media_columns", action: "Quarantine the database, remove forbidden fields through a reviewed migration, rebuild from trusted synthetic evidence, and rerun npm run readiness." },
      );
    }

    const inventoryCount = Number(database.prepare(
      "SELECT COUNT(*) FROM inventory_projection WHERE tenant_id = ?",
    ).pluck().get(options.tenantId));
    const currentManifestCount = Number(database.prepare(
      "SELECT COUNT(*) FROM current_media_manifests WHERE tenant_id = ?",
    ).pluck().get(options.tenantId));
    const currentAssetCount = Number(database.prepare(`
      SELECT COUNT(*)
      FROM current_media_manifests AS current
      JOIN media_asset_evidence AS asset
        ON asset.tenant_id = current.tenant_id AND asset.manifest_id = current.manifest_id
      WHERE current.tenant_id = ?
    `).pluck().get(options.tenantId));
    const contradictionCount = Number(database.prepare(`
      SELECT COUNT(*)
      FROM inventory_projection AS inventory
      LEFT JOIN current_media_manifests AS current
        ON current.tenant_id = inventory.tenant_id AND current.item_id = inventory.item_id
      LEFT JOIN media_revision_manifests AS manifest
        ON manifest.tenant_id = current.tenant_id AND manifest.manifest_id = current.manifest_id
      WHERE inventory.tenant_id = ? AND (
        current.manifest_id IS NULL OR
        manifest.item_id IS NOT inventory.item_id OR
        manifest.revision_number IS NOT inventory.current_revision OR
        manifest.public_variant IS NOT inventory.public_variant
      )
    `).pluck().get(options.tenantId));
    const assetSetFailures = Number(database.prepare(`
      SELECT COUNT(*) FROM (
        SELECT current.item_id
        FROM current_media_manifests AS current
        LEFT JOIN media_asset_evidence AS asset
          ON asset.tenant_id = current.tenant_id AND asset.manifest_id = current.manifest_id
        WHERE current.tenant_id = ?
        GROUP BY current.item_id
        HAVING COUNT(asset.asset_id) != 4 OR COUNT(DISTINCT asset.kind) != 4
      )
    `).pluck().get(options.tenantId));
    const tenantRows = Number(database.prepare(
      "SELECT COUNT(DISTINCT tenant_id) FROM inventory_projection",
    ).pluck().get());
    if (
      inventoryCount > 0 &&
      tenantRows === 1 &&
      currentManifestCount === inventoryCount &&
      currentAssetCount === inventoryCount * 4 &&
      contradictionCount === 0 &&
      assetSetFailures === 0
    ) {
      recorder.pass(
        "sqlite_current_projection",
        `tenant_count=1; inventory=${inventoryCount}; manifests=${currentManifestCount}; current_assets=${currentAssetCount}; contradictions=0`,
      );
    } else {
      recorder.fail(
        "sqlite_current_projection",
        `tenant_count=${tenantRows}; inventory=${inventoryCount}; manifests=${currentManifestCount}; current_assets=${currentAssetCount}; contradictions=${contradictionCount}; asset_set_failures=${assetSetFailures}`,
        { id: "sqlite_projection_contradiction", severity: "blocker", detail: "Current inventory and media evidence are incomplete, cross-tenant, or contradictory." },
        { id: "repair_shadow_projection", action: "Stop the local API, preserve the database, identify the rejected source/revision boundary, rebuild only from validated synthetic evidence, and rerun npm run readiness." },
      );
    }
  } catch {
    recorder.fail(
      "sqlite_audit_execution",
      "categorical read-only SQLite audit failure; raw error redacted",
      { id: "sqlite_audit_failed", severity: "blocker", detail: "The auditor could not complete its query-only SQLite checks." },
      { id: "diagnose_sqlite_audit", action: "Stop deployment work, inspect local ownership/schema/integrity without modifying evidence, repair the reviewed boundary, and rerun npm run readiness." },
    );
  } finally {
    database?.close();
  }
}

async function auditLiveApi(
  options: ReadinessAuditOptions,
  token: string | null,
  recorder: FactRecorder,
  risks: ReadinessRisk[],
  actions: OperatorAction[],
): Promise<void> {
  if (options.checkLiveApi === false) {
    recorder.notRun("live_api_transport", "static-only mode selected; no HTTP request sent");
    return;
  }
  const baseUrl = localApiUrl(options.apiBaseUrl);
  if (baseUrl === null) {
    recorder.fail(
      "live_api_transport",
      "API base URL is not an uncredentialed loopback HTTP origin",
      { id: "non_loopback_audit_target", severity: "blocker", detail: "The readiness auditor refuses to send credentials or requests to a non-loopback target." },
      { id: "use_loopback_audit_target", action: "Run the local synthetic API on 127.0.0.1 and rerun readiness with an uncredentialed http://127.0.0.1 origin." },
    );
    return;
  }
  if (token === null) {
    recorder.notRun("live_api_transport", "local token unavailable; no authenticated HTTP request sent");
    return;
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const origin = baseUrl.origin;
  const tenant = encodeURIComponent(options.tenantId);
  const authorityHeaders = {
    authorization: `Bearer ${token}`,
    "x-avirasphere-tenant": options.tenantId,
    "x-avirasphere-role": "auditor",
    "x-avirasphere-subject": "local-readiness-auditor",
  };
  const routes = [
    "/api/healthz",
    `/api/v1/tenants/${tenant}/inventory?filter=all`,
    `/api/v1/tenants/${tenant}/reconciliation`,
    `/api/v1/tenants/${tenant}/ingestion-runs?order=desc&limit=1`,
    `/api/v1/tenants/${tenant}/media-manifests`,
  ] as const;

  try {
    const getResponses = await Promise.all(routes.map((path, index) => fetchImpl(`${origin}${path}`, {
      method: "GET",
      headers: index === 0 ? undefined : authorityHeaders,
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    })));
    const headResponses = await Promise.all(routes.map((path, index) => fetchImpl(`${origin}${path}`, {
      method: "HEAD",
      headers: index === 0 ? undefined : authorityHeaders,
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    })));
    const allResponses = [...getResponses, ...headResponses];
    const statusesOk = allResponses.every((response) => response.status === 200);
    const headersOk = allResponses.every(responseHasReadOnlyHeaders);
    const headBodies = await Promise.all(headResponses.map((response) => response.text()));
    const headBodiesEmpty = headBodies.every((body) => body.length === 0);
    if (statusesOk && headersOk && headBodiesEmpty) {
      recorder.pass("live_api_transport", "GET=5/5; HEAD=5/5; status=200; read-only headers=true; HEAD bodies=0 bytes");
    } else {
      recorder.fail(
        "live_api_transport",
        `statuses_ok=${String(statusesOk)}; read_only_headers=${String(headersOk)}; empty_head_bodies=${String(headBodiesEmpty)}`,
        { id: "live_api_boundary_failure", severity: "blocker", detail: "The live localhost API did not preserve status, HEAD, or read-only security-header invariants." },
        { id: "repair_live_api_boundary", action: "Stop deployment work, restore GET/HEAD-only API behavior and security headers, rerun API tests, then rerun npm run readiness." },
      );
      return;
    }

    const health = await getResponses[0].json() as unknown;
    if (
      isRecord(health) &&
      health.service === "avirasphere-shadow-api" &&
      health.status === "ok" &&
      health.mode === "synthetic-shadow" &&
      health.writesEnabled === false
    ) {
      recorder.pass("live_api_health", "service=avirasphere-shadow-api; mode=synthetic-shadow; writesEnabled=false");
    } else {
      recorder.fail(
        "live_api_health",
        "health body failed the synthetic read-only contract",
        { id: "live_health_contract_failure", severity: "blocker", detail: "The live health response does not prove synthetic mode with writes disabled." },
        { id: "repair_live_health", action: "Restore the strict synthetic health contract and rerun npm run readiness." },
      );
      return;
    }

    const verification = verifyShadowReadSet({
      inventory: await getResponses[1].json(),
      reconciliation: await getResponses[2].json(),
      ingestionRuns: await getResponses[3].json(),
      mediaManifests: await getResponses[4].json(),
    }, options.tenantId);
    if (!verification.ok) {
      recorder.fail(
        "live_api_read_set",
        `shared_verification=${verification.code}`,
        { id: "live_read_set_contradiction", severity: "blocker", detail: "The four live read envelopes are malformed, incomplete, cross-tenant, or contradictory." },
        { id: "repair_live_read_set", action: "Stop deployment work, inspect the categorical verification code, restore one atomic current read set, and rerun npm run readiness." },
      );
      return;
    }
    recorder.pass(
      "live_api_read_set",
      `items=${verification.inventory.items.length}; manifests=${verification.mediaManifests.manifests.length}; source_cursor_match=true; latest_ingestion=${verification.latestIngestionRun?.outcome ?? "none"}`,
    );
    recorder.pass(
      "live_reconciliation_evidence",
      `status=${verification.reconciliation.status}; issues=${verification.reconciliation.issues.length}; raw_errors_exposed=0`,
    );
    if (verification.reconciliation.status !== "healthy") {
      risks.push({
        id: "current_reconciliation_not_healthy",
        severity: "blocker",
        detail: "The current synthetic fixture intentionally contains non-healthy reconciliation evidence and cannot serve as production acceptance evidence.",
      });
      actions.push({
        id: "require_healthy_authoritative_reconciliation",
        action: "After source-owner authorization, run a separate Dykes shadow import and require healthy identity/freshness reconciliation with zero blockers before any promotion decision.",
      });
    }
  } catch {
    recorder.fail(
      "live_api_transport",
      "localhost GET/HEAD audit failed; raw transport error and credentials redacted",
      { id: "live_api_unavailable", severity: "high", detail: "The localhost synthetic API could not complete the read-only audit." },
      { id: "start_local_api", action: "Run npm run start:api in a separate local terminal, wait for the loopback listener, then rerun npm run readiness." },
    );
  }
}

export async function runReadinessAudit(options: ReadinessAuditOptions): Promise<ReadinessAuditReport> {
  const facts: ReadinessFact[] = [];
  const dynamicRisks: ReadinessRisk[] = [];
  const dynamicActions: OperatorAction[] = [];
  const recorder = createRecorder(facts, dynamicRisks, dynamicActions);

  auditOpenApi(options, recorder);
  const token = auditPrivateFiles(options, recorder);
  auditBuild(options, token, recorder);
  auditDatabase(options, recorder);
  await auditLiveApi(options, token, recorder, dynamicRisks, dynamicActions);

  const hasFailure = facts.some((fact) => fact.status === "fail");
  const liveSkipped = options.checkLiveApi === false;
  return {
    schemaVersion: 1,
    generatedAt: (options.now ?? (() => new Date()))().toISOString(),
    auditMode: "local-synthetic-read-only",
    readOnly: true,
    deploymentAllowed: false,
    localReadiness: hasFailure ? "blocked" : liveSkipped ? "partial" : "ready",
    facts,
    remainingLiveRisks: uniqueById([...dynamicRisks, ...fixedLiveRisks]),
    operatorActionsBeforeDeployment: uniqueById([...dynamicActions, ...fixedOperatorActions]),
  };
}
