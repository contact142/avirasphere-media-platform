<p align="center">
  <img src="apps/studio/public/marketing/avirasphere-github-cover-v2.png" alt="Avirasphere 360 Studio immersive-tour production platform" width="100%">
</p>

<h1 align="center">Avirasphere 360 Studio</h1>

<p align="center">
  Build a panorama tour or vehicle spin, publish a viewer, and embed it on your website.
</p>

<p align="center">
  <a href="https://avirasphere.com"><strong>Website</strong></a>
  ·
  <a href="docs/client-handoff.md"><strong>Client handoff</strong></a>
  ·
  <a href="docs/dealership-website.md"><strong>Dealership website guide</strong></a>
  ·
  <a href="#product-workflow"><strong>Product tour</strong></a>
  ·
  <a href="apps/media-api/openapi.json"><strong>API contract</strong></a>
  ·
  <a href="docs/architecture.md"><strong>Architecture</strong></a>
</p>

<p align="center">
  <a href="https://github.com/contact142/avirasphere-media-platform/actions/workflows/quality.yml">
    <img src="https://github.com/contact142/avirasphere-media-platform/actions/workflows/quality.yml/badge.svg?branch=main" alt="Quality checks">
  </a>
  <img src="https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&logoColor=white" alt="Tested with Node.js 24">
  <img src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white" alt="TypeScript strict mode">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=0B1020" alt="React 19">
  <img src="https://img.shields.io/badge/Three.js-immersive-111111?logo=threedotjs&logoColor=white" alt="Three.js immersive viewer">
  <img src="https://img.shields.io/badge/deployment-self--hosted-6D5EF9" alt="Self-hosted deployment">
</p>

Avirasphere 360 Studio is a self-hosted, white-label production stack for branded property tours, photo experiences, vehicle spins, and product spins. The repository brings the Studio workspace, public viewer, account-scoped media service, deployment configuration, API contract, and handoff documentation together in one import-ready product.

| Production Studio | Client-facing experiences | Ownership and operations |
| --- | --- | --- |
| Upload, validate, order, edit, connect, preview, and publish | Responsive panorama, slideshow, and spin viewers with branded or MLS-safe sharing | Client-controlled source, identity, domain, persistent media, backups, and deployment |

