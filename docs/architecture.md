# Architecture boundary

## Decision

The dealer media product is an independent application workspace. It does not live inside `/Users/ansonmaddox/tmp/site-redesign/avirasphere-v2`, whose current responsibility is the Avirasphere marketing experience.

The separation protects four operational needs:

- Dealer Studio releases cannot break the marketing site.
- A marketing release cannot interrupt capture, review, or viewer delivery.
- The shopper viewer can be embedded and rolled back independently.
- Future workers, storage, authentication, and dealer adapters can use narrower production credentials than a public website.

## Current dependency shape

```text
My Tours dashboard ── GET summaries ─────────────┐
New Tour / Tour Studio ── OIDC session / emergency key ──┼─ media API ── persistent host volume
  ├─ create and save draft metadata              │    ├─ mutable tour draft JSON
  ├─ upload pano, image, or car-spin media        │    ├─ preserved JPEG/PNG/MP4/MOV sources
  ├─ set order, initial views, north, hotspots   │    ├─ immutable previews and spin frames
  ├─ host immutable revision                     │    ├─ immutable revision JSON
  ├─ organize collections / recycle restore      │    ├─ account collection/archive metadata
  └─ configure Lead Gen                          │    └─ private lead records + webhook status
                                                  │
Public viewer / website iframe ── GET active revision and preview assets
  ├─ record one view per browser session ─────────────── analytics event storage
  └─ submit enabled request form ─────────────────────── durable lead + optional command-center webhook

Tour Studio ── explicit confirmation ── Google OAuth + Places + Street View Publish APIs
  └─ resumable pano upload, place/pose/heading metadata, and scene connections

Legacy shadow inventory packages ── local fixture/SQLite/API tests only
                                  └─ no import edge into the Studio entry point
```

The shipped browser surface is tour-focused. `/` renders the visual tour library, `/studio/{id}` renders the mixed panorama/spin/image canvas and scene manager, and `/tour/{id}` renders the public viewer. Inventory queues, reconciliation panels, derivative review, synthetic banners, and lead-demo UI remain in isolated legacy source files but are not imported and are removed from the production bundle by tree shaking.

Tour drafts and published revisions have different persistence semantics. Scene order, labels, viewer settings, and hotspots mutate the draft through an authenticated PATCH. Uploads append preserved scene sources and immutable derivatives; FFprobe and FFmpeg convert bounded MP4/MOV walkarounds into 12–72 public JPEG frames while the source video remains private. Hosted publish validates scene links, writes a new revision file with a unique revision ID, then advances the draft's active-revision pointer. Further draft edits set `hasUnpublishedChanges` without modifying the active public manifest.

Google Street View publication is a distinct external mutation boundary. The VPS exposes its exact configuration/connection status without returning credentials, uses a short-lived state token for OAuth, encrypts refresh credentials with AES-256-GCM, and requires a hosted revision plus a fresh explicit confirmation for every publish request. Only panorama scenes meeting Google's current minimum dimensions are eligible. The service creates an XMP-bearing derivative, starts a resumable upload, recovers from an interrupted transfer by querying Google's received offset, creates each Street View photo with place and pose data, then updates heading and inter-scene connections. Partial photo IDs and statuses remain in the tour record so retrying does not silently discard external state.

The local API binds to `127.0.0.1`, rejects mutation methods before routing, requires matching tenant scope, emits source provenance and `writesEnabled: false`, and exposes a versioned OpenAPI document. Its observation- and ingestion-ledger routes are GET/HEAD-only with bounded opaque-cursor pagination; observations support item filtering and ingestion runs support categorical outcome filtering plus explicit ascending/descending order. A separate GET/HEAD media-manifest route returns only strict synthetic revision and four-class asset evidence, without storage locators or production delivery claims. Dealer Studio validates every inventory item, the full reconciliation report, the newest strict ingestion-run envelope, and the complete current manifest set before rendering. Inventory/reconciliation cursors must agree; when the newest run is successful or unchanged, its cursor must match as well; every manifest revision and public variant must agree with its inventory item. If any response is unavailable, malformed, incomplete, or contradictory, the UI renders a safe retry boundary rather than substituting stale data.

