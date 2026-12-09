# Application index and sitemap

Last updated: 2026-12-09.

This is the canonical index for the implementation workspace and its retained research, test, deployment, and handoff material.

## Runtime route sitemap

| Route | Surface | Primary actions | Production mutation |
| --- | --- | --- | --- |
| `/` | Studio dashboard | review real metrics; create, search, filter, sort, collect, share, clone, archive, or restore tours | Account-scoped tour, collection, archive, and restore mutations |
| `/studio/{tourId}` | Tour Studio | add/reorder/rename panoramas, car spins, and images; set views and north points; add link/infospots; configure, preview, host, and publish to Google | Authenticated draft saves, hosted revisions, and explicitly confirmed Google publication |
| `/tour/{tourId}?preview=1` | Draft preview | test the current scene order, camera, hotspots, and viewer settings | None |
| `/tour/{tourId}` | Public tour viewer | navigate scenes/hotspots, enter fullscreen, share, and submit an enabled lead form | One session view event and optional durable lead; reads active immutable revision |
| `/tour/{tourId}?embed=1` | Website viewer | embedded scene/hotspot interaction and optional lead form | One session view event and optional durable lead; reads active immutable revision |
| `/pano/{panoramaId}` | Legacy public panorama | preserve previously issued one-scene links | None |
| `/partner` | Avirasphere Account Partner (Canary) | account-isolated AI partner chat, goal entry, owned-tool adoption, cited competitor view, advisory expansion, no-send human handoff | Account-scoped goals, session history, recorded no-send handoffs, metadata-only audit receipts |

The Vite/Nginx history fallback serves all UI paths. Media upload, draft editing, cloning, archiving, hosted publication, Google OAuth, and Google Street View publication are explicit authenticated actions against the separate media API.

The production stack is defined in `deploy/` and served at `https://studio.avirasphere.com/` by default. Domain, branding, storage paths, and command-center integrations are environment-configurable for client forks. Nginx provides SPA fallback, immutable hashed-asset caching, CSP, HSTS, capability denial, and no-store HTML. Dashboard/editor routes use the Business Center frame policy; public viewer embed routes use the broader public embed policy. Traefik routes `/api/v1/auth*`, `/api/v1/media*`, and `/media/*` to the persistent media service.

## VPS tour API route sitemap

| Method and route | Purpose | Mutation |
| --- | --- | --- |
| `GET /api/v1/auth/session` | report access-key or OIDC mode and the verified CRM principal | None |
| `GET /api/v1/auth/login` | begin an account-bound Authorization Code + PKCE login | Short-lived signed transaction cookie |
| `GET /api/v1/auth/callback` | verify state, nonce, issuer, audience, signature, and account claim | Signed HttpOnly Studio session |
| `POST /api/v1/auth/logout` | clear the Studio session | Session removal |
| `GET /api/v1/media/tours?includeArchived=1` | list account-owned active and optional archived tour records | None |
| `POST /api/v1/media/tours` | create an authenticated tour draft | Draft create |
| `GET /api/v1/media/tours/:tourId` | read the current tour draft | None |
| `PATCH /api/v1/media/tours/:tourId` | save title, scene order, views, north points, hotspots, and viewer settings | Authenticated draft mutation |
| `DELETE /api/v1/media/tours/:tourId` | archive the dashboard record without erasing source/revision files | Authenticated recoverable archive |
| `POST /api/v1/media/tours/:tourId/restore` | restore an account-owned tour from the Recycle Bin | Authenticated archive reversal |
| `POST /api/v1/media/tours/:tourId/scenes` | validate, preserve, derive, and append a stitched panorama, MP4/MOV car spin, or flat JPEG/PNG image | Authenticated scene create |
| `POST /api/v1/media/tours/:tourId/publish` | validate links and write a new immutable active revision | Authenticated immutable revision create |
| `GET /api/v1/media/tours/:tourId/public` | read only the active published revision | None |
| `POST /api/v1/media/tours/:tourId/clone` | create a draft clone using preserved immutable scene assets | Authenticated draft create |
| `GET /api/v1/media/analytics` | read aggregate and per-tour public viewer counts | Account-scoped read |
| `POST /api/v1/media/tours/:tourId/views` | record a published-tour viewer session | Public bounded event mutation |
| `GET/POST /api/v1/media/tours/:tourId/leads` | list private captured requests or store a public request and optional webhook delivery result | Account-scoped read / public bounded lead create |
| `GET/POST /api/v1/media/collections` | list or create account-scoped tour collections | Account-scoped read/create |
| `PATCH/DELETE /api/v1/media/collections/:collectionId` | replace membership/rename or delete the collection only | Account-scoped mutation |
| `GET /api/v1/media/google/status` | report server configuration, OAuth connection, redirect URI, and scope without exposing credentials | Authenticated read |
| `POST /api/v1/media/google/oauth/start` | issue a short-lived state-bound Google authorization URL | Authenticated OAuth start |
| `GET /api/v1/media/google/oauth/callback` | exchange the authorization code and encrypt stored refresh credentials | State-bound OAuth callback |
| `DELETE /api/v1/media/google/oauth` | disconnect the stored Google account | Authenticated credential removal |
| `POST /api/v1/media/google/places` | search Google Places for the publication target | Authenticated external read |
| `POST /api/v1/media/tours/:tourId/google/publish` | resumably upload eligible panoramas and write place, pose, heading, and tour connections | Authenticated, explicitly confirmed external publication |
| `GET /media/tours/:tourId/:sceneId/preview.{jpg,png}` | deliver an immutable panorama/image/spin-poster derivative | None |
| `GET /media/tours/:tourId/:sceneId/frames/frame-NNN.jpg` | deliver one immutable vehicle-spin frame | None |
| `GET /media/tours/:tourId/:sceneId/source.{jpg,png,mp4,mov}` | retrieve a preserved original with byte-range support | Authenticated read |
| `GET/POST /api/v1/media/panoramas` | backward-compatible legacy one-scene records | Legacy create/read |
| `GET /api/v1/partner/context` | read typed synthetic account context, goals, owned tools, cited competitors, advisory expansion candidates, and recorded handoffs | Authenticated account-scoped read |
| `POST /api/v1/partner/goals` | add an explicit operator goal for the authenticated account | Authenticated account-scoped goal create |
| `GET /api/v1/partner/sessions` | list session summaries for the authenticated account | Authenticated account-scoped read |
| `GET /api/v1/partner/sessions/:sessionId` | read one account-isolated conversation session | Authenticated account-scoped read |
| `POST /api/v1/partner/chat` | process an idempotent partner chat turn with mandatory AI disclosure, commercial/outbound no-send handoff gates, and metadata-only audit receipt | Authenticated account-scoped session/handoff/audit write (zero external sends) |

