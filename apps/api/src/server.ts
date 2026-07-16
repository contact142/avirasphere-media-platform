import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { ensureLocalReadToken } from "@avirasphere/local-read-auth";
import { SqliteShadowInventoryRepository } from "@avirasphere/shadow-persistence";
import { ShadowInventoryService } from "@avirasphere/shadow-service";
import { StaticShadowSourceAdapter, ingestReadOnlySnapshot } from "@avirasphere/source-ingestion";
import { syntheticMediaManifests } from "@avirasphere/synthetic-data";
import { createShadowApiServer } from "./app.ts";
import { createSyntheticSnapshot } from "./runtime.ts";

const host = "127.0.0.1";
const requestedPort = Number.parseInt(process.env.PORT ?? "5174", 10);

if (!Number.isInteger(requestedPort) || requestedPort < 1 || requestedPort > 65_535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}

const databasePath = fileURLToPath(new URL("../../../var/shadow.sqlite", import.meta.url));
const tokenPath = fileURLToPath(new URL("../../../var/dev-read-token", import.meta.url));
mkdirSync(dirname(databasePath), { recursive: true });
const repository = new SqliteShadowInventoryRepository(databasePath);
const syntheticSnapshot = createSyntheticSnapshot();
const sourceAdapter = new StaticShadowSourceAdapter(
  "synthetic-fixture-adapter",
  syntheticSnapshot.sourceId,
  syntheticSnapshot,
);
const ingestion = await ingestReadOnlySnapshot(sourceAdapter, repository, {
  expectedTenantId: syntheticSnapshot.tenantId,
  // The fixture deliberately contains conflict/stale examples so the UI can prove blocker handling.
  allowBlockedSnapshot: true,
});
const seedResult = ingestion.import;
const mediaSeedResult = repository.importMediaManifests(syntheticMediaManifests);
const localReadToken = ensureLocalReadToken(tokenPath);
const server = createShadowApiServer(
  new ShadowInventoryService(repository),
  { localReadToken },
);

server.listen(requestedPort, host, () => {
  console.info(`Avirasphere synthetic shadow API listening on http://${host}:${requestedPort}`);
  console.info("Read-only mode: GET/HEAD enabled; all mutation methods disabled");
  console.info(`Synthetic snapshot ${seedResult.status}; cursor ${seedResult.sourceCursor}`);
  console.info(
    `Synthetic media manifests ${mediaSeedResult.imported} imported; ${mediaSeedResult.unchanged} unchanged`,
  );
});

function shutdown(signal: NodeJS.Signals) {
  console.info(`Received ${signal}; closing the local shadow API`);
  server.close((error) => {
    repository.close();
    if (error) {
      console.error("The local shadow API did not close cleanly");
      process.exitCode = 1;
    }
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