Dealer Studio renders reconciliation as operator-readable evidence: exact stale/conflict issues, source cursor, and bounded counts appear in a keyboard-accessible report with no repair control. The operational issues queue includes failed, source-conflicted, or quality-blocked inventory once; source staleness alone remains a warning.

Media rendering is derived from the validated manifest, not inventory frame counts alone. Operator review requires the selected variant asset to be `ready`. Shopper preview selects the ready public-variant spin, otherwise a ready still gallery, otherwise a ready poster, and finally an explicit unavailable state. This preserves last-known-good/fallback semantics without pretending that pending or failed metadata represents deliverable media.

Refresh is explicit and read-only. Inventory, reconciliation, newest ingestion evidence, and media manifests are fetched together and all four envelopes must pass runtime validation before state is replaced. The ingestion validator rejects unrecognized or extra fields—including raw exception detail—and checks categorical outcome/evidence consistency. The media validator likewise rejects extra fields—including URLs, object keys, or checksums—and requires a one-to-one current item/revision mapping. If refresh fails, Dealer Studio retains the last verified snapshot and presents a retry state rather than clearing or partially updating the workspace.

The complete four-envelope verification is a shared shadow-service contract used by Dealer Studio and the readiness auditor. It checks runtime shape, tenant scope, source/cursor/observation agreement, current record counts, newest successful-ingestion evidence, and one-to-one media revision/public-variant identity before either consumer accepts the read set.

The repository persists only synthetic data in ignored `var/shadow.sqlite`. Schema migrations are versioned; imports atomically update the current snapshot and indexed tenant/stock/VIN/state, ordered quality-finding, and ordered publish-check projections while appending immutable history, import audit, source-observation events, and a successful ingestion-run record. A separate idempotent media import records hash-bound immutable revisions and normalized asset evidence, then advances a replaceable current-item pointer. Payload hashes make a cursor or manifest identity immutable, repeated bootstrap is idempotent, and replay of a superseded snapshot cursor is rejected. Immutable snapshot JSON remains the inventory provenance record; normalized inventory rows are a replaceable read model, while media revision rows remain immutable evidence.

The database, WAL, shared-memory sidecar, and gateway token are forced to owner-only mode `600`. Persistence reapplies and verifies that boundary around creation, migration, import, and close so a permissive process umask cannot expose the local shadow corpus.

Repository initialization runs SQLite `quick_check` and `foreign_key_check` after migrations. Corruption or orphaned projection rows close the database and abort startup before the HTTP server can listen.

The schema-v3 observation ledger records newly seen inventory, source-reported workflow changes, sync-health changes, and disappearance from a later snapshot. Schema v4 enforces immutability inside SQLite by aborting UPDATE or DELETE against snapshot history, import audit, and workflow event tables. Schema v5 moves ordered quality findings and publish checks into foreign-keyed, indexed child projections and backfills them from current immutable snapshots. Schema v6 adds an equally immutable ingestion-run table for `imported`, `unchanged`, `blocked`, `rejected`, `failed`, and `cancelled` outcomes. Schema v7 adds immutable media-revision and asset-evidence tables plus a current pointer; its four allowed classes are original frames, processed frames, poster, and still gallery, and its delivery class is explicitly procedural fixture only. Only bounded counts, dimensions, statuses, provenance IDs/cursors after validation, reconciliation status, and categorical error codes are retained; raw exceptions, rejected snapshot payloads, media object keys, URLs, checksums, and byte claims are excluded. The ledgers and projections do not issue workflow commands or infer that disappearance means `sold`. Reusing an internal item ID with a different stock number or VIN rejects the import before any transaction is committed.

All source adapters implement a read-only interface. Ingestion verifies adapter/source provenance and tenant scope, supports cancellation, computes reconciliation before persistence, and rejects blocked snapshots by default. Every completed attempt appends a redacted outcome; successful/unchanged recording shares the import transaction, and blocked or failed paths store no raw exception text. The current fixture explicitly opts into blocked import because its conflict and stale cases exist to exercise the operator UI; that exception is local and visible in code.

The Vite localhost gateway owns the synthetic scope. It strips any browser-provided bearer, tenant, role, or subject headers and injects its own values plus a generated 256-bit token held in an ignored owner-only file. The API compares that bearer value in constant time, so direct browser authority is rejected. This is service authentication for the local harness, not production user authentication or authorization.

