import { createHash, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { isQueueFilter } from "@avirasphere/contracts";
import { verifyLocalBearer } from "@avirasphere/local-read-auth";
import {
  ShadowInventoryService,
  ShadowServiceError,
  readRoles,
  type IngestionRunOrder,
  type IngestionRunOutcome,
  type ReadPrincipal,
  type ReadRole,
} from "@avirasphere/shadow-service";

const tenantPattern = /^[a-z0-9][a-z0-9-]{1,62}$/;
const itemPattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;

interface ProblemDetails {
  readonly type: "about:blank";
  readonly title: string;
  readonly status: number;
  readonly code: string;
  readonly detail: string;
  readonly requestId: string;
}

class HttpProblem extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly title: string,
    detail: string,
  ) {
    super(detail);
    this.name = "HttpProblem";
  }
}

function firstHeader(request: IncomingMessage, name: string): string | undefined {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

function parsePrincipal(request: IncomingMessage): ReadPrincipal {
  const tenantId = firstHeader(request, "x-avirasphere-tenant")?.trim();
  const role = firstHeader(request, "x-avirasphere-role")?.trim();
  const subject = firstHeader(request, "x-avirasphere-subject")?.trim() || "local-shadow-client";

  if (!tenantId || !role) {
    throw new HttpProblem(
      401,
      "read_scope_required",
      "Read scope required",
      "Synthetic shadow reads require explicit tenant and role headers",
    );
  }
  if (!tenantPattern.test(tenantId)) {
    throw new HttpProblem(400, "invalid_tenant", "Invalid tenant", "Tenant scope has an invalid format");
  }
  if (!readRoles.includes(role as ReadRole)) {
    throw new HttpProblem(403, "invalid_read_role", "Invalid read role", "The supplied role cannot read shadow data");
  }
  if (subject.length > 120) {
    throw new HttpProblem(400, "invalid_subject", "Invalid subject", "Read subject is limited to 120 characters");
  }

  return { tenantId, role: role as ReadRole, subject };
}

function baseHeaders(requestId: string): Record<string, string> {
  return {
    "cache-control": "private, max-age=0, must-revalidate",
    "content-type": "application/json; charset=utf-8",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-resource-policy": "same-origin",
    "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "x-avirasphere-mode": "synthetic-shadow",
    "x-avirasphere-writes-enabled": "false",
    "x-request-id": requestId,
  };
}

function sendJson(
  request: IncomingMessage,
  response: ServerResponse,
  requestId: string,
  status: number,
  value: unknown,
  extraHeaders: Readonly<Record<string, string>> = {},
): void {
  const body = JSON.stringify(value);
  const etag = `"${createHash("sha256").update(body).digest("base64url")}"`;
  const headers = { ...baseHeaders(requestId), etag, ...extraHeaders };

  if (request.headers["if-none-match"] === etag && status === 200) {
    response.writeHead(304, headers);
    response.end();
    return;
  }

  response.writeHead(status, { ...headers, "content-length": String(Buffer.byteLength(body)) });
  response.end(request.method === "HEAD" ? undefined : body);
}

function sendProblem(
  request: IncomingMessage,
  response: ServerResponse,
  requestId: string,
  problem: HttpProblem,
  headers: Readonly<Record<string, string>> = {},
): void {
  const body: ProblemDetails = {
    type: "about:blank",
    title: problem.title,
    status: problem.status,
    code: problem.code,
    detail: problem.message,
    requestId,
  };
  sendJson(request, response, requestId, problem.status, body, {
    "cache-control": "no-store",
    "content-type": "application/problem+json; charset=utf-8",
    ...headers,
  });
}

function decodeSegment(value: string, label: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new HttpProblem(400, "invalid_path", "Invalid path", `${label} contains invalid URL encoding`);
  }
}

export interface ShadowApiOptions {
  readonly localReadToken: string;
}

