export interface RenderedSmokeOptions {
  readonly stagingUrl: string;
  readonly allowedHost: string;
  readonly firecrawlApiUrl: string;
  readonly firecrawlApiToken: string;
  readonly fetchImpl?: typeof fetch;
}

export interface RenderedSmokeReport {
  readonly schemaVersion: 1;
  readonly auditMode: "staging-rendered-read-only";
  readonly readOnly: true;
  readonly passed: boolean;
  readonly facts: readonly string[];
  readonly risks: readonly string[];
}

export interface RenderedSmokePreflightReport {
  readonly schemaVersion: 1;
  readonly auditMode: "staging-rendered-preflight-read-only";
  readonly readOnly: true;
  readonly passed: boolean;
  readonly facts: readonly string[];
  readonly risks: readonly string[];
}

interface FirecrawlResponse {
  readonly success?: boolean;
  readonly error?: string;
  readonly data?: {
    readonly html?: string;
    readonly metadata?: {
      readonly statusCode?: number;
      readonly title?: string;
      readonly error?: string;
    };
  };
}

const requiredMarkers = [
  "All inventory",
  "Workflow",
  "Synthetic shadow boundary",
  "no production write path is connected",
] as const;

function requireHttpsUrl(value: string, label: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${label}_invalid`);
  }
  if (parsed.protocol !== "https:") throw new Error(`${label}_must_use_https`);
  return parsed;
}

export function validateRenderedSmokeOptions(options: RenderedSmokeOptions): void {
  const stagingUrl = requireHttpsUrl(options.stagingUrl, "staging_url");
  const firecrawlApiUrl = requireHttpsUrl(options.firecrawlApiUrl, "firecrawl_api_url");
  if (stagingUrl.hostname !== options.allowedHost.toLowerCase()) throw new Error("staging_host_not_allowlisted");
  if (firecrawlApiUrl.username || firecrawlApiUrl.password) throw new Error("firecrawl_api_url_credentials_forbidden");
  if (options.firecrawlApiToken.trim().length < 16) throw new Error("firecrawl_api_token_missing");
}

export function preflightRenderedSmoke(options: RenderedSmokeOptions): RenderedSmokePreflightReport {
  try {
    validateRenderedSmokeOptions(options);
    return {
      schemaVersion: 1,
      auditMode: "staging-rendered-preflight-read-only",
      readOnly: true,
      passed: true,
      facts: [
        "staging_url=https",
        "staging_host=exact_allowlist_match",
        "firecrawl_url=https",
        "firecrawl_token=present",
        "network_requests=0",
      ],
      risks: [],
    };
  } catch (error) {
    return {
      schemaVersion: 1,
      auditMode: "staging-rendered-preflight-read-only",
      readOnly: true,
      passed: false,
      facts: ["network_requests=0"],
      risks: [error instanceof Error ? error.message : "invalid_rendered_smoke_configuration"],
    };
  }
}

export function evaluateRenderedHtml(response: FirecrawlResponse): RenderedSmokeReport {
  const html = response.data?.html ?? "";
  const facts: string[] = [];
  const risks: string[] = [];
  if (response.success !== true) risks.push("render_service_reported_failure");
  if (response.data?.metadata?.statusCode !== 200) risks.push("rendered_page_not_http_200");
  if (response.data?.metadata?.title !== "Avirasphere Dealer Studio") risks.push("unexpected_page_title");
  for (const marker of requiredMarkers) {
    if (html.includes(marker)) facts.push(`marker:${marker}`);
    else risks.push(`missing_marker:${marker}`);
  }
  if (/Something went wrong|Unable to load|Loading the read-only inventory snapshot/i.test(html)) {
    risks.push("rendered_error_or_loading_state_visible");
  }
  if (response.error || response.data?.metadata?.error) risks.push("render_service_metadata_error");
  return {
    schemaVersion: 1,
    auditMode: "staging-rendered-read-only",
    readOnly: true,
    passed: risks.length === 0,
    facts,
    risks,
  };
}

export async function runRenderedSmoke(options: RenderedSmokeOptions): Promise<RenderedSmokeReport> {
  validateRenderedSmokeOptions(options);
  const fetchImpl = options.fetchImpl ?? fetch;
  const endpoint = new URL("/v1/scrape", options.firecrawlApiUrl).toString();
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      authorization: `Bearer ${options.firecrawlApiToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      url: options.stagingUrl,
      formats: ["html"],
      waitFor: 5000,
    }),
  });
  if (!response.ok) {
    return {
      schemaVersion: 1,
      auditMode: "staging-rendered-read-only",
      readOnly: true,
      passed: false,
      facts: [],
      risks: ["render_service_http_failure"],
    };
  }
  return evaluateRenderedHtml(await response.json() as FirecrawlResponse);
}
