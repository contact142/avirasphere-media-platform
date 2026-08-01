# Avirasphere 360 Studio

An original, clean-room interactive-media studio for vehicle inventory. The VPS-hosted product follows the focused CloudPano workflow: visual tour library, multi-image Insta360 upload, real vehicle spins from MP4/MOV walkarounds, scene editing and linking, preview, immutable hosting, Google Street View publication, sharing, and website embeds.

This repository is intentionally separate from the Avirasphere marketing site. It can evolve, deploy, and roll back without coupling dealer operations to public-site releases.

## Safety status

The VPS staging deployment accepts operator-authorized, explicitly selected panorama, vehicle-spin, and flat-image media:

- uploaded sources are operator-owned media and remain isolated from the retained synthetic research packages;
- the media API validates panorama structure and approximately 2:1 geometry, validates flat JPEG/PNG images, and uses FFmpeg to decode bounded MP4/MOV walkarounds into immutable 12–72-frame spin sequences;
- mutable draft metadata is separate from immutable published revision files;
- editing a published tour never mutates the active public revision;
- source retrieval requires an account-scoped Studio session or the emergency bearer credential, while derivatives and published manifests are public by design;
- archive operations remove a tour from the dashboard without erasing preserved sources or revision files;
- the optional legacy shadow API still binds to `127.0.0.1`, accepts only GET/HEAD, and is not imported by the shipped Studio UI;
- the readiness auditor opens SQLite with `readonly` plus `query_only`, targets loopback HTTP only, sends GET/HEAD only, never repairs state, and always reports production deployment as blocked;
- local UI/API responses deny sensitive browser capabilities and framing; API JSON uses a deny-all CSP, and production builds emit no source maps;
- the ignored `var/shadow.sqlite` database and its WAL/shared-memory sidecars are forced to owner-only permissions and contain synthetic snapshots, normalized media-manifest evidence, and append-only local provenance only;
- the ignored `var/dev-read-token` is generated with owner-only permissions and injected by the Vite gateway, never shipped to browser code;
- optional Google publication requires explicit operator confirmation plus a separately authorized, account-scoped Google connection; Business Center identity can be connected without granting any CRM data, dealer-website write, or general processing-worker access.

## Application routes

| Route | Purpose | Current data boundary |
| --- | --- | --- |
| `/` | My Tours card dashboard and New Tour wizard | VPS tour library |
| `/studio/{tourId}` | Mixed panorama, car-spin, and image scene editor | Current mutable draft plus preserved scene media |
| `/tour/{tourId}?preview=1` | Draft viewer preview | Current draft manifest |
| `/tour/{tourId}` | Public interactive 360° tour | Active immutable published revision |
| `/tour/{tourId}?embed=1` | Website iframe viewer | Active immutable published revision |
| `/pano/{id}` | Backward-compatible legacy one-scene viewer | Legacy panorama record |

See the full [application index and route map](docs/INDEX.md).

Business Center account launches, OIDC environment values, tenant migration, trusted framing, and Vendor Center project-template setup are documented in [Business Center SSO and project setup](docs/business-center-sso.md).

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

## VPS staging deployment

The Studio and tour service are built on the Hermes VPS using [`deploy/docker-compose.yml`](deploy/docker-compose.yml). Traefik serves both over HTTPS at `dealer-studio.2-24-84-30.sslip.io`. The media service uses a persistent host volume, accepts verified account-scoped Business Center sessions or an optional VPS-held emergency key for draft mutations, preserves originals, uses FFmpeg for vehicle-spin frame extraction, generates immutable web derivatives, writes immutable publish revisions, and exposes stable public share/embed routes. The identity boundary does not add a CRM data or dealer-website write adapter.

### Google Maps / Street View setup

Google publication stays disabled until these server-only values are configured in the VPS deployment environment:

```dotenv
GOOGLE_CLIENT_ID=your-oauth-client-id
GOOGLE_CLIENT_SECRET=your-oauth-client-secret
GOOGLE_MAPS_API_KEY=your-server-api-key
GOOGLE_REDIRECT_URI=https://dealer-studio.2-24-84-30.sslip.io/api/v1/media/google/oauth/callback
```

Enable the Street View Publish API and Places API (New) in the same Google Cloud project, add the exact redirect URI to the OAuth web client, then use **Publish → Google Street View** in Studio to connect the Google account. Refresh credentials are AES-GCM encrypted on the VPS with a key derived from the Studio server secret. Publishing is available only after the tour has an active hosted revision, and every request requires an explicit confirmation in the dialog.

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

- `apps/studio` — My Tours dashboard, mixed-media editor, real spin/public tour viewer, Google publication flow, share/embed experience, and legacy-viewer compatibility.
- `apps/api` — localhost-only GET/HEAD shadow API and [OpenAPI contract](apps/api/openapi.json).
- `apps/media-api` — VPS tour draft, panorama/image validation, spin processing, immutable revision, Google Street View publication, and public delivery service with an [OpenAPI contract](apps/media-api/openapi.json).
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

- Avirasphere-branded Studio dashboard with account navigation, real project metrics, five creation formats, search/filter/sort, grid/list views, and View, Edit, Share, Clone, and recoverable Delete actions.
- Five-format creation picker for virtual tours, video tours, photo slideshows, vehicle spins, and product spins, connected to the existing two-step title/media flow.
- Authenticated VPS validation for true 2:1 equirectangular JPEGs from Insta360 cameras.
- Real MP4/MOV vehicle spins with bounded FFprobe validation, FFmpeg frame extraction, drag/touch/keyboard/scrubber controls, adjacent-frame preloading, and preserved private source video.
- Preserved originals and immutable panorama, flat-image, and spin-frame derivatives.
- Persistent multi-scene tour drafts with drag ordering and accessible left/right ordering controls.
- Full-canvas WebGL panorama editor with per-scene initial view and north point.
- Spherical scene-link hotspots, advanced information hotspots with safe outbound links/styles, and automatic linkback.
- Tour design settings for accent, auto rotation, and public scene ribbon.
- Draft preview, immutable published revisions, and a stable active-revision pointer.
- Public viewer with scene navigation, hotspot interaction, fullscreen, branded/unbranded variants, and iframe mode.
- Share modal with direct link, embed code, and social actions.
- Google Places target search, OAuth account connection, current Google photo requirements, resumable Street View uploads with interruption recovery, per-scene pose/heading/place metadata, scene connections, and persisted photo/share status.
- Backward compatibility for previously published `/pano/{id}` links.
- Focused tests for creation, true spin delivery, Google configuration gates, multi-scene editing, live-revision stability, linking, publishing, share output, cloning, and archive behavior.

The earlier synthetic inventory/control-plane packages remain isolated research infrastructure. They are not imported by the Studio entry point and therefore are not present in the shipped browser bundle.

## Evidence lineage

Behavioral requirements came from the clean-room evidence workspace at `/Users/ansonmaddox/projects/cloudpano-cleanroom-analysis`. No vendor source, copy, layout, brand assets, private media, credentials, or authenticated data was transferred into this implementation.

The account-scoped Vendasta OIDC identity foundation is implemented, including contextual `account_id` authorization, the required post-login account-access check, verified UserInfo, and the Business Center product navbar. Production activation still requires the Vendor Center client registration and secure deployment of its generated secret. The next infrastructure move is authoritative workflow-command, object-media, durable job, backup, and public-revision storage. The normalized finding/publish-check/media-manifest projections remain synthetic observation evidence only. That foundation is followed by the separately authorized Dykes read-only adapter described in [next-production-slice.md](docs/next-production-slice.md)—not a production deployment.
