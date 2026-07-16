import { preflightRenderedSmoke, runRenderedSmoke } from "./renderedSmoke";

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name.toLowerCase()}_missing`);
  return value;
};

try {
  const options = {
    stagingUrl: required("AVIRASPHERE_STAGING_URL"),
    allowedHost: required("AVIRASPHERE_STAGING_ALLOWED_HOST"),
    firecrawlApiUrl: required("FIRECRAWL_API_URL"),
    firecrawlApiToken: required("FIRECRAWL_API_TOKEN"),
  };
  const report = process.argv.includes("--preflight")
    ? preflightRenderedSmoke(options)
    : await runRenderedSmoke(options);
  console.info(JSON.stringify(report, null, 2));
  if (!report.passed) process.exitCode = 1;
} catch {
  console.error(JSON.stringify({
    schemaVersion: 1,
    auditMode: "staging-rendered-read-only",
    readOnly: true,
    passed: false,
    risks: ["invalid_rendered_smoke_configuration"],
  }, null, 2));
  process.exitCode = 1;
}
