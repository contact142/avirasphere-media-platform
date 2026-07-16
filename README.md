# Avirasphere dealer media platform

An original, clean-room application foundation for inventory-bound vehicle media. The first vertical slice is a Dykes Motors synthetic pilot with an operator studio, publish-readiness review, reusable 360 spin viewer, still-photo fallback, and product-bound shopper inquiry demo.

This repository is intentionally separate from the Avirasphere marketing site. It can evolve, deploy, and roll back without coupling dealer operations to public-site releases.

## Safety status

The current build is local and synthetic only:

- nine invented inventory records use `SYN-*` stock numbers and `TEST*` VINs;
- vehicle visuals are procedurally drawn and contain no customer or competitor media;
- publish controls cannot create a live revision;
- the inquiry form sends and stores nothing;
- the optional shadow API binds to `127.0.0.1`, accepts only GET/HEAD, and rejects every mutation method;
- the readiness auditor opens SQLite with `readonly` plus `query_only`, targets loopback HTTP only, sends GET/HEAD only, never repairs state, and always reports production deployment as blocked;
- local UI/API responses deny sensitive browser capabilities and framing; API JSON uses a deny-all CSP, and production builds emit no source maps;
- the ignored `var/shadow.sqlite` database and its WAL/shared-memory sidecars are forced to owner-only permissions and contain synthetic snapshots, normalized media-manifest evidence, and append-only local provenance only;
- the ignored `var/dev-read-token` is generated with owner-only permissions and injected by the Vite gateway, never shipped to browser code;
- no Dykes inventory, CRM, website, storage, worker, or production API is connected.

## Application routes

| Route | Purpose | Current data boundary |
| --- | --- | --- |
| `/` | Dealer Studio inventory, queues, review, QA, and release readiness | Verified local fixture or localhost shadow API snapshot |
| `/viewer/synthetic` | Dykes-branded shopper spin, photos, details, and inquiry demo | Selected synthetic fixture only |

See the full [application index and route map](docs/INDEX.md).

## Run locally

Requires a current Node.js release and npm.

```bash
npm install
npm run dev
```

Then open `http://127.0.0.1:5173/`. To validate the complete workspace:

```bash
npm run check
```

`check` runs TypeScript validation, unit/component tests, and a production Vite build. `npm run preview` serves the built application without changing any external system.

To exercise the same fixtures through the local HTTP boundary, use two terminals:

```bash
npm run start:api
```

```bash
VITE_SHADOW_API_ENABLED=true npm run dev
```

The UI proxies `/api` to `127.0.0.1:5174`. That server-side gateway removes browser-supplied authority headers, injects the fixed synthetic tenant/role, and authenticates to the API with a generated owner-only token. This is a trustworthy local service boundary, not the production user identity model.

With the API running and a current production build present, run the independent local readiness evidence pass:

```bash
npm run readiness
```

It prints a redacted JSON report, changes nothing, and exits nonzero when a local invariant fails. `npm run readiness -- --static-only` skips HTTP and labels the result `partial`; neither mode authorizes deployment.

## Workspace

- `apps/studio` — Dealer Studio and synthetic public viewer.
- `apps/api` — localhost-only GET/HEAD shadow API and [OpenAPI contract](apps/api/openapi.json).
- `packages/contracts` — shared inventory/media-manifest contracts, filtering, publish gates, and next-action logic.
- `packages/local-read-auth` — private localhost gateway-token creation and constant-time verification.
- `packages/synthetic-data` — invented Dykes fixture records and source provenance.
- `packages/shadow-service` — tenant scope, repository interface, reconciliation, and read models.
- `packages/shadow-persistence` — versioned SQLite migrations, atomic current snapshot, normalized inventory/finding/publish-check/media projections, immutable revision/history/import audit, append-only workflow observations, and immutable ingestion-run evidence.
- `packages/source-ingestion` — read-only adapter contract, tenant/source provenance gates, cancellation, reconciliation policy, idempotent persistence handoff, and redacted outcome classification.
- `packages/spin-viewer` — reusable pointer, keyboard, button, and scrubber-driven image-sequence viewer.
- `packages/readiness-audit` — independent OpenAPI/build/file-mode/query-only-SQLite/loopback-HTTP evidence with categorical risks and operator actions; no remediation or deployment authority.
- `docs/architecture.md` — deployment boundary, invariants, and future service seams.
- `docs/next-production-slice.md` — exact gated path from this fixture to a Dykes shadow pilot.
- `docs/INDEX.md` — route, package, workflow, and evidence sitemap.

