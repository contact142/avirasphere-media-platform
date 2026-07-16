# Application index and sitemap

Last updated: 2026-07-14.

This is the canonical index for the implementation workspace. It complements the broader public-site and feature corpus in `/Users/ansonmaddox/projects/cloudpano-cleanroom-analysis/index`.

## Runtime route sitemap

| Route | Surface | Primary actions | Production mutation |
| --- | --- | --- | --- |
| `/` | Dealer Studio | filter/search inventory, select a vehicle, inspect derivatives and QA, open readiness, launch shopper preview | None |
| `/viewer/synthetic` | Shopper viewer | rotate synthetic vehicle, switch to photos, open/complete local inquiry demo, return to studio | None |

The Vite history fallback serves both paths. There are no hidden administration, authentication, billing, upload, or mutation routes in this slice.

## Local API route sitemap

| Method and route | Purpose | Mutation |
| --- | --- | --- |
| `GET/HEAD /api/healthz` | report synthetic mode and disabled writes | None |
| `GET/HEAD /api/v1/tenants/:tenantId/inventory` | read a filtered shadow snapshot with source cursor | None |
| `GET/HEAD /api/v1/tenants/:tenantId/inventory/:itemId` | read one shadow item | None |
| `GET/HEAD /api/v1/tenants/:tenantId/media-manifests` | read current validated per-item synthetic media evidence | None |
| `GET/HEAD /api/v1/tenants/:tenantId/ingestion-runs` | page/filter redacted immutable ingestion attempts | None |
| `GET/HEAD /api/v1/tenants/:tenantId/workflow-events` | page/filter immutable source observations | None |
| `GET/HEAD /api/v1/tenants/:tenantId/reconciliation` | read identity, freshness, conflict, and workflow counts | None |

Every other HTTP method is rejected with `405`, `Allow: GET, HEAD`, and problem code `writes_disabled`. The machine-readable contract is [`apps/api/openapi.json`](../apps/api/openapi.json). The process binds to `127.0.0.1`; direct reads require an ignored owner-only gateway token. Vite removes browser-supplied authority and injects the synthetic tenant/role server-side.

Local UI/preview responses set same-origin opener/resource policy, permissions denial, no-referrer, nosniff, and anti-framing headers. API responses add a deny-all content security policy. Production source maps are disabled; a production HTML CSP remains a hosting/deployment responsibility because the development runtime injects module tooling.

The ignored SQLite database, WAL, shared-memory sidecar, and local gateway token are forced to owner-only mode `600`. Permission enforcement runs at database creation/migration, after imports, and before close; permission failure aborts rather than silently widening access.

`npm run readiness` is the independent local evidence command. It parses the exact seven-route OpenAPI contract, inspects the production bundle for source maps and local-token leakage, verifies owner-only file modes, opens SQLite with `readonly=true`, `fileMustExist=true`, and `query_only=1`, checks schema/integrity/trigger/projection invariants, and issues only loopback GET/HEAD requests. It never starts, stops, repairs, deploys, or prints credentials; its report always keeps production deployment disabled and lists the missing operator-owned gates. `--static-only` performs no HTTP and is explicitly reported as partial.

Persistence runs SQLite `quick_check` and `foreign_key_check` after migrations and before the repository becomes available. Any failure closes the database and aborts API startup.

Dealer Studio exposes an explicit safe refresh. It re-reads and fully validates inventory, reconciliation, the newest redacted ingestion run, and current media manifests as one replacement candidate. Inventory/reconciliation source IDs and cursors must agree, a successful/unchanged newest run must reference that same cursor, and every inventory item must have exactly one matching manifest revision/public variant. A failure in any envelope leaves the previous verified snapshot visible and labels the retry state; it never substitutes partial or unverified data.

## Package index

| Package | Entry | Responsibility |
| --- | --- | --- |
| `@avirasphere/dealer-studio` | `apps/studio/src/main.tsx` | route selection and product UI |
| `@avirasphere/shadow-api` | `apps/api/src/server.ts` | localhost HTTP read adapter and mutation rejection |
| `@avirasphere/contracts` | `packages/contracts/src/index.ts` | strict inventory/media evidence types, workflow labels, queue logic, publish gate |
| `@avirasphere/local-read-auth` | `packages/local-read-auth/src/index.ts` | owner-only local token creation and constant-time bearer verification |
| `@avirasphere/synthetic-data` | `packages/synthetic-data/src/index.ts` | isolated invented inventory fixture and source metadata |
| `@avirasphere/shadow-service` | `packages/shadow-service/src/index.ts` | tenant-scoped reads, repository boundary, reconciliation |
| `@avirasphere/shadow-persistence` | `packages/shadow-persistence/src/index.ts` | SQLite migrations, current snapshot, normalized inventory/media projections, immutable provenance/workflow/ingestion/media-revision ledgers |
| `@avirasphere/source-ingestion` | `packages/source-ingestion/src/index.ts` | read-only adapter contract, provenance/policy gates, idempotent import orchestration, redacted outcome recording |
| `@avirasphere/spin-viewer` | `packages/spin-viewer/src/index.ts` | reusable procedural spin interaction and frame math |
| `@avirasphere/readiness-audit` | `packages/readiness-audit/src/index.ts` | non-mutating OpenAPI/build/filesystem/SQLite/live-read evidence and exact predeployment actions |

