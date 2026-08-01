# Avirasphere 360 Studio

![Avirasphere 360 Studio banner](apps/studio/public/marketing/avirasphere-360-studio-banner.png)

A self-hosted, white-label platform for creating, editing, publishing, measuring, and sharing immersive tours. The product follows the efficient workflow users expect from CloudPano while using original Avirasphere code, copy, and visual assets.

Production: [studio.avirasphere.com](https://studio.avirasphere.com/)

| Product overview | Launch creative |
| --- | --- |
| ![Avirasphere 360 Studio product overview](apps/studio/public/marketing/avirasphere-360-studio-hero.png) | ![Avirasphere 360 Studio campaign creative](apps/studio/public/marketing/avirasphere-360-studio-social-square.png) |

## What is production-backed

| Capability | Status |
| --- | --- |
| Account-scoped dashboard, search, filters, sorting, grid/list views | Live |
| Virtual tours, photo slideshows, vehicle spins, and product spins | Live |
| Multi-scene upload, validation, ordering, and fast rename | Live |
| Initial view, north point, scene links, automatic linkbacks, and infospots | Live |
| Draft preview and immutable published revisions | Live |
| Direct, iframe, social, fullscreen, and MLS-safe unbranded sharing | Live |
| Public viewer analytics and per-tour reporting | Live |
| Viewer lead capture, private lead inbox, and optional command-center webhook | Live |
| Account-scoped collections | Live |
| Recycle Bin archive and restore | Live |
| Google Places, OAuth, resumable Street View upload, pose, and tour connections | Live when Google credentials are configured |
| Business Center OIDC, tenant isolation, and contextual account launch | Live when the command-center app is configured |
| Brand name, product name, logo, domain, banner, and sales sheet | Build-time white-label configuration |

Marketplace billing, community/forum data, AI generation, floor-plan processing, and referral programs are integration surfaces, not bundled third-party services. Their controls disclose readiness instead of pretending an external service is connected.

## Main workflows

- Create a virtual tour, guided video experience, photo slideshow, vehicle spin, or product spin.
- Upload true 2:1 JPEG panoramas, supporting JPEG/PNG images, or bounded MP4/MOV walkarounds.
- Arrange and rename scenes, set the opening view and north, and connect scenes with spherical hotspots.
- Configure the viewer, Lead Gen, account team, and publishing from the CloudPano-shaped editor rail.
- Preview privately, publish an immutable revision, and share branded, unbranded, or embedded links.
- Measure public viewer sessions, collect customer requests, organize projects in collections, and restore archived tours.
- Optionally publish eligible panoramas to Google Street View.

## Local development

Requirements: Node.js 22+, npm, and FFmpeg/FFprobe for real video-to-spin processing.

```bash
npm ci
cp .env.example .env
npm run typecheck
```

Start the media service in terminal one:

```bash
MEDIA_DATA_DIR=./var/media \
MEDIA_UPLOAD_KEY=replace-with-a-32-character-local-key \
PUBLIC_ORIGIN=http://127.0.0.1:5173 \
PORT=5175 \
npx tsx apps/media-api/src/server.ts
```

Start Studio in terminal two:

```bash
npm run dev
```

Open `http://127.0.0.1:5173/`. The Vite development proxy sends media and authentication requests to port `5175`.

Run the full repository gate before publishing:

```bash
npm run check
```

## Import as a client-owned product

The repository is designed to be forked or imported without editing product source code.

1. Import the repository into the client’s GitHub organization.
2. Copy `.env.example` to the deployment environment and replace the domain, branding, storage paths, and secrets.
3. Put the client logo and marketing files in `apps/studio/public/` or point the branding variables at hosted assets.
4. Register the client’s command-center/OIDC application and use the exact callback URL from the new public domain.
5. Create a durable host directory for `MEDIA_DATA_PATH`; back up the entire directory.
6. Configure Google and the lead webhook only when those integrations are required.
7. Build and start the stack with `docker compose --env-file .env -f deploy/docker-compose.yml up -d --build`.
8. Verify health, SSO account isolation, upload, publish, viewer, lead, archive/restore, and backup restoration before launch.

The full ownership and launch procedure is in [Client import and handoff](docs/client-handoff.md). Business Center registration details are in [Business Center SSO](docs/business-center-sso.md).

### White-label variables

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

Vite values are compiled into the Studio image. Rebuild the `studio` service after changing them. Secrets are server-only and must never use a `VITE_` prefix.

## Command-center delivery

Set `LEAD_WEBHOOK_URL` to an HTTPS endpoint and optionally set `LEAD_WEBHOOK_SECRET`. Every public lead is stored first, then delivered as a `tour.lead.created` event. A command-center outage does not discard the lead; the inbox records `delivery_failed` for follow-up.

Business Center OIDC scopes every tour, collection, lead inbox, analytics report, and Google credential to the verified account. Access-key mode remains available for local development and emergency administration.

## Storage and recovery

The media service stores account-owned data beneath `MEDIA_DATA_PATH`:

- preserved source media and immutable derivatives;
- mutable tour draft manifests;
- immutable published revisions;
- Recycle Bin metadata;
- collections, analytics, and captured leads;
- encrypted Google refresh credentials.

Back up the complete directory as one unit. Do not back up only the image files—the JSON manifests and revision pointers are required for a consistent restore.

## Repository map

- `apps/studio` — dashboard, creation flow, editor, public viewer, Lead Gen, reports, and sharing.
- `apps/media-api` — account-scoped persistence, media processing, publishing, analytics, leads, collections, SSO boundary, and Google integration.
- `apps/media-api/openapi.json` — current machine-readable API contract.
- `packages/spin-viewer` — reusable pointer, touch, keyboard, button, and scrubber-driven image-sequence viewer.
- `deploy` — hardened Nginx image, media API image, Traefik routing, security headers, and persistent volume wiring.
- `docs/INDEX.md` — route and documentation sitemap.
- `docs/cloudpano-parity-spec.md` — honest parity and integration matrix.

The earlier synthetic inventory research packages remain isolated from the shipped Studio entry point. They are retained for tests and provenance work but are not part of the client-facing 360 Studio browser bundle.

## Clean-room boundary

This is an original implementation informed by observed product behavior. No CloudPano source code, private API, authenticated customer data, proprietary media, or branded visual asset is included. “Parity” in this repository means matching useful workflows and controls, not redistributing another company’s product.

## License and ownership

Add the client’s chosen license and ownership notice before transferring the fork. Confirm rights to every logo, banner, font, panorama, video, floor plan, and sales document placed in the client repository or storage volume.