Local UI/preview responses use same-origin isolation, capability denial, no-referrer, nosniff, and anti-framing headers. JSON API responses additionally use `default-src 'none'` and `frame-ancestors 'none'`. Production bundles omit source maps. A final HTML CSP must be authored and verified with the chosen host/CDN rather than copied from the Vite development runtime.

The current production stack has filesystem-backed, account-scoped tour drafts and collections; preserved panorama/image/video sources; immutable previews/spin frames and hosted revisions; recoverable archive/restore; viewer analytics; durable lead capture with optional command-center delivery; optional per-account Google Street View publication; and an OIDC session boundary with an optional emergency bearer credential. The deployment is self-hostable and white-label configurable. Larger installations should still introduce object storage, background processing workers, formal retention/backup automation, observability, and client-owned external-service adapters without weakening these boundaries.

The independent readiness auditor does not narrow that list. It is intentionally a read-only observer: it accepts only an uncredentialed loopback HTTP origin, reads the ignored token only after confirming mode `600`, never includes the value in evidence, scans the built client for a match, opens SQLite with driver `readonly` plus `PRAGMA query_only`, and sends exactly GET/HEAD. Its JSON distinguishes local harness readiness from production deployment authority; `deploymentAllowed` is always false.

## Production service seams

The next stages should preserve these boundaries:

| Boundary | Owns | Must not own |
| --- | --- | --- |
| Dealer Studio | authenticated operator workflows, review, approval requests | public media bytes or dealer website rendering |
| Inventory API | canonical item identity, workflow state, revision references | image processing or CRM-specific payloads |
| Media service | resumable source uploads, immutable originals, derivative manifests | dealer inventory truth |
| Processing workers | normalization, frame QA, thumbnails, posters, retryable jobs | publish approval |
| Publish service | immutable public revision creation and rollback pointer | destructive source replacement |
| Viewer delivery | read-only public manifests, frames, posters, still fallback | operator or inventory mutation |
| Dealer adapters | source import, VDP projection, feed/CRM mapping | shared-domain forks |

## Non-negotiable invariants

1. Dealer plus stock number/VIN mapping is explicit; ambiguous identity blocks delivery.
2. Originals are immutable. Processing creates versioned derivatives.
3. A public revision is immutable after creation; rollback changes only the active pointer.
4. A new revision cannot hide the last known-good gallery or viewer.
5. Publishing requires machine gates plus a configured human approval role.
6. Sold/archived handling never deletes the audit history or source media implicitly.
7. Public manifests contain no private inventory, operator, lead, storage, or credential fields.
8. Every external mutation is idempotent, attributable, and recoverable.

## Tenant model

Dykes Motors is configuration, not a fork. Brand tokens, locations, vehicle categories, source mappings, viewer options, lead destinations, and approval roles belong to tenant configuration. Shared contracts and components must remain dealer-neutral.

## UI/runtime choices in this slice

- React and TypeScript support a compact interactive control plane.
- Vite produces a static client bundle for fast local iteration.
- The spin viewer is a package so Dealer Studio and the public viewer share frame behavior.
- Procedural canvas art makes the fixture reviewable without copying or exposing media.
- Route state is deliberately minimal until a real API and authorization model exist.
- The New Tour and Add Scene flows accept explicitly selected stitched panorama JPEGs, flat JPEG/PNG images, and MP4/MOV vehicle walkarounds. The VPS validates each source before preservation and derivative creation.
- The tour draft persists typed ordered scenes, a start scene, per-scene initial views and north points, spherical link/info hotspots, safe infospot links/styles, scene ribbon visibility, accent, and rotation preference.
- Link creation also writes a return hotspot when the target scene does not already link back.
- Publishing writes a separate immutable revision and advances an active pointer; public reads never consume an in-progress draft.
- Google publication remains separate from hosted publication and requires Google configuration, OAuth connection, an eligible active revision, and explicit operator confirmation.
- The HTTP adapter is deliberately localhost-only and read-only until a trusted authentication and persistence boundary exists.

These choices are a foundation, not authorization to deploy the prototype as a production system.