> [!NOTE]
> Direct, context-free visits to the Avirasphere Studio root redirect to [avirasphere.com](https://avirasphere.com). Business Center launches, signed Studio sessions, editor and viewer routes, health checks, authentication, media APIs, and stored media remain available.

<a id="product-workflow"></a>

## One workflow—from capture to insight

<p align="center">
  <img src="apps/studio/public/marketing/avirasphere-workflow-creative.png" alt="Avirasphere workflow from immersive media upload through editing, publishing, analytics, and lead capture" width="100%">
</p>

<p align="center"><sub>Capture and upload → shape the experience → publish, share, and learn</sub></p>

| Capture and create | Direct and publish | Measure and own |
| --- | --- | --- |
| Bring in panoramic scenes, photo sets, vehicle sequences, product imagery, or spin video | Set the initial view and north point, reorder scenes, add scene links and infospots, preview privately, then publish an immutable revision | Share direct, embedded, social, fullscreen, or unbranded links; collect views and leads; keep source, storage, and deployment under client control |

## What ships today

| Area | Production capability | Status |
| --- | --- | --- |
| Workspace | Account-scoped dashboard, search, filters, sorting, and grid/list views | Included |
| Creation | Multi-scene upload, validation, ordering, retry, and partial-draft recovery | Included |
| Formats | Panorama tours, photo slideshows, vehicle spins, and product spins | Included |
| Direction | Initial view, north point, scene links, automatic linkbacks, and infospots | Included |
| Publishing | Private preview and immutable published revisions | Included |
| Distribution | Direct, iframe, social, fullscreen, and MLS-safe unbranded sharing | Included |
| Growth | Public-view analytics, account reporting, viewer lead capture, and private lead inbox | Included |
| Organization | Account-scoped collections, archive, and restore | Included |
| Google | Places and Street View publishing | Credentials required |
| Identity | OIDC, tenant isolation, and contextual command-center launch | Identity configuration required |
| White label | Product name, logo, domain, banner, and sales sheet | Configuration included |

External dependencies are explicit: Google publishing requires credentials, OIDC requires client identity configuration, and optional lead delivery requires a destination. Commerce, community, generated-media, floor-plan, referral, and other hosted-service controls remain documented integration boundaries. See the [capability matrix](docs/studio-parity-matrix.md) and [surface audit](docs/studio-surface-audit.md) for the evidence-based status of every surface.

## Architecture and deployment ownership

```mermaid
flowchart LR
    A["Command center / OIDC"] --> B["React Studio"]
    B --> C["Account-scoped media API"]
    C --> D[("Client-owned media data")]
    B --> E["Public experience viewer"]
    E --> C
    C -. optional .-> F["Google publishing"]
    C -. optional .-> G["Lead delivery"]
```

| Area | What the deployment owner configures |
| --- | --- |
| Product source | TypeScript workspace, tests, build scripts, API contract, and deployment manifests |
| Brand and routes | Product name, logo, domain, dashboard creative, command-center URL, and public origins |
| Identity and access | OIDC application, account access, signing keys, and service secrets |
| Product data | Persistent storage for source media, drafts, published revisions, analytics, and leads |
| Operations | Docker Compose stack, health checks, security headers, storage wiring, backup guidance, and acceptance runbook |

## Quick start

Use Node.js 24 with npm, as used by the quality workflow. Video-to-spin processing also requires FFmpeg and FFprobe.

```bash
npm ci
cp .env.example .env
npm run check
```

In the first terminal, set `MEDIA_UPLOAD_KEY` to a local development secret of at least 32 characters, then start the media service:

```bash
MEDIA_DATA_DIR=./var/media \
MEDIA_UPLOAD_KEY="${MEDIA_UPLOAD_KEY:?Set a private local development upload key first}" \
PUBLIC_ORIGIN=http://127.0.0.1:5173 \
PORT=5175 \
npx tsx apps/media-api/src/server.ts
```

Start Studio in terminal two:

```bash
npm run dev
```

Open `http://127.0.0.1:5173/`. The development proxy sends media and authentication requests to port `5175`.

## Embed a spin on a dealership listing

Publish an approved spin in Studio, open **Share**, and copy the embed code. Store the viewer URL against the listing’s stable inventory ID. On staging, open the vehicle detail page signed out and verify the vehicle, touch rotation, fullscreen, and the still-photo gallery on listings without a spin. The [dealership website guide](docs/dealership-website.md) includes a Next.js example and the rollback step.

## Deploy a client-owned product

The repository is designed to be forked or imported without changing product source code.

1. Import it into the client’s GitHub organization.
2. Copy `.env.example` into the deployment environment and replace the domain, identity, branding, storage paths, and secrets.
3. Add client-owned branding below `apps/studio/public/` or configure hosted assets.
4. Register the client’s OIDC application with the exact HTTPS callback URL for the new domain.
5. Provision durable `MEDIA_DATA_PATH` storage and back up the complete directory as one unit.
6. Configure Google and lead-delivery credentials only when those integrations are required.
7. Build and start the base stack:

```bash
docker compose --env-file .env -f deploy/docker-compose.yml up -d --build
```

8. Verify health, account isolation, upload, editing, publishing, sharing, leads, archive/restore, and backup recovery before launch.

The full ownership and acceptance procedure is in [Client import and handoff](docs/client-handoff.md). Command-center registration details are in [Business Center SSO](docs/business-center-sso.md).

### Avirasphere website redirect

The production Avirasphere Studio hostname uses the supplied Compose overlay to redirect context-free root visits to the company website:

```bash
docker compose --env-file .env \
  -f deploy/docker-compose.yml \
  -f deploy/docker-compose.redirect.yml \
  up -d --no-deps studio
```

The overlay mounts [nginx.redirect.conf](deploy/nginx.redirect.conf). It serves the application when a Business Center account parameter or signed Studio session is present, keeps editor and public-viewer routes available, and retains `/healthz`. Traefik’s higher-priority backend router continues to own `/api/v1/auth`, `/api/v1/media`, and `/media/`. Client deployments that should expose Studio directly simply omit the redirect overlay.

## White-label configuration

| Variable | Purpose | Default |
| --- | --- | --- |
| `VITE_STUDIO_BRAND_NAME` | Display brand and viewer wordmark | `Avirasphere` |
| `VITE_STUDIO_PRODUCT_NAME` | Product label | `360 Studio` |
| `VITE_STUDIO_LOGO_URL` | Public logo URL or path | Built-in symbol |
| `VITE_STUDIO_COMMAND_CENTER_URL` | Client command-center home | `https://crm.avirasphere.com` |
| `VITE_STUDIO_MARKETING_BANNER_URL` | Dashboard banner | Included Avirasphere banner |
| `VITE_STUDIO_SALES_SHEET_URL` | Sales-sheet link | Included PDF |
| `STUDIO_HOST` / `STUDIO_ALT_HOST` | Traefik host rules | Avirasphere production hosts |
| `STUDIO_PUBLIC_ORIGIN` | Canonical share and callback origin | `https://studio.avirasphere.com` |
| `MEDIA_DATA_PATH` | Durable host storage | `/opt/avirasphere-media-data` |

Vite values are compiled into the Studio image, so changing them requires a `studio` rebuild. Secrets are server-only and must never use a `VITE_` prefix.

## Included brand kit

<table>
  <tr>
    <td width="66%"><img src="apps/studio/public/marketing/avirasphere-360-studio-hero.png" alt="Avirasphere 360 Studio product campaign hero"></td>
    <td width="34%"><img src="apps/studio/public/marketing/avirasphere-360-studio-social-square.png" alt="Avirasphere 360 Studio square campaign creative"></td>
  </tr>
  <tr>
    <td align="center"><sub>Product campaign hero</sub></td>
    <td align="center"><sub>Square social creative</sub></td>
  </tr>
</table>

The repository includes the ultrawide GitHub cover, workflow creative, dashboard banner, campaign hero, square social artwork, and a client-ready [sales sheet](apps/studio/public/marketing/Avirasphere-360-Studio-Sales-Sheet.pdf). The image set is original, unbranded by third parties, and ready to replace through white-label configuration.

## Repository map

- `apps/studio` — dashboard, creation flow, editor, public viewer, Lead Gen, reports, and sharing.
- `apps/media-api` — account-scoped persistence, processing, publishing, analytics, leads, collections, SSO, and Google integration.
- `apps/media-api/openapi.json` — machine-readable API contract.
- `packages/spin-viewer` — pointer, touch, button, keyboard, and scrubber-driven image-sequence viewer.
- `deploy` — hardened Nginx and media API images, Traefik routing, security headers, storage wiring, and the optional website redirect.
- `docs/INDEX.md` — route and documentation sitemap.
- `docs/client-handoff.md` — ownership transfer, configuration, launch, backup, and recovery runbook.
- `docs/studio-parity-matrix.md` — capability and integration matrix.
- `docs/studio-surface-audit.md` — feature-coverage and gap ledger.

The media service stores preserved sources, derivatives, draft manifests, immutable published revisions, collections, analytics, leads, archive metadata, and encrypted integration state beneath `MEDIA_DATA_PATH`. Back up the entire directory; image files alone are not a recoverable product state.

The earlier synthetic inventory research packages remain isolated from the shipped Studio entry point. They are retained for tests and provenance work but are excluded from the client-facing browser bundle.

## Original implementation and licensing

This is an original implementation based on common immersive-media workflows. The repository contains no third-party source code, private API material, authenticated customer data, proprietary media, or third-party branded visual assets.

Before transferring a fork, add the client’s chosen license and ownership notice and confirm rights to every logo, banner, font, panorama, video, floor plan, and sales document included in the repository or storage volume.