## Domain and workflow index

The canonical inventory state vocabulary is:

`capture_needed → uploading → processing → review_required → ready → live`

Exceptional/terminal states are `failed`, `sold`, and `archived`. The UI does not mutate these states; it demonstrates how queues, review, and blockers behave around them.

The `issues` queue is evidence-based rather than state-only: it includes an item once when processing failed, source identity is conflicted, or any quality finding is a blocker. A stale-only source remains visible as a warning but does not become a blocker automatically.

Media preview is evidence-based too. The operator surface renders a selected original/processed variant only when its corresponding asset evidence is `ready`. Shopper preview follows the current manifest public variant, then falls back deterministically to a ready still gallery, a ready poster, or an explicit unavailable state. Pending, missing, and failed evidence never becomes a successful procedural delivery claim.

Schema v3 introduced source-observed inventory, workflow-state, sync-health, and missing-item events. Schema v4 adds SQLite UPDATE/DELETE rejection triggers for snapshot history, import audit, and workflow events. Schema v5 normalizes ordered quality findings and publish checks into indexed child projections and backfills them from the current immutable snapshot; application reads no longer depend on their legacy JSON projection copies. Schema v6 adds an indexed, storage-immutable ingestion-run ledger with categorical outcomes and error codes; successful import/run recording is atomic, while rejected attempts never retain untrusted payload evidence. Schema v7 adds strict normalized media revisions, four ordered asset-evidence classes, immutable UPDATE/DELETE triggers, and a replaceable current-item pointer. It deliberately stores no object key, URL, checksum, or byte claim. These are evidence, not commands: a missing record is not converted to `sold`, and changing stock number or VIN behind an existing internal item ID rejects the entire import.

Publish readiness is derived only when:

1. the item is `ready` or `review_required`;
2. at least one explicit publish check exists;
3. every publish check passes; and
4. no quality finding is a blocker.

Even when those conditions pass, the current publish control remains disabled because this repository has no production write adapter.

## Test index

- `packages/contracts/src/index.test.ts` — queue filtering, publish gates, next actions, strict media-manifest/asset validation, and delivery-fallback selection.
- `packages/local-read-auth/src/index.test.ts` — private file mode, idempotent generation, malformed/different token rejection.
- `packages/shadow-service/src/index.test.ts` — tenant isolation, bounded search, duplicate identity, freshness/conflict reconciliation, workflow/ingestion pagination, and manifest/inventory consistency.
- `packages/shadow-persistence/src/index.test.ts` — schema-v2-to-v7 migration/backfill, storage-enforced ledger/media immutability, canonical normalized inventory/evidence projection, categorical ingestion runs, media import conflict protection, immutable identity, observed workflow/sync/missing-item events, idempotency, cursor/replay protection, and close/reopen durability.
- `packages/source-ingestion/src/index.test.ts` — fail-closed blocker policy, explicit review import, source/tenant mismatch, cancellation, redacted source failure, and classified import failure.
- `packages/spin-viewer/src/spin.test.ts` — wrapped frames and drag-to-frame conversion.
- `packages/readiness-audit/src/index.test.ts` — query-only SQLite, local-only GET/HEAD, credential redaction, permission non-healing, schema privacy, and non-loopback refusal.
- `apps/api/src/app.test.ts` — read scope, ETags, workflow/ingestion/media reads, contract index, and rejection of POST/PUT/PATCH/DELETE.
- `apps/studio/src/data/inventorySource.test.ts` — local/API sources, four-envelope runtime validation, revision/cursor agreement, forbidden-field rejection, in-flight deduplication, and explicit refresh.
- `apps/studio/src/App.test.tsx` — synthetic workspace, media evidence/readiness/fallback behavior, search, evidence-based issues queue, readiness safety, shopper context, integration diagnostics, local inquiry focus, and keyboard behavior.

## Documentation index

- [Architecture](architecture.md)
- [Next production slice](next-production-slice.md)
- [Repository overview](../README.md)
- [Shared Codex/Claude operating contract](../AGENTS.md)
- [Generated architecture graph](../graphify-out/GRAPH_REPORT.md) and [interactive graph](../graphify-out/graph.html)
- Clean-room research index: `/Users/ansonmaddox/projects/cloudpano-cleanroom-analysis/README.md`
- Dykes pilot contract: `/Users/ansonmaddox/projects/cloudpano-cleanroom-analysis/docs/dykes-motors-pilot.md`
- Application contracts: `/Users/ansonmaddox/projects/cloudpano-cleanroom-analysis/docs/application-contracts.md`

## Generated visual QA artifacts

Browser screenshots are intentionally ignored by Git and written beneath `output/playwright/`. They are local QA evidence, not product assets.
