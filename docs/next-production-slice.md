# Next production slice: Dykes shadow pilot

> Historical research plan: this document describes the retained synthetic inventory/shadow-service work, not the current 360 Studio production handoff. For the active client product, use [Client import and handoff](client-handoff.md) and [Avirasphere Studio capability matrix](studio-parity-matrix.md).

## 2026-10-30 maintenance status

- `Quality` CI was red from 2026-10-06: high-severity `npm audit` findings (vite/launch-editor, sharp, undici, source-map-js) plus an intermittent snapshot-history ordering test. Both are fixed on branch `finish/2026-10-30`; `npm run check`, `check:redirect` and `npm audit --audit-level=high` pass on Node 24.
- The phone top bar now keeps Create and Studio access visible below 760px.
- Local end-to-end run (media API + Studio, synthetic panorama only): create, upload, edit, publish, public viewer (desktop and 390px), view analytics and viewer lead capture all passed.
- Production (`studio.avirasphere.com`) still runs the 2026-08-02 build from `/opt/avirasphere-media-platform`, which is not a git checkout and predates PRs #5 and #6. Next safe action: merge this branch, then rebuild `studio` and `media-api` from a clean checkout of `main` with the operator's approval.

## Outcome

Replace synthetic fixture reads with a controlled, read-only shadow feed for a small Dykes inventory cohort while keeping every production mutation disabled. The existing Dykes vehicle page and still gallery remain authoritative and unchanged.

## Entry gates

Do not begin production connection work until the operator supplies or confirms:

1. the authoritative Dykes inventory source and its schema owner;
2. the current Dykes website repository, deployment owner, and rollback path;
3. the approved authentication, hosting, object storage, and secret-management boundaries;
4. the CRM/inquiry destination owner and data-retention rules;
5. approved Dykes/Avirasphere brand assets and accessibility requirements; and
6. one explicitly approved test vehicle or a fully synthetic media fixture.

No browser session, local download, or existing login should be treated as production integration authority by itself.

## Foundation status

Completed locally with synthetic data:

- dealer-neutral repository and tenant-scoped read service;
- duplicate stock/VIN, invalid identity, stale-source, and source-conflict reconciliation;
- localhost-only GET/HEAD API with ETags and machine-readable OpenAPI contract;
- unconditional rejection of POST, PUT, PATCH, and DELETE;
- versioned disposable SQLite migrations, atomic current snapshot, immutable history and import audit events;
- storage-level UPDATE/DELETE rejection for history, import audit, and workflow observation ledgers;
- owner-only local database, WAL, shared-memory, and gateway-token file permissions;
- fail-closed SQLite structural and foreign-key integrity checks before API startup;
- normalized, indexed inventory projection with migration backfill and atomic replacement;
- normalized, ordered quality-finding and publish-check child projections with migration backfill;
- append-only source-observation events for inventory appearance, workflow/sync changes, and missing records, without inferring a sold transition;
- storage-immutable categorical ingestion-run evidence with atomic success recording and no raw upstream exception retention;
- strict synthetic media-manifest contracts for original frames, processed frames, poster, and still gallery, with no fabricated storage/delivery fields;
- schema-v7 normalized current media evidence with immutable revision/asset rows, idempotent hash conflict protection, and close/reopen durability;
- shared manifest-driven delivery selection with spin, gallery, poster, and explicit unavailable outcomes; pending/failed evidence is never rendered as ready;
- rejection of implicit stock/VIN changes behind an existing internal item ID;
- tenant-scoped GET/HEAD observation reads with bounded opaque-cursor pagination and optional item filtering;
- tenant-scoped GET/HEAD ingestion-run reads with bounded opaque-cursor pagination and outcome filtering;
- tenant-scoped GET/HEAD current media-manifest reads;
- idempotent bootstrap plus cursor-payload conflict and superseded-cursor replay rejection;
- private localhost gateway token, constant-time verification, and server-injected synthetic tenant/role scope;
- read-only source-adapter contract with source/tenant provenance gates, cancellation, fail-closed blocker policy, and idempotent persistence handoff;
- strict four-envelope runtime validation, inventory/reconciliation/successful-ingestion cursor agreement, and manifest/item revision agreement in Dealer Studio; and
- one shared four-envelope verifier used by Dealer Studio and the independent auditor;
- a redacted `npm run readiness` audit covering the seven-route OpenAPI, production bundle, owner-only files, query-only schema-v7 SQLite, immutable triggers, current projections, and loopback GET/HEAD behavior without remediation; and
- an opt-in `npm run readiness:rendered` staging smoke check that uses Firecrawl only with an exact HTTPS staging-host allowlist, a secret API token, and rendered read-only boundary markers; and
- API failure/retry behavior that never renders an unverified replacement;
- explicit read-only refresh that preserves the last verified snapshot when any envelope fails validation.
- local preview of operator-selected panoramas, photos, and videos, with bounded MIME/size/count validation.
- authenticated VPS ingestion for stitched equirectangular JPEGs, flat JPEG/PNG images, and MP4/MOV vehicle spins; immutable filesystem source preservation; generated web/spin derivatives; inventory-linked public metadata; and interactive share/embed URLs.
- optional, explicitly confirmed Google Street View OAuth/Places/resumable-publication integration for eligible hosted panoramas; workflow, authoritative inventory, CRM, and dealer-website mutations remain absent.

Still required before any Dykes connection:

- production user/service authentication and server-derived tenant authorization;
- approved infrastructure and secret-management boundaries.
- production object storage, resumable/multipart source upload into Avirasphere, signed/private delivery where required, retention/backup policy, and a separately privacy-reviewed public manifest contract. Google's outbound Street View upload is resumable, but the current VPS filesystem ingestion service remains a staging proof.
- deployment-owned HTML CSP, TLS/HSTS, cache, and edge-header policy tested against the chosen host.
- a named operator review of the readiness report plus the separately owned identity, source, media, command/publish, staging, monitoring, backup, and rollback gates; the auditor never grants deployment permission.

## Stage 1 — service foundation

- Replace local shadow-API scope headers with authenticated API/BFF identity and server-derived tenant authorization. The separate tour media API already has an account-scoped OIDC session boundary.
- Keep source observations—including the normalized finding/publish-check/synthetic-media read models—distinct from operator commands, then add authoritative workflow-command, media-asset, processing-job, and public-revision storage with an explicit production evidence lifecycle.
- Use immutable source object keys and versioned derivative manifests.
- Add externally supplied idempotency/correlation keys, extend structured audit to future command/job boundaries, and design retries with limits plus dead-letter handling.
- Keep the current contracts package as the UI boundary; map API records into it explicitly.

Exit: synthetic end-to-end tests pass against disposable storage and a disposable tenant. No Dykes data or public route is touched.

## Stage 2 — read-only Dykes shadow import

- Build one source adapter with a documented stock/VIN identity rule.
- Import a bounded cohort without writing back to Dykes.
- Detect deletions, sold states, conflicts, stale data, and duplicate identities.
- Compare adapter output to the authoritative source and expose reconciliation health in Dealer Studio.
- Redact private source fields before logs, analytics, or fixtures.

Exit: repeated imports are idempotent, identity conflicts block downstream delivery, and reconciliation is operator-readable.

## Stage 3 — disposable media processing

- Upload only approved test media through a resumable path.
- Preserve originals, generate posters/stills/frame derivatives, and record exact tool/config versions.
- Run frame count, checksum, loop, coverage, exposure, and public-manifest privacy gates.
- Prove retry, resume, job timeout, dead-letter, and last-known-good behavior.

Exit: an approved test item can reach `ready`; a blocker cannot.

## Stage 4 — read-only viewer integration

- Serve immutable public manifests and assets from a production-shaped but isolated origin.
- Add the viewer to a non-public Dykes preview or staging vehicle page.
- Preserve the existing gallery and primary CTA as immediate fallback.
- Verify keyboard, touch, reduced-motion, slow-network, missing-frame, CSP, and mobile behavior.
- Confirm canonical URLs and analytics do not expose private identifiers.

Exit: disabling one integration flag restores the untouched existing page immediately.

## Stage 5 — controlled publish authorization

Publishing remains blocked until an operator separately authorizes production mutations and the team proves:

- role-based human approval;
- immutable revision creation;
- last-known-good pointer rollback;
- idempotent website/feed projection;
- alerting and an owned incident runbook;
- a tested kill switch; and
- Dykes acceptance of the exact vehicle, page, and release window.

## Current blockers

- No authoritative Dykes source contract is connected.
- No Dykes website repository or embed owner is present in this workspace.
- A local synthetic read API and disposable snapshot database exist; the VPS panorama service has an account-scoped OIDC boundary but remains isolated staging storage, not a production database, queue, or object store.
- Uploaded sources are password-protected and derivatives have public URLs, but there is no CDN, backup/retention policy, resumable inbound source upload, moderation, or production signed-delivery model yet.
- No approved real vehicle media has been imported.
- Tour Studio proves account-scoped panorama/image/spin creation, immutable publication, and separately authorized per-account Google Street View submission. Production promotion still requires Vendor Center identity registration, object storage, resumable inbound ingestion, durable processing jobs, moderation, backup, and retention policy.
- No authoritative Dykes workflow, inventory, CRM, or dealer-website mutation authorization has been granted by this implementation work; Google publication authority is separately provided by the connected Google account and reconfirmed per request.
- The current reconciliation contains deliberate synthetic stale/conflict blockers and is test evidence only; a separately authorized Dykes shadow cohort must reconcile healthy before promotion.

Until those blockers are resolved, this repository should remain a synthetic product and interaction foundation.

## Rendered staging smoke setup

The manually dispatched `Rendered staging smoke` workflow never deploys, starts services, or sends mutations. Before enabling it, create the protected `staging` environment and configure these values there:

- `AVIRASPHERE_STAGING_URL` — exact HTTPS URL of the isolated synthetic staging Studio;
- `AVIRASPHERE_STAGING_ALLOWED_HOST` — exact hostname from that URL;
- `FIRECRAWL_API_URL` — HTTPS base URL for the Firecrawl service; and
- `FIRECRAWL_API_TOKEN` — secret token with scrape-only access.

It waits for the rendered page, requires the verified inventory/workflow/read-only markers, and fails on the loading shell or a visible error state. It is acceptance evidence for the isolated synthetic stage only, not production approval.

Run `npm run readiness:rendered:preflight` first to validate the supplied HTTPS URLs, exact hostname match, and token presence without making any network request or printing configuration values.

The baseline `Quality` workflow independently runs type checks, unit tests, the production client build, and a high-severity dependency audit on pull requests, changes to `main`, manual dispatch, and a daily schedule. It has no deployment credentials and cannot access the staging environment.