## Product foundation delivered

- Inventory-first queues for capture, processing, review, readiness, live media, and issues; the issues queue includes failed, source-conflicted, and quality-blocked records exactly once.
- Search across stock number, VIN, vehicle details, color, and assignee.
- Original-versus-processed derivative review with immutable-source messaging.
- Explicit QA findings and publish checks, including blocker handling.
- Tenant-scoped read service with duplicate stock/VIN detection, source freshness/conflict reporting, and deterministic reconciliation.
- Operator-readable integration-health report with source provenance, newest categorical ingestion outcome, and exact warning/blocker evidence, but no repair or write controls.
- Strict per-item synthetic media-revision evidence for original frames, processed frames, poster fallback, and still gallery, shown in operator review and shopper preview without inventing storage locators or delivery claims.
- Manifest-driven preview gating: only `ready` evidence renders, with deterministic spin → gallery → poster → unavailable behavior and no synthesized success state for pending/failed media.
- Runtime validation and cursor matching before external inventory can render.
- API-unavailable boundary with safe retry and no stale-data substitution.
- Explicit GET-only snapshot refresh revalidates inventory, reconciliation, the newest redacted ingestion run, and current media manifests together and retains the previous verified snapshot on any envelope failure.
- Shared four-envelope verification now serves both Dealer Studio and the independent readiness auditor, preventing tenant/cursor/ingestion/media consistency rules from drifting between consumers.
- A redacted read-only readiness command proves the reviewed local OpenAPI, build, permission, schema-v7, integrity, immutable-trigger, projection, GET/HEAD, and secret-boundary facts while preserving explicit production blockers.
- Durable synthetic restart behavior with cursor hashing, idempotent seed import, cursor-conflict rejection, and replay protection.
- Startup runs SQLite `quick_check` and `foreign_key_check`; integrity failure closes storage and prevents the API from listening.
- Browser authority stripping: tenant, role, subject, and bearer identity are injected only by the localhost gateway.
- Source ingestion fails closed on blocked reconciliation by default; the deliberately conflicted fixture requires an explicit review-only policy.
- Schema v7 maintains indexed tenant/stock/VIN/state, quality-finding, publish-check, and current media-manifest projections plus append-only workflow/sync/missing-item observations while immutable JSON snapshots remain the inventory provenance record. Schema v4 SQLite triggers reject UPDATE/DELETE against history, import audit, and workflow ledgers; schema v6 protects the categorical ingestion-run ledger; schema v7 protects normalized media revisions and asset evidence while allowing only the current-item pointer to advance. Missing inventory is never inferred to be sold, and an existing item ID cannot silently change stock/VIN identity.
- Tenant-scoped GET/HEAD access to the observation ledger supports bounded opaque-cursor pagination and item filtering without exposing any command or mutation route.
- Tenant-scoped GET/HEAD ingestion-run reads support bounded opaque-cursor pagination and outcome filtering. They expose counts and categorical error codes, never raw upstream exceptions or payloads.
- Tenant-scoped GET/HEAD media-manifest reads expose validated synthetic metadata only. Object keys, URLs, checksums, byte counts, credentials, and production-media claims are absent by design.
- Responsive Dealer Studio, mobile navigation, and Dykes shopper experience.
- Accessible spin controls, disabled-state-aware media tabs, focus-restoring dialogs, Escape-dismissable mobile navigation, reduced-motion handling, and manifest-driven still/poster/unavailable fallback.
- Tests for domain transitions, filtering, spin math, publish safety, viewer context, and lead-demo boundaries.

## Evidence lineage

Behavioral requirements came from the clean-room evidence workspace at `/Users/ansonmaddox/projects/cloudpano-cleanroom-analysis`. No vendor source, copy, layout, brand assets, private media, credentials, or authenticated data was transferred into this implementation.

The next safe move is a production identity/authentication design and authoritative workflow-command, object-media, job, and public-revision storage. The normalized finding/publish-check/media-manifest projections remain synthetic observation evidence only. That foundation is followed by the separately authorized Dykes read-only adapter described in [next-production-slice.md](docs/next-production-slice.md)—not a production deployment.
