// @vitest-environment node

import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import openapi from "../openapi.json";
import { createShadowApiServer } from "./app.ts";
import { createSyntheticShadowService } from "./runtime.ts";

const localReadToken = "c".repeat(64);
const gatewayHeaders = {
  authorization: `Bearer ${localReadToken}`,
};
const readHeaders = {
  ...gatewayHeaders,
  "x-avirasphere-tenant": "dykes-synthetic",
  "x-avirasphere-role": "operator",
  "x-avirasphere-subject": "api-contract-test",
};

describe("synthetic shadow HTTP API", () => {
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    server = createShadowApiServer(createSyntheticShadowService(), { localReadToken });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  it("reports synthetic read-only health without requiring a tenant", async () => {
    const response = await fetch(`${baseUrl}/api/healthz`);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("x-avirasphere-writes-enabled")).toBe("false");
    expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(response.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(response.headers.get("permissions-policy")).toContain("camera=()");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(body).toMatchObject({ status: "ok", mode: "synthetic-shadow", writesEnabled: false });
  });

  it("requires explicit read scope for inventory", async () => {
    const response = await fetch(`${baseUrl}/api/v1/tenants/dykes-synthetic/inventory`, {
      headers: gatewayHeaders,
    });
    const body = await response.json();

    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toContain("application/problem+json");
    expect(body).toMatchObject({ code: "read_scope_required", status: 401 });
  });

  it("rejects reads that bypass the trusted local gateway", async () => {
    const response = await fetch(`${baseUrl}/api/v1/tenants/dykes-synthetic/inventory`, {
      headers: {
        "x-avirasphere-tenant": "dykes-synthetic",
        "x-avirasphere-role": "operator",
      },
    });

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ code: "local_gateway_required" });
  });

  it("rejects a tenant header that does not match the path", async () => {
    const response = await fetch(`${baseUrl}/api/v1/tenants/another-tenant/inventory`, {
      headers: readHeaders,
    });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ code: "tenant_scope_mismatch" });
  });

  it("filters inventory and returns source provenance", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/tenants/dykes-synthetic/inventory?filter=review&q=Cadillac`,
      { headers: readHeaders },
    );
    const body = (await response.json()) as {
      readonly items: ReadonlyArray<Readonly<Record<string, unknown>>>;
      readonly [key: string]: unknown;
    };

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      tenantId: "dykes-synthetic",
      mode: "shadow",
      writesEnabled: false,
      total: 9,
      matched: 1,
    });
    expect(body.items[0]).toMatchObject({ id: "fixture-escalade", stockNumber: "SYN-26001" });
  });

  it("returns deterministic reconciliation and supports conditional reads", async () => {
    const first = await fetch(`${baseUrl}/api/v1/tenants/dykes-synthetic/reconciliation`, {
      headers: readHeaders,
    });
    const etag = first.headers.get("etag");
    const report = await first.json();

    expect(first.status).toBe(200);
    expect(etag).toBeTruthy();
    expect(report).toMatchObject({
      status: "blocked",
      staleCount: 1,
      conflictCount: 1,
      writesEnabled: false,
    });

    const second = await fetch(`${baseUrl}/api/v1/tenants/dykes-synthetic/reconciliation`, {
      headers: { ...readHeaders, "if-none-match": etag ?? "" },
    });
    expect(second.status).toBe(304);
    expect(await second.text()).toBe("");
  });

  it("paginates the immutable workflow observation ledger", async () => {
    const first = await fetch(
      `${baseUrl}/api/v1/tenants/dykes-synthetic/workflow-events?limit=2`,
      { headers: readHeaders },
    );
    const firstBody = (await first.json()) as {
      readonly events: ReadonlyArray<{ readonly id: string; readonly eventType: string }>;
      readonly nextCursor: string | null;
      readonly writesEnabled: boolean;
    };

    expect(first.status).toBe(200);
    expect(firstBody.writesEnabled).toBe(false);
    expect(firstBody.events).toHaveLength(2);
    expect(firstBody.events.every((event) => event.eventType === "inventory_observed")).toBe(true);
    expect(firstBody.nextCursor).toEqual(expect.any(String));

    const second = await fetch(
      `${baseUrl}/api/v1/tenants/dykes-synthetic/workflow-events?limit=2&cursor=${encodeURIComponent(firstBody.nextCursor!)}`,
      { headers: readHeaders },
    );
    const secondBody = (await second.json()) as typeof firstBody;
    expect(second.status).toBe(200);
    expect(secondBody.events).toHaveLength(2);
    expect(secondBody.events.map((event) => event.id)).not.toEqual(
      firstBody.events.map((event) => event.id),
    );
  });

  it("returns redacted immutable ingestion-run evidence", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/tenants/dykes-synthetic/ingestion-runs?outcome=imported&order=desc&limit=1`,
      { headers: readHeaders },
    );
    const body = (await response.json()) as {
      readonly writesEnabled: boolean;
      readonly runs: ReadonlyArray<Readonly<Record<string, unknown>>>;
      readonly nextCursor: string | null;
    };

    expect(response.status).toBe(200);
    expect(body.writesEnabled).toBe(false);
    expect(body.runs).toHaveLength(1);
    expect(body.runs[0]).toMatchObject({
      adapterId: "synthetic-fixture-adapter",
      outcome: "imported",
      errorCode: null,
      recordCount: 9,
    });
    expect(body.runs[0]).not.toHaveProperty("detail");
    expect(body.nextCursor).toBeNull();
  });

  it("returns strict tenant-scoped media metadata without storage locators", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/tenants/dykes-synthetic/media-manifests`,
      { headers: readHeaders },
    );
    const body = (await response.json()) as {
      readonly writesEnabled: boolean;
      readonly manifests: ReadonlyArray<Readonly<Record<string, unknown>>>;
    };

    expect(response.status).toBe(200);
    expect(body.writesEnabled).toBe(false);
    expect(body.manifests).toHaveLength(9);
    expect(body.manifests.find((manifest) => manifest.itemId === "fixture-tahoe")).toMatchObject({
      revision: 4,
      status: "published",
      sourceImmutable: true,
      publicVariant: "processed",
    });
    expect(JSON.stringify(body)).not.toMatch(/objectKey|storageUrl|checksum|byteSize/i);

    const head = await fetch(
      `${baseUrl}/api/v1/tenants/dykes-synthetic/media-manifests`,
      { method: "HEAD", headers: readHeaders },
    );
    expect(head.status).toBe(200);
    expect(head.headers.get("etag")).toBeTruthy();
    expect(await head.text()).toBe("");
  });

  it("rejects invalid ingestion-run query bounds", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/tenants/dykes-synthetic/ingestion-runs?outcome=unknown`,
      { headers: readHeaders },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ code: "invalid_request" });
  });

  it("rejects invalid workflow observation query bounds", async () => {
    const response = await fetch(
      `${baseUrl}/api/v1/tenants/dykes-synthetic/workflow-events?limit=101`,
      { headers: readHeaders },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ code: "invalid_request" });
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])("rejects %s before any route can mutate", async (method) => {
    const response = await fetch(`${baseUrl}/api/v1/tenants/dykes-synthetic/inventory`, {
      method,
      headers: readHeaders,
    });
    const body = await response.json();

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, HEAD");
    expect(body).toMatchObject({ code: "writes_disabled", status: 405 });
  });

  it("publishes an API contract containing read operations only", () => {
    expect(Object.keys(openapi.paths)).toEqual([
      "/api/healthz",
      "/api/v1/tenants/{tenantId}/inventory",
      "/api/v1/tenants/{tenantId}/inventory/{itemId}",
      "/api/v1/tenants/{tenantId}/media-manifests",
      "/api/v1/tenants/{tenantId}/ingestion-runs",
      "/api/v1/tenants/{tenantId}/workflow-events",
      "/api/v1/tenants/{tenantId}/reconciliation",
    ]);
    for (const operations of Object.values(openapi.paths)) {
      expect(Object.keys(operations)).toEqual(["get"]);
    }
  });
});