export function createShadowApiServer(service: ShadowInventoryService, options: ShadowApiOptions): Server {
  return createServer(async (request, response) => {
    const requestId = randomUUID();

    try {
      if (request.method !== "GET" && request.method !== "HEAD") {
        throw new HttpProblem(
          405,
          "writes_disabled",
          "Writes are disabled",
          "The shadow API exposes GET and HEAD only; no mutation route exists",
        );
      }

      const url = new URL(request.url ?? "/", "http://shadow-api.local");
      if (url.pathname === "/api/healthz") {
        sendJson(request, response, requestId, 200, {
          service: "avirasphere-shadow-api",
          status: "ok",
          mode: "synthetic-shadow",
          writesEnabled: false,
        }, { "cache-control": "no-store" });
        return;
      }

      if (!verifyLocalBearer(firstHeader(request, "authorization"), options.localReadToken)) {
        throw new HttpProblem(
          401,
          "local_gateway_required",
          "Local gateway required",
          "Shadow reads must arrive through the trusted localhost gateway",
        );
      }

      const principal = parsePrincipal(request);
      const mediaManifestsMatch = url.pathname.match(
        /^\/api\/v1\/tenants\/([^/]+)\/media-manifests\/?$/,
      );
      if (mediaManifestsMatch) {
        const tenantId = decodeSegment(mediaManifestsMatch[1], "Tenant");
        if (!tenantPattern.test(tenantId)) {
          throw new HttpProblem(400, "invalid_tenant", "Invalid tenant", "Tenant path has an invalid format");
        }
        sendJson(
          request,
          response,
          requestId,
          200,
          await service.listMediaManifests(principal, tenantId),
        );
        return;
      }

      const ingestionRunsMatch = url.pathname.match(
        /^\/api\/v1\/tenants\/([^/]+)\/ingestion-runs\/?$/,
      );
      if (ingestionRunsMatch) {
        const tenantId = decodeSegment(ingestionRunsMatch[1], "Tenant");
        if (!tenantPattern.test(tenantId)) {
          throw new HttpProblem(400, "invalid_tenant", "Invalid tenant", "Tenant path has an invalid format");
        }
        const rawLimit = url.searchParams.get("limit");
        const rawOutcome = url.searchParams.get("outcome");
        const rawOrder = url.searchParams.get("order");
        sendJson(
          request,
          response,
          requestId,
          200,
          await service.listIngestionRuns(principal, tenantId, {
            outcome: rawOutcome === null ? undefined : rawOutcome as IngestionRunOutcome,
            order: rawOrder === null ? undefined : rawOrder as IngestionRunOrder,
            cursor: url.searchParams.get("cursor") ?? undefined,
            limit: rawLimit === null ? undefined : Number(rawLimit),
          }),
        );
        return;
      }

      const workflowEventsMatch = url.pathname.match(
        /^\/api\/v1\/tenants\/([^/]+)\/workflow-events\/?$/,
      );
      if (workflowEventsMatch) {
        const tenantId = decodeSegment(workflowEventsMatch[1], "Tenant");
        if (!tenantPattern.test(tenantId)) {
          throw new HttpProblem(400, "invalid_tenant", "Invalid tenant", "Tenant path has an invalid format");
        }
        const rawLimit = url.searchParams.get("limit");
        sendJson(
          request,
          response,
          requestId,
          200,
          await service.listWorkflowEvents(principal, tenantId, {
            itemId: url.searchParams.get("itemId") ?? undefined,
            cursor: url.searchParams.get("cursor") ?? undefined,
            limit: rawLimit === null ? undefined : Number(rawLimit),
          }),
        );
        return;
      }

      const reconciliationMatch = url.pathname.match(/^\/api\/v1\/tenants\/([^/]+)\/reconciliation\/?$/);
      if (reconciliationMatch) {
        const tenantId = decodeSegment(reconciliationMatch[1], "Tenant");
        if (!tenantPattern.test(tenantId)) {
          throw new HttpProblem(400, "invalid_tenant", "Invalid tenant", "Tenant path has an invalid format");
        }
        sendJson(request, response, requestId, 200, await service.getReconciliation(principal, tenantId));
        return;
      }

      const itemMatch = url.pathname.match(/^\/api\/v1\/tenants\/([^/]+)\/inventory\/([^/]+)\/?$/);
      if (itemMatch) {
        const tenantId = decodeSegment(itemMatch[1], "Tenant");
        const itemId = decodeSegment(itemMatch[2], "Inventory item");
        if (!tenantPattern.test(tenantId) || !itemPattern.test(itemId)) {
          throw new HttpProblem(400, "invalid_path", "Invalid path", "Tenant or inventory item has an invalid format");
        }
        sendJson(request, response, requestId, 200, {
          tenantId,
          mode: "shadow",
          writesEnabled: false,
          item: await service.getInventoryItem(principal, tenantId, itemId),
        });
        return;
      }

      const inventoryMatch = url.pathname.match(/^\/api\/v1\/tenants\/([^/]+)\/inventory\/?$/);
      if (inventoryMatch) {
        const tenantId = decodeSegment(inventoryMatch[1], "Tenant");
        if (!tenantPattern.test(tenantId)) {
          throw new HttpProblem(400, "invalid_tenant", "Invalid tenant", "Tenant path has an invalid format");
        }
        const filter = url.searchParams.get("filter") ?? "all";
        const query = url.searchParams.get("q") ?? "";
        if (!isQueueFilter(filter)) {
          throw new HttpProblem(400, "invalid_filter", "Invalid filter", "Inventory filter is not supported");
        }
        sendJson(
          request,
          response,
          requestId,
          200,
          await service.listInventory(principal, tenantId, { filter, query }),
        );
        return;
      }

      throw new HttpProblem(404, "route_not_found", "Route not found", "No read-only shadow route matches this path");
    } catch (error) {
      if (error instanceof ShadowServiceError) {
        sendProblem(
          request,
          response,
          requestId,
          new HttpProblem(error.status, error.code, "Shadow read failed", error.message),
        );
        return;
      }
      if (error instanceof HttpProblem) {
        const headers: Record<string, string> = error.status === 405
          ? { allow: "GET, HEAD" }
          : error.status === 401
            ? { "www-authenticate": "Bearer realm=\"avirasphere-local-shadow\"" }
            : {};
        sendProblem(
          request,
          response,
          requestId,
          error,
          headers,
        );
        return;
      }

      sendProblem(
        request,
        response,
        requestId,
        new HttpProblem(500, "internal_error", "Internal error", "The shadow read could not be completed"),
      );
    }
  });
}