Published revision files and source media are never mutated. In CRM mode, verified account identity scopes draft reads, writes, clones, archives, and Google credentials. The optional Studio bearer key and Google credentials are held only in the VPS deployment environment; neither is bundled into the client or returned by the API. Google refresh credentials are encrypted at rest. The machine-readable contract is [`apps/media-api/openapi.json`](../apps/media-api/openapi.json).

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
| `@avirasphere/dealer-studio` | `apps/studio/src/main.tsx` | My Tours, mixed panorama/spin/image Studio, public viewer, Google publication, sharing, and legacy-link compatibility |
| `@avirasphere/shadow-api` | `apps/api/src/server.ts` | localhost HTTP read adapter and mutation rejection |
| `@avirasphere/media-api` | `apps/media-api/src/server.ts` | authenticated tour drafts, panorama/image validation, FFmpeg spin processing, immutable revisions, Google Street View publication, and public delivery |
| `@avirasphere/contracts` | `packages/contracts/src/index.ts` | strict inventory/media evidence types, workflow labels, queue logic, publish gate |
| `@avirasphere/local-read-auth` | `packages/local-read-auth/src/index.ts` | owner-only local token creation and constant-time bearer verification |
| `@avirasphere/synthetic-data` | `packages/synthetic-data/src/index.ts` | isolated invented inventory fixture and source metadata |
| `@avirasphere/shadow-service` | `packages/shadow-service/src/index.ts` | tenant-scoped reads, repository boundary, reconciliation |
| `@avirasphere/shadow-persistence` | `packages/shadow-persistence/src/index.ts` | SQLite migrations, current snapshot, normalized inventory/media projections, immutable provenance/workflow/ingestion/media-revision ledgers |
| `@avirasphere/source-ingestion` | `packages/source-ingestion/src/index.ts` | read-only adapter contract, provenance/policy gates, idempotent import orchestration, redacted outcome recording |
| `@avirasphere/spin-viewer` | `packages/spin-viewer/src/index.ts` | reusable real image-sequence spin interaction, preloading, controls, and frame math |
| `@avirasphere/readiness-audit` | `packages/readiness-audit/src/index.ts` | non-mutating OpenAPI/build/filesystem/SQLite/live-read evidence and exact predeployment actions |

## Domain and workflow index

