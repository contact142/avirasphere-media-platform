import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { runReadinessAudit, type ReadinessAuditOptions } from "./index";

const rootDir = fileURLToPath(new URL("../../..", import.meta.url));

interface CliOptions {
  readonly values: ReadinessAuditOptions;
  readonly help: boolean;
}

function parseArguments(arguments_: readonly string[]): CliOptions {
  const values: {
    rootDir: string;
    openApiPath: string;
    databasePath: string;
    tokenPath: string;
    distPath: string;
    apiBaseUrl: string;
    tenantId: string;
    checkLiveApi: boolean;
  } = {
    rootDir,
    openApiPath: resolve(rootDir, "apps/api/openapi.json"),
    databasePath: resolve(rootDir, "var/shadow.sqlite"),
    tokenPath: resolve(rootDir, "var/dev-read-token"),
    distPath: resolve(rootDir, "apps/studio/dist"),
    apiBaseUrl: "http://127.0.0.1:5174",
    tenantId: "dykes-synthetic",
    checkLiveApi: true,
  };
  let help = false;
  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index];
    if (argument === "--help" || argument === "-h") {
      help = true;
      continue;
    }
    if (argument === "--static-only") {
      values.checkLiveApi = false;
      continue;
    }
    const next = arguments_[index + 1];
    if (next === undefined || next.startsWith("--")) throw new Error(`Missing value for ${argument}`);
    if (argument === "--api-base-url") values.apiBaseUrl = next;
    else if (argument === "--database") values.databasePath = resolve(next);
    else if (argument === "--token") values.tokenPath = resolve(next);
    else if (argument === "--openapi") values.openApiPath = resolve(next);
    else if (argument === "--dist") values.distPath = resolve(next);
    else if (argument === "--tenant") values.tenantId = next;
    else throw new Error(`Unknown argument ${argument}`);
    index += 1;
  }
  return { values, help };
}

function usage(): string {
  return [
    "Usage: npm run readiness -- [--static-only] [options]",
    "",
    "Read-only options:",
    "  --api-base-url <loopback-origin>",
    "  --database <path>",
    "  --token <path>",
    "  --openapi <path>",
    "  --dist <path>",
    "  --tenant <tenant-id>",
    "",
    "The command never starts services, changes files, sends mutation requests, or prints credentials.",
  ].join("\n");
}

try {
  const parsed = parseArguments(process.argv.slice(2));
  if (parsed.help) {
    console.info(usage());
  } else {
    const report = await runReadinessAudit(parsed.values);
    console.info(JSON.stringify(report, null, 2));
    if (report.localReadiness === "blocked") process.exitCode = 1;
  }
} catch {
  console.error(JSON.stringify({
    schemaVersion: 1,
    auditMode: "local-synthetic-read-only",
    readOnly: true,
    deploymentAllowed: false,
    localReadiness: "blocked",
    error: "invalid_auditor_arguments",
  }, null, 2));
  process.exitCode = 1;
}