The Studio entry point no longer imports the synthetic inventory workflow described below. The retained shadow packages remain isolated research/test infrastructure and are excluded from the production browser bundle. The active panorama-tour contract is documented in [360 Studio behavior map](studio-behavior-map.md).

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
- `apps/studio/src/App.test.tsx` — dashboard shell, formats, CRM session, creation, collections, analytics, Recycle Bin restore, editor controls, Lead Gen, publishing, sharing, and public viewer behavior.
- `apps/studio/src/components/panoControls.test.ts` — FOV bounds, FOV-aware drag sensitivity, wheel normalization, pinch zoom, damping, and smoothing.
- `apps/media-api/src/app.test.ts` — OIDC login and tenant isolation, account collections, access-key authentication, media validation, real spin delivery, analytics, leads/webhook delivery, immutable revisions, Google publication, cloning, archive/restore, and legacy compatibility.
- `apps/media-api/src/accountPartner.test.ts` — Account Partner tenant isolation, anti-injection disclosure, commercial/outbound no-send handoff gates, cited competitor vs `DATA_UNAVAILABLE`, verified owned tools, `advisory_only` expansion, redaction, idempotent `messageId`, and Business Center framing/context-free checks.
- `apps/media-api/src/accountPartner.r2.test.ts` — r2 regressions for opaque server session IDs, strict non-PII `messageId` + one-way `messageIdDigest`, first-turn lost-response retry, parallel duplicate serialization, durable persistence-failure recovery, and fail-closed corrupt JSON preservation.
- `apps/media-api/src/accountPartner.r3.test.ts` — r3 regressions for credential-assignment redaction (`password=`, `authorization=`, `secret=`, `api_key:`), ownership/fencing-safe cross-process account locking (no live-lock age stealing), interrupted/partial `audit.jsonl` append recovery from pending commit, deep cross-field persisted schema validation, and ordinary cost/how-much commercial handoffs.
- `apps/media-api/src/accountPartner.r4.test.ts` — r4 regressions for env/prefixed credential-assignment redaction (`AWS_SECRET_ACCESS_KEY`, `GOOGLE_API_KEY`, `DATABASE_PASSWORD`, `*_TOKEN`/`*_SECRET`/`*_PASSWORD`/`*_KEY`) without prose over-redaction, and cross-field top-level vs nested `handoff`/`auditReceipt` commit consistency (no session/audit claiming a handoff absent from `handoffs.json`).
- `apps/media-api/src/accountPartner.r5.test.ts` — r5 regressions for credential-bearing connection-string assignments (`DATABASE_URL`, `DB_URL`, `REDIS_URL`, `MONGO_URI`, `*_URL`/`*_URI`) and userinfo URIs across response, handoff, session, commit, and audit while preserving ordinary public URLs and prose.
- `apps/studio/src/components/AccountPartner.test.tsx` — embedded `/partner` OIDC fail-closed boundary, mandatory AI disclosure banner, light/dark toggle, goal creation, mode selection, and human handoff rendering.
- `packages/local-read-auth/src/index.test.ts` — private file mode, idempotent generation, malformed/different token rejection.
- `packages/shadow-service/src/index.test.ts` — tenant isolation, bounded search, duplicate identity, freshness/conflict reconciliation, workflow/ingestion pagination, and manifest/inventory consistency.
- `packages/shadow-persistence/src/index.test.ts` — schema-v2-to-v7 migration/backfill, storage-enforced ledger/media immutability, canonical normalized inventory/evidence projection, categorical ingestion runs, media import conflict protection, immutable identity, observed workflow/sync/missing-item events, idempotency, cursor/replay protection, and close/reopen durability.
- `packages/source-ingestion/src/index.test.ts` — fail-closed blocker policy, explicit review import, source/tenant mismatch, cancellation, redacted source failure, and classified import failure.
- `packages/spin-viewer/src/spin.test.ts` — wrapped frames and drag-to-frame conversion.
- `packages/readiness-audit/src/index.test.ts` — query-only SQLite, local-only GET/HEAD, credential redaction, permission non-healing, schema privacy, and non-loopback refusal.
- `apps/api/src/app.test.ts` — read scope, ETags, workflow/ingestion/media reads, contract index, and rejection of POST/PUT/PATCH/DELETE.
- `apps/studio/src/data/inventorySource.test.ts` — local/API sources, four-envelope runtime validation, revision/cursor agreement, forbidden-field rejection, in-flight deduplication, and explicit refresh.

## Documentation index

- [Architecture](architecture.md)
- [Client import and handoff](client-handoff.md)
- [Brand and creative assets](brand-assets.md)
- [Business Center SSO and project setup](business-center-sso.md)
- [Avirasphere Account Partner canary contract, threat model, and schemas](ACCOUNT_PARTNER_CONTRACT.md)
- [Avirasphere Account Partner synthetic static preview](account-partner-preview.html)
- [Avirasphere Account Partner exact-hash review packet](../REVIEW_PACKET.md)
- [360 Studio behavior map](studio-behavior-map.md)
- [Avirasphere Studio capability matrix](studio-parity-matrix.md)
- [360 Studio surface audit](studio-surface-audit.md)
- [Next production slice](next-production-slice.md)
- [Repository overview](../README.md)
- [Shared Codex/Claude operating contract](../AGENTS.md)
- [Generated architecture graph](../graphify-out/GRAPH_REPORT.md) and [interactive graph](../graphify-out/graph.html)

## Product visuals

Current, PII-free product visuals used by the repository overview are committed beneath `apps/studio/public/marketing/`. Dimensions, intended uses, and replacement guidance are documented in [Brand and creative assets](brand-assets.md). Transient browser QA artifacts remain outside the product source.
